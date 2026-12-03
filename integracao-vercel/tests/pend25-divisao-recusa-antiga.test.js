// Fase 3 (parte 2), decisão do dono de 02/12/2026: pedido antigo recusado que
// junta vários cadastros (de antes do PEND-10; caso do aparelho do Marcelo, 37
// fichas e 2 reservas do HB20 num pedido só) é dividido uma vez, com prova de
// que nada foi gravado. O que passa grava; só a parte recusada fica em
// Pendências, com o próprio motivo.
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício;
// relógio simulado; somente dados fictícios.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {terminal,motivoEspera} from '../src/estado-sincronizacao.js';
import {partesDaRecusa} from '../src/divisao-intencoes.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';

const M=uuid(1),N=uuid(2),P=uuid(3),AV=uuid(4);
const diarios=[];
after(()=>{for(const d of diarios)d.fechar();});
const registro=(i,c,id)=>i.original.intencao.edicoes.some(x=>x.colecao===c&&x.id===id);
const porRegistro=(itens,c,id)=>itens.filter(i=>registro(i,c,id)&&!terminal(i)).at(-1)||itens.filter(i=>registro(i,c,id)).at(-1);

// Servidor fictício: cada coleção é uma tabela; recusa o registro com status
// "invalido" (23514, HTTP 400); guarda o recibo por pedido.
function ambiente(inicial){
 const f=novaFila(),servidor={metas:[],notificacoes:[],auditoria:[],...structuredClone(inicial)};
 const chamadas={envios:[],consultas:[]},recibos=new Map(),respostas=new Map();
 const linhas=(db,c)=>Array.isArray(db[c])?db[c]:[];
 const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>({db:structuredClone(servidor),bindings:[],base:{}}),
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:Object.keys(servidor).flatMap(c=>[
   ...linhas(depois,c).filter(r=>JSON.stringify(linhas(state.db,c).find(x=>x.id===r.id))!==JSON.stringify(r)).map(r=>({table:c,key:{id:r.id},changes:r})),
   ...linhas(state.db,c).filter(x=>!linhas(depois,c).some(r=>r.id===x.id)).map(x=>({table:c,key:{id:x.id},remove:true}))])}),
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);
   if(payload.some(op=>String(op.changes?.status).startsWith('invalido')))throw erroCom('new row violates check constraint',{status:400,code:'23514'});
   for(const op of payload){servidor[op.table]=linhas(servidor,op.table).filter(r=>r.id!==op.key.id);if(!op.remove)servidor[op.table].push(structuredClone(op.changes));}
   const recibo={aliases:{}};recibos.set(pedido,recibo);return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);if(respostas.has(item.pedido))return respostas.get(item.pedido)();return recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});
 diarios.push(diario);
 // Pedido antigo, como o código de antes do PEND-10 guardava: um item só com
 // todos os cadastros da gravação (opcoes.edicoes não divide).
 const salvarAntigo=async mudar=>{
  await diario.atualizar();
  const antes=diario.materializar(servidor),depois=structuredClone(antes);
  mudar(depois);depois.auditoria=[{id:'aud-antigo',acao:'Ação'},...depois.auditoria];
  const edicoes=(await import('../src/intencoes-edicao.js')).extrairIntencao(antes,depois);
  return diario.adicionar(antes,depois,{},{edicoes});
 };
 let n=0;
 const salvar=async mudar=>{
  await diario.atualizar();
  const antes=diario.materializar(servidor),depois=structuredClone(antes);
  mudar(depois);depois.auditoria=[{id:'aud-'+(++n),acao:'Ação'},...depois.auditoria];
  return diario.adicionar(antes,depois);
 };
 return {...f,diario,servidor,chamadas,respostas,salvarAntigo,salvar,itens:()=>f.fila.listar(CONTA)};
}
const metas=()=>[{id:M,titulo:'Ana',status:'ok'},{id:N,titulo:'Bia',status:'ok'},{id:P,titulo:'Caio',status:'ok'}];

async function recusaAntiga(a){
 const antigo=await a.salvarAntigo(db=>{
  db.metas.find(m=>m.id===M).status='invalido';
  db.metas.find(m=>m.id===N).titulo='Bia 2';
  db.metas.find(m=>m.id===P).titulo='Caio 2';
 });
 // Como no aparelho antigo: o pedido inteiro foi enviado e recusado.
 await a.diario.executar({id:antigo.id});
 const item=(await a.itens()).find(i=>i.id===antigo.id);
 assert.equal(item.estado,'bloqueado_validacao');
 assert.equal(item.erro.rejeicaoConfirmada,true);
 assert.equal(new Set(item.original.recursos).size,3,'um pedido só com os três cadastros');
 return item;
}

test('regra pura: só recusa comprovada, sem recibo, fora de reserva e nunca dividida antes',()=>{
 const ed=(id,de,para)=>({colecao:'metas',id,antes:{existe:true,valor:{id,titulo:de}},depois:{existe:true,valor:{id,titulo:para}}});
 const base={id:'x',estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:true,categoria:'validacao'},original:{intencao:{edicoes:[ed(M,'a','b'),ed(N,'a','b')],arquivos:{}}}};
 assert.equal(partesDaRecusa(base,0).length,2);
 assert.equal(partesDaRecusa({...base,recibo:{}},0),null,'com recibo');
 assert.equal(partesDaRecusa({...base,leaseAte:10},0),null,'em reserva');
 assert.equal(partesDaRecusa({...base,original:{...base.original,divisao:{gravacao:'g',parte:1,partes:2}}},0),null,'já é parte de uma divisão');
 assert.equal(partesDaRecusa({...base,estado:'pendente_local'},0),null,'não recusado');
 assert.equal(partesDaRecusa({...base,erro:{rejeicaoConfirmada:false,categoria:'validacao'}},0),null,'recusa não comprovada');
 assert.equal(partesDaRecusa({...base,estado:'substituido'},0),null,'encerrado');
 assert.equal(partesDaRecusa({...base,original:{intencao:{edicoes:[ed(M,'a','b')],arquivos:{}}}},0),null,'um cadastro só');
});

test('aceite: o pedido antigo é dividido uma vez; os cadastros bons gravam e só o recusado fica, com o motivo',async()=>{
 const a=ambiente({metas:metas()});
 const antigo=await recusaAntiga(a);
 assert.equal(a.servidor.metas.find(m=>m.id===N).titulo,'Bia','nada do pedido antigo foi gravado');
 a.chamadas.consultas.length=0;
 await a.diario.executar();
 let itens=await a.itens();
 const velho=itens.find(i=>i.id===antigo.id);
 assert.equal(velho.estado,'substituido');
 assert.equal(velho.decisao.tipo,'dividido_em_partes');
 assert.equal(velho.decisao.prova,'consulta_pedido_ausente');
 assert.equal(velho.decisao.partes.length,3);
 assert.deepEqual(velho.original,antigo.original,'o original continua guardado');
 assert.ok(a.chamadas.consultas.includes(antigo.pedido),'o servidor foi consultado antes de dividir');
 const partes=velho.decisao.partes.map(id=>itens.find(i=>i.id===id));
 assert.ok(partes.every(p=>p.original.divisao.dividida===antigo.id));
 assert.ok(partes.every(p=>p.ordem>antigo.ordem&&p.ordem<antigo.ordem+1),'as partes ficam no lugar do pedido antigo');
 assert.equal(partes.filter(p=>p.original.intencao.edicoes.some(x=>x.colecao==='auditoria')).length,1,'a linha do histórico vai numa parte só');
 assert.equal(velho.substituidaPor,partes.find(p=>p.original.intencao.edicoes.some(x=>x.colecao==='auditoria')).id);
 assert.equal(a.servidor.metas.find(m=>m.id===N).titulo,'Bia 2');
 assert.equal(a.servidor.metas.find(m=>m.id===P).titulo,'Caio 2');
 assert.equal(porRegistro(itens,'metas',N).estado,'confirmado');
 assert.equal(porRegistro(itens,'metas',P).estado,'confirmado');
 const recusada=porRegistro(itens,'metas',M);
 assert.equal(recusada.estado,'bloqueado_validacao','só o cadastro recusado fica em Pendências');
 assert.equal(recusada.erro.codigo??recusada.erro.code??'23514','23514');
 // Mais passagens: a parte recusada nunca é dividida de novo nem some.
 for(let k=0;k<4;k++){a.relogio.agora+=3600000;await a.diario.executar();}
 itens=await a.itens();
 assert.equal(itens.filter(i=>i.decisao?.tipo==='dividido_em_partes').length,1);
 assert.equal(itens.length,4,'o pedido antigo e as três partes; nada mais foi criado');
 assert.equal(porRegistro(itens,'metas',M).estado,'bloqueado_validacao');
});

test('sem prova não divide: recibo encontrado, consulta recusada ou sem resposta deixam o pedido como está',async()=>{
 const a=ambiente({metas:metas()});
 const antigo=await recusaAntiga(a);
 a.respostas.set(antigo.pedido,()=>({aliases:{}}));
 await a.diario.executar();
 let item=(await a.itens()).find(i=>i.id===antigo.id);
 assert.equal(item.estado,'bloqueado_validacao','recibo encontrado: não divide');
 assert.equal((await a.itens()).length,1);
 // Sem resposta (rede): tenta de novo em outra passagem, depois da pausa.
 const b=ambiente({metas:metas()});
 const outro=await recusaAntiga(b);
 b.respostas.set(outro.pedido,()=>{throw erroCom('Failed to fetch',{name:'TypeError'});});
 await b.diario.executar();
 item=(await b.itens()).find(i=>i.id===outro.id);
 assert.equal(item.estado,'bloqueado_validacao');
 assert.equal((await b.itens()).length,1);
 b.respostas.delete(outro.pedido);
 b.relogio.agora+=120000;
 const real=Date.now;Date.now=()=>real()+120000;
 try{await b.diario.executar();}finally{Date.now=real;}
 item=(await b.itens()).find(i=>i.id===outro.id);
 assert.equal(item.decisao?.tipo,'dividido_em_partes','com a resposta null, divide');
});

test('a fila recusa a divisão sem null explícito ou quando o pedido mudou depois da consulta',async()=>{
 const a=ambiente({metas:metas()});
 const antigo=await recusaAntiga(a);
 const partes=[{id:uuid(90),unidade:'u1',modulo:'metas',intencao:{edicoes:[],arquivos:{}},divisao:{gravacao:uuid(90),parte:1,partes:2,dividida:antigo.id}},
  {id:uuid(91),unidade:'u2',modulo:'metas',intencao:{edicoes:[],arquivos:{}},divisao:{gravacao:uuid(90),parte:2,partes:2,dividida:antigo.id}}];
 const {marcaDoPedido}=await import('../src/saidas-pendencias.js');
 assert.equal(await a.fila.dividirRecusada(CONTA,antigo.id,{partes,ausencia:undefined,visto:marcaDoPedido(antigo)}),null);
 assert.equal(await a.fila.dividirRecusada(CONTA,antigo.id,{partes,ausencia:null,visto:'outra marca'}),null);
 assert.equal((await a.itens()).length,1);
 assert.equal((await a.itens())[0].estado,'bloqueado_validacao');
});

test('quem esperava o pedido antigo passa a esperar só a parte do mesmo cadastro',async()=>{
 const a=ambiente({metas:metas()});
 const antigo=await recusaAntiga(a);
 // Edição nova do cadastro N, feita com o pedido antigo parado: espera por ele.
 await a.salvar(db=>{db.metas.find(m=>m.id===N).titulo='Bia 3';});
 let itens=await a.itens();
 const nova=itens.find(i=>i.id!==antigo.id);
 assert.ok(nova.dependencias.includes(antigo.id));
 assert.equal(motivoEspera(nova,itens,a.relogio.agora)?.itemId,antigo.id);
 await a.diario.executar();
 itens=await a.itens();
 const parteN=itens.find(i=>i.original.divisao?.dividida===antigo.id&&registro(i,'metas',N));
 const atual=itens.find(i=>i.id===nova.id);
 assert.ok(!atual.dependencias.includes(antigo.id));
 assert.ok(atual.dependencias.includes(parteN.id),'espera a parte do mesmo cadastro');
 assert.ok(!atual.dependencias.some(d=>itens.find(i=>i.id===d&&registro(i,'metas',M))),'não espera a parte recusada de outro cadastro');
 for(let k=0;k<2;k++)await a.diario.executar();
 itens=await a.itens();
 assert.equal(itens.find(i=>i.id===nova.id).estado,'confirmado');
 assert.equal(a.servidor.metas.find(m=>m.id===N).titulo,'Bia 3','a ordem do mesmo cadastro foi mantida');
});
