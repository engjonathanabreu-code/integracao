// SYNC-M4: depois de uma recusa de conflito no envio, a fila relê e junta por
// campo; campos diferentes seguem sozinhos, o mesmo campo fica em revisão.
// PEND-11: até LIMITE_CONCILIACOES_AUTOMATICAS tentativas por cadeia de pedidos,
// com espera entre elas, em qualquer módulo (os outros módulos e o teto com
// relógio simulado estão em pend11-juncao-automatica.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {podeConciliarRecusaAutomaticamente,requerRevisaoFila,LIMITE_CONCILIACOES_AUTOMATICAS,ESPERAS_CONCILIACAO_MS,VERSAO_REGRAS_CONFIRMACAO} from '../src/estado-sincronizacao.js';
import {ambienteConciliacao} from './apoio-conciliacao-recusa.js';
import {novaFila,enfileirarMeta,CONTA,uuid} from './apoio-sync-fila.js';

const M=uuid(1),META={id:M,titulo:'Título',observacoes:'Obs'};
const editar=async(a,mudanca)=>{const antes=structuredClone(a.servidor),depois=structuredClone(a.servidor);Object.assign(depois.metas[0],mudanca);return a.diario.adicionar(antes,depois);};
const vivos=xs=>xs.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado));

test('SYNC-M4: duas pessoas em campos diferentes — a recusa é conciliada sozinha e a alteração é confirmada',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:META});
 try{
  const original=await editar(a,{titulo:'Meu título'});
  // Outra pessoa muda outro campo depois da preparação e antes do envio.
  a.ganchos.antesDoEnvio.push(()=>{a.atual(M).observacoes='Obs de outra pessoa';});
  await a.diario.executar();
  let itens=await a.itens();
  const recusado=itens.find(i=>i.id===original.id),novo=itens.find(i=>i.original.substitui===original.id);
  assert.equal(a.chamadas.recusas,1);
  assert.equal(recusado.estado,'substituido');assert.equal(recusado.substituidaPor,novo.id);
  assert.ok(recusado.conciliacaoAutomatica?.em>0,'marcador durável da tentativa');assert.equal(recusado.conciliacaoAutomatica.tentativas,1);
  assert.deepEqual(novo.conciliacaoAutomatica,{em:recusado.conciliacaoAutomatica.em,tentativas:1,de:original.id,regras:VERSAO_REGRAS_CONFIRMACAO},'o pedido novo herda a contagem');
  // O original recusado fica preservado inteiro (payload, erro e intenção).
  assert.equal(recusado.erro.codigo,'PT409');assert.equal(recusado.payload[0].changes.titulo,'Meu título');
  assert.deepEqual(recusado.original.intencao.edicoes[0].depois.valor,{...META,titulo:'Meu título'});
  // Invariante: o pedido recusado foi consultado (null explícito) antes de qualquer novo envio.
  assert.deepEqual(a.chamadas.consultas,[original.pedido]);
  assert.equal(novo.estado,'pendente_local');assert.notEqual(novo.pedido,original.pedido);
  assert.equal(a.chamadas.envios,1,'nenhum reenvio na mesma passagem');
  await a.diario.executar();
  itens=await a.itens();
  assert.equal(itens.find(i=>i.id===novo.id).estado,'confirmado','recibo + releitura do novo pedido');
  assert.deepEqual(a.atual(M),{id:M,titulo:'Meu título',observacoes:'Obs de outra pessoa'},'os dois campos preservados');
  assert.equal(a.chamadas.envios,2);assert.equal(vivos(itens).length,0);
 }finally{a.diario.fechar();}
});

test('SYNC-M4: mesmo campo alterado pelas duas pessoas continua em revisão manual; as tentativas param no teto',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:META});
 try{
  const original=await editar(a,{titulo:'Meu título'});
  a.ganchos.antesDoEnvio.push(()=>{a.atual(M).titulo='Título de outra pessoa';});
  await a.diario.executar();
  for(let n=0;n<3;n++){a.relogio.agora+=10*60*1000;await a.diario.executar();}
  const leituras=a.chamadas.leituras;
  for(let n=0;n<5;n++){a.relogio.agora+=10*60*1000;await a.diario.executar();}
  const itens=await a.itens();
  assert.equal(itens.length,1,'nenhum pedido novo foi criado');
  const item=itens[0];
  assert.equal(item.id,original.id);assert.equal(item.estado,'bloqueado_conflito');assert.ok(requerRevisaoFila(item));
  assert.equal(item.conciliacaoAutomatica.tentativas,LIMITE_CONCILIACOES_AUTOMATICAS);
  assert.equal(podeConciliarRecusaAutomaticamente(item,a.relogio.agora),false);
  assert.equal(a.chamadas.envios,1);assert.equal(a.chamadas.leituras,leituras,'depois do teto, nenhuma releitura');
  assert.deepEqual(a.chamadas.consultas,Array(LIMITE_CONCILIACOES_AUTOMATICAS).fill(original.pedido),'uma consulta do pedido por tentativa, sempre antes de reler');
  assert.equal(a.atual(M).titulo,'Título de outra pessoa','nada foi sobrescrito');
 }finally{a.diario.fechar();}
});

test('SYNC-M4: teto de conciliações automáticas — recusado de novo a cada envio, o último pedido vai para revisão',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:META});
 try{
  const original=await editar(a,{titulo:'Meu título'});
  a.ganchos.antesDoEnvio.push(...[2,3,4,5,6,7].map(n=>()=>{a.atual(M).observacoes='Obs '+n;}));
  for(let n=0;n<12;n++){a.relogio.agora+=10*60*1000;await a.diario.executar();}
  const itens=await a.itens();
  assert.equal(itens.length,1+LIMITE_CONCILIACOES_AUTOMATICAS,'uma substituição por tentativa, e nenhuma além do teto');
  assert.deepEqual(itens.map(i=>i.estado),[...Array(LIMITE_CONCILIACOES_AUTOMATICAS).fill('substituido'),'bloqueado_conflito']);
  const ultimo=itens.find(i=>i.estado==='bloqueado_conflito');
  assert.ok(requerRevisaoFila(ultimo));assert.equal(ultimo.conciliacaoAutomatica.tentativas,LIMITE_CONCILIACOES_AUTOMATICAS);
  assert.equal(podeConciliarRecusaAutomaticamente(ultimo,a.relogio.agora),false);
  assert.equal(a.chamadas.envios,1+LIMITE_CONCILIACOES_AUTOMATICAS,'um envio original + um por conciliação');
  assert.equal(new Set(a.chamadas.consultas).size,LIMITE_CONCILIACOES_AUTOMATICAS,'cada pedido recusado foi consultado antes de ser substituído');
  assert.equal(a.atual(M).titulo,'Título');
 }finally{a.diario.fechar();}
});

test('SYNC-M4: recibo encontrado, consulta inconclusiva ou falha de leitura deixam o item em revisão e consomem a tentativa; a seguinte, depois da espera, junta',async()=>{
 for(const consultar of [async()=>({aliases:{}}),async()=>{throw Object.assign(new TypeError('fetch failed'),{});},async()=>undefined]){
  const a=ambienteConciliacao({colecao:'metas',registro:META});
  try{
   const original=await editar(a,{titulo:'Meu título'});
   a.ganchos.antesDoEnvio.push(()=>{a.atual(M).observacoes='Obs 2';});
   let primeira=true;a.ganchos.consultar=item=>{if(primeira){primeira=false;return consultar(item);}return null;};
   await a.diario.executar();
   // Antes da espera, nenhuma passagem tenta de novo.
   a.relogio.agora+=ESPERAS_CONCILIACAO_MS[1]-1;await a.diario.executar();
   let itens=await a.itens();
   assert.equal(itens.length,1);assert.equal(itens[0].id,original.id);
   assert.equal(itens[0].estado,'bloqueado_conflito');assert.equal(itens[0].conciliacaoAutomatica.tentativas,1);
   assert.equal(a.chamadas.envios,1);assert.equal(a.chamadas.consultas.length,1);
   a.relogio.agora+=1;await a.diario.executar();await a.diario.executar();
   itens=await a.itens();
   assert.deepEqual(itens.map(i=>i.estado),['substituido','confirmado']);
   assert.equal(itens[1].conciliacaoAutomatica.tentativas,2);
   assert.deepEqual(a.atual(M),{id:M,titulo:'Meu título',observacoes:'Obs 2'});assert.equal(a.chamadas.envios,2);
  }finally{a.diario.fechar();}
 }
});

test('SYNC-M4: a regra só vale para recusa comprovada no envio, sem recibo e sem anexos; o marcador conta as tentativas e segura a espera',async()=>{
 const {fila,ler,editar:alterar,relogio}=novaFila();
 const item=await enfileirarMeta(fila);
 const recusa={estado:'bloqueado_conflito',payload:[{table:'metas',key:{id:uuid(1)},changes:{titulo:'Depois'}}],enviadoEm:1,erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}};
 alterar(item.id,i=>Object.assign(i,recusa));
 const base=ler(item.id),t=relogio.agora;
 assert.equal(podeConciliarRecusaAutomaticamente(base,t),true);
 const sem=(mudanca,motivo)=>{const i=structuredClone(base);mudanca(i);assert.equal(podeConciliarRecusaAutomaticamente(i,t),false,motivo);};
 sem(i=>{i.erro.fase='preparacao';},'conflito achado na preparação já é conflito de campo');
 sem(i=>{i.erro.rejeicaoConfirmada=false;},'sem recusa comprovada');
 sem(i=>{i.erro.codigo='P0001';i.erro.categoria='validacao';i.estado='bloqueado_validacao';},'validação');
 sem(i=>{i.estado='resultado_desconhecido';},'resultado desconhecido passa pela consulta de pedido');
 sem(i=>{i.recibo={aliases:{}};},'com recibo');
 sem(i=>{i.leaseAte=t+1000;},'reservado por outra aba');
 sem(i=>{i.conciliacaoAutomatica={em:t,tentativas:1};},'tentada agora: a espera ainda não passou');
 sem(i=>{i.conciliacaoAutomatica={em:1,tentativas:LIMITE_CONCILIACOES_AUTOMATICAS,regras:VERSAO_REGRAS_CONFIRMACAO};},'teto de tentativas');
 sem(i=>{i.original.substitui='outro';},'substituição feita na revisão');
 sem(i=>{i.original.substitui='outro';i.conciliacaoAutomatica={em:1,tentativas:1,de:'mais-um'};},'contagem herdada de outro pedido');
 const com=(mudanca,motivo)=>{const i=structuredClone(base);mudanca(i);assert.equal(podeConciliarRecusaAutomaticamente(i,t),true,motivo);};
 com(i=>{i.conciliacaoAutomatica={em:1};},'marcador antigo, só com a data: uma tentativa gasta, restam as outras');
 com(i=>{i.conciliacaoAutomatica={em:t-ESPERAS_CONCILIACAO_MS[1],tentativas:1};},'a espera da segunda tentativa passou');
 com(i=>{i.original.substitui='outro';i.conciliacaoAutomatica={em:1,tentativas:2,de:'outro'};},'pedido novo criado pela própria junção');
 com(i=>{i.original.intencao.edicoes[0].colecao='eventos';},'PEND-11: qualquer módulo');
 com(i=>{i.original.intencao.edicoes.push({colecao:'nucleos',id:'n',antes:{existe:false},depois:{existe:true,valor:{id:'n'}}});},'PEND-11: gravação de vários módulos');
 com(i=>{i.original.intencao.edicoes.push({colecao:'config',antes:{existe:true,valor:{a:1}},depois:{existe:true,valor:{a:2}}});},'PEND-11: coleção de valor único (sem id)');
 sem(i=>{i.original.intencao.arquivos={x:{version:'1'}};},'com arquivo');
 sem(i=>{i.original.intencao.edicoes[0].depois.valor.arquivos=[{id:'novo'}];},'anexo novo na meta');
 sem(i=>{i.original.intencao.edicoes=[];},'sem edição de dados (só arquivo)');
 sem(i=>{i.preparado={sent:{x:{version:'1'}}};},'arquivo já enviado junto');
 sem(i=>{i.original.intencao.edicoes[0].id=7;},'identificador inválido');
 sem(i=>{i.payload=null;},'sem payload');
 // O marcador é gravado em transação, antes de cada tentativa: conta as tentativas e segura a espera.
 const marcado=await fila.marcarConciliacaoAutomatica(CONTA,item.id);
 assert.deepEqual(marcado.conciliacaoAutomatica,{em:t,tentativas:1,regras:VERSAO_REGRAS_CONFIRMACAO});assert.equal(marcado.estado,'bloqueado_conflito');
 assert.equal(marcado.erro.codigo,'PT409');assert.deepEqual(marcado.payload,recusa.payload);
 assert.equal(await fila.marcarConciliacaoAutomatica(CONTA,item.id),null,'antes da espera');
 for(let n=1;n<LIMITE_CONCILIACOES_AUTOMATICAS;n++){
  relogio.agora+=ESPERAS_CONCILIACAO_MS[n]-1;assert.equal(await fila.marcarConciliacaoAutomatica(CONTA,item.id),null,'um instante antes do fim da espera');
  relogio.agora+=1;assert.deepEqual((await fila.marcarConciliacaoAutomatica(CONTA,item.id)).conciliacaoAutomatica,{em:relogio.agora,tentativas:n+1,regras:VERSAO_REGRAS_CONFIRMACAO});
 }
 relogio.agora+=365*86400000;
 assert.equal(await fila.marcarConciliacaoAutomatica(CONTA,item.id),null,'depois do teto, nunca mais');
 assert.equal(await fila.marcarConciliacaoAutomatica(CONTA,'inexistente'),null);
 await fila.fechar();
});

test('PEND-11: conflito recusado fora de uma passagem completa (envio dirigido, versão anterior) é juntado na passagem seguinte',async()=>{
 const a=ambienteConciliacao({colecao:'metas',registro:META});
 try{
  const original=await editar(a,{titulo:'Minha edição'});
  a.ganchos.antesDoEnvio.push(()=>{a.atual(M).observacoes='Edição concorrente'});
  // O envio dirigido a um item não faz a junção: o item fica em revisão, sem marcador.
  await a.diario.executar({id:original.id});
  let itens=await a.itens();
  assert.equal(itens.length,1);assert.equal(itens[0].estado,'bloqueado_conflito');
  assert.equal(itens[0].conciliacaoAutomatica,undefined);assert.deepEqual(a.chamadas.consultas,[]);
  // Antes (SYNC-M4) ele ficava em revisão para sempre; agora a passagem seguinte o junta.
  await a.diario.executar();await a.diario.executar();
  itens=await a.itens();
  assert.deepEqual(itens.map(i=>i.estado),['substituido','confirmado']);
  assert.deepEqual(a.chamadas.consultas,[original.pedido]);
  assert.deepEqual(a.atual(M),{id:M,titulo:'Minha edição',observacoes:'Edição concorrente'});
  assert.equal(a.chamadas.envios,2);
 }finally{a.diario.fechar();}
});
