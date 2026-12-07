// Relato de 07/12/2026: na ficha do cliente, "Confirmando…" não terminava.
// Nos aparelhos afetados havia uma alteração do cadastro recusada por conflito
// (PT409 na preparação) e as gravações seguintes da mesma ficha esperavam atrás
// dela, por regra da fila. O formulário aguardava os 45 s do prazo, anunciava
// "segundo plano" e voltava a pedir a mesma confirmação, sem dizer o motivo.
// Agora a espera por uma pendência em revisão é dita em segundos.
// Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {criarConfirmacoesMutacoes} from '../src/confirmacao-mutacoes.js';
import {esperaPorRevisao,mensagemEsperaRevisao,pedeRevisao} from '../src/acoes-pendencias.js';

const FICHA=JSON.stringify(['processos','ficha-1']);
const ed=(antes,depois)=>({colecao:'processos',id:'ficha-1',antes:{existe:true,valor:{id:'ficha-1',...antes}},depois:{existe:true,valor:{id:'ficha-1',...depois}}});
const item=(id,ordem,edicao,extra={})=>({id,ordem,estado:'pendente_local',tentativas:0,proximaTentativa:0,dependencias:[],
 original:{unidade:FICHA,recursos:[FICHA],modulo:'processos',dependencias:[],operacoes:[],preparar:true,intencao:{edicoes:[edicao],arquivos:{}}},...extra});
const recusa=(extra={})=>item('a',1,ed({nome:'Ana'},{nome:'Ana Maria'}),{estado:'bloqueado_conflito',
 erro:{codigo:'PT409',categoria:'conflito',fase:'preparacao',status:409,rejeicaoConfirmada:true},...extra});

test('gravação do mesmo campo espera pela recusa anterior da ficha, que pede revisão',()=>{
 const a=recusa(),b=item('b',2,ed({nome:'Ana Maria'},{nome:'Ana Maria Souza'}),{dependencias:['a']});
 assert.equal(pedeRevisao(a),true);
 assert.equal(esperaPorRevisao(b,[a,b])?.id,'a');
 // A terceira gravação espera pela segunda, que espera pela recusa: a raiz é a mesma.
 const c=item('c',3,ed({nome:'Ana Maria Souza'},{nome:'Ana M. Souza'}),{dependencias:['a','b']});
 assert.equal(esperaPorRevisao(c,[a,b,c])?.id,'a');
});

test('não acusa revisão quando nada segura, quando o próprio item é a recusa ou quando a anterior anda sozinha',()=>{
 const b=item('b',2,ed({nome:'Ana'},{nome:'Ana Maria'}));
 assert.equal(esperaPorRevisao(b,[b]),null);
 const a=recusa();
 assert.equal(esperaPorRevisao(a,[a]),null);
 // Anterior ainda em envio (sem veredito do servidor): espera comum, sem revisão.
 const emEnvio=item('a',1,ed({nome:'Ana'},{nome:'Ana Maria'}),{estado:'falha_transitoria',erro:{codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false}});
 assert.equal(esperaPorRevisao(item('b',2,ed({nome:'Ana Maria'},{nome:'Ana M.'}),{dependencias:['a']}),[emEnvio,b]),null);
 assert.equal(esperaPorRevisao(null,[a]),null);
 assert.equal(esperaPorRevisao(b,null),null);
});

test('o texto da espera é uma frase para a pessoa, sem código de erro',()=>{
 const texto=mensagemEsperaRevisao(recusa());
 assert.equal(typeof texto,'string');
 assert.ok(texto.length>40);
 assert.doesNotMatch(texto,/PT409|bloqueado_|REVISAO_NECESSARIA/);
});

test('a conferência antecipada encerra a espera do formulário com o texto próprio, sem aguardar o prazo',async()=>{
 const timers=[];let preso=false;
 const c=criarConfirmacoesMutacoes({timeout:45000,conferirEm:4000,setTimer:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimer:()=>{},
  exigeRevisao:()=>preso?'Há uma alteração anterior em revisão.':false});
 const antes={processos:[{id:'p',nome:'Ana'}],auditoria:[]},depois={processos:[{id:'p',nome:'Ana Maria'}],auditoria:[{id:'x'}]};
 const p=c.aguardar('x',antes,depois);
 assert.deepEqual(timers.map(t=>t.ms),[45000,4000]);
 preso=true;timers[1].fn();
 await assert.rejects(p,e=>e.code==='REVISAO_NECESSARIA'&&e.message==='Há uma alteração anterior em revisão.'&&!e.segundoPlano&&e.rascunhoPreservado===true);
 // "Confirmar mesmo pedido" volta a esperar e recebe a mesma resposta cedo.
 const de_novo=c.retentar('x');timers.at(-1).fn();
 await assert.rejects(de_novo,e=>e.code==='REVISAO_NECESSARIA');
});

test('sem pendência em revisão a conferência antecipada não muda nada: confirma ou segue ao prazo de sempre',async()=>{
 const timers=[];
 const c=criarConfirmacoesMutacoes({timeout:45000,conferirEm:4000,setTimer:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimer:()=>{},exigeRevisao:()=>false});
 const antes={processos:[{id:'p',nome:'Ana'}],auditoria:[]},depois={processos:[{id:'p',nome:'Ana Maria'}],auditoria:[{id:'x'}]};
 const p=c.aguardar('x',antes,depois);
 timers[1].fn();
 assert.equal(c.tamanho,1);
 c.confirmar(depois,depois);
 assert.equal((await p).confirmado,true);
 // Conferência que dispara depois de concluída não tem efeito.
 timers[1].fn();
 const q=c.aguardar('y',depois,{...depois,processos:[{id:'p',nome:'Ana M.'}],auditoria:[{id:'y'},{id:'x'}]});
 timers.find(t=>t.ms===45000&&timers.indexOf(t)>1).fn();
 await assert.rejects(q,e=>e.code==='CONFIRMACAO_SEGUNDO_PLANO'&&e.segundoPlano===true);
});

test('sem conferirEm o comportamento anterior é o mesmo: um único temporizador',()=>{
 const timers=[];
 const c=criarConfirmacoesMutacoes({setTimer:(fn,ms)=>{timers.push(ms);return 1;},clearTimer:()=>{}});
 c.aguardar('x',{auditoria:[]},{auditoria:[{id:'x'}]}).catch(()=>{});
 assert.deepEqual(timers,[45000]);
});
