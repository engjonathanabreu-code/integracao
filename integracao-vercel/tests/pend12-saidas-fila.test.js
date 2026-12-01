// PEND-12 (parte da fila): provas e saídas de uma pendência que não chega a
// "confirmado". Cada saída tem o caso em que anda e os casos em que é negada
// (resultado desconhecido, com recibo, com reserva ativa, sem prova).
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício;
// relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {checksumIntencao} from '../src/fila-intencoes.js';
import {revisaoDeRecusa,terminal,motivoEspera} from '../src/estado-sincronizacao.js';
import {provaParaDescartar,provaParaArquivarComCopia,nuncaSaiuDoAparelho,marcaDoPedido,DIAS_ARQUIVAR_COM_COPIA} from '../src/saidas-pendencias.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';

const M=uuid(1),N=uuid(2);
const REGISTROS=[{id:M,status:'ok',nome:'Ana'},{id:N,status:'ok',nome:'Bia'}];
const semRede=()=>new TypeError('Failed to fetch');
const divergiu=()=>erroCom('O recibo existe, mas a leitura ainda diverge.',{code:'LEITURA_DIVERGENTE',status:409});
// Servidor fictício de metas. Recusa o status "invalido" com a regra do banco
// (23514, HTTP 400), compara o registro inteiro no envio (PT409) e guarda o
// recibo por pedido, como integracao_gravar e integracao_consultar_pedido.
function ambiente({registros=REGISTROS}={}){
 const f=novaFila(),servidor={metas:structuredClone(registros),auditoria:[]};
 const chamadas={leituras:0,envios:[],consultas:[]};
 const ganchos={semRede:false,enviar:null,consultar:null,diverge:false,recibos:new Map()};
 const atual=id=>servidor.metas.find(r=>r.id===id);
 const gravar=(payload,pedido)=>{for(const op of payload)Object.assign(atual(op.key.id),op.changes);const recibo={aliases:{}};ganchos.recibos.set(pedido,recibo);return recibo;};
 const abrir=fila=>criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{if(ganchos.semRede)throw semRede();chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:(depois.metas||[]).flatMap(r=>{
   const antes=(state.db.metas||[]).find(x=>x.id===r.id);
   return antes&&JSON.stringify(antes)!==JSON.stringify(r)?[{table:'metas',key:{id:r.id},expected:antes,changes:r}]:[];
  })}),
  enviar:async(payload,pedido)=>{
   if(ganchos.semRede)throw semRede();
   chamadas.envios.push(pedido);
   if(ganchos.enviar)return ganchos.enviar(payload,pedido,gravar);
   for(const op of payload){
    if(op.changes.status==='invalido')throw erroCom('new row violates check constraint "metas_status_check"',{status:400,code:'23514'});
    if(JSON.stringify(atual(op.key.id))!==JSON.stringify(op.expected))throw erroCom('Registro alterado por outra pessoa.',{status:409,code:'PT409'});
   }
   return gravar(payload,pedido);
  },
  consultarRecibo:async item=>{
   if(ganchos.semRede)throw semRede();
   chamadas.consultas.push(item.pedido);
   return ganchos.consultar?ganchos.consultar(item):ganchos.recibos.get(item.pedido)??null;
  },
  confirmar:async()=>{if(ganchos.diverge)throw divergiu();}});
 const diario=abrir(f.fila);
 // Como a tela: a base da edição é o que está materializado (servidor + pendências).
 const alterar=async(mudanca,id=M)=>{
  await diario.atualizar();
  const antes=diario.materializar(servidor),depois=structuredClone(antes);
  Object.assign(depois.metas.find(m=>m.id===id),mudanca);
  return diario.adicionar(antes,depois);
 };
 const tela=async()=>{await diario.atualizar();return diario.materializar(servidor).metas;};
 return {...f,diario,abrir,servidor,chamadas,ganchos,atual,alterar,tela,itens:()=>f.fila.listar(CONTA)};
}
// `alterar` é a edição feita na tela; `editar` (apoio da fila) mexe direto no item guardado.
const reservadoPorOutro=(a,id)=>a.editar(id,i=>{i.dono='outra-aba';i.reserva='r-outra';i.leaseAte=a.relogio.agora+60000;});
const preservado=(depois,antes)=>{for(const campo of ['original','checksum','pedido','ordem','payload','preparado','erro','tentativas','tentativasTotais','enviadoEm','criadoEm'])assert.deepEqual(depois[campo],antes[campo],campo);};
const naoChama=async(a,fn)=>{const antes=structuredClone(a.chamadas);await fn();assert.deepEqual(a.chamadas,antes,'nenhuma chamada ao servidor');};

test('PEND-12 regra: prova exigida para descartar, por situação do item',()=>{
 const agora=1_000_000,original={modulo:'metas',preparar:true,intencao:{edicoes:[],arquivos:{}}};
 const nunca={original,estado:'pendente_local',tentativas:0,tentativasTotais:0,criadoEm:1};
 const enviado={...nunca,payload:[{table:'metas'}],preparado:{antes:{},depois:{}},tentativas:1,tentativasTotais:1,enviadoEm:10};
 for(const [motivo,item,esperado] of [
  ['guardada, nunca enviada',nunca,'nunca_enviado'],
  ['só espera outra (nunca enviada)',{...nunca,dependencias:['x']},'nunca_enviado'],
  ['conflito achado na preparação',{...nunca,estado:'bloqueado_conflito',erro:{codigo:'PT409',fase:'preparacao',rejeicaoConfirmada:true}},'nunca_enviado'],
  ['preparação que falhou por rede',{...nunca,estado:'resultado_desconhecido',erro:{codigo:'TRANSPORTE',categoria:'transitoria',fase:'preparacao'}},'nunca_enviado'],
  ['pausa por versão, nunca enviada',{...nunca,erro:{categoria:'versao',codigo:'PGRST202'}},'nunca_enviado'],
  ['recusa não comprovada, já enviada',{...enviado,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:false}},'consulta_pedido'],
  ['recusa comprovada, já enviada (fora da prévia)',{...enviado,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:true,status:400}},'consulta_pedido'],
  ['fila antiga: enviada, bloqueada, sem o campo de prova',{...enviado,estado:'bloqueado_conflito',erro:{codigo:'PT409'}},'consulta_pedido'],
  ['payload fixado sem envio registrado, bloqueada',{...enviado,enviadoEm:undefined,tentativas:0,tentativasTotais:0,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:true}},'consulta_pedido'],
  // Negadas.
  ['resultado desconhecido',{...enviado,estado:'resultado_desconhecido'},null],
  ['aguardando nova tentativa (429)',{...enviado,estado:'falha_transitoria'},null],
  ['payload fixado, ainda não enviado',{...enviado,enviadoEm:undefined,tentativas:0,tentativasTotais:0,estado:'resultado_desconhecido'},null],
  ['tentativa do protocolo 1 importada (sem enviadoEm, mas já enviada)',{...enviado,enviadoEm:undefined,tentativas:0,tentativasTotais:0,estado:'resultado_desconhecido',original:{...original,preparar:false,legado:{}}},null],
  ['com recibo, aguardando leitura',{...enviado,estado:'confirmado_aguardando_leitura',recibo:{aliases:{}}},null],
  ['com recibo, bloqueada por cliente antigo',{...enviado,estado:'bloqueado_validacao',recibo:{aliases:{}},erro:{rejeicaoConfirmada:true}},null],
  ['reserva ativa',{...nunca,leaseAte:agora+1},null],
  ['reserva ativa, bloqueada',{...enviado,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:false},leaseAte:agora+1},null],
  ['encerrada',{...nunca,estado:'dispensado'},null],
  ['pedido com arquivo, nunca enviado (pacote do Campo, anexo)',{...nunca,original:{...original,modulo:'arquivos',intencao:{edicoes:[],arquivos:{'conta|integracao-campo-offline-v1':{key:'integracao-campo-offline-v1',value:'{}',version:'v1'}}}}},null],
  ['pedido com arquivo já enviado, bloqueado',{...enviado,estado:'bloqueado_conflito',erro:{codigo:'PT409',rejeicaoConfirmada:false},preparado:{antes:{},depois:{},sent:{'a:1':{key:'k',version:'v1'}}}},null],
  ['substituída',{...nunca,estado:'substituido'},null],
  ['aviso de rascunho antigo (fora da fila)',{...nunca,estado:'legado_revisao'},null],
  ['ainda não guardada (fora da fila)',{...nunca,estado:'persistencia_falhou'},null],
  ['sem original',{estado:'pendente_local'},null],
 ])assert.equal(provaParaDescartar(item,agora),esperado,motivo);
 assert.equal(provaParaDescartar(null,agora),null);
 // Reserva vencida não segura.
 assert.equal(provaParaDescartar({...nunca,leaseAte:agora-1},agora),'nunca_enviado');
 // "Nunca saiu" é mais estrito que enviadoEm vazio.
 assert.equal(nuncaSaiuDoAparelho({...nunca,payload:[]}),false);
 assert.equal(nuncaSaiuDoAparelho({...nunca,tentativasTotais:1}),false);
});

test('PEND-12 saída "nunca enviado": descarta sem rede e sem prévia; quem só esperava anda; o original fica exportável',async()=>{
 const a=ambiente();
 try{
  // A é recusada pelo servidor (regra do banco); B, a correção do usuário, e C ficam atrás dela, nunca enviadas.
  const A=await a.alterar({status:'invalido'});
  await a.diario.executar();
  const B=await a.alterar({status:'bom'}),C=await a.alterar({nome:'Ana Maria'});
  let itens=await a.itens();
  assert.equal(itens.find(i=>i.id===A.id).estado,'bloqueado_validacao');
  assert.equal(motivoEspera(itens.find(i=>i.id===C.id),itens)?.causaRaiz.itemId,A.id);
  const antes=a.ler(C.id);
  assert.equal(provaParaDescartar(antes,a.relogio.agora),'nunca_enviado');
  // Sem rede: nem leitura do servidor, nem consulta do pedido, nem prévia aberta.
  a.ganchos.semRede=true;a.relogio.agora+=5000;
  await naoChama(a,async()=>{await a.diario.descartar(C.id);});
  const depois=a.ler(C.id);
  assert.equal(depois.estado,'dispensado');
  assert.deepEqual(depois.decisao,{tipo:'manter_remoto',em:a.relogio.agora,saida:'descarte',prova:'nunca_enviado',estadoAnterior:'pendente_local'});
  preservado(depois,antes);
  assert.deepEqual((await a.fila.exportar(CONTA)).intencoes.find(i=>i.id===C.id).original,antes.original,'o original continua na cópia exportada');
  // A edição descartada sai da tela; as outras duas pendências continuam como estavam.
  assert.equal((await a.tela()).find(m=>m.id===M).nome,'Ana');
  itens=await a.itens();
  assert.deepEqual(itens.filter(i=>!terminal(i)).map(i=>[i.id,i.estado]),[[A.id,'bloqueado_validacao'],[B.id,'pendente_local']]);
  // Segunda chamada: já encerrada, nada muda.
  await assert.rejects(a.diario.descartar(C.id),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(a.ler(C.id),depois);
 }finally{a.diario.fechar();}
});

test('PEND-12 saída "nunca enviado": conflito achado na preparação é descartado sem rede; depois a fila segue',async()=>{
 const a=ambiente();
 try{
  const A=await a.alterar({status:'meu'});
  a.atual(M).status='de outra pessoa';
  await a.diario.executar();
  const antes=a.ler(A.id);
  assert.deepEqual([antes.estado,antes.erro.codigo,antes.erro.fase,antes.payload??null,antes.enviadoEm??null],['bloqueado_conflito','PT409','preparacao',null,null]);
  const B=await a.alterar({nome:'Ana Maria'});
  a.ganchos.semRede=true;
  await naoChama(a,async()=>{await a.diario.descartar(A.id);});
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).decisao.prova,a.ler(A.id).decisao.estadoAnterior],['dispensado','nunca_enviado','bloqueado_conflito']);
  preservado(a.ler(A.id),antes);
  // Com rede de volta, a seguinte do mesmo registro é enviada sozinha.
  a.ganchos.semRede=false;
  await a.diario.executar();
  assert.equal(a.ler(B.id).estado,'confirmado');
  assert.deepEqual(a.atual(M),{id:M,status:'de outra pessoa',nome:'Ana Maria'});
  assert.deepEqual(a.chamadas.envios,[B.id],'o pedido descartado nunca foi enviado');
 }finally{a.diario.fechar();}
});

test('PEND-12 saída "nunca enviado" negada: reserva ativa, e item que deixou de ser "nunca enviado" no meio do caminho',async()=>{
 const a=ambiente();
 try{
  const A=await a.alterar({status:'invalido'});
  await a.diario.executar();
  const B=await a.alterar({status:'bom'});
  // Outra aba está com o item: não mexe.
  await reservadoPorOutro(a,B.id);
  let antes=a.ler(B.id);
  await naoChama(a,async()=>{await assert.rejects(a.diario.descartar(B.id),{code:'REVISAO_NECESSARIA'});});
  assert.deepEqual(a.ler(B.id),antes);
  // A fila também recusa sozinha, sem depender da checagem do diário.
  await assert.rejects(a.fila.encerrarSemGravacao(CONTA,B.id,{saida:'descarte'}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(a.ler(B.id),antes);
  // Reserva vencida: o payload foi fixado por outra aba nesse meio-tempo (ia ser enviado). Nega: o resultado passa a ser desconhecido.
  await a.editar(B.id,i=>{delete i.dono;delete i.reserva;delete i.leaseAte;i.payload=[{table:'metas',key:{id:M},changes:{status:'bom'}}];i.preparado={antes:{},depois:{}};i.estado='resultado_desconhecido';});
  antes=a.ler(B.id);
  await naoChama(a,async()=>{await assert.rejects(a.diario.descartar(B.id),{code:'REVISAO_NECESSARIA'});});
  assert.deepEqual(a.ler(B.id),antes);
  await assert.rejects(a.diario.descartar('pedido-que-nao-existe'),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');
 }finally{a.diario.fechar();}
});

// Envio respondido com erro que não comprova a recusa: P0001 dentro de um HTTP 500.
const recusaNaoComprovada=()=>{throw erroCom('Falha ao gravar',{status:500,code:'P0001'});};
async function naoComprovada(a,{gravou=false}={}){
 a.ganchos.enviar=gravou?(payload,pedido,gravar)=>{gravar(payload,pedido);recusaNaoComprovada();}:recusaNaoComprovada;
 const A=await a.alterar({status:'novo'});
 await a.diario.executar();
 a.ganchos.enviar=null;
 const item=a.ler(A.id);
 assert.deepEqual([item.estado,item.erro.rejeicaoConfirmada,revisaoDeRecusa(item),Number.isFinite(item.enviadoEm),!!item.recibo],['bloqueado_validacao',false,false,true,false]);
 return A;
}

test('PEND-12 saída "recusa não comprovada": só depois que a consulta do pedido responde null o item aceita descarte',async()=>{
 const a=ambiente();
 try{
  const A=await naoComprovada(a),B=await a.alterar({nome:'Ana Maria'});
  const antes=a.ler(A.id),leituras=a.chamadas.leituras,envios=[...a.chamadas.envios];
  assert.equal(provaParaDescartar(antes,a.relogio.agora),'consulta_pedido');
  a.chamadas.consultas.length=0;a.relogio.agora+=5000;
  await a.diario.descartar(A.id);
  const depois=a.ler(A.id);
  assert.deepEqual(a.chamadas.consultas,[A.id],'uma consulta do mesmo pedido, feita na hora do descarte');
  assert.equal(depois.estado,'dispensado');
  assert.deepEqual(depois.decisao,{tipo:'manter_remoto',em:a.relogio.agora,saida:'descarte',prova:'consulta_pedido_ausente',estadoAnterior:'bloqueado_validacao'});
  preservado(depois,antes);
  assert.equal(a.chamadas.leituras,leituras,'nenhuma leitura da base para descartar');
  assert.deepEqual(a.chamadas.envios,envios,'nenhum reenvio');
  assert.equal(a.atual(M).status,'ok','nada do pedido descartado foi gravado');
  // Quem esperava por ele segue sozinho.
  await a.diario.executar();
  assert.equal(a.ler(B.id).estado,'confirmado');
  assert.deepEqual(a.atual(M),{id:M,status:'ok',nome:'Ana Maria'});
 }finally{a.diario.fechar();}
});

test('PEND-12 saída "recusa não comprovada" negada: recibo no servidor, consulta sem resposta ou inconclusiva',async()=>{
 // O servidor gravou e a resposta se perdeu: a consulta devolve o recibo. Descartar apagaria da fila algo que foi gravado.
 let a=ambiente();
 try{
  const A=await naoComprovada(a,{gravou:true});
  assert.equal(a.atual(M).status,'novo');
  // A conferência automática do pedido acha o recibo antes de qualquer descarte.
  await a.diario.executar();
  assert.equal(a.ler(A.id).estado,'confirmado');
  await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});
 }finally{a.diario.fechar();}
 // O mesmo, com o recibo aparecendo só na consulta feita pelo descarte.
 a=ambiente();
 try{
  const A=await naoComprovada(a),antes=a.ler(A.id);
  for(const [resposta,codigo] of [
   [async()=>({aliases:{}}),'REVISAO_NECESSARIA'],
   [async item=>({protocoloRecibo:1,pedido:item.pedido,aliases:{},resultados:[],confirmadoEm:'2026-11-30T12:00:00Z'}),'REVISAO_NECESSARIA'],
   [async()=>undefined,'RECIBO_INCONCLUSIVO'],
   [async()=>'','RECIBO_INCONCLUSIVO'],
   [async()=>false,'RECIBO_INCONCLUSIVO'],
   [async()=>{throw semRede();},'RECIBO_INCONCLUSIVO'],
   [async()=>{throw erroCom('JWT expired',{status:401});},'RECIBO_INCONCLUSIVO'],
  ]){
   a.ganchos.consultar=resposta;
   await assert.rejects(a.diario.descartar(A.id),{code:codigo});
   assert.deepEqual(a.ler(A.id),antes,'sem null explícito o item fica exatamente como estava');
  }
  // Sem rede nenhuma.
  a.ganchos.consultar=null;a.ganchos.semRede=true;
  await assert.rejects(a.diario.descartar(A.id),{code:'RECIBO_INCONCLUSIVO'});
  assert.deepEqual(a.ler(A.id),antes);
  // A fila não aceita a prova por conta própria: sem o null e sem a marca do momento da consulta, nega.
  for(const opcoes of [{},{ausencia:undefined,visto:marcaDoPedido(antes)},{ausencia:{aliases:{}},visto:marcaDoPedido(antes)},{ausencia:null},{ausencia:null,visto:'outra'}]){
   await assert.rejects(a.fila.encerrarSemGravacao(CONTA,A.id,{saida:'descarte',...opcoes}),{code:'REVISAO_NECESSARIA'});
   assert.deepEqual(a.ler(A.id),antes);
  }
  await assert.rejects(a.fila.encerrarSemGravacao(CONTA,A.id,{saida:'outra',ausencia:null,visto:marcaDoPedido(antes)}),{code:'REVISAO_NECESSARIA'});
  assert.equal((await a.fila.provaSemGravacao(CONTA,A.id,{saida:'outra'})).prova,null);
  assert.deepEqual(a.ler(A.id),antes);
 }finally{a.diario.fechar();}
});

test('PEND-12 saída "recusa não comprovada" negada: envio ou reserva feitos por outra aba entre a consulta e o encerramento',async()=>{
 const a=ambiente();
 try{
  const A=await naoComprovada(a);
  // Enquanto a consulta responde null, outra aba retoma e reenvia o mesmo pedido.
  a.ganchos.consultar=async item=>{await a.editar(item.id,i=>{i.estado='bloqueado_validacao';i.tentativas++;i.tentativasTotais++;i.enviadoEm=a.relogio.agora+1;});return null;};
  await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');assert.equal(a.ler(A.id).decisao,undefined);
  // Enquanto a consulta responde null, outra aba reserva o item.
  a.ganchos.consultar=async item=>{await reservadoPorOutro(a,item.id);return null;};
  await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');assert.equal(a.ler(A.id).decisao,undefined);
  // Reserva ativa antes de começar: nem consulta.
  a.ganchos.consultar=null;a.chamadas.consultas.length=0;
  await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(a.chamadas.consultas,[]);
 }finally{a.diario.fechar();}
});

test('PEND-12 descarte negado: resultado desconhecido e gravação com recibo não têm essa saída',async()=>{
 const a=ambiente();
 try{
  // Resposta perdida: resultado desconhecido, a fila ainda consulta e reenvia sozinha.
  a.ganchos.enviar=()=>{throw semRede();};
  const A=await a.alterar({status:'novo'});
  await a.diario.executar();
  a.ganchos.enviar=null;
  let antes=a.ler(A.id);
  assert.deepEqual([antes.estado,Number.isFinite(antes.enviadoEm)],['resultado_desconhecido',true]);
  await naoChama(a,async()=>{await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});});
  assert.deepEqual(a.ler(A.id),antes);
  // Com recibo e leitura divergente: foi gravada.
  a.ganchos.diverge=true;a.relogio.agora+=10*60*1000;
  await a.diario.executar();
  antes=a.ler(A.id);
  assert.deepEqual([antes.estado,!!antes.recibo],['confirmado_aguardando_leitura',true]);
  await naoChama(a,async()=>{await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});});
  assert.deepEqual(a.ler(A.id),antes);
  assert.equal(a.atual(M).status,'novo');
 }finally{a.diario.fechar();}
});

test('PEND-12: o descarte de recusa comprovada pela prévia continua como era (leitura do servidor, decisão sem campos novos)',async()=>{
 const a=ambiente();
 try{
  const A=await a.alterar({status:'invalido'});
  await a.diario.executar();
  assert.equal(revisaoDeRecusa(a.ler(A.id)),true);
  const leituras=a.chamadas.leituras;a.chamadas.consultas.length=0;
  await a.diario.previa(A.id);await a.diario.descartar(A.id);
  assert.deepEqual(a.ler(A.id).decisao,{tipo:'manter_remoto',em:a.relogio.agora});
  assert.ok(a.chamadas.leituras>leituras);assert.deepEqual(a.chamadas.consultas,[]);
 }finally{a.diario.fechar();}
});

// "Arquivar com cópia": o prazo vem da constante única (F1-B, 7 dias enquanto o dono não responde).
const DIA=86400000,PRAZO=DIAS_ARQUIVAR_COM_COPIA*DIA;
// A cópia como a tela a entrega: registra a chamada e confere que nada foi encerrado antes dela.
const copia=(a,id,resultado=true)=>{const c={chamadas:0,estados:[]};c.baixar=async()=>{c.chamadas++;c.estados.push(a.ler(id).estado);if(resultado instanceof Error)throw resultado;return resultado;};return c;};

test('PEND-12 regra: "Arquivar com cópia" só depois do prazo, e com a mesma prova de que nada foi gravado',()=>{
 assert.equal(DIAS_ARQUIVAR_COM_COPIA,7,'F1-B: 7 dias até o dono decidir; o número só existe nesta constante');
 const criadoEm=1_000_000,agora=criadoEm+PRAZO,original={modulo:'metas',preparar:true,intencao:{edicoes:[],arquivos:{}}};
 const nunca={original,estado:'pendente_local',tentativas:0,tentativasTotais:0,criadoEm};
 const enviado={...nunca,payload:[{table:'metas'}],preparado:{antes:{},depois:{}},tentativas:1,tentativasTotais:1,enviadoEm:criadoEm+10};
 for(const [motivo,item,esperado] of [
  ['só espera outra, nunca enviada',nunca,'nunca_enviado'],
  ['conflito achado na preparação',{...nunca,estado:'bloqueado_conflito',erro:{codigo:'PT409',fase:'preparacao',rejeicaoConfirmada:true}},'nunca_enviado'],
  ['resultado desconhecido há uma semana',{...enviado,estado:'resultado_desconhecido'},'consulta_pedido'],
  ['recusa comprovada, já enviada',{...enviado,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:true,status:400}},'consulta_pedido'],
  ['recusa não comprovada',{...enviado,estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:false}},'consulta_pedido'],
  ['tentativa do protocolo 1 importada',{...enviado,enviadoEm:undefined,tentativas:0,tentativasTotais:0,estado:'resultado_desconhecido',original:{...original,preparar:false,legado:{}}},'consulta_pedido'],
  // Negadas.
  ['com recibo',{...enviado,estado:'confirmado_aguardando_leitura',recibo:{aliases:{}}},null],
  ['reserva ativa',{...nunca,leaseAte:agora+1},null],
  ['encerrada',{...nunca,estado:'dispensado'},null],
  ['sem data de criação',{...nunca,criadoEm:undefined},null],
  ['pedido com arquivo',{...nunca,original:{...original,intencao:{edicoes:[],arquivos:{'a:1':{key:'k',value:'bytes',version:'v1'}}}}},null],
  ['aviso de rascunho antigo (fora da fila)',{...nunca,estado:'legado_revisao'},null],
 ])assert.equal(provaParaArquivarComCopia(item,agora),esperado,motivo);
 // Um milissegundo antes do prazo: ainda não.
 assert.equal(provaParaArquivarComCopia(nunca,agora-1),null);
 assert.equal(provaParaArquivarComCopia({...enviado,estado:'resultado_desconhecido'},agora-1),null);
 // Falhas e conferências posteriores (atualizadoEm) não reiniciam nem adiantam a contagem.
 assert.equal(provaParaArquivarComCopia({...nunca,atualizadoEm:agora},agora),'nunca_enviado');
 assert.equal(provaParaArquivarComCopia({...nunca,atualizadoEm:1},agora-1),null);
});

test('PEND-12 "Arquivar com cópia": item nunca enviado, parado há mais do prazo, é exportado e depois encerrado, sem rede',async()=>{
 const a=ambiente();
 try{
  const A=await a.alterar({status:'invalido'});
  await a.diario.executar();
  const B=await a.alterar({status:'bom'});
  const antes=a.ler(B.id);
  // Antes do prazo: nega e nem baixa a cópia.
  a.relogio.agora=antes.criadoEm+PRAZO-1;
  let c=copia(a,B.id);
  await naoChama(a,async()=>{await assert.rejects(a.diario.arquivarComCopia(B.id,{baixarCopia:c.baixar}),{code:'REVISAO_NECESSARIA'});});
  assert.equal(c.chamadas,0);assert.deepEqual(a.ler(B.id),antes);
  // No prazo, sem rede: a cópia é baixada com o item ainda aberto e só então ele é encerrado.
  a.relogio.agora=antes.criadoEm+PRAZO;a.ganchos.semRede=true;
  c=copia(a,B.id);
  await naoChama(a,async()=>{await a.diario.arquivarComCopia(B.id,{baixarCopia:c.baixar});});
  assert.deepEqual([c.chamadas,c.estados],[1,['pendente_local']],'exporta antes de encerrar');
  const depois=a.ler(B.id);
  assert.equal(depois.estado,'dispensado');
  assert.deepEqual(depois.decisao,{tipo:'manter_remoto',em:a.relogio.agora,saida:'arquivar_com_copia',prova:'nunca_enviado',estadoAnterior:'pendente_local',copiaBaixada:true,diasLimite:DIAS_ARQUIVAR_COM_COPIA});
  preservado(depois,antes);
  assert.deepEqual((await a.fila.exportar(CONTA)).intencoes.find(i=>i.id===B.id).original,antes.original);
  // A recusada, já enviada, não foi arquivada junto.
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');
  // Repetir não muda nada nem baixa outra cópia.
  c=copia(a,B.id);
  await assert.rejects(a.diario.arquivarComCopia(B.id,{baixarCopia:c.baixar}),{code:'REVISAO_NECESSARIA'});
  assert.equal(c.chamadas,0);assert.deepEqual(a.ler(B.id),depois);
 }finally{a.diario.fechar();}
});

test('PEND-12 "Arquivar com cópia": pedido já enviado só é arquivado com o null da consulta, e nunca mais é reenviado',async()=>{
 const a=ambiente();
 try{
  // Resposta perdida: resultado desconhecido. Uma semana sem rede depois, continua pendente.
  a.ganchos.enviar=()=>{throw semRede();};
  const A=await a.alterar({status:'novo'});
  await a.diario.executar();
  a.ganchos.enviar=null;
  const antes=a.ler(A.id);
  assert.deepEqual([antes.estado,Number.isFinite(antes.enviadoEm)],['resultado_desconhecido',true]);
  a.relogio.agora=antes.criadoEm+PRAZO;a.chamadas.consultas.length=0;
  const leituras=a.chamadas.leituras,c=copia(a,A.id);
  await a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar});
  const depois=a.ler(A.id);
  assert.deepEqual([c.chamadas,c.estados],[1,['resultado_desconhecido']]);
  assert.deepEqual(a.chamadas.consultas,[A.id],'a consulta do pedido é feita depois da cópia, na hora de encerrar');
  assert.deepEqual(depois.decisao,{tipo:'manter_remoto',em:a.relogio.agora,saida:'arquivar_com_copia',prova:'consulta_pedido_ausente',estadoAnterior:'resultado_desconhecido',copiaBaixada:true,diasLimite:DIAS_ARQUIVAR_COM_COPIA});
  preservado(depois,antes);
  assert.equal(a.chamadas.leituras,leituras);
  // Passagens seguintes não tocam mais no pedido arquivado.
  const envios=[...a.chamadas.envios];
  for(let n=0;n<3;n++){a.relogio.agora+=DIA;await a.diario.executar();}
  assert.deepEqual(a.chamadas.envios,envios);assert.deepEqual(a.ler(A.id),depois);
  assert.equal(a.atual(M).status,'ok');
 }finally{a.diario.fechar();}
});

test('PEND-12 "Arquivar com cópia" negado: recibo no servidor, consulta sem resposta, cópia não baixada, reserva ativa e gravação com recibo',async()=>{
 const a=ambiente();
 try{
  a.ganchos.enviar=()=>{throw semRede();};
  const A=await a.alterar({status:'novo'});
  await a.diario.executar();
  a.ganchos.enviar=null;
  const antes=a.ler(A.id);
  a.relogio.agora=antes.criadoEm+PRAZO;
  // Sem a função de cópia não há arquivamento.
  await assert.rejects(a.diario.arquivarComCopia(A.id),/cópia/);
  await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:true}),/cópia/);
  // Cópia que falha, ou que não confirma o download: nem consulta o servidor.
  for(const resultado of [false,null,'sim',{ok:true},new Error('download bloqueado')]){
   const c=copia(a,A.id,resultado);
   await naoChama(a,async()=>{await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar}));});
   assert.equal(c.chamadas,1);assert.deepEqual(a.ler(A.id),antes);
  }
  // O servidor tinha gravado (resposta perdida): a consulta devolve o recibo e nada é arquivado.
  for(const [resposta,codigo] of [[async()=>({aliases:{}}),'REVISAO_NECESSARIA'],[async()=>undefined,'RECIBO_INCONCLUSIVO'],[async()=>{throw semRede();},'RECIBO_INCONCLUSIVO']]){
   a.ganchos.consultar=resposta;
   const c=copia(a,A.id);
   await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar}),{code:codigo});
   assert.equal(c.chamadas,1,'a cópia foi baixada, mas o item continua na fila');assert.deepEqual(a.ler(A.id),antes);
  }
  // A fila não arquiva sem a cópia confirmada, mesmo com a prova.
  await assert.rejects(a.fila.encerrarSemGravacao(CONTA,A.id,{saida:'arquivar_com_copia',ausencia:null,visto:marcaDoPedido(antes)}),{code:'REVISAO_NECESSARIA'});
  await assert.rejects(a.fila.encerrarSemGravacao(CONTA,A.id,{saida:'arquivar_com_copia',ausencia:null,visto:marcaDoPedido(antes),copiaBaixada:'sim'}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(a.ler(A.id),antes);
  // Outra aba reserva o item enquanto a cópia é baixada: nega no encerramento.
  a.ganchos.consultar=null;
  let c={baixar:async()=>{await reservadoPorOutro(a,A.id);return true;}};
  await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).decisao],['resultado_desconhecido',undefined]);
  // Reserva ativa desde antes: nem baixa a cópia.
  c=copia(a,A.id);
  await naoChama(a,async()=>{await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar}),{code:'REVISAO_NECESSARIA'});});
  assert.equal(c.chamadas,0);
  // Reserva vencida; a fila reenvia sozinha e a leitura diverge: com recibo, não há arquivamento, por mais antigo que seja.
  a.relogio.agora+=61000;a.ganchos.diverge=true;
  await a.diario.executar();
  const gravado=a.ler(A.id);
  assert.deepEqual([gravado.estado,!!gravado.recibo],['confirmado_aguardando_leitura',true]);
  a.relogio.agora+=30*DIA;
  c=copia(a,A.id);
  await naoChama(a,async()=>{await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia:c.baixar}),{code:'REVISAO_NECESSARIA'});});
  assert.equal(c.chamadas,0);assert.deepEqual(a.ler(A.id),gravado);
 }finally{a.diario.fechar();}
});

// Rascunho antigo que não pode ser convertido: ilegível, ou com pendência e sem a base original.
const ILEGIVEL='{"db":{"metas":[{"id":"x"',SEM_BASE=JSON.stringify({pending:true,db:{metas:[{id:M,status:'novo'}]}});
const avisosDe=d=>d.itens().filter(i=>i.estado==='legado_revisao');
const originalGuardado=async(a,texto)=>a.mem.ler(a.nome,CONTA,await checksumIntencao(texto),'originais');

test('PEND-12 saída do rascunho antigo: o aviso é dispensado depois de baixada a cópia e não volta nas aberturas seguintes',async()=>{
 const a=ambiente();
 let outro;
 try{
  await a.diario.migrar(ILEGIVEL);await a.diario.migrar(SEM_BASE);
  // Como era: reabrir recria os avisos (o rascunho antigo continua no armazenamento do aparelho).
  outro=a.abrir(a.fila);await outro.migrar(ILEGIVEL);await outro.migrar(SEM_BASE);
  assert.equal(avisosDe(outro).length,2);outro.fechar();
  const [ilegivel,semBase]=avisosDe(a.diario);
  assert.deepEqual([ilegivel.id,semBase.id],['legado:'+await checksumIntencao(ILEGIVEL),'legado:'+await checksumIntencao(SEM_BASE)]);
  assert.equal((await a.diario.previa(ilegivel.id)).somenteExportar,true);
  const antes=await originalGuardado(a,ILEGIVEL);
  assert.deepEqual([antes.texto,antes.estado,antes.decisao],[ILEGIVEL,'aguardando_classificacao',undefined]);
  let chamadas=0;
  a.relogio.agora+=5000;
  await a.diario.dispensarLegado(ilegivel.id,{baixarCopia:async aviso=>{chamadas++;assert.equal(aviso.id,ilegivel.id);assert.equal(avisosDe(a.diario).length,2,'baixa antes de dispensar');return true;}});
  assert.equal(chamadas,1);
  assert.deepEqual(avisosDe(a.diario).map(i=>i.id),[semBase.id],'só o aviso dispensado saiu da lista');
  // Nada foi apagado: o texto original continua guardado e na cópia exportada, com a decisão registrada.
  const depois=await originalGuardado(a,ILEGIVEL);
  assert.deepEqual(depois,{...antes,decisao:{tipo:'legado_dispensado_apos_copia',em:a.relogio.agora,copiaBaixada:true}});
  const exportado=(await a.diario.exportar()).originais;
  assert.deepEqual(exportado.find(o=>o.checksum===depois.checksum),depois);
  assert.equal(exportado.find(o=>o.texto===SEM_BASE).decisao,undefined);
  // Aberturas seguintes, com o mesmo rascunho ainda no aparelho: o aviso dispensado não volta; o outro, sim.
  for(let n=0;n<2;n++){
   outro=a.abrir(a.fila);await outro.migrar(ILEGIVEL);await outro.migrar(SEM_BASE);
   assert.deepEqual(avisosDe(outro).map(i=>i.id),[semBase.id]);outro.fechar();
  }
  // Um rascunho antigo diferente é outro original: ganha o próprio aviso.
  outro=a.abrir(a.fila);await outro.migrar(ILEGIVEL+' ');
  assert.equal(avisosDe(outro).length,1);outro.fechar();
  // Repetir a dispensa não regrava a decisão.
  assert.deepEqual(await a.fila.dispensarLegado(CONTA,depois.checksum,{copiaBaixada:true}),depois);
  assert.deepEqual(await originalGuardado(a,ILEGIVEL),depois);
 }finally{a.diario.fechar();}
});

test('PEND-12 saída do rascunho antigo negada: sem cópia baixada o aviso fica, e a saída não vale para item da fila',async()=>{
 const a=ambiente();
 try{
  await a.diario.migrar(ILEGIVEL);
  const [aviso]=avisosDe(a.diario),antes=await originalGuardado(a,ILEGIVEL);
  await assert.rejects(a.diario.dispensarLegado(aviso.id),/original preservado/);
  for(const resultado of [async()=>false,async()=>undefined,async()=>({ok:true}),async()=>{throw new Error('download bloqueado');}])
   await assert.rejects(a.diario.dispensarLegado(aviso.id,{baixarCopia:resultado}));
  assert.deepEqual(avisosDe(a.diario).map(i=>i.id),[aviso.id]);
  assert.deepEqual(await originalGuardado(a,ILEGIVEL),antes);
  // A fila também exige a cópia confirmada e um original que exista.
  for(const opcoes of [undefined,{},{copiaBaixada:false},{copiaBaixada:'sim'}])await assert.rejects(a.fila.dispensarLegado(CONTA,antes.checksum,opcoes),{code:'REVISAO_NECESSARIA'});
  await assert.rejects(a.fila.dispensarLegado(CONTA,'0'.repeat(64),{copiaBaixada:true}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(await originalGuardado(a,ILEGIVEL),antes);
  // Um pedido comum da fila não é "aviso de rascunho antigo".
  const A=await a.alterar({status:'novo'});
  await assert.rejects(a.diario.dispensarLegado(A.id,{baixarCopia:async()=>true}),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.ler(A.id).estado,'pendente_local');
 }finally{a.diario.fechar();}
});
