// PEND-09 (fila): composição da correção com a gravação recusada.
// A edição mais nova de um registro é composta com as anteriores do mesmo
// registro que o servidor nunca aceitou, num pedido novo (base da primeira,
// resultado da última). Cada caso tem o lado em que a composição acontece e o
// lado em que ela é negada (recibo, resultado desconhecido, reserva, outro
// registro, vários registros, consulta do pedido sem `null`).
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício;
// relógio simulado; somente dados fictícios.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {processarIntencao,checksumIntencao} from '../src/fila-intencoes.js';
import {terminal,motivoEspera} from '../src/estado-sincronizacao.js';
import {registroUnico,provaParaCompor,comporEdicoes,planoComposicao,composicoesPendentes,pedidoDaAuditoria} from '../src/composicao-intencoes.js';
import {marcaDoPedido,provaParaDescartar} from '../src/saidas-pendencias.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';
import {carregarFilaFicticia,CONTAS} from './apoio-fila-ficticia.js';

const M=uuid(1),N=uuid(2),DIA=86400000;
const REGISTROS=[{id:M,status:'ok',nome:'Ana',fone:'1'},{id:N,status:'ok',nome:'Bia',fone:'2'}];
const semRede=()=>new TypeError('Failed to fetch');
const recurso=id=>JSON.stringify(['metas',id]);
const vivos=itens=>itens.filter(i=>!terminal(i));
// Um teste que falha não deixa o canal entre abas aberto segurando o processo.
const diariosAbertos=[];
after(()=>{for(const d of diariosAbertos)d.fechar();});
// Servidor fictício de metas. Recusa o status que começa com "invalido" com a
// regra do banco (23514, HTTP 400), compara o registro inteiro no envio (PT409)
// e guarda o recibo por pedido, como integracao_gravar e integracao_consultar_pedido.
function ambiente({registros=REGISTROS}={}){
 const f=novaFila(),servidor={metas:structuredClone(registros),auditoria:[]},arquivosNoServidor={};
 const chamadas={leituras:0,envios:[],consultas:[],cargas:new Map()};
 const ganchos={semRede:false,enviar:null,consultar:null,recibos:new Map()};
 const atual=id=>servidor.metas.find(r=>r.id===id);
 const gravar=(payload,pedido)=>{
  for(const op of payload){
   if(op.table==='arquivos'){if(op.changes.value===null)delete arquivosNoServidor[op.key.id];else arquivosNoServidor[op.key.id]=op.changes.value;}
   else if(op.table==='auditoria')servidor.auditoria.push(structuredClone(op.changes));
   else if(op.remove)servidor.metas=servidor.metas.filter(r=>r.id!==op.key.id);
   else if(op.insert)servidor.metas.push(structuredClone(op.changes));
   else Object.assign(atual(op.key.id),structuredClone(op.changes));
  }
  const recibo={aliases:{}};ganchos.recibos.set(pedido,recibo);return recibo;
 };
 const abrir=fila=>{const d=criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>{if(ganchos.semRede)throw semRede();chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois,arquivos)=>({sent:structuredClone(arquivos||{}),identicos:{},operacoes:[
   ...(depois.metas||[]).flatMap(r=>{
    const antes=(state.db.metas||[]).find(x=>x.id===r.id);
    return !antes?[{table:'metas',key:{id:r.id},insert:true,changes:r}]:JSON.stringify(antes)!==JSON.stringify(r)?[{table:'metas',key:{id:r.id},expected:antes,changes:r}]:[];
   }),
   ...(state.db.metas||[]).filter(x=>!(depois.metas||[]).some(r=>r.id===x.id)).map(x=>({table:'metas',key:{id:x.id},expected:x,remove:true})),
   ...(depois.auditoria||[]).filter(a=>!(state.db.auditoria||[]).some(x=>x.id===a.id)).map(a=>({table:'auditoria',key:{id:a.id},insert:true,changes:a})),
   ...Object.entries(arquivos||{}).map(([id,a])=>({table:'arquivos',key:{id},changes:{value:a.value}}))]}),
  enviar:async(payload,pedido)=>{
   if(ganchos.semRede)throw semRede();
   chamadas.envios.push(pedido);chamadas.cargas.set(pedido,structuredClone(payload));
   if(ganchos.enviar)return ganchos.enviar(payload,pedido,gravar);
   for(const op of payload.filter(op=>op.table==='metas')){
    if(!op.remove&&String(op.changes.status).startsWith('invalido'))throw erroCom('new row violates check constraint "metas_status_check"',{status:400,code:'23514'});
    if(!op.insert&&JSON.stringify(atual(op.key.id))!==JSON.stringify(op.expected))throw erroCom('Registro alterado por outra pessoa.',{status:409,code:'PT409'});
   }
   return gravar(payload,pedido);
  },
  consultarRecibo:async item=>{
   if(ganchos.semRede)throw semRede();
   chamadas.consultas.push(item.pedido);
   return ganchos.consultar?ganchos.consultar(item):ganchos.recibos.get(item.pedido)??null;
  },
  confirmar:async()=>{}});diariosAbertos.push(d);return d;};
 const diario=abrir(f.fila);
 // Como a tela (mutate): a base da edição é o que está materializado (servidor +
 // pendências), cada gravação leva a sua linha de auditoria e o diário é chamado
 // sem opções. No aplicativo a composição só acontece na passagem, com recusa
 // (comporRecusas). `alterarComCompor` é a API da fila ({compor:true}), que o
 // aplicativo não usa: fica só para os casos marcados como tal.
 let n=0;
 const salvar=async(d,mudar,arquivos={},opcoes)=>{
  await d.atualizar();
  const antes=d.materializar(servidor),depois=structuredClone(antes);
  mudar(depois);
  depois.auditoria=[{id:'aud-'+(++n),acao:'Cadastro alterado'},...depois.auditoria];
  return opcoes?d.adicionar(antes,depois,arquivos,opcoes):d.adicionar(antes,depois,arquivos);
 };
 const alterar=(mudanca,id=M,arquivos={},d=diario)=>salvar(d,db=>Object.assign(db.metas.find(m=>m.id===id),mudanca),arquivos);
 const alterarComCompor=(mudanca,id=M)=>salvar(diario,db=>Object.assign(db.metas.find(m=>m.id===id),mudanca),{},{compor:true});
 const tela=async(d=diario)=>{await d.atualizar();return d.materializar(servidor).metas;};
 const itens=()=>f.fila.listar(CONTA);
 // O pedido novo em que `item` foi composto (ou o próprio, se não foi).
 const composta=async item=>{const todos=await itens();let d=todos.find(i=>i.id===item.id);while(d?.substituidaPor)d=todos.find(i=>i.id===d.substituidaPor);return d;};
 return {...f,abrirFila:f.abrir,diario,abrirDiario:abrir,servidor,arquivosNoServidor,chamadas,ganchos,atual,salvar,alterar,alterarComCompor,tela,itens,composta};
}
const edicao=(id,de,para)=>({colecao:'metas',id,antes:de===undefined?{existe:false}:{existe:true,valor:{id,...de}},depois:para===undefined?{existe:false}:{existe:true,valor:{id,...para}}});
// `de: null` é criação (o registro não existia); sem `para` é remoção.
const pedido=(fila,{id=crypto.randomUUID(),registro=M,de={status:'ok'},para,edicoes=null,compor=false,...resto}={})=>{
 const lista=edicoes||[edicao(registro,de===null?undefined:de,para)],recursos=[...new Set(lista.filter(e=>e.colecao!=='auditoria').map(e=>recurso(e.id)))];
 return fila.enfileirar({conta:CONTA,id,unidade:recursos[0],recursos,modulo:'metas',operacoes:[],preparar:true,base:{},intencao:{edicoes:lista,arquivos:{}},compor,...resto});
};

test('regras puras: quem entra numa composição, e com que prova',()=>{
 const base={id:'x',estado:'pendente_local',tentativas:0,tentativasTotais:0,ordem:1,original:{preparar:true,operacoes:[],unidade:recurso(M),recursos:[recurso(M)],intencao:{edicoes:[edicao(M,{status:'ok'},{status:'novo'}),{colecao:'auditoria',id:'a1',antes:{existe:false},depois:{existe:true,valor:{id:'a1'}}}],arquivos:{}}}};
 const com=(mudanca,original={})=>({...base,...mudanca,original:{...base.original,...original}});
 const recusa={estado:'bloqueado_validacao',payload:[{}],preparado:{},enviadoEm:5,tentativas:1,tentativasTotais:1,erro:{status:400,codigo:'23514',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}};
 assert.equal(registroUnico(base),recurso(M));
 assert.equal(provaParaCompor(base,10),'nunca_enviado');
 // Preparação que falhou por rede nunca saiu do aparelho, qualquer que seja o nome do estado.
 assert.equal(provaParaCompor(com({estado:'resultado_desconhecido',fase:'preparacao',erro:{codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'preparacao'}}),10),'nunca_enviado');
 assert.equal(provaParaCompor(com(recusa),10),'consulta_pedido','recusa comprovada que saiu do aparelho: só com o null da consulta do pedido');
 // Negados: recibo, resultado desconhecido, nova tentativa de envio marcada, recusa não comprovada, reserva, encerrado.
 assert.equal(provaParaCompor(com({...recusa,estado:'confirmado_aguardando_leitura',recibo:{aliases:{}}}),10),null);
 assert.equal(provaParaCompor(com({...recusa,estado:'resultado_desconhecido',erro:{...recusa.erro,rejeicaoConfirmada:false}}),10),null);
 assert.equal(provaParaCompor(com({...recusa,estado:'falha_transitoria',erro:{status:429,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'envio'}}),10),null);
 assert.equal(provaParaCompor(com({...recusa,erro:{...recusa.erro,rejeicaoConfirmada:false}}),10),null);
 assert.equal(provaParaCompor(com({leaseAte:11}),10),null);
 assert.equal(provaParaCompor(com({leaseAte:9}),10),'nunca_enviado','reserva vencida não segura');
 assert.equal(provaParaCompor(com({estado:'dispensado'}),10),null);
 // Ficha em retomada de vínculo (fluxo próprio, com o vínculo conferido no envio): nunca entra.
 const semVinculo={estado:'bloqueado_validacao',fase:'preparacao',erro:{status:422,codigo:'CLIENTE_SEM_VINCULO_CANONICO',categoria:'validacao',rejeicaoConfirmada:true,fase:'preparacao'}};
 assert.equal(provaParaCompor(com(semVinculo),10),null);
 assert.equal(provaParaCompor(com({vinculoCanonicoReavaliado:true}),10),null);
 assert.equal(provaParaCompor(com({...recusa,vinculoFixadoReavaliado:true}),10),null);
 // Negados pela forma: vários registros, rascunho antigo, operações fixas, dependência explícita, `apos`, coleção sem identidade.
 assert.equal(registroUnico(com({},{recursos:[recurso(M),recurso(N)],intencao:{edicoes:[edicao(M,{status:'ok'},{status:'a'}),edicao(N,{status:'ok'},{status:'b'})],arquivos:{}}})),null);
 assert.equal(registroUnico(com({},{recursos:[recurso(M),recurso(N)]})),null,'recurso de outro registro, mesmo sem edição dele');
 assert.equal(registroUnico(com({},{preparar:false})),null);
 assert.equal(registroUnico(com({},{operacoes:[{}]})),null);
 assert.equal(registroUnico(com({},{dependencias:['outro']})),null);
 assert.equal(registroUnico(com({},{apos:[recurso(M)],unidade:'anexo-meta:x',recursos:['anexo-meta:x']})),null);
 assert.equal(registroUnico(com({},{unidade:'["campos","*"]',recursos:['["campos","*"]'],intencao:{edicoes:[{colecao:'campos',antes:{existe:true,valor:1},depois:{existe:true,valor:2}}],arquivos:{}}})),null);
 assert.equal(registroUnico(com({},{intencao:{edicoes:[{colecao:'auditoria',id:'a1',antes:{existe:false},depois:{existe:true,valor:{id:'a1'}}}],arquivos:{}}})),null,'só auditoria não é registro');
 // Arquivo e anexo de meta do próprio registro não fazem dele "vários registros".
 assert.equal(registroUnico(com({},{recursos:[recurso(M),'arquivo:foto-1','anexo-meta:["m","a"]']})),recurso(M));
});

test('regras puras: as edições são aplicadas em ordem, pela junção por campo da preparação',()=>{
 const A=edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'invalido',nome:'Ana',fone:'1'});
 // Feita em cima da anterior: base da primeira, resultado da última.
 const B=edicao(M,{status:'invalido',nome:'Ana',fone:'1'},{status:'novo',nome:'Ana',fone:'1'});
 assert.deepEqual(comporEdicoes([[A],[B]]),[edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'novo',nome:'Ana',fone:'1'})]);
 // Outra aba, que não viu B: mexeu em outro campo. As duas mudanças ficam.
 const outraAba=edicao(M,{status:'invalido',nome:'Ana',fone:'1'},{status:'invalido',nome:'Ana',fone:'9'});
 assert.deepEqual(comporEdicoes([[A],[B],[outraAba]]),[edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'novo',nome:'Ana',fone:'9'})]);
 // Outra aba no MESMO campo, com outro valor: não há composição (seguem em ordem, como antes).
 assert.equal(comporEdicoes([[A],[B],[edicao(M,{status:'invalido',nome:'Ana',fone:'1'},{status:'outro',nome:'Ana',fone:'1'})]]),null);
 // A edição seguinte viu um valor mais novo do servidor num campo que a anterior não mudou: a composta não passa a "mudar"
 // esse campo (base e valor são os da tela mais nova), e continua sendo a mudança de status com a base da primeira.
 const comLeitura=edicao(M,{status:'invalido',nome:'Ana Maria',fone:'1'},{status:'novo',nome:'Ana Maria',fone:'1'});
 assert.deepEqual(comporEdicoes([[A],[comLeitura]]),[edicao(M,{status:'ok',nome:'Ana Maria',fone:'1'},{status:'novo',nome:'Ana Maria',fone:'1'})]);
 // ...e se a seguinte muda justamente esse campo, a mudança dela parte do valor que ela viu.
 assert.deepEqual(comporEdicoes([[A],[edicao(M,{status:'invalido',nome:'Ana Maria',fone:'1'},{status:'novo',nome:'Ana M.',fone:'1'})]]),[edicao(M,{status:'ok',nome:'Ana Maria',fone:'1'},{status:'novo',nome:'Ana M.',fone:'1'})]);
 // Pedido descartado no meio (PEND-12): a anterior ainda carrega, num campo que ela não mudou, o valor descartado; a seguinte já foi
 // feita sobre o valor do servidor. A composta leva a mudança de cada uma, e o valor descartado não entra nem como base.
 const semTocarStatus=edicao(M,{status:'invalido',nome:'Ana',fone:'1'},{status:'invalido',nome:'Ana B',fone:'1'});
 assert.deepEqual(comporEdicoes([[semTocarStatus],[edicao(M,{status:'ok',nome:'Ana B',fone:'1'},{status:'certo',nome:'Ana B',fone:'1'})]]),[edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'certo',nome:'Ana B',fone:'1'})]);
 // A tela da seguinte trazia um terceiro valor num campo que a anterior mudou (o servidor mudou o mesmo campo): se a seguinte não mexe
 // nele, a mudança da anterior fica como estava (e vira conflito na preparação, como viraria sozinha); se mexe, não há composição.
 assert.deepEqual(comporEdicoes([[A],[edicao(M,{status:'do servidor',nome:'Ana',fone:'1'},{status:'do servidor',nome:'Ana',fone:'9'})]]),[edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'invalido',nome:'Ana',fone:'9'})]);
 assert.equal(comporEdicoes([[A],[edicao(M,{status:'do servidor',nome:'Ana',fone:'1'},{status:'meu',nome:'Ana',fone:'1'})]]),null);
 // Voltar à base: a edição some. Criação seguida de edição: uma criação com o valor final. Criação seguida de remoção: nada.
 assert.deepEqual(comporEdicoes([[A],[edicao(M,{status:'invalido',nome:'Ana',fone:'1'},{status:'ok',nome:'Ana',fone:'1'})]]),[]);
 assert.deepEqual(comporEdicoes([[edicao(N,undefined,{status:'invalido'})],[edicao(N,{status:'invalido'},{status:'novo'})]]),[edicao(N,undefined,{status:'novo'})]);
 assert.deepEqual(comporEdicoes([[edicao(N,undefined,{status:'novo'})],[edicao(N,{status:'novo'},undefined)]]),[]);
 // As linhas de auditoria de todas as gravações seguem juntas (a confirmação de cada formulário é por elas).
 const aud=id=>({colecao:'auditoria',id,antes:{existe:false},depois:{existe:true,valor:{id}}});
 assert.deepEqual(comporEdicoes([[A,aud('a1')],[B,aud('a2')]]).map(e=>e.id),[M,'a1','a2']);
 // Por isso a mesma linha fica no pedido arquivado e no pedido novo: quem responde por ela é o que está vivo
 // (a espera do formulário pergunta a ele se a gravação exige revisão); encerrados todos, o mais novo.
 const item=(id,estado,linhas)=>({id,estado,original:{intencao:{edicoes:linhas.map(aud)}}});
 const fila=[item('A','substituido',['a1']),item('B','substituido',['a2']),item('C','bloqueado_validacao',['a1','a2']),item('D','pendente_local',['a3'])];
 assert.deepEqual(['a1','a2','a3','a9'].map(id=>pedidoDaAuditoria(fila,id)?.id??null),['C','C','D',null]);
 assert.equal(pedidoDaAuditoria([fila[0],{...fila[2],estado:'confirmado'}],'a1').id,'C');
});

// API da fila: enfileirar com {compor:true}. O aplicativo não passa essa opção
// (use-dados-compartilhados.js chama o diário sem opções); nele a composição é
// só a da passagem, com recusa no caminho. Os casos pelo caminho do aplicativo
// usam ambiente().alterar.
test('API da fila (enfileirar com compor): a edição seguinte de um registro nunca enviado vira um pedido novo, e as duas ficam arquivadas apontando para ele',async()=>{
 const {fila,ler,relogio}=novaFila();
 const a=await pedido(fila,{para:{status:'rascunho'},compor:true});
 assert.equal(a.estado,'pendente_local','sem anterior não há o que compor');
 relogio.agora+=1000;
 const b=await pedido(fila,{de:{status:'rascunho'},para:{status:'final'},compor:true});
 const itens=await fila.listar(CONTA),nova=itens.find(i=>!terminal(i));
 assert.equal(vivos(itens).length,1);
 assert.deepEqual(nova.original.intencao.edicoes,[edicao(M,{status:'ok'},{status:'final'})],'base da primeira, resultado da última');
 assert.deepEqual([nova.estado,nova.pedido,nova.ordem,nova.dependencias,nova.original.compoe,nova.criadoEm],['pendente_local',nova.id,3,[],[a.id,b.id],relogio.agora]);
 assert.ok(![a.id,b.id].includes(nova.id),'a composta leva um pedido novo');
 assert.equal(await checksumIntencao(nova.original),nova.checksum);
 // O que foi enfileirado continua gravado como foi enfileirado, e o retorno já diz para onde foi.
 for(const [antes,agoraGravado] of [[a,ler(a.id)],[b,ler(b.id)]]){
  assert.deepEqual([agoraGravado.original,agoraGravado.checksum,agoraGravado.pedido,agoraGravado.ordem],[antes.original,antes.checksum,antes.id,antes.ordem]);
  assert.deepEqual([agoraGravado.estado,agoraGravado.substituidaPor,agoraGravado.decisao],['substituido',nova.id,{tipo:'composta_em_pedido_novo',em:relogio.agora,por:nova.id,prova:'nunca_enviado',estadoAnterior:'pendente_local'}]);
 }
 assert.deepEqual([b.estado,b.substituidaPor],['substituido',nova.id]);
 // Enfileirar de novo a mesma identidade continua idempotente, e outro conteúdo com ela continua recusado.
 assert.deepEqual(await pedido(fila,{id:b.id,de:{status:'rascunho'},para:{status:'final'},compor:true}),ler(b.id));
 await assert.rejects(pedido(fila,{id:b.id,de:{status:'rascunho'},para:{status:'outro'},compor:true}),{code:'PEDIDO_DIVERGENTE'});
 assert.equal((await fila.listar(CONTA)).length,3);
 // Só a composta é enviada, uma vez.
 const enviados=[];
 const passar=()=>processarIntencao(fila,{conta:CONTA,dono:'t',sessaoAtual:()=>true,travas:null,preparar:async item=>({operacoes:[{table:'metas',key:{id:M},changes:item.original.intencao.edicoes[0].depois.valor}],antes:{},depois:{}}),
  consultarRecibo:async()=>null,enviar:async item=>{enviados.push(item.pedido);return {aliases:{}};},reler:async()=>{}});
 assert.equal((await passar()).id,nova.id);assert.equal(await passar(),null);
 assert.deepEqual(enviados,[nova.id]);
 await fila.fechar();
});

test('enfileirar: sem pedir composição nada muda, e não se compõe com reserva, outro registro, vários registros, recibo ou resultado desconhecido',async()=>{
 const f=novaFila(),{fila,ler}=f;
 // Padrão da fila (rascunho antigo, substituição da revisão, testes): cada pedido continua sendo um pedido.
 const a=await pedido(fila,{para:{status:'um'}}),b=await pedido(fila,{de:{status:'um'},para:{status:'dois'}});
 assert.deepEqual([ler(a.id).estado,ler(b.id).estado,b.dependencias],['pendente_local','pendente_local',[a.id]]);
 // Em reserva (outra aba pode estar enviando agora).
 const g=novaFila(),r1=await pedido(g.fila,{para:{status:'um'}});
 assert.equal((await g.fila.reservar(CONTA,{dono:'outra-aba'})).id,r1.id);
 const r2=await pedido(g.fila,{de:{status:'um'},para:{status:'dois'},compor:true});
 assert.deepEqual([g.ler(r1.id).estado,r2.estado,vivos(await g.fila.listar(CONTA)).length],['pendente_local','pendente_local',2]);
 // Outro registro.
 const h=novaFila(),o1=await pedido(h.fila,{registro:N,para:{status:'um'},compor:true}),o2=await pedido(h.fila,{para:{status:'dois'},compor:true});
 assert.deepEqual([h.ler(o1.id).estado,o2.estado],['pendente_local','pendente_local']);
 // A anterior é parte de uma gravação de vários registros (a onda 3 ainda não dividiu).
 const v=novaFila(),v1=await pedido(v.fila,{edicoes:[edicao(M,{status:'ok'},{status:'um'}),edicao(N,{status:'ok'},{status:'um'})],compor:true});
 const v2=await pedido(v.fila,{de:{status:'um'},para:{status:'dois'},compor:true});
 assert.deepEqual([v.ler(v1.id).estado,v2.estado,v2.dependencias],['pendente_local','pendente_local',[v1.id]]);
 // A nova é que toca vários registros.
 const w=novaFila(),w1=await pedido(w.fila,{para:{status:'um'},compor:true});
 const w2=await pedido(w.fila,{edicoes:[edicao(M,{status:'um'},{status:'dois'}),edicao(N,{status:'ok'},{status:'dois'})],compor:true});
 assert.deepEqual([w.ler(w1.id).estado,w2.estado],['pendente_local','pendente_local']);
 // Com recibo (gravado, aguardando leitura) e com resultado desconhecido (enviado, sem resposta).
 for(const estado of ['confirmado_aguardando_leitura','resultado_desconhecido']){
  const x=novaFila(),x1=await pedido(x.fila,{para:{status:'um'}});
  x.editar(x1.id,i=>Object.assign(i,{estado,payload:[{table:'metas',key:{id:M},changes:{status:'um'}}],preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,tentativasTotais:1},estado.startsWith('confirmado')?{recibo:{aliases:{}}}:{}));
  const x2=await pedido(x.fila,{de:{status:'um'},para:{status:'dois'},compor:true});
  assert.deepEqual([x.ler(x1.id).estado,x2.estado,vivos(await x.fila.listar(CONTA)).length],[estado,'pendente_local',2],estado);
  // Nem pela composição pedida depois, mesmo com uma "prova" para ele.
  assert.equal(await x.fila.compor(CONTA,x2.id,{ausencias:{[x1.id]:{ausencia:null,visto:marcaDoPedido(x.ler(x1.id))}}}),null,estado);
  await x.fila.fechar();
 }
 // Um pedido vivo do mesmo registro que não entra encerra a cadeia: o que veio antes dele não é composto por cima.
 const y=novaFila(),y1=await pedido(y.fila,{para:{status:'um'}}),y2=await pedido(y.fila,{de:{status:'um'},para:{status:'dois'}});
 y.editar(y2.id,i=>Object.assign(i,{estado:'resultado_desconhecido',payload:[{table:'metas',key:{id:M},changes:{status:'dois'}}],preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,tentativasTotais:1}));
 const y3=await pedido(y.fila,{de:{status:'dois'},para:{status:'tres'},compor:true});
 assert.deepEqual([y.ler(y1.id).estado,y.ler(y2.id).estado,y3.estado],['pendente_local','resultado_desconhecido','pendente_local']);
 for(const x of [f,g,h,v,w,y])await x.fila.fechar();
});

test('diário: a correção feita na tela é composta com a gravação recusada e fecha a pendência sem descartar nada',async()=>{
 const a=ambiente();
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.codigo,a.ler(A.id).erro.rejeicaoConfirmada],['bloqueado_validacao','23514',true]);
 // A tela mostra o valor recusado; o usuário corrige no formulário normal.
 assert.equal((await a.tela()).find(m=>m.id===M).status,'invalido');
 const B=await a.alterar({status:'corrigido',fone:'9'});
 // A recusada já saiu do aparelho: nada é composto sem a consulta do pedido. A correção fica guardada, esperando.
 assert.deepEqual([a.ler(A.id).estado,a.ler(B.id).estado,motivoEspera(a.ler(B.id),await a.itens(),a.relogio.agora)?.itemId],['bloqueado_validacao','pendente_local',A.id]);
 const antes={envios:a.chamadas.envios.length,consultas:a.chamadas.consultas.length};
 await a.diario.executar();
 const nova=await a.composta(B);
 // Uma consulta do pedido recusado (null: nada foi gravado), um envio do pedido novo, e o servidor com a correção.
 assert.deepEqual(a.chamadas.consultas.slice(antes.consultas),[A.id]);
 assert.deepEqual(a.chamadas.envios.slice(antes.envios),[nova.id]);
 assert.deepEqual(a.atual(M),{id:M,status:'corrigido',nome:'Ana',fone:'9'});
 assert.deepEqual([nova.estado,nova.original.compoe,nova.original.intencao.edicoes[0]],['confirmado',[A.id,B.id],edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'corrigido',nome:'Ana',fone:'9'})]);
 // Nada foi descartado: a recusada e a correção ficam arquivadas, com o original e a prova, e continuam exportáveis.
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).substituidaPor,a.ler(A.id).decisao.prova,a.ler(A.id).decisao.estadoAnterior,a.ler(A.id).original,a.ler(A.id).payload],
  ['substituido',nova.id,'consulta_pedido_ausente','bloqueado_validacao',A.original,[{table:'metas',key:{id:M},expected:REGISTROS[0],changes:{...REGISTROS[0],status:'invalido'}},{table:'auditoria',key:{id:'aud-1'},insert:true,changes:{id:'aud-1',acao:'Cadastro alterado'}}]]);
 assert.deepEqual([a.ler(B.id).estado,a.ler(B.id).substituidaPor,a.ler(B.id).decisao.prova,a.ler(B.id).original],['substituido',nova.id,'nunca_enviado',B.original]);
 assert.deepEqual((await a.diario.exportar()).intencoes.map(i=>i.id).sort(),[A.id,B.id,nova.id].sort());
 assert.deepEqual(vivos(await a.itens()),[]);
 // As duas linhas de auditoria chegaram: a confirmação de cada formulário é pela sua.
 assert.deepEqual(a.servidor.auditoria.map(x=>x.id).sort(),['aud-1','aud-2']);
 // O pedido recusado nunca foi reenviado.
 assert.equal(a.chamadas.envios.filter(p=>p===A.id).length,1);
 a.diario.fechar();
});

test('três versões: A recusada, B ainda errada e C certa — cada correção compõe com o que o servidor recusou, e os envios param',async()=>{
 const a=ambiente();
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 const B=await a.alterar({status:'invalido-de-novo',nome:'Ana B'});
 await a.diario.executar();
 const AB=await a.composta(B);
 assert.deepEqual([AB.estado,AB.erro.codigo,AB.original.compoe],['bloqueado_validacao','23514',[A.id,B.id]]);
 assert.deepEqual(a.chamadas.envios,[A.id,AB.id]);
 // Recusada de novo e sem edição mais nova: fica em revisão. Trinta dias de passagens não consultam nem enviam mais nada.
 for(let d=0;d<30;d++){a.relogio.agora+=DIA;await a.diario.executar();}
 assert.deepEqual([a.chamadas.envios,a.chamadas.consultas],[[A.id,AB.id],[A.id]]);
 assert.equal((await a.itens()).length,3);
 // C corrige: compõe com a composta recusada (outra consulta, agora do pedido dela), e fecha.
 const C=await a.alterar({status:'certo'});
 await a.diario.executar();
 const ABC=await a.composta(C);
 assert.deepEqual([ABC.estado,ABC.original.compoe],['confirmado',[AB.id,C.id]]);
 assert.deepEqual(ABC.original.intencao.edicoes[0],edicao(M,{status:'ok',nome:'Ana',fone:'1'},{status:'certo',nome:'Ana B',fone:'1'}),'base de A, resultado de C, com a mudança de B');
 assert.deepEqual([a.chamadas.envios,a.chamadas.consultas],[[A.id,AB.id,ABC.id],[A.id,AB.id]]);
 assert.deepEqual(a.atual(M),{id:M,status:'certo',nome:'Ana B',fone:'1'});
 assert.deepEqual(vivos(await a.itens()),[]);
 for(const i of [A,B,AB,C])assert.equal((await a.composta(i)).id,ABC.id,'toda a cadeia aponta para o pedido que foi gravado');
 a.diario.fechar();
});

test('três versões já na fila do aparelho: A recusada e B esperando atrás dela, gravadas pela versão anterior; C compõe as três',async()=>{
 const a=ambiente();
 // Formato de hoje: os pedidos entram sem composição (como o código publicado grava).
 const A=await pedido(a.fila,{de:REGISTROS[0],para:{...REGISTROS[0],status:'invalido'}});
 await a.diario.executar();
 const B=await pedido(a.fila,{de:{...REGISTROS[0],status:'invalido'},para:{...REGISTROS[0],status:'invalido',nome:'Ana B'}});
 assert.deepEqual([a.ler(A.id).estado,a.ler(B.id).estado,a.ler(B.id).dependencias],['bloqueado_validacao','pendente_local',[A.id]]);
 // O usuário abre o registro e corrige. No enfileiramento nada é arquivado: A saiu do aparelho e ainda não foi consultada.
 const C=await a.alterar({status:'certo'});
 assert.deepEqual([A,B,C].map(i=>a.ler(i.id).estado),['bloqueado_validacao','pendente_local','pendente_local']);
 await a.diario.executar();
 const nova=await a.composta(C);
 assert.deepEqual(nova.original.compoe,[A.id,B.id,C.id]);
 assert.deepEqual(a.chamadas.envios,[A.id,nova.id],'um envio para as três');
 assert.deepEqual(a.chamadas.consultas,[A.id]);
 assert.deepEqual(a.atual(M),{...REGISTROS[0],status:'certo',nome:'Ana B'});
 assert.deepEqual([A,B,C].map(i=>[a.ler(i.id).estado,a.ler(i.id).substituidaPor,a.ler(i.id).decisao.prova]),[['substituido',nova.id,'consulta_pedido_ausente'],['substituido',nova.id,'nunca_enviado'],['substituido',nova.id,'nunca_enviado']]);
 assert.deepEqual(vivos(await a.itens()),[]);
 a.diario.fechar();
});

test('a correção que já esperava atrás da recusa (fila gravada pela versão anterior) é composta na primeira passagem, uma vez, e os envios param',async()=>{
 const a=ambiente();
 const A=await pedido(a.fila,{de:REGISTROS[0],para:{...REGISTROS[0],status:'invalido'}});
 await a.diario.executar();
 const B=await pedido(a.fila,{de:{...REGISTROS[0],status:'invalido'},para:{...REGISTROS[0],status:'invalido-ainda'}});
 await a.diario.executar();
 const nova=await a.composta(B);
 assert.deepEqual([nova.estado,nova.original.compoe,a.chamadas.envios,a.chamadas.consultas],['bloqueado_validacao',[A.id,B.id],[A.id,nova.id],[A.id]]);
 // Teto: a composição arquiva o que compôs. Recusada de novo, a composta fica em revisão e nada mais é tentado sozinho.
 for(let d=0;d<30;d++){a.relogio.agora+=DIA;await a.diario.executar();}
 assert.deepEqual([a.chamadas.envios,a.chamadas.consultas,(await a.itens()).length],[[A.id,nova.id],[A.id],3]);
 assert.deepEqual(composicoesPendentes(await a.itens(),a.relogio.agora),[]);
 // A composta recusada tem as saídas de qualquer recusa (PEND-12): descarte com o null da consulta.
 assert.equal(provaParaDescartar(a.ler(nova.id),a.relogio.agora),'consulta_pedido');
 a.diario.fechar();
});

test('consulta do pedido: sem o null explícito nada é arquivado, nada é composto e nada é enviado',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const a=ambiente();
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 const B=await a.alterar({status:'certo'});
 const intactos=async motivo=>{
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).substituidaPor,a.ler(B.id).estado,(await a.itens()).length,a.chamadas.envios],['bloqueado_validacao',undefined,'pendente_local',2,[A.id]],motivo);
 };
 // Sem rede: a consulta não responde. Volta a perguntar só depois de 1 minuto.
 a.ganchos.semRede=true;
 await a.diario.executar();await a.diario.executar();
 await intactos('sem resposta');
 a.ganchos.semRede=false;
 t.mock.timers.tick(59_000);
 await a.diario.executar();
 assert.deepEqual(a.chamadas.consultas,[],'dentro do minuto não pergunta de novo');
 // Resposta que não é o null explícito (transporte devolveu vazio): não prova nada, e não é perguntada de novo nesta abertura.
 a.ganchos.consultar=()=>undefined;
 t.mock.timers.tick(1_000);
 await a.diario.executar();await a.diario.executar();
 assert.deepEqual(a.chamadas.consultas,[A.id]);
 await intactos('resposta sem valor');
 // Outra abertura do sistema: o servidor diz que o pedido "recusado" foi gravado. Nada é composto por cima dele.
 const outra=a.abrirDiario(a.abrirFila());
 a.ganchos.consultar=()=>({aliases:{}});
 await outra.executar();await outra.executar();
 assert.deepEqual(a.chamadas.consultas,[A.id,A.id]);
 await intactos('recibo encontrado');
 // A fila também recusa por conta própria: prova de outro momento do pedido, resposta que não é null, prova ausente.
 const visto=marcaDoPedido(a.ler(A.id));
 assert.equal(await a.fila.compor(CONTA,B.id),null);
 assert.equal(await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:undefined,visto}}}),null);
 assert.equal(await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:{aliases:{}},visto}}}),null);
 assert.equal(await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:null,visto:'outro'}}}),null);
 // A recusada foi retomada depois da consulta (novo envio registrado): a prova antiga não vale mais.
 a.editar(A.id,i=>{i.tentativas++;i.tentativasTotais++;i.enviadoEm++;});
 assert.equal(await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:null,visto}}}),null);
 await intactos('prova de antes do novo envio');
 // Em reserva por outra aba: nem com a prova certa.
 a.editar(A.id,i=>{i.leaseAte=a.relogio.agora+60000;i.dono='outra-aba';i.reserva='r';});
 assert.equal(await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:null,visto:marcaDoPedido(a.ler(A.id))}}}),null);
 a.editar(A.id,i=>{delete i.leaseAte;delete i.dono;delete i.reserva;});
 // Com o null explícito e a marca atual, compõe.
 const composto=await a.fila.compor(CONTA,B.id,{ausencias:{[A.id]:{ausencia:null,visto:marcaDoPedido(a.ler(A.id))}}});
 assert.deepEqual([composto.id,composto.estado,a.ler(A.id).estado,a.ler(A.id).substituidaPor],[B.id,'substituido','substituido',composto.substituidaPor]);
 a.diario.fechar();outra.fechar();
});

test('com anexo acrescentado: a correção que traz um arquivo novo leva o arquivo no pedido composto',async()=>{
 const F='integracao-foto-v4-ficticia-1',a=ambiente({registros:[{id:M,status:'ok',fotos:[]}]});
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 const B=await a.alterar({status:'certo',fotos:[F]},M,{[F]:{key:F,value:'bytes-da-foto',version:'v1',expected:null}});
 assert.ok(a.ler(B.id).original.recursos.includes('arquivo:'+F));
 await a.diario.executar();
 const nova=await a.composta(B);
 assert.deepEqual([nova.estado,nova.original.compoe,nova.original.recursos,nova.original.intencao.arquivos],
  ['confirmado',[A.id,B.id],[recurso(M),'arquivo:'+F],{[F]:{key:F,value:'bytes-da-foto',version:'v1',expected:null}}]);
 assert.deepEqual([a.atual(M),a.arquivosNoServidor],[{id:M,status:'certo',fotos:[F]},{[F]:'bytes-da-foto'}]);
 assert.deepEqual(a.chamadas.envios,[A.id,nova.id]);
 // A recusada que já levava um anexo: a correção de outro campo continua levando o mesmo arquivo, na mesma versão.
 const b=ambiente({registros:[{id:M,status:'ok',fotos:[]}]}),arquivo={[F]:{key:F,value:'bytes-da-foto',version:'v1',expected:null}};
 const A2=await b.alterar({status:'invalido',fotos:[F]},M,arquivo);
 await b.diario.executar();
 assert.deepEqual([b.ler(A2.id).estado,Object.keys(b.ler(A2.id).preparado.sent),b.arquivosNoServidor],['bloqueado_validacao',[F],{}]);
 const B2=await b.alterar({status:'certo'},M,arquivo);
 await b.diario.executar();
 const nova2=await b.composta(B2);
 assert.deepEqual([nova2.estado,nova2.original.intencao.arquivos,b.atual(M),b.arquivosNoServidor],['confirmado',arquivo,{id:M,status:'certo',fotos:[F]},{[F]:'bytes-da-foto'}]);
 // O original da recusada, com os bytes, continua guardado.
 assert.deepEqual([b.ler(A2.id).estado,b.ler(A2.id).original.intencao.arquivos],['substituido',arquivo]);
});

test('com anexo removido: o arquivo que só a gravação recusada acrescentava não é enviado pelo pedido composto',async()=>{
 const F='integracao-foto-v4-ficticia-2',a=ambiente({registros:[{id:M,status:'ok',fotos:[]}]});
 const A=await a.alterar({status:'invalido',fotos:[F]},M,{[F]:{key:F,value:'bytes-da-foto',version:'v1',expected:null}});
 await a.diario.executar();
 assert.equal(a.ler(A.id).estado,'bloqueado_validacao');
 // A correção tira o anexo: a fila de arquivos do aparelho passa a ter a remoção (valor nulo, versão nova).
 const B=await a.alterar({status:'certo',fotos:[]},M,{[F]:{key:F,value:null,version:'v2',expected:null}});
 await a.diario.executar();
 const nova=await a.composta(B);
 assert.deepEqual([nova.estado,nova.original.compoe],['confirmado',[A.id,B.id]]);
 // Vale a versão mais nova do arquivo (a remoção); como o registro composto não cita mais a chave, nada de arquivo é enviado.
 assert.deepEqual(nova.original.intencao.arquivos,{[F]:{key:F,value:null,version:'v2',expected:null}});
 assert.deepEqual(a.chamadas.cargas.get(nova.id).map(op=>op.table),['metas','auditoria','auditoria']);
 assert.deepEqual([a.atual(M),a.arquivosNoServidor,nova.escopoArquivos.ids],[{id:M,status:'certo',fotos:[]},{},[]]);
 // Os bytes que a recusada tentou gravar continuam no original arquivado.
 assert.equal(a.ler(A.id).original.intencao.arquivos[F].value,'bytes-da-foto');
 // A remoção continua na fila de arquivos do aparelho, e os pedidos arquivados pela composição não respondem mais por ela:
 // na passagem seguinte o diário cria o pedido só-de-arquivo que a encerra (sem isso ela ficaria pendente para sempre).
 const antes=(await a.itens()).length;
 await a.diario.adicionarArquivos(a.servidor,{[F]:{key:F,value:null,version:'v2',expected:null}});
 const itens=await a.itens(),soArquivo=itens.at(-1);
 assert.deepEqual([itens.length,soArquivo.original.unidade,soArquivo.original.intencao.arquivos[F].version,soArquivo.estado,soArquivo.dependencias],[antes+1,'arquivo:'+F,'v2','pendente_local',[]]);
 await a.diario.adicionarArquivos(a.servidor,{[F]:{key:F,value:null,version:'v2',expected:null}});
 assert.equal((await a.itens()).length,antes+1,'uma vez só');
 // Já o arquivo que o pedido composto leva (teste anterior) não ganha pedido próprio.
 const b=ambiente({registros:[{id:M,status:'ok',fotos:[]}]}),v1={[F]:{key:F,value:'bytes',version:'v1',expected:null}};
 await b.alterar({status:'invalido'});await b.diario.executar();
 await b.alterar({status:'certo',fotos:[F]},M,v1);await b.diario.executar();
 const total=(await b.itens()).length;
 await b.diario.adicionarArquivos(b.servidor,v1);
 assert.equal((await b.itens()).length,total);
});

test('sem recusa no caminho, pedido com arquivo não é composto no enfileiramento (os bytes não são guardados mais uma vez)',async()=>{
 const F='integracao-foto-v4-ficticia-3',{fila,ler}=novaFila();
 const arquivos={[F]:{key:F,value:'bytes',version:'v1',expected:null}};
 const p=await pedido(fila,{de:{status:'ok',fotos:[]},para:{status:'um',fotos:[F]},recursos:[recurso(M),'arquivo:'+F],intencao:{edicoes:[edicao(M,{status:'ok',fotos:[]},{status:'um',fotos:[F]})],arquivos},compor:true});
 const n=await pedido(fila,{de:{status:'um',fotos:[F]},para:{status:'dois',fotos:[F]},recursos:[recurso(M),'arquivo:'+F],intencao:{edicoes:[edicao(M,{status:'um',fotos:[F]},{status:'dois',fotos:[F]})],arquivos},compor:true});
 assert.deepEqual([ler(p.id).estado,n.estado,(await fila.listar(CONTA)).length],['pendente_local','pendente_local',2]);
 await fila.fechar();
});

test('criação seguida de edição: o pedido composto cria o registro já com o valor final, e quem citava a identidade criada espera por ele',async()=>{
 const X=uuid(77),a=ambiente();
 // A cria o registro com um valor que o servidor recusa.
 const A=await a.salvar(a.diario,db=>db.metas.push({id:X,status:'invalido',nome:'Nova'}));
 await a.diario.executar();
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).original.criadas.includes(X),a.atual(X)],['bloqueado_validacao',true,undefined]);
 // D, de outro registro, cita o registro que A criaria: espera por A.
 const D=await a.alterar({metaId:X},N);
 assert.deepEqual([a.ler(D.id).dependencias,motivoEspera(a.ler(D.id),await a.itens(),a.relogio.agora)?.itemId],[[A.id],A.id]);
 // B corrige o registro novo.
 const B=await a.alterar({status:'certo'},X);
 await a.diario.executar();
 const nova=await a.composta(B);
 assert.deepEqual(nova.original.intencao.edicoes[0],edicao(X,undefined,{status:'certo',nome:'Nova'}),'uma criação, com o valor final');
 assert.ok(nova.original.criadas.includes(X)&&nova.original.compoe.length===2);
 assert.deepEqual(a.chamadas.cargas.get(nova.id)[0],{table:'metas',key:{id:X},insert:true,changes:{id:X,status:'certo',nome:'Nova'}});
 // O dependente passou a esperar o pedido novo e saiu depois dele, na mesma passagem.
 assert.deepEqual(a.chamadas.envios,[A.id,nova.id,D.id]);
 assert.deepEqual([a.atual(X),a.atual(N).metaId,a.ler(D.id).estado,a.ler(D.id).dependencias],[{id:X,status:'certo',nome:'Nova'},X,'confirmado',[A.id]]);
 assert.deepEqual(vivos(await a.itens()),[]);
 // Criação seguida de remoção (nada a criar), pela API da fila ({compor:true}): sem composição; ficam como
 // estavam, porque outro pedido pode citar o registro.
 const {fila}=novaFila();
 const c=await pedido(fila,{registro:X,de:null,para:{status:'um'},compor:true}),r=await pedido(fila,{registro:X,de:{status:'um'},compor:true});
 assert.deepEqual((await fila.listar(CONTA)).map(i=>i.estado),['pendente_local','pendente_local']);
 assert.deepEqual([c.estado,r.estado],['pendente_local','pendente_local']);
 await fila.fechar();
});

test('duas abas enfileirando ao mesmo tempo: nenhuma edição se perde, qualquer que seja a ordem das transações',async()=>{
 // (1) Com recusa: cada aba corrige um campo, em cima da mesma tela. Um pedido composto leva as duas correções.
 const a=ambiente(),aba2=a.abrirDiario(a.abrirFila());
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 const [B1,B2]=await Promise.all([a.alterar({status:'certo'},M,{},a.diario),a.alterar({fone:'9'},M,{},aba2)]);
 await Promise.all([a.diario.executar(),aba2.executar()]);
 await a.diario.executar();
 const nova=await a.composta(B1);
 assert.equal((await a.composta(B2)).id,nova.id);
 assert.deepEqual([nova.estado,[...nova.original.compoe].sort(),a.atual(M)],['confirmado',[A.id,B1.id,B2.id].sort(),{id:M,status:'certo',nome:'Ana',fone:'9'}]);
 assert.deepEqual(a.chamadas.envios,[A.id,nova.id],'um envio só, de uma aba só');
 assert.deepEqual(vivos(await a.itens()),[]);
 // (2) Caminho do aplicativo (o diário sem compor): sem recusa no caminho nada é composto no enfileiramento;
 // as três gravações saem em ordem, cada uma no seu pedido, e o servidor fica com as duas edições.
 const c=ambiente(),abaC=c.abrirDiario(c.abrirFila());
 const R0=await c.alterar({status:'rascunho'});
 const [R1,R2]=await Promise.all([c.alterar({status:'final'},M,{},c.diario),c.alterar({fone:'9'},M,{},abaC)]);
 assert.equal(vivos(await c.itens()).length,3,'nada é composto no enfileiramento pelo caminho do aplicativo');
 await c.diario.executar();
 assert.deepEqual([R0,R1,R2].map(i=>c.ler(i.id).estado),['confirmado','confirmado','confirmado']);
 assert.deepEqual([c.chamadas.envios,c.atual(M)],[[R0.id,R1.id,R2.id],{id:M,status:'final',nome:'Ana',fone:'9'}]);
 // (2b) API da fila ({compor:true}, que o aplicativo não passa), por duas conexões: as duas edições da mesma
 // tela acabam num pedido vivo só.
 for(let rodada=0;rodada<8;rodada++){
  const f=novaFila(),outra=f.abrir(),base={status:'ok',fone:'1'},visto={status:'rascunho',fone:'1'};
  const p=await pedido(f.fila,{de:base,para:visto,compor:true});
  const ordem=rodada%2?[outra,f.fila]:[f.fila,outra];
  const [n1,n2]=await Promise.all([pedido(ordem[0],{de:visto,para:{status:'final',fone:'1'},compor:true}),pedido(ordem[1],{de:visto,para:{status:'rascunho',fone:'9'},compor:true})]);
  let itens=await f.fila.listar(CONTA);
  // Se as duas gravações se cruzaram antes de qualquer composição, a última a enfileirar compõe tudo;
  // senão a primeira compôs e a segunda compôs em cima. Nos dois casos sobra um pedido vivo, com tudo.
  if(vivos(itens).length>1){await f.fila.compor(CONTA,vivos(itens).at(-1).id);itens=await f.fila.listar(CONTA);}
  assert.equal(vivos(itens).length,1,`rodada ${rodada}`);
  assert.deepEqual(vivos(itens)[0].original.intencao.edicoes,[edicao(M,base,{status:'final',fone:'9'})],`rodada ${rodada}`);
  for(const i of [p,n1,n2])assert.deepEqual([f.ler(i.id).estado,f.ler(i.id).original],['substituido',i.original]);
  await f.fila.fechar();await outra.fechar();
 }
 // (3) API da fila ({compor:true}): as duas abas mudam o MESMO campo para valores diferentes: não há composição
 // da segunda; ela segue atrás, como antes.
 const g=novaFila(),outra=g.abrir(),p=await pedido(g.fila,{para:{status:'rascunho'},compor:true});
 const n1=await pedido(g.fila,{de:{status:'rascunho'},para:{status:'final'},compor:true});
 const n2=await pedido(outra,{de:{status:'rascunho'},para:{status:'outro'},compor:true});
 const itens=await g.fila.listar(CONTA),[primeiro,segundo]=vivos(itens);
 assert.deepEqual([vivos(itens).length,primeiro.original.compoe,segundo.id,n2.estado,motivoEspera(segundo,itens,g.relogio.agora)?.itemId],[2,[p.id,n1.id],n2.id,'pendente_local',primeiro.id]);
 await g.fila.fechar();await outra.fechar();
});

test('sem mudança contra a base: desfazer a gravação encerra tudo sem envio; com a recusada, só depois do null da consulta',async()=>{
 // Nunca enviados, pela API da fila ({compor:true}, que o aplicativo não passa: lá a composição é só na passagem, com recusa).
 const {fila,ler,relogio}=novaFila();
 const p=await pedido(fila,{para:{status:'rascunho'},compor:true}),n=await pedido(fila,{de:{status:'rascunho'},para:{status:'ok'},compor:true});
 assert.deepEqual([n.estado,n.decisao],['dispensado',{tipo:'composicao_sem_mudanca',em:relogio.agora,compoe:[p.id],estadoAnterior:'pendente_local'}]);
 assert.deepEqual([ler(p.id).estado,ler(p.id).substituidaPor,ler(p.id).original,(await fila.listar(CONTA)).length],['substituido',n.id,p.original,2],'nenhum pedido novo é criado');
 assert.equal(await processarIntencao(fila,{conta:CONTA,dono:'t',sessaoAtual:()=>true,travas:null}),null,'nada a enviar');
 await fila.fechar();
 // A recusada já saiu do aparelho: desfazer na tela só a arquiva depois da consulta do pedido.
 const a=ambiente();
 const A=await a.alterar({status:'invalido'});
 await a.diario.executar();
 const B=await a.alterar({status:'ok'});
 assert.deepEqual([a.ler(A.id).estado,a.ler(B.id).estado],['bloqueado_validacao','pendente_local']);
 a.ganchos.semRede=true;await a.diario.executar();a.ganchos.semRede=false;
 assert.deepEqual([a.ler(A.id).estado,a.ler(B.id).estado],['bloqueado_validacao','pendente_local'],'sem resposta da consulta, nada muda');
 const outra=a.abrirDiario(a.abrirFila());
 await outra.executar();
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).substituidaPor,a.ler(A.id).decisao.prova,a.ler(B.id).estado,a.ler(B.id).decisao.tipo],['substituido',B.id,'consulta_pedido_ausente','dispensado','composicao_sem_mudanca']);
 assert.deepEqual([a.chamadas.envios,a.chamadas.consultas,a.atual(M),a.servidor.auditoria],[[A.id],[A.id],REGISTROS[0],[]],'nenhum envio, e o servidor como estava');
 assert.deepEqual([vivos(await a.itens()),(await a.tela()).find(m=>m.id===M)],[[],REGISTROS[0]]);
});

test('dependentes e ordem: quem esperava a recusada passa a esperar o pedido novo; se o pedido novo esperaria por ele, não há composição',async()=>{
 const F='integracao-foto-v4-ficticia-4',f=novaFila(),{fila,ler,editar,relogio}=f;
 const recusar=id=>editar(id,i=>Object.assign(i,{estado:'bloqueado_validacao',fase:'preparacao',proximaTentativa:Number.MAX_SAFE_INTEGER,falhas:1,falhouEm:relogio.agora,erro:{status:422,codigo:'REGRA_LOCAL',categoria:'validacao',rejeicaoConfirmada:true,fase:'preparacao'}}));
 // A (recusada antes de sair) e a correção N levam o arquivo F; entre elas há uma versão só-de-arquivo de F, que espera por A.
 const arquivos={[F]:{key:F,value:'bytes',version:'v1',expected:null}},comArquivo={recursos:[recurso(M),'arquivo:'+F]};
 const A=await pedido(fila,{...comArquivo,intencao:{edicoes:[edicao(M,{status:'ok',fotos:[]},{status:'invalido',fotos:[F]})],arquivos}});
 recusar(A.id);
 const X=await fila.enfileirar({conta:CONTA,id:crypto.randomUUID(),unidade:'arquivo:'+F,recursos:['arquivo:'+F],modulo:'arquivos',operacoes:[],preparar:true,base:{},intencao:{edicoes:[],arquivos:{[F]:{key:F,value:'bytes-2',version:'v2',expected:null}}}});
 assert.deepEqual(ler(X.id).dependencias,[A.id]);
 const Nn=await pedido(fila,{...comArquivo,intencao:{edicoes:[edicao(M,{status:'invalido',fotos:[F]},{status:'certo',fotos:[F]})],arquivos:{[F]:{key:F,value:'bytes-2',version:'v2',expected:null}}}});
 assert.deepEqual(ler(Nn.id).dependencias.sort(),[A.id,X.id].sort());
 // Composto, o pedido novo esperaria X (arquivo em comum) e X esperaria o pedido novo (no lugar de A): ninguém andaria.
 assert.equal(planoComposicao(await fila.listar(CONTA),Nn.id,relogio.agora),null);
 assert.equal(await fila.compor(CONTA,Nn.id),null);
 assert.deepEqual([A,X,Nn].map(i=>ler(i.id).estado),['bloqueado_validacao','pendente_local','pendente_local']);
 await fila.fechar();
 // Sem o arquivo em comum com a correção: o dependente só troca de quem espera, e anda depois do pedido novo.
 const g=novaFila(),G=uuid(88);
 const A2=await pedido(g.fila,{registro:G,de:null,para:{status:'invalido'},criadas:[G]});
 g.editar(A2.id,i=>Object.assign(i,{estado:'bloqueado_validacao',fase:'preparacao',proximaTentativa:Number.MAX_SAFE_INTEGER,erro:{status:422,codigo:'REGRA_LOCAL',categoria:'validacao',rejeicaoConfirmada:true,fase:'preparacao'}}));
 const D=await pedido(g.fila,{registro:N,para:{status:'ok',metaId:G},referencias:[G]});
 const N2=await pedido(g.fila,{registro:G,de:{status:'invalido'},para:{status:'certo'}});
 const alvo=await g.fila.compor(CONTA,N2.id),itens=await g.fila.listar(CONTA),nova=itens.find(i=>i.id===alvo.substituidaPor);
 assert.deepEqual([nova.original.criadas,nova.ordem>g.ler(D.id).ordem,motivoEspera(g.ler(D.id),itens,g.relogio.agora)?.itemId,motivoEspera(nova,itens,g.relogio.agora)],[[G],true,nova.id,null]);
 const ordem=[];
 const passar=()=>processarIntencao(g.fila,{conta:CONTA,dono:'t',sessaoAtual:()=>true,travas:null,preparar:async item=>({operacoes:[{table:'metas',key:{id:item.id},changes:{}}],antes:{},depois:{}}),
  consultarRecibo:async()=>null,enviar:async item=>{ordem.push(item.pedido);return {aliases:{}};},reler:async()=>{}});
 while(await passar());
 assert.deepEqual(ordem,[nova.id,D.id]);
 await g.fila.fechar();
});

test('PEND-10 com PEND-09: quem passou à frente não é composto enquanto o resultado dele é desconhecido; recusado com prova, é composto com a correção, e o ultrapassado não é arquivado',async()=>{
 const f=novaFila(),{fila,ler,relogio}=f,recusar=new Set(),semResposta=new Set(),envios=[];
 const opcoes={conta:CONTA,dono:'t',sessaoAtual:()=>true,travas:null,
  preparar:async item=>({operacoes:[{table:'metas',key:{id:item.id},changes:{}}],antes:{},depois:{}}),consultarRecibo:async()=>null,reler:async()=>{},
  enviar:async item=>{envios.push(item.pedido);if(semResposta.delete(item.id))throw semRede();if(recusar.has(item.id))throw erroCom('new row violates check constraint',{status:400,code:'23514'});return {aliases:{}};}};
 const passar=async()=>{try{return await processarIntencao(fila,opcoes);}catch(e){return e;}};
 // A recusada (registro M) <- B (M e N, na mesma gravação) <- C (só N, outro campo): C passa à frente de B.
 const A=await pedido(fila,{para:{status:'invalido'}});
 const B=await pedido(fila,{edicoes:[edicao(M,{status:'invalido',obs:''},{status:'invalido',obs:'ligar'}),edicao(N,{fone:'1',email:'a'},{fone:'2',email:'a'})]});
 const C=await pedido(fila,{registro:N,de:{fone:'2',email:'a'},para:{fone:'2',email:'invalido'}});
 recusar.add(A.id);recusar.add(C.id);semResposta.add(C.id);
 await passar();await passar();
 assert.deepEqual([ler(A.id).estado,ler(C.id).estado,ler(C.id).ultrapassados,ler(B.id).estado],['bloqueado_validacao','resultado_desconhecido',[B.id],'pendente_local']);
 // Resultado desconhecido: a edição seguinte de N não compõe por cima dele, nem com uma "prova" entregue à fila.
 const D=await pedido(fila,{registro:N,de:{fone:'2',email:'invalido'},para:{fone:'2',email:'b'},compor:true});
 assert.equal(D.estado,'pendente_local');
 assert.equal(await fila.compor(CONTA,D.id,{ausencias:{[C.id]:{ausencia:null,visto:marcaDoPedido(ler(C.id))}}}),null);
 assert.deepEqual([ler(C.id).estado,ler(C.id).substituidaPor],['resultado_desconhecido',undefined]);
 // Quem passou à frente continua andando sozinho: consulta o pedido (null), reenvia o mesmo pedido e é recusado com prova.
 relogio.agora=ler(C.id).proximaTentativa;
 assert.equal((await passar()).code,'23514');
 assert.deepEqual([ler(C.id).estado,ler(C.id).erro.rejeicaoConfirmada,envios],['bloqueado_validacao',true,[A.id,C.id,C.id]]);
 // Agora sim: a correção D é composta com C. B (várias fichas, ultrapassado) não entra e não é arquivado.
 assert.deepEqual(composicoesPendentes(await fila.listar(CONTA),relogio.agora).map(p=>[p.alvo.id,p.membros.map(m=>m.id),p.consultas.map(m=>m.id)]),[[D.id,[C.id],[C.id]]]);
 const alvo=await fila.compor(CONTA,D.id,{ausencias:{[C.id]:{ausencia:null,visto:marcaDoPedido(ler(C.id))}}});
 const itens=await fila.listar(CONTA),nova=itens.find(i=>i.id===alvo.substituidaPor);
 assert.deepEqual([ler(C.id).estado,ler(C.id).substituidaPor,ler(D.id).substituidaPor,ler(B.id).estado,ler(B.id).substituidaPor],['substituido',nova.id,nova.id,'pendente_local',undefined]);
 assert.deepEqual(nova.original.intencao.edicoes,[edicao(N,{fone:'2',email:'a'},{fone:'2',email:'b'})]);
 // Todo arquivado por composição aponta para o pedido novo: nada fica esperando um pedido encerrado sem destino.
 for(const i of itens.filter(i=>i.decisao?.tipo==='composta_em_pedido_novo'))assert.equal(i.substituidaPor,nova.id);
 assert.equal(motivoEspera(ler(B.id),itens,relogio.agora)?.itemId,A.id,'B continua esperando só a recusa do registro que divide com ela');
 // O pedido novo herda a espera por B e, como C, passa à frente dele (as edições não se cruzam em N); sai uma vez e é gravado.
 assert.deepEqual([nova.dependencias,motivoEspera(nova,itens,relogio.agora)],[[B.id],null]);
 assert.equal((await passar()).id,nova.id);
 assert.deepEqual([ler(nova.id).estado,ler(nova.id).ultrapassados,envios,ler(B.id).estado],['confirmado',[B.id],[A.id,C.id,C.id,nova.id],'pendente_local']);
 assert.equal(await passar(),null,'B segue esperando a recusa de A; nada mais anda');
 await fila.fechar();
});

test('PEND-12 com PEND-09: descartada a recusa, a correção composta parte da base do pedido descartado e é preparada uma vez só',async()=>{
 const a=ambiente(),base=REGISTROS[0];
 // Fila como os aparelhos têm hoje: A recusada e B esperando atrás dela.
 const A=await pedido(a.fila,{de:base,para:{...base,status:'invalido'}});
 await a.diario.executar();
 const B=await pedido(a.fila,{de:{...base,status:'invalido'},para:{...base,status:'invalido',nome:'Ana B'}});
 // O usuário descarta a recusa (consulta do pedido: null). Nenhuma passagem roda entre o descarte e a edição seguinte.
 await a.diario.descartar(A.id);
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).decisao.tipo,a.ler(B.id).estado],['dispensado','manter_remoto','pendente_local']);
 assert.deepEqual((await a.tela()).find(m=>m.id===M),{...base,nome:'Ana B'},'a tela não mostra mais o valor descartado');
 // Nova edição do mesmo registro, mexendo no campo que a recusa tinha mudado. API da fila ({compor:true}, que o
 // aplicativo não passa): compõe com B, que nunca saiu do aparelho. O caminho do aplicativo está no fim do teste.
 const C=await a.alterarComCompor({status:'certo'});
 const nova=await a.composta(C);
 assert.deepEqual([nova.original.compoe,nova.dependencias,nova.baseDescartadaReavaliada],[[B.id,C.id],[A.id],undefined],'o pedido novo continua ligado ao pedido descartado');
 const antes={leituras:a.chamadas.leituras,envios:a.chamadas.envios.length};
 await a.diario.executar();
 // Sem a ligação, a base "invalido" (que nunca existiu no servidor) faria da correção um conflito.
 assert.deepEqual([a.ler(nova.id).estado,a.atual(M),a.chamadas.envios.slice(antes.envios)],['confirmado',{...base,status:'certo',nome:'Ana B'},[nova.id]]);
 assert.equal(a.chamadas.leituras-antes.leituras,2,'uma leitura para preparar e uma para conferir: nenhuma preparação repetida');
 for(let d=0;d<10;d++){a.relogio.agora+=DIA;await a.fila.fechar();await a.diario.executar();}
 assert.equal(a.chamadas.envios.length,antes.envios+1);
 // A nova preparação sobre a base descartada que um dos compostos já gastou não é dada de novo ao pedido novo.
 const g=novaFila(),p=await pedido(g.fila,{para:{status:'um'}});
 g.editar(p.id,i=>{i.baseDescartadaReavaliada=true;});
 const n=await pedido(g.fila,{de:{status:'um'},para:{status:'dois'},compor:true});
 assert.equal(g.ler(n.substituidaPor).baseDescartadaReavaliada,true);
 await g.fila.fechar();
 // Caminho do aplicativo (sem compor no enfileiramento): B e C saem cada um no seu pedido, em ordem, sem conflito.
 const b=ambiente();
 const A2=await pedido(b.fila,{de:base,para:{...base,status:'invalido'}});
 await b.diario.executar();
 const B2=await pedido(b.fila,{de:{...base,status:'invalido'},para:{...base,status:'invalido',nome:'Ana B'}});
 await b.diario.descartar(A2.id);
 const C2=await b.alterar({status:'certo'});
 assert.deepEqual([b.ler(B2.id).estado,C2.estado,C2.original.compoe],['pendente_local','pendente_local',undefined]);
 await b.diario.executar();
 assert.deepEqual([b.ler(B2.id).estado,b.ler(C2.id).estado,b.chamadas.envios.slice(1),b.atual(M)],['confirmado','confirmado',[B2.id,C2.id],{...base,status:'certo',nome:'Ana B'}]);
 b.diario.fechar();
});

test('fila fictícia (formato do commit f0ef086): abrir não compõe nada; com o null da consulta, só as correções que esperavam atrás de uma recusa do mesmo registro são compostas',async()=>{
 const f=await carregarFilaFicticia(),{fila,relogio}=f,R=i=>f.rotuloDe(i.id,i.conta);
 const porConta={};for(const conta of CONTAS)porConta[conta]=await fila.listar(conta);
 const aberta=f.fotografia();
 // Só leitura: o plano não grava nada, em nenhuma conta.
 const planos=Object.fromEntries(CONTAS.map(conta=>[conta,composicoesPendentes(porConta[conta],relogio.agora)]));
 assert.deepEqual(f.fotografia(),aberta);
 assert.deepEqual(Object.fromEntries(Object.entries(planos).map(([conta,ps])=>[conta,ps.map(p=>[R(p.alvo),p.membros.map(R),p.consultas.map(R)])])),{
  // recusa-crm não entra: a abertura a rearmou (PEND-01) e o resultado dela é desconhecido até a consulta do pedido.
  // recusa-vinculo é da retomada de vínculo; recusa-varios é gravação de duas fichas; legado-tentativa-recusada é rascunho antigo.
  'conta-fixture':[['corr-anexo',['recusa-anexo'],['recusa-anexo']],['dep-evento',['recusa-evento'],['recusa-evento']]],
  'conta-fixture-b':[],'conta-fixture-c':[],'conta-fixture-campo':[]});
 const conta=CONTAS[0],[anexo,evento]=planos[conta];
 // Sem a consulta, a fila não mexe em nada.
 for(const p of [anexo,evento])assert.equal(await fila.compor(conta,p.alvo.id),null);
 assert.deepEqual(f.fotografia(),aberta);
 // Com o null do servidor fictício (nada foi gravado sob esses pedidos), compõe.
 const novos={};
 for(const p of [anexo,evento]){
  const [recusa]=p.consultas,ausencia=await f.consultarRecibo(recusa);
  assert.equal(ausencia,null,R(recusa));
  const alvo=await fila.compor(conta,p.alvo.id,{ausencias:{[recusa.id]:{ausencia,visto:marcaDoPedido(recusa)}}});
  novos[R(p.alvo)]=f.ler(alvo.substituidaPor);
 }
 // Com anexo: o pedido novo leva o arquivo (mesma versão) e o recurso dele; base da recusada, resultado da correção.
 const ra=f.ler('recusa-anexo'),ca=f.ler('corr-anexo'),na=novos['corr-anexo'];
 assert.deepEqual([na.original.intencao.arquivos,na.original.recursos,na.original.compoe,na.dependencias],[ca.original.intencao.arquivos,ca.original.recursos,[ra.id,ca.id],[]]);
 const ficha=e=>e.find(x=>x.colecao==='processos');
 assert.deepEqual([ficha(na.original.intencao.edicoes).antes,ficha(na.original.intencao.edicoes).depois],[ficha(ra.original.intencao.edicoes).antes,ficha(ca.original.intencao.edicoes).depois]);
 assert.deepEqual(na.original.intencao.edicoes.filter(e=>e.colecao==='auditoria').map(e=>e.id),[...ra.original.intencao.edicoes,...ca.original.intencao.edicoes].filter(e=>e.colecao==='auditoria').map(e=>e.id));
 // Criação seguida de edição: o pedido novo cria o evento com o título corrigido e continua dono da identidade criada.
 const re=f.ler('recusa-evento'),de=f.ler('dep-evento'),ne=novos['dep-evento'];
 assert.deepEqual([ne.original.intencao.edicoes,ne.original.criadas,ne.original.compoe],[[{...re.original.intencao.edicoes[0],depois:de.original.intencao.edicoes[0].depois}],re.original.criadas,[re.id,de.id]]);
 // Nada some e nada mais muda: os quatro compostos ficam arquivados com o original, e o resto da fila está como abriu.
 const depois=f.fotografia(),mudou=new Set([ra,ca,re,de].map(i=>i.id));
 assert.deepEqual(depois.intencoes.filter(i=>![na.id,ne.id].includes(i.id)).map(i=>mudou.has(i.id)?{...i,estado:null,substituidaPor:null,decisao:null,atualizadoEm:null}:i),
  aberta.intencoes.map(i=>mudou.has(i.id)?{...i,estado:null,substituidaPor:null,decisao:null,atualizadoEm:null}:i));
 assert.deepEqual([ra,ca,re,de].map(i=>[i.estado,i.decisao.tipo,i.decisao.prova,i.decisao.estadoAnterior]),[
  ['substituido','composta_em_pedido_novo','consulta_pedido_ausente','bloqueado_validacao'],['substituido','composta_em_pedido_novo','nunca_enviado','pendente_local'],
  ['substituido','composta_em_pedido_novo','consulta_pedido_ausente','bloqueado_validacao'],['substituido','composta_em_pedido_novo','nunca_enviado','pendente_local']]);
 assert.deepEqual([ra.substituidaPor,ca.substituidaPor,re.substituidaPor,de.substituidaPor],[na.id,na.id,ne.id,ne.id]);
 assert.deepEqual(depois.sequencias.find(x=>x.conta===conta).valor,aberta.sequencias.find(x=>x.conta===conta).valor+2);
 // Compor de novo não faz nada, e abrir de novo também não.
 assert.deepEqual(composicoesPendentes(await fila.listar(conta),relogio.agora),[]);
 await fila.fechar();
 const outra=f.abrir();for(const c of CONTAS)await outra.listar(c);
 assert.deepEqual(f.fotografia(),depois);
 await outra.fechar();
});
