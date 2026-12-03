// PEND-11 (parte grande): junção automática por campo depois de um conflito
// (PT409) em todos os módulos.
//  1. Recusa comprovada no envio: a fila consulta o pedido recusado (só o null
//     explícito prossegue), relê e junta por campo, até
//     LIMITE_CONCILIACOES_AUTOMATICAS vezes por cadeia de pedidos, com espera
//     entre as tentativas. Só o conflito no mesmo campo fica em revisão.
//  2. Conflito achado na preparação, antes de qualquer envio: nova preparação
//     quando o servidor pode ter mudado o registro (aviso do tempo real do grupo,
//     foco, reconexão), com piso de tempo e teto.
// Fila real (IndexedDB em memória), diário real e relógio simulado; somente
// dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {VERSAO_REGRAS_CONFIRMACAO} from '../src/estado-sincronizacao.js';
import {podeConciliarRecusaAutomaticamente,conciliacaoAutomaticaPendente,proximaConciliacao,conciliacoesFeitas,requerRevisaoFila,orientacaoPendencia,
 LIMITE_CONCILIACOES_AUTOMATICAS,ESPERAS_CONCILIACAO_MS,podeReavaliarConflito,gruposDaIntencao,conflitoPreEnvio,
 LIMITE_REAVALIACOES_CONFLITO,PISO_REAVALIACAO_CONFLITO_MS} from '../src/estado-sincronizacao.js';
import {atrasoProximaPassagem,PISO_PASSAGEM_MS} from '../src/agenda-passagem.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {tabelasModulos} from '../src/persistencia-modulos.js';
import {ambienteConciliacao} from './apoio-conciliacao-recusa.js';
import {carregarFilaFicticia,CONTA as CONTA_FICTICIA} from './apoio-fila-ficticia.js';
import {CONTA,uuid} from './apoio-sync-fila.js';

const R=uuid(7);
const vivos=xs=>xs.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado));
const estados=async a=>(await a.itens()).map(i=>i.estado);
// Edição feita sobre o que o servidor mostra agora (ou sobre `visto`, uma leitura antiga).
const editar=(a,colecao,mudanca,visto=a.servidor)=>{
 const antes=structuredClone(visto),depois=structuredClone(visto);
 mudanca(Array.isArray(depois[colecao])?depois[colecao][0]:depois[colecao]);
 return a.diario.adicionar(antes,depois);
};
const passar=async(a,ms=0)=>{a.relogio.agora+=ms;await a.diario.executar();};

// Coleções de primeiro nível com tabela própria (as demais de tabelasModulos são
// listas de dentro de um registro) e uma que fica nos complementos. A auditoria
// acompanha as gravações e não é editada sozinha.
const DENTRO_DE_REGISTRO=['checklist','arquivos','etapas','entregaveis','mensagens','auditoria'];
const MODULOS=[...Object.keys(tabelasModulos).filter(c=>!DENTRO_DE_REGISTRO.includes(c)&&!['config','regrasIA','tiposDocumento','advogados','camposComercial'].includes(c)),'setoresMeta','advogados','tiposDocumento'];

test('PEND-11: a lista de módulos do teste cobre o que antes ficava fora da junção',()=>{
 for(const c of ['metas','processos','nucleos','municipios','remessas','planos','ordensServico','eventos','agendas','usuarios','conversas','notificacoes','setoresMeta'])assert.ok(MODULOS.includes(c),c);
});

for(const colecao of MODULOS){
 const REGISTRO={id:R,titulo:'Título',observacoes:'Obs'};
 test(`PEND-11 [${colecao}]: campos diferentes — a recusa no envio é juntada sozinha e a alteração fecha`,async()=>{
  const a=ambienteConciliacao({colecao,registro:REGISTRO});
  try{
   const original=await editar(a,colecao,r=>{r.titulo='Meu título';});
   a.ganchos.antesDoEnvio.push(()=>{a.atual(R).observacoes='Obs de outra pessoa';});
   await passar(a);
   let itens=await a.itens();
   const recusado=itens.find(i=>i.id===original.id),novo=itens.find(i=>i.original.substitui===original.id);
   assert.equal(recusado.estado,'substituido');assert.equal(recusado.erro.codigo,'PT409');
   assert.deepEqual(recusado.conciliacaoAutomatica,{em:a.relogio.agora,tentativas:1,regras:VERSAO_REGRAS_CONFIRMACAO});
   assert.deepEqual(a.chamadas.consultas,[original.pedido],'o pedido recusado foi consultado (null explícito) antes da substituição');
   assert.equal(a.chamadas.envios,1,'nada é reenviado na mesma passagem');
   assert.notEqual(novo.pedido,original.pedido);
   await passar(a);
   itens=await a.itens();
   assert.equal(itens.find(i=>i.id===novo.id).estado,'confirmado');
   assert.deepEqual(a.atual(R),{id:R,titulo:'Meu título',observacoes:'Obs de outra pessoa'},'os dois campos preservados');
   assert.equal(a.chamadas.envios,2);assert.equal(vivos(itens).length,0);
  }finally{a.diario.fechar();}
 });
 test(`PEND-11 [${colecao}]: mesmo campo — vai para revisão, nada é sobrescrito e as tentativas param no teto`,async()=>{
  const a=ambienteConciliacao({colecao,registro:REGISTRO});
  try{
   const original=await editar(a,colecao,r=>{r.titulo='Meu título';});
   a.ganchos.antesDoEnvio.push(()=>{a.atual(R).titulo='Título de outra pessoa';});
   for(let n=0;n<8;n++)await passar(a,n?10*60*1000:0);
   const itens=await a.itens();
   assert.equal(itens.length,1,'nenhum pedido novo');
   const [item]=itens;
   assert.equal(item.id,original.id);assert.equal(item.estado,'bloqueado_conflito');assert.ok(requerRevisaoFila(item));
   assert.equal(item.conciliacaoAutomatica.tentativas,LIMITE_CONCILIACOES_AUTOMATICAS);
   assert.equal(conciliacaoAutomaticaPendente(item,a.relogio.agora),false);
   assert.equal(a.chamadas.consultas.length,LIMITE_CONCILIACOES_AUTOMATICAS);
   assert.equal(a.chamadas.envios,1);assert.equal(a.atual(R).titulo,'Título de outra pessoa');
  }finally{a.diario.fechar();}
 });
}

test('PEND-11: coleção de valor único (sem id) — campos diferentes fecham sozinhos, mesmo campo vai para revisão',async()=>{
 for(const mesmoCampo of [false,true]){
  const a=ambienteConciliacao({colecao:'config',registro:{prazo:10,texto:'a'}});
  try{
   await editar(a,'config',c=>{c.prazo=20;});
   a.ganchos.antesDoEnvio.push(()=>{if(mesmoCampo)a.servidor.config.prazo=30;else a.servidor.config.texto='b';});
   for(let n=0;n<5;n++)await passar(a,n?10*60*1000:0);
   if(mesmoCampo){
    assert.deepEqual(await estados(a),['bloqueado_conflito']);assert.deepEqual(a.servidor.config,{prazo:30,texto:'a'});assert.equal(a.chamadas.envios,1);
   }else{
    assert.deepEqual(await estados(a),['substituido','confirmado']);assert.deepEqual(a.servidor.config,{prazo:20,texto:'b'});assert.equal(a.chamadas.envios,2);
   }
  }finally{a.diario.fechar();}
 }
});

test('PEND-11: teto de tentativas com relógio simulado — três junções, cada uma só depois da espera, e nenhuma além do teto',async()=>{
 const a=ambienteConciliacao({colecao:'nucleos',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 try{
  const original=await editar(a,'nucleos',r=>{r.titulo='Meu título';});
  // Outra pessoa muda outro campo antes de cada envio: o registro nunca fica parado.
  let n=0;a.ganchos.antesDoEnvio.push(...Array.from({length:20},()=>()=>{a.atual(R).observacoes='Obs '+(++n);}));
  const t0=a.relogio.agora;
  await passar(a);
  assert.deepEqual(await estados(a),['substituido','pendente_local'],'1ª junção na própria passagem da recusa');
  await passar(a);
  assert.deepEqual(await estados(a),['substituido','bloqueado_conflito'],'recusado de novo: a 2ª junção espera');
  let itens=await a.itens(),parado=itens.at(-1);
  assert.deepEqual(parado.conciliacaoAutomatica,{em:t0,tentativas:1,de:original.id,regras:VERSAO_REGRAS_CONFIRMACAO});
  assert.equal(proximaConciliacao(parado),t0+ESPERAS_CONCILIACAO_MS[1]);
  // A fila agenda a passagem para o fim da espera, e não passa antes à toa.
  assert.equal(atrasoProximaPassagem(itens,a.relogio.agora),ESPERAS_CONCILIACAO_MS[1]);
  await passar(a,ESPERAS_CONCILIACAO_MS[1]-1);
  assert.deepEqual(await estados(a),['substituido','bloqueado_conflito'],'um instante antes: nada');
  assert.equal(a.chamadas.consultas.length,1);
  await passar(a,1);
  assert.deepEqual(await estados(a),['substituido','substituido','pendente_local'],'2ª junção no fim da espera');
  const t1=a.relogio.agora;
  await passar(a);
  itens=await a.itens();parado=itens.at(-1);
  assert.equal(parado.estado,'bloqueado_conflito');assert.deepEqual(parado.conciliacaoAutomatica,{em:t1,tentativas:2,de:itens.at(-2).id,regras:VERSAO_REGRAS_CONFIRMACAO});
  assert.equal(atrasoProximaPassagem(itens,a.relogio.agora),ESPERAS_CONCILIACAO_MS[2]);
  await passar(a,ESPERAS_CONCILIACAO_MS[2]-1);
  assert.equal((await a.itens()).length,3,'a 3ª espera é maior que a 2ª');
  assert.ok(ESPERAS_CONCILIACAO_MS[2]>ESPERAS_CONCILIACAO_MS[1]);
  await passar(a,1);
  assert.deepEqual(await estados(a),['substituido','substituido','substituido','pendente_local'],'3ª junção');
  await passar(a);
  itens=await a.itens();parado=itens.at(-1);
  assert.equal(parado.estado,'bloqueado_conflito');assert.equal(conciliacoesFeitas(parado),LIMITE_CONCILIACOES_AUTOMATICAS);
  // Teto: não há mais tentativa, a fila não agenda passagem e o item fica em revisão.
  assert.equal(conciliacaoAutomaticaPendente(parado,a.relogio.agora),false);
  assert.equal(atrasoProximaPassagem(itens,a.relogio.agora),null);
  const antes={envios:a.chamadas.envios,consultas:a.chamadas.consultas.length,leituras:a.chamadas.leituras};
  for(const ms of [1000,60000,3600000,86400000,30*86400000,365*86400000])await passar(a,ms);
  itens=await a.itens();
  assert.equal(itens.length,1+LIMITE_CONCILIACOES_AUTOMATICAS);assert.ok(requerRevisaoFila(itens.at(-1)));
  assert.deepEqual({envios:a.chamadas.envios,consultas:a.chamadas.consultas.length,leituras:a.chamadas.leituras},antes,'um ano de passagens sem envio, consulta nem leitura');
  assert.equal(antes.envios,1+LIMITE_CONCILIACOES_AUTOMATICAS);assert.equal(antes.consultas,LIMITE_CONCILIACOES_AUTOMATICAS);
  assert.equal(a.atual(R).titulo,'Título','o valor recusado nunca foi gravado por cima');
  // Todo original continua guardado e exportável.
  assert.equal((await a.diario.exportar()).intencoes.length,1+LIMITE_CONCILIACOES_AUTOMATICAS);
  // A revisão manual continua disponível, e o pedido que ela cria não é juntado sozinho.
  const previa=await a.diario.previa(itens.at(-1).id);assert.deepEqual(previa.conflitos,[]);
  await a.diario.resolver(itens.at(-1).id,{});
  const manual=(await a.itens()).at(-1);
  assert.equal(manual.original.substitui,itens.at(-1).id);assert.equal(manual.conciliacaoAutomatica,undefined);
  await passar(a);
  assert.equal((await a.itens()).at(-1).estado,'bloqueado_conflito');
  assert.equal(podeConciliarRecusaAutomaticamente((await a.itens()).at(-1),a.relogio.agora+86400000),false,'substituição da revisão não entra na junção automática');
 }finally{a.diario.fechar();}
});

test('PEND-11: a junção que não deixa nada a gravar encerra o pedido como já presente no servidor, sem envio',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 try{
  const original=await editar(a,'metas',r=>{r.titulo='Meu título';});
  // Outra pessoa gravou o mesmo valor (e mexeu em outro campo) antes do envio.
  a.ganchos.antesDoEnvio.push(()=>{Object.assign(a.atual(R),{titulo:'Meu título',observacoes:'Obs de outra pessoa'});});
  await passar(a);
  const [item]=await a.itens();
  assert.equal(item.estado,'dispensado');
  assert.deepEqual(item.decisao,{tipo:'ja_presente_no_servidor',em:a.relogio.agora,origem:'conciliacao_automatica',estadoAnterior:'bloqueado_conflito'});
  assert.equal(item.recibo,undefined,'sem recibo: nunca é marcado como confirmado');
  assert.equal(item.payload[0].changes.titulo,'Meu título','o original recusado continua guardado');
  assert.deepEqual(a.chamadas.consultas,[original.pedido]);assert.equal(a.chamadas.envios,1);
  for(const ms of [60000,3600000])await passar(a,ms);
  assert.equal(a.chamadas.envios,1);assert.equal((await a.itens()).length,1);
 }finally{a.diario.fechar();}
});

test('PEND-11: o encerramento "já presente" exige o null da consulta, a tentativa em curso e o item ainda recusado',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 try{
  const original=await editar(a,'metas',r=>{r.titulo='Meu título';});
  a.ganchos.antesDoEnvio.push(()=>{a.atual(R).titulo='Título de outra pessoa';});
  await passar(a);
  const em=a.ler(original.id).conciliacaoAutomatica.em,fechar=opcoes=>a.fila.encerrarConciliadaJaPresente(CONTA,original.id,opcoes);
  assert.equal(await fechar({ausencia:undefined,em}),null,'consulta sem resposta');
  assert.equal(await fechar({ausencia:{aliases:{}},em}),null,'o servidor tem recibo');
  assert.equal(await fechar({ausencia:null,em:em-1}),null,'outra tentativa');
  assert.equal(await fechar({ausencia:null}),null,'sem a marca da tentativa');
  a.editar(original.id,i=>{i.leaseAte=a.relogio.agora+1000;});
  assert.equal(await fechar({ausencia:null,em}),null,'reservado por outra aba');
  a.editar(original.id,i=>{delete i.leaseAte;i.recibo={aliases:{}};});
  assert.equal(await fechar({ausencia:null,em}),null,'com recibo');
  a.editar(original.id,i=>{delete i.recibo;i.erro.rejeicaoConfirmada=false;});
  assert.equal(await fechar({ausencia:null,em}),null,'recusa não comprovada');
  assert.equal(a.ler(original.id).estado,'bloqueado_conflito');assert.equal(a.ler(original.id).decisao,undefined);
  a.editar(original.id,i=>{i.erro.rejeicaoConfirmada=true;});
  assert.equal((await fechar({ausencia:null,em})).estado,'dispensado');
 }finally{a.diario.fechar();}
});

test('PEND-11 [usuarios]: preferência de notificação alterada em dois aparelhos da mesma conta fecha sozinha depois da recusa no envio',async()=>{
 const T1='2026-11-30T12:00:00.000Z',T2='2026-11-30T12:05:00.000Z',N='notificacao-1',U='erp_'+uuid(1);
 // (a) a mesma ação nos dois aparelhos: nada a gravar; (b) ler aqui e arquivar lá: as duas valem.
 for(const [outro,esperado,finais] of [
  [{lida:true,alteradaEm:T1,versao:'a'},{lida:true,alteradaEm:T1,versao:'a'},['dispensado']],
  [{arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'a'},{arquivada:true,arquivadaEm:T1,lida:true,alteradaEm:T2,versao:'b'},['substituido','confirmado']]]){
  const a=ambienteConciliacao({colecao:'usuarios',registro:{id:U,nome:'Pessoa Fictícia',notificacoesPreferencias:{}}});
  try{
   await editar(a,'usuarios',u=>{u.notificacoesPreferencias={[N]:{lida:true,alteradaEm:T2,versao:'b'}};});
   a.ganchos.antesDoEnvio.push(()=>{a.atual(U).notificacoesPreferencias={[N]:outro};});
   await passar(a);await passar(a);
   assert.deepEqual(await estados(a),finais);
   assert.deepEqual(a.atual(U).notificacoesPreferencias[N],esperado);
   assert.equal(vivos(await a.itens()).length,0,'nenhuma revisão');
  }finally{a.diario.fechar();}
 }
});

test('PEND-11 com PEND-12: a junção depois da recusa lê a edição sobre a base do pedido descartado, como a preparação leu',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 try{
  // A edição 1 nunca saiu do aparelho; a edição 2 foi feita por cima do valor dela.
  const primeira=await editar(a,'metas',r=>{r.titulo='Título 1';});
  const visto=structuredClone(a.servidor);visto.metas[0].titulo='Título 1';
  const segunda=await editar(a,'metas',r=>{r.titulo='Título 2';},visto);
  await a.diario.descartar(primeira.id);
  assert.equal(a.ler(primeira.id).estado,'dispensado');
  // A preparação da 2 já usa a base da descartada; outra pessoa muda outro campo antes do envio.
  a.ganchos.antesDoEnvio.push(()=>{a.atual(R).observacoes='Obs de outra pessoa';});
  await passar(a);
  const recusado=a.ler(segunda.id);
  assert.equal(recusado.erro.codigo,'PT409');assert.equal(recusado.payload[0].expected.titulo,'Título');
  assert.equal(recusado.estado,'substituido','sem a base da descartada, a junção veria conflito no título (Título 1 × Título) e deixaria em revisão');
  await passar(a);
  assert.deepEqual(await estados(a),['dispensado','substituido','confirmado']);
  assert.deepEqual(a.atual(R),{id:R,titulo:'Título 2',observacoes:'Obs de outra pessoa'});
 }finally{a.diario.fechar();}
});

test('PEND-11: pedido que leva arquivo ou muda a lista de anexos continua fora da junção automática (revisão)',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:{id:R,titulo:'Título',observacoes:'Obs',arquivos:[]}});
 try{
  const original=await editar(a,'metas',r=>{r.titulo='Meu título';r.arquivos=[{id:'anexo-1',nome:'a.pdf',chave:'local-1'}];});
  a.ganchos.antesDoEnvio.push(()=>{a.atual(R).observacoes='Obs de outra pessoa';});
  for(let n=0;n<4;n++)await passar(a,n?10*60*1000:0);
  const [item]=await a.itens();
  assert.equal(item.id,original.id);assert.equal(item.estado,'bloqueado_conflito');assert.equal(item.conciliacaoAutomatica,undefined);
  assert.deepEqual(a.chamadas.consultas,[]);assert.equal(a.chamadas.envios,1);
  assert.equal(atrasoProximaPassagem([item],a.relogio.agora),null);
  assert.doesNotMatch(orientacaoPendencia(item),/juntar as duas alterações sozinho/);
 }finally{a.diario.fechar();}
});

test('PEND-11: a orientação da pendência diz que a junção ainda será tentada, e deixa de dizer no teto',async()=>{
 const a=ambienteConciliacao({colecao:'eventos',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 try{
  await editar(a,'eventos',r=>{r.titulo='Meu título';});
  a.ganchos.antesDoEnvio.push(()=>{a.atual(R).titulo='Título de outra pessoa';});
  await passar(a);
  assert.match(orientacaoPendencia((await a.itens())[0]),/juntar as duas alterações sozinho/);
  for(let n=0;n<3;n++)await passar(a,10*60*1000);
  assert.match(orientacaoPendencia((await a.itens())[0]),/^Compare a base original/);
 }finally{a.diario.fechar();}
});

// ---------------------------------------------------------------------------
// Fila fictícia de referência (formato do commit f0ef086).
const terceiro=(antes,depois)=>{
 // Cópia de `antes` com o primeiro campo que a edição mudou levado a um terceiro valor.
 const saida=structuredClone(antes);
 for(const k of Object.keys(depois)){
  if(JSON.stringify(antes[k])===JSON.stringify(depois[k]))continue;
  const objeto=x=>x&&typeof x==='object'&&!Array.isArray(x);
  saida[k]=objeto(antes[k])&&objeto(depois[k])?terceiro(antes[k],depois[k]):'valor de outra pessoa';
  return saida;
 }
 throw new Error('A edição não muda nada.');
};
test('PEND-11: fila fictícia — o conflito de núcleo (antes fora da junção) fecha sozinho; ficha e meta com a junção antiga já gasta ganham as tentativas restantes e ficam em revisão; arquivo não é tocado',async()=>{
 const f=await carregarFilaFicticia();
 await f.fila.listar(CONTA_FICTICIA);
 const alvo=n=>f.ler(n),edicaoDe=n=>alvo(n).original.intencao.edicoes[0];
 for(const n of ['conflito-envio-nucleo','conflito-envio-ficha','conflito-envio-meta'])assert.equal(podeConciliarRecusaAutomaticamente(alvo(n),f.relogio.agora),true,n);
 for(const n of ['campo-v3','recusa-anexo','conflito-preparacao-meta','conflito-conciliado','conflito-conciliado-novo','recusa-varios','resposta-perdida'])assert.equal(conciliacaoAutomaticaPendente(alvo(n),f.relogio.agora),false,n);
 assert.equal(conciliacoesFeitas(alvo('conflito-envio-ficha')),1,'marcador antigo {em}: uma tentativa gasta');
 // Servidor fictício só para os três registros em conflito; todo o resto fica sem rede.
 const nucleo=edicaoDe('conflito-envio-nucleo'),ficha=edicaoDe('conflito-envio-ficha'),meta=edicaoDe('conflito-envio-meta');
 const servidor={nucleos:[{...structuredClone(nucleo.antes.valor),observacaoInterna:'Anotação de outra pessoa'}],
  processos:[terceiro(ficha.antes.valor,ficha.depois.valor)],metas:[terceiro(meta.antes.valor,meta.depois.valor)],auditoria:[]};
 assert.equal(JSON.stringify(nucleo.antes.valor.observacaoInterna),JSON.stringify(nucleo.depois.valor.observacaoInterna),'a edição do núcleo não mexe no campo que a outra pessoa mudou');
 const conhecidos=new Set([nucleo,ficha,meta].map(e=>e.colecao+'|'+e.id));
 const semRede=()=>{throw new TypeError('fetch failed');};
 const consultas=[],envios=[];
 const diario=criarDiarioCompartilhado({conta:CONTA_FICTICIA,fila:f.fila,ativo:()=>true,atualizou(){},
  carregar:async edicoes=>{if(!edicoes.length||!edicoes.filter(e=>e.colecao!=='auditoria').every(e=>conhecidos.has(e.colecao+'|'+e.id)))semRede();return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:depois.nucleos.filter(n=>JSON.stringify(n)!==JSON.stringify(state.db.nucleos.find(x=>x.id===n.id))).map(n=>({table:'nucleos',key:{id:n.id},expected:state.db.nucleos.find(x=>x.id===n.id),changes:n}))}),
  enviar:async(payload,pedido)=>{if(payload.some(op=>op.table!=='nucleos'||!op.key?.id))semRede();envios.push(pedido);for(const op of payload)Object.assign(servidor.nucleos.find(n=>n.id===op.key.id),op.changes);return {aliases:{}};},
  consultarRecibo:async item=>{consultas.push(f.rotuloDe(item.id)||item.id);return f.consultarRecibo(item);},confirmar:async()=>{}});
 try{
  await diario.executar();
  const t1=f.relogio.agora;
  // Núcleo: substituído por um pedido novo, que herda a contagem.
  const recusado=alvo('conflito-envio-nucleo'),novo=(await f.fila.listar(CONTA_FICTICIA)).find(i=>i.original.substitui===recusado.id);
  assert.equal(recusado.estado,'substituido');assert.deepEqual(recusado.conciliacaoAutomatica,{em:t1,tentativas:1,regras:VERSAO_REGRAS_CONFIRMACAO});
  assert.deepEqual(novo.conciliacaoAutomatica,{em:t1,tentativas:1,de:recusado.id,regras:VERSAO_REGRAS_CONFIRMACAO});assert.equal(novo.estado,'pendente_local');
  // Ficha e meta: mesmo campo. Continuam em revisão, com a segunda tentativa contada.
  for(const n of ['conflito-envio-ficha','conflito-envio-meta']){
   assert.equal(alvo(n).estado,'bloqueado_conflito',n);assert.equal(alvo(n).conciliacaoAutomatica.tentativas,2,n);
  }
  // Cada pedido recusado foi consultado antes de qualquer leitura para a junção; nenhum deles foi reenviado.
  for(const n of ['conflito-envio-nucleo','conflito-envio-ficha','conflito-envio-meta'])assert.equal(consultas.filter(c=>c===n).length,1,n);
  assert.deepEqual(envios,[]);
  // O pacote de Campo em conflito (arquivo) e o pedido com anexo não entram.
  for(const n of ['campo-v3','recusa-anexo'])assert.equal(alvo(n).conciliacaoAutomatica,undefined,n);
  assert.equal(alvo('campo-v3').estado,'bloqueado_conflito');
  // O pedido novo do núcleo é enviado e conferido; o valor da outra pessoa fica.
  await diario.executar({id:novo.id});
  assert.equal(f.ler(novo.id).estado,'confirmado');assert.deepEqual(envios,[novo.pedido]);
  assert.equal(servidor.nucleos[0].observacaoInterna,'Anotação de outra pessoa');
  assert.equal(JSON.stringify({...servidor.nucleos[0],observacaoInterna:nucleo.depois.valor.observacaoInterna}),JSON.stringify(nucleo.depois.valor),'a edição do aparelho foi gravada');
  // Terceira e última tentativa de ficha e meta, depois da espera; daí em diante, nada.
  f.relogio.agora+=ESPERAS_CONCILIACAO_MS[2];await diario.executar();
  for(const n of ['conflito-envio-ficha','conflito-envio-meta']){
   assert.equal(alvo(n).estado,'bloqueado_conflito',n);assert.equal(alvo(n).conciliacaoAutomatica.tentativas,LIMITE_CONCILIACOES_AUTOMATICAS,n);
   assert.equal(consultas.filter(c=>c===n).length,2,n);
  }
  f.relogio.agora+=30*86400000;await diario.executar();
  for(const n of ['conflito-envio-ficha','conflito-envio-meta'])assert.equal(consultas.filter(c=>c===n).length,2,n+': depois do teto, nenhuma consulta');
  assert.deepEqual(envios,[novo.pedido],'nenhum pedido recusado foi reenviado');
  assert.deepEqual([servidor.processos[0],servidor.metas[0]],[terceiro(ficha.antes.valor,ficha.depois.valor),terceiro(meta.antes.valor,meta.depois.valor)],'nada foi sobrescrito');
 }finally{diario.fechar();}
});

// ---------------------------------------------------------------------------
// Conflito achado na preparação, antes de qualquer envio.
const conflitoNaPreparacao=async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:{id:R,titulo:'Título',observacoes:'Obs'}});
 // A edição foi feita sobre uma leitura antiga: o servidor já tem outro título.
 const visto=structuredClone(a.servidor);a.atual(R).titulo='Título de outra pessoa';
 const item=await editar(a,'metas',r=>{r.titulo='Meu título';},visto);
 await passar(a);
 return {a,item};
};

test('PEND-11: conflito achado na preparação é preparado de novo quando o servidor muda o registro — aviso do grupo, com piso de tempo',async()=>{
 const {a,item}=await conflitoNaPreparacao();
 try{
  let atual=a.ler(item.id);const t0=a.relogio.agora;
  assert.equal(conflitoPreEnvio(atual),true);assert.equal(atual.falhouEm,t0);assert.equal(a.chamadas.envios,0);
  assert.deepEqual(gruposDaIntencao(atual.original.intencao.edicoes),['metas']);
  // Antes do piso, nenhum sinal adianta nada.
  a.relogio.agora+=PISO_REAVALIACAO_CONFLITO_MS-1;
  assert.equal(await a.diario.anteciparReleituras('metas'),0);
  assert.deepEqual(await a.diario.retomarTransitorias('foco'),{motivo:'foco',total:0,leituras:0});
  a.relogio.agora+=1;
  // Aviso de outro grupo não é sobre este registro; o relógio periódico não é sinal de mudança.
  assert.equal(await a.diario.anteciparReleituras('clientes'),0);
  assert.deepEqual(await a.diario.retomarTransitorias('tick'),{motivo:'tick',total:0,leituras:0});
  assert.equal(a.ler(item.id).estado,'bloqueado_conflito');
  // Aviso do grupo do registro: nova preparação. O conflito persiste e volta à revisão, com a contagem.
  assert.equal(await a.diario.anteciparReleituras('metas'),1);
  atual=a.ler(item.id);
  assert.deepEqual([atual.estado,atual.fase,atual.conflitoReavaliacoes,atual.proximaTentativa],['pendente_local','preparacao',1,a.relogio.agora]);
  assert.equal(atual.pedido,item.pedido);assert.equal(atual.payload,undefined);
  await passar(a);
  atual=a.ler(item.id);
  assert.equal(conflitoPreEnvio(atual),true);assert.equal(atual.conflitoReavaliacoes,1);assert.equal(a.chamadas.envios,0);
  // O piso dobra a cada nova preparação, contado de quando o conflito foi achado de novo.
  a.relogio.agora+=2*PISO_REAVALIACAO_CONFLITO_MS-1;
  assert.equal(await a.diario.anteciparReleituras('metas'),0);
  // A outra pessoa desfaz a mudança; o aviso chega depois do piso: a alteração é enviada e fecha.
  a.atual(R).titulo='Título';a.relogio.agora+=1;
  assert.equal(await a.diario.anteciparReleituras('metas'),1);
  await passar(a);
  assert.deepEqual(await estados(a),['confirmado']);assert.equal(a.atual(R).titulo,'Meu título');
  assert.equal(a.ler(item.id).pedido,item.pedido,'o mesmo pedido, que nunca tinha saído do aparelho');
  assert.equal(a.chamadas.envios,1);assert.deepEqual(a.chamadas.consultas,[]);
 }finally{a.diario.fechar();}
});

test('PEND-11: foco e reconexão também reavaliam o conflito da preparação; o teto de reavaliações para tudo',async()=>{
 const {a,item}=await conflitoNaPreparacao();
 try{
  const leiturasIniciais=a.chamadas.leituras;
  const sinais=[()=>a.diario.retomarTransitorias('foco'),()=>a.diario.retomarTransitorias('online'),()=>a.diario.anteciparReleituras(null),()=>a.diario.anteciparReleituras('metas')];
  for(let n=0;n<LIMITE_REAVALIACOES_CONFLITO;n++){
   a.relogio.agora+=PISO_REAVALIACAO_CONFLITO_MS*2**n;
   const r=await sinais[n%sinais.length]();
   assert.equal(typeof r==='number'?r:r.conflitos,1,'reavaliação '+(n+1));
   // O mesmo sinal repetido logo em seguida não prepara duas vezes.
   await passar(a);
   const atual=a.ler(item.id);
   assert.equal(conflitoPreEnvio(atual),true);assert.equal(atual.conflitoReavaliacoes,n+1);
  }
  assert.equal(a.chamadas.leituras,leiturasIniciais+LIMITE_REAVALIACOES_CONFLITO,'uma leitura por reavaliação');
  // Teto: daqui em diante nenhum sinal prepara de novo, por mais que o tempo passe.
  for(const ms of [3600000,86400000,365*86400000]){
   a.relogio.agora+=ms;
   for(const sinal of sinais){const r=await sinal();assert.equal(typeof r==='number'?r:(r.conflitos||0),0);}
   await passar(a);
  }
  const final=a.ler(item.id);
  assert.equal(final.estado,'bloqueado_conflito');assert.ok(requerRevisaoFila(final));assert.equal(final.conflitoReavaliacoes,LIMITE_REAVALIACOES_CONFLITO);
  assert.equal(podeReavaliarConflito(final,a.relogio.agora),false);
  assert.equal(a.chamadas.leituras,leiturasIniciais+LIMITE_REAVALIACOES_CONFLITO);assert.equal(a.chamadas.envios,0);
  assert.equal(a.atual(R).titulo,'Título de outra pessoa');
 }finally{a.diario.fechar();}
});

test('PEND-11: regra da reavaliação do conflito da preparação — só antes de qualquer envio, fora de reserva, com piso, teto e grupo',()=>{
 const edicoes=[{colecao:'metas',id:R,antes:{existe:true,valor:{id:R}},depois:{existe:true,valor:{id:R,titulo:'x'}}},{colecao:'auditoria',id:'a',antes:{existe:false},depois:{existe:true,valor:{id:'a'}}}];
 const base=()=>({estado:'bloqueado_conflito',original:{preparar:true,intencao:{edicoes:structuredClone(edicoes)}},erro:{codigo:'PT409',fase:'preparacao',categoria:'conflito',rejeicaoConfirmada:true},falhouEm:1000});
 const T=1000+PISO_REAVALIACAO_CONFLITO_MS;
 assert.equal(podeReavaliarConflito(base(),T),true);assert.equal(podeReavaliarConflito(base(),T,'metas'),true);
 assert.equal(podeReavaliarConflito(base(),T-1),false,'piso');
 assert.equal(podeReavaliarConflito(base(),T,'clientes'),false,'aviso de outro grupo');
 assert.equal(podeReavaliarConflito({...base(),falhouEm:undefined},1),false,'item antigo sem a data da falha: o piso conta do zero do relógio');
 assert.equal(podeReavaliarConflito({...base(),falhouEm:undefined},PISO_REAVALIACAO_CONFLITO_MS),true);
 for(const [mudanca,motivo] of [[i=>{i.leaseAte=T+1;},'reservado'],[i=>{i.payload=[{}];},'carga fixada'],[i=>{i.enviadoEm=1;},'já saiu do aparelho'],[i=>{i.recibo={};},'recibo'],
  [i=>{i.erro.fase='envio';},'recusa no envio é da junção, não daqui'],[i=>{i.estado='bloqueado_validacao';},'validação'],[i=>{i.original.preparar=false;},'rascunho antigo'],
  [i=>{i.conflitoReavaliacoes=LIMITE_REAVALIACOES_CONFLITO;},'teto'],[i=>{i.conflitoReavaliacoes=1;},'piso dobrado']]){
  const i=base();mudanca(i);assert.equal(podeReavaliarConflito(i,T),false,motivo);
 }
 assert.equal(podeReavaliarConflito({...base(),conflitoReavaliacoes:1},1000+2*PISO_REAVALIACAO_CONFLITO_MS),true);
 // Grupos: pela tabela própria de cada coleção; coleção sem tabela própria aceita qualquer aviso.
 assert.deepEqual(gruposDaIntencao([{colecao:'processos'},{colecao:'auditoria'}]),['clientes']);
 assert.deepEqual(gruposDaIntencao([{colecao:'nucleos'},{colecao:'eventos'}]),['processos','calendario']);
 assert.deepEqual(gruposDaIntencao([{colecao:'usuarios'}]),['usuarios']);
 assert.equal(gruposDaIntencao([{colecao:'setoresMeta'}]),null);assert.equal(gruposDaIntencao([{colecao:'auditoria'}]),null);assert.equal(gruposDaIntencao([]),null);
 const semTabela=base();semTabela.original.intencao.edicoes[0].colecao='setoresMeta';
 assert.equal(podeReavaliarConflito(semTabela,T,'clientes'),true);
});

test('PEND-11: fila fictícia — o conflito da preparação aceita a reavaliação por sinal; ao abrir, só a regra da versão mexe nele',async()=>{
 const f=await carregarFilaFicticia();
 const gravado=f.ler('conflito-preparacao-meta');
 assert.equal(podeReavaliarConflito(gravado,f.relogio.agora,'metas'),true,'parado há dias: o piso já passou');
 assert.equal(podeReavaliarConflito(gravado,f.relogio.agora,'clientes'),false);
 assert.equal(await f.fila.reavaliarConflitos(CONTA_FICTICIA,{grupo:'clientes'}),0);
 assert.deepEqual(f.ler('conflito-preparacao-meta'),gravado);
 assert.equal(await f.fila.reavaliarConflitos(CONTA_FICTICIA,{grupo:'metas'}),1);
 const depois=f.ler('conflito-preparacao-meta');
 assert.deepEqual([depois.estado,depois.fase,depois.conflitoReavaliacoes,depois.proximaTentativa],['pendente_local','preparacao',1,f.relogio.agora]);
 assert.deepEqual([depois.pedido,depois.checksum,depois.original,depois.ordem],[gravado.pedido,gravado.checksum,gravado.original,gravado.ordem]);
 assert.equal(await f.fila.reavaliarConflitos(CONTA_FICTICIA),0,'já em nova preparação');
 await f.fila.fechar();
});

test('PEND-11: a agenda marca uma passagem para o fim da espera da próxima junção, e nunca "agora" (sem laço de 3 s)',()=>{
 const agora=10_000_000;
 const item=extra=>({id:'x',ordem:1,estado:'bloqueado_conflito',payload:[{table:'metas'}],enviadoEm:1,original:{preparar:true,unidade:'u',intencao:{edicoes:[{colecao:'metas',id:R,antes:{existe:true,valor:{id:R}},depois:{existe:true,valor:{id:R,titulo:'x'}}}],arquivos:{}}},
  erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'},proximaTentativa:agora-1,...extra});
 // Espera vencida (ou nenhuma tentativa ainda): quem faz a junção é a primeira passagem que houver.
 // A agenda não chama passagem para "agora": uma passagem que não fizesse a junção se repetiria a cada 3 s.
 assert.equal(atrasoProximaPassagem([item()],agora),null,'sem tentativa ainda');
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora-ESPERAS_CONCILIACAO_MS[1],tentativas:1}})],agora),null,'espera vencida neste instante');
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:1}})],agora),null,'marcador antigo, vencido há muito');
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora,tentativas:1},leaseAte:agora+5000})],agora),null,'em reserva');
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora-ESPERAS_CONCILIACAO_MS[1]+1,tentativas:1}})],agora),PISO_PASSAGEM_MS,'nunca abaixo do piso entre passagens');
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora,tentativas:1}})],agora),ESPERAS_CONCILIACAO_MS[1]);
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora-1000,tentativas:2}})],agora),ESPERAS_CONCILIACAO_MS[2]-1000);
 assert.equal(atrasoProximaPassagem([item({conciliacaoAutomatica:{em:agora,tentativas:LIMITE_CONCILIACOES_AUTOMATICAS,regras:VERSAO_REGRAS_CONFIRMACAO}})],agora),null,'teto');
 assert.equal(atrasoProximaPassagem([item({erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'preparacao'}})],agora),null,'conflito da preparação espera sinal, não relógio');
 assert.equal(atrasoProximaPassagem([item({original:{...item().original,substitui:'outro'}})],agora),null,'substituição da revisão');
 assert.equal(atrasoProximaPassagem([item({recibo:{aliases:{}}})],agora),null);
});
