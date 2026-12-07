// Relato de 07/12/2026 (arquivo do aparelho): um "Documento rejeitado" recusado
// por conflito numa ficha segurava os "Cadastro alterado" de OUTRAS fichas.
// Cada gravação cria uma linha de histórico; com a lista local no teto, a
// gravação seguinte apara a linha da anterior ainda não enviada, e a fila lia
// isso como "cita um registro criado pela anterior".
// Fila real com IndexedDB em memória; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {referenciasIdentidades} from '../src/aliases-tipados.js';
import {remocaoRetencaoLocal,referenciasDaIntencao,dependenciaSoPorRetencao,dependenciasSemRetencao} from '../src/retencao-historico.js';
import {motivoEspera} from '../src/estado-sincronizacao.js';
import {CONTA,uuid,novaFila} from './apoio-sync-fila.js';

const recurso=(colecao,id)=>JSON.stringify([colecao,id]);
const ed=(id,antes,depois,colecao='processos')=>({colecao,id,antes:{existe:true,valor:{id,...antes}},depois:{existe:true,valor:{id,...depois}}});
const linha=(id,acao)=>({colecao:'auditoria',id,antes:{existe:false},depois:{existe:true,valor:{id,acao,usuario:'Pessoa Teste'}}});
const aparada=(id,acao)=>({colecao:'auditoria',id,antes:{existe:true,valor:{id,acao,usuario:'Pessoa Teste'}},depois:{existe:false}});
// Como o diário monta o pedido (payloadDe); `referencias` é o que mudou.
const pedido=(edicoes,referencias,extra={})=>{
 const dados=edicoes.filter(e=>e.colecao!=='auditoria'),recursos=dados.map(e=>recurso(e.colecao,e.id));
 return {conta:CONTA,unidade:recursos[0]||'auditoria:'+edicoes[0].id,recursos,modulo:dados[0]?.colecao||'arquivos',operacoes:[],preparar:true,base:{},
  intencao:{edicoes,arquivos:{}},referencias:referencias(edicoes),criadas:edicoes.filter(e=>e.id&&!e.antes.existe).map(e=>e.id),...extra};
};
const F1=uuid(1),F2=uuid(2),F3=uuid(3),A1=uuid(11),A2=uuid(12),A3=uuid(13);
const recusar=(t,id)=>t.editar(id,i=>{i.estado='bloqueado_conflito';i.fase='preparacao';i.erro={codigo:'PT409',categoria:'conflito',fase:'preparacao',status:409,rejeicaoConfirmada:true};});
const SESSAO={dono:'consumidor-teste'};

test('a linha de histórico aparada não é citação de registro; a inserção e os dados continuam sendo',()=>{
 const edicoes=[ed(F2,{nome:'Ana',nucleoId:uuid(50)},{nome:'Ana Maria',nucleoId:uuid(50)}),linha(A2,'Cadastro alterado'),aparada(A1,'Documento rejeitado')];
 assert.equal(remocaoRetencaoLocal(edicoes[2]),true);
 assert.equal(remocaoRetencaoLocal(edicoes[1]),false);
 assert.equal(remocaoRetencaoLocal({...aparada(F1,''),colecao:'processos'}),false);
 assert.ok(referenciasIdentidades(edicoes).includes(A1));
 const novas=referenciasDaIntencao(edicoes);
 assert.equal(novas.includes(A1),false);
 for(const id of [F2,A2,uuid(50)])assert.ok(novas.includes(id));
});

test('gravação nova de outra ficha não espera pela recusa cuja linha de histórico ela aparou',async()=>{
 const t=novaFila();
 const a=await t.fila.enfileirar(pedido([ed(F1,{status:'recebido'},{status:'rejeitado'}),linha(A1,'Documento rejeitado')],referenciasDaIntencao));
 await recusar(t,a.id);
 const b=await t.fila.enfileirar(pedido([ed(F2,{nome:'Ana'},{nome:'Ana Maria'}),linha(A2,'Cadastro alterado'),aparada(A1,'Documento rejeitado')],referenciasDaIntencao));
 assert.deepEqual(b.dependencias,[]);
 const reservado=await t.fila.reservar(CONTA,SESSAO);
 assert.equal(reservado?.id,b.id);
 assert.equal((await t.ler(a.id)).estado,'bloqueado_conflito');
});

test('aparelho já travado: a corrente de esperas guardada é desfeita e as outras fichas andam',async()=>{
 const t=novaFila();
 // Pedidos gravados pela versão anterior: referências incluíam a linha aparada.
 const a=await t.fila.enfileirar(pedido([ed(F1,{status:'recebido'},{status:'rejeitado'}),linha(A1,'Documento rejeitado')],referenciasIdentidades));
 await recusar(t,a.id);
 const b=await t.fila.enfileirar(pedido([ed(F2,{nome:'Ana'},{nome:'Ana Maria'}),linha(A2,'Cadastro alterado'),aparada(A1,'Documento rejeitado')],referenciasIdentidades));
 const c=await t.fila.enfileirar(pedido([ed(F3,{nome:'Bia'},{nome:'Bia Lima'}),linha(A3,'Cadastro alterado'),aparada(A2,'Cadastro alterado')],referenciasIdentidades));
 assert.deepEqual(b.dependencias,[a.id]);
 assert.deepEqual(c.dependencias,[b.id]);
 const antes=[await t.ler(a.id),await t.ler(b.id),await t.ler(c.id)];
 assert.equal(motivoEspera(antes[1],antes)?.causaRaiz.itemId,a.id);
 assert.equal(motivoEspera(antes[2],antes)?.causaRaiz.itemId,a.id);
 assert.equal(dependenciaSoPorRetencao(antes[1],antes[0]),true);
 assert.deepEqual(dependenciasSemRetencao(antes[1],antes),[a.id]);

 const primeiro=await t.fila.reservar(CONTA,SESSAO);
 assert.equal(primeiro?.id,b.id);
 const depois=[await t.ler(a.id),await t.ler(b.id),await t.ler(c.id)];
 assert.equal(depois[0].estado,'bloqueado_conflito');
 assert.deepEqual(depois[1].dependencias,[]);
 assert.deepEqual(depois[1].dependenciasRetencaoRemovidas,[a.id]);
 assert.deepEqual(depois[2].dependencias,[]);
 assert.deepEqual(depois[2].dependenciasRetencaoRemovidas,[b.id]);
 assert.equal(motivoEspera(depois[2],depois),null);
 // A ficha 3 não espera a 2 terminar: sai na mesma passagem, em outra reserva.
 const segundo=await t.fila.reservar(CONTA,{dono:'outro-consumidor'});
 assert.equal(segundo?.id,c.id);
});

test('esperas legítimas continuam: mesma ficha, registro realmente citado e dependência explícita',async()=>{
 const t=novaFila();
 const a=await t.fila.enfileirar(pedido([ed(F1,{status:'recebido'},{status:'rejeitado'}),linha(A1,'Documento rejeitado')],referenciasIdentidades));
 await recusar(t,a.id);
 // Mesma ficha da recusa, aparando a linha dela: continua esperando.
 const mesma=await t.fila.enfileirar(pedido([ed(F1,{status:'rejeitado'},{status:'validado'}),linha(A2,'Documento validado'),aparada(A1,'Documento rejeitado')],referenciasIdentidades));
 // Outra ficha que cita, nos dados, a linha criada pela recusa: continua esperando.
 const cita=await t.fila.enfileirar(pedido([ed(F2,{referencia_id:null},{referencia_id:A1}),aparada(A1,'Documento rejeitado')],referenciasIdentidades));
 // Outra ficha com dependência pedida por quem enfileirou: continua esperando.
 const explicita=await t.fila.enfileirar(pedido([ed(F3,{nome:'Bia'},{nome:'Bia Lima'}),aparada(A1,'Documento rejeitado')],referenciasIdentidades,{dependencias:[a.id]}));
 assert.equal(await t.fila.reservar(CONTA,SESSAO),null);
 const itens=[await t.ler(a.id),await t.ler(mesma.id),await t.ler(cita.id),await t.ler(explicita.id)];
 for(const i of itens.slice(1)){
  assert.ok(i.dependencias.includes(a.id));
  assert.equal(i.dependenciasRetencaoRemovidas,undefined);
  assert.equal(dependenciaSoPorRetencao(i,itens[0]),false);
 }
});

test('pedido que já saiu do aparelho não tem a dependência guardada alterada',()=>{
 const a={id:'a',estado:'bloqueado_conflito',original:{unidade:recurso('processos',F1),recursos:[recurso('processos',F1)],criadas:[A1],intencao:{edicoes:[]}}};
 const b={id:'b',estado:'pendente_local',dependencias:['a'],original:{unidade:recurso('processos',F2),recursos:[recurso('processos',F2)],dependencias:[],
  intencao:{edicoes:[ed(F2,{nome:'Ana'},{nome:'Ana Maria'}),aparada(A1,'x')]}}};
 assert.deepEqual(dependenciasSemRetencao(b,[a,b]),['a']);
 assert.equal(dependenciasSemRetencao({...b,payload:[]},[a,b]),null);
 assert.equal(dependenciasSemRetencao({...b,estado:'resultado_desconhecido'},[a,b]),null);
 assert.equal(dependenciasSemRetencao({...b,dependencias:[]},[a,b]),null);
});
