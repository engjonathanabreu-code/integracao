// PEND-10, passo imediato (auditoria de 30/11/2026, A-fila seção 2 e achado 6):
// a espera na fila era transitiva. Com A recusado, B (mesmo registro de A e
// mais outro) esperava por A, e C (só o outro registro) esperava por B, sem
// prazo. Quando a recusa de A é comprovada e sem recibo (nada foi gravado), C
// passa à frente de B, desde que as edições dos dois não se cruzem no registro
// que dividem. Quem toca o registro recusado, quem cita registro que a recusa
// criaria e qualquer dependente de resultado desconhecido continuam esperando.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {processarIntencao} from '../src/fila-intencoes.js';
import {motivoEspera,terminal} from '../src/estado-sincronizacao.js';
import {atrasoProximaPassagem} from '../src/agenda-passagem.js';
import {diagnosticoOperacao} from '../src/diagnostico-sincronizacao.js';
import {criarLiberacao,edicoesComutam} from '../src/liberacao-dependentes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {projetar,prepararEdicao} from '../src/dados-compartilhados.js';
import {igualSemantico} from '../src/igualdade-semantica.js';
import {extrairIntencao} from '../src/intencoes-edicao.js';
import {CONTA,uuid,novaFila,erroCom} from './apoio-sync-fila.js';
import {fixture,blank,id} from './fixture.js';

const MAX=Number.MAX_SAFE_INTEGER,HORA=3600000;
const sessao={conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,travas:null};
const R1=uuid(1),R2=uuid(2),R3=uuid(3);
const recurso=(colecao,id)=>JSON.stringify([colecao,id]);
// Edição de um registro que já existe: `antes` é o que a tela mostrava.
const ed=(id,antes,depois,colecao='processos')=>({colecao,id,antes:{existe:true,valor:{id,...antes}},depois:{existe:true,valor:{id,...depois}}});
const enfileirar=(fila,edicoes,extra={})=>fila.enfileirar({conta:CONTA,unidade:recurso(edicoes[0].colecao,edicoes[0].id),recursos:edicoes.map(e=>recurso(e.colecao,e.id)),
 modulo:edicoes[0].colecao,operacoes:[],preparar:true,base:{},intencao:{edicoes,arquivos:{}},...extra});
// Servidor fictício: recusa (`recusar`), perde a resposta (`semResposta`) e guarda o recibo por pedido.
function servidor(){
 const s={envios:[],preparos:[],recusar:new Set(),semResposta:new Set(),conflitoNaPreparacao:new Set(),recibos:new Map()};
 s.opcoes={
  preparar:async item=>{s.preparos.push(item.id);if(s.conflitoNaPreparacao.has(item.id))throw erroCom('Há valores diferentes no servidor.',{code:'PT409',status:409});
   return {operacoes:[{table:'integracao_moradores',key:{id:item.id},changes:{dados:{}}}],antes:{},depois:{}};},
  consultarRecibo:async item=>s.recibos.get(item.pedido)??null,
  enviar:async item=>{s.envios.push(item.pedido);
   if(s.recusar.has(item.id))throw erroCom('new row violates check constraint',{status:400,code:'23514'});
   if(s.semResposta.delete(item.id))throw new TypeError('fetch failed');
   const recibo={aliases:{}};s.recibos.set(item.pedido,recibo);return recibo;},
  reler:async()=>{}};
 return s;
}
const passo=async(fila,s,extra={})=>{try{return await processarIntencao(fila,{...sessao,...s.opcoes,...extra});}catch(e){return e;}};
// A cadeia do critério de aceite, enfileirada na ordem em que o usuário editou:
// A toca R1; B toca R1 e R2 (campo telefone); C toca só R2 (campo email).
async function cadeia(fila,{c=ed(R2,{telefone:'2222',email:'a@x'},{telefone:'2222',email:'b@x'}),extraC={}}={}){
 const a=await enfileirar(fila,[ed(R1,{status:'Novo'},{status:'Inexistente'})]);
 const b=await enfileirar(fila,[ed(R1,{status:'Inexistente',obs:''},{status:'Inexistente',obs:'ligar'}),ed(R2,{telefone:'1111',email:'a@x'},{telefone:'2222',email:'a@x'})]);
 const cc=await enfileirar(fila,[c],extraC);
 return {a,b,c:cc};
}
const recusada={estado:'bloqueado_validacao',fase:'envio',payload:[{table:'t',key:{id:'x'},changes:{}}],preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,tentativasTotais:1,falhas:1,
 proximaTentativa:MAX,erro:{status:400,codigo:'23514',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}};

test('PEND-10 aceite: A recusada <- B (mesmo registro) <- C (outro registro, ligado só por B): C anda, B espera',async()=>{
 const {fila,ler,relogio}=novaFila(),s=servidor();
 const {a,b,c}=await cadeia(fila);
 assert.deepEqual([b.dependencias,c.dependencias],[[a.id],[b.id]],'B nasce dependente de A (R1) e C de B (R2); C não tem ligação direta com A');
 s.recusar.add(a.id);
 await passo(fila,s);
 assert.deepEqual([ler(a.id).estado,ler(a.id).erro.rejeicaoConfirmada,!!ler(a.id).recibo],['bloqueado_validacao',true,false],'A foi recusada pelo servidor, com prova e sem recibo');
 let itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(ler(c.id),itens,relogio.agora),null,'C deixou de esperar: não toca o registro recusado');
 assert.equal(motivoEspera(ler(b.id),itens,relogio.agora)?.itemId,a.id,'B continua esperando A: toca o mesmo registro');
 assert.deepEqual(diagnosticoOperacao(ler(c.id),relogio.agora,itens).espera,{motivo:'pronto_para_verificacao'});
 assert.deepEqual(diagnosticoOperacao(ler(b.id),relogio.agora,itens).espera,{motivo:'pedido_anterior',pedido:a.id});
 assert.ok(atrasoProximaPassagem(itens,relogio.agora)!==null,'a agenda marca passagem para C, que agora pode andar');
 const enviado=await passo(fila,s);
 assert.equal(enviado?.id,c.id,'C foi reservada e enviada sem esperar B');
 assert.equal(ler(c.id).estado,'confirmado');
 assert.deepEqual(ler(c.id).ultrapassados,[b.id],'fica gravado no item de quem ele passou à frente');
 assert.deepEqual(s.envios,[a.id,c.id],'A uma vez, C uma vez; B não saiu do aparelho');
 const B=ler(b.id);
 assert.deepEqual([B.estado,B.payload??null,B.enviadoEm??null,B.tentativas,B.ultrapassados],['pendente_local',null,null,0,undefined],'B intocada');
 assert.equal(await passo(fila,s),null,'nada mais anda');
 itens=await fila.listar(CONTA);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),null,'com B só esperando a revisão de A, a fila não agenda passagem');
 // Quando a recusa é resolvida (aqui: descartada), B segue normalmente.
 await fila.aceitarRemoto(CONTA,a.id);
 assert.equal((await passo(fila,s))?.id,b.id);
 assert.deepEqual([ler(b.id).estado,s.envios],['confirmado',[a.id,c.id,b.id]]);
 await fila.fechar();
});

test('PEND-10 aceite: o mesmo cenário com A em resultado desconhecido — ninguém anda',async()=>{
 const casos={
  'enviada sem resposta (resultado desconhecido)':i=>Object.assign(i,{...recusada,estado:'resultado_desconhecido',proximaTentativa:9e15,erro:{status:null,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'envio'}}),
  'recusa não comprovada':i=>Object.assign(i,{...recusada,erro:{...recusada.erro,rejeicaoConfirmada:false}}),
  'recusa gravada por cliente antigo, sem o campo de prova':i=>Object.assign(i,{...recusada,erro:{status:400,codigo:'23514',categoria:'validacao'}}),
  'rascunho antigo importado como recusado, sem erro':i=>Object.assign(i,{...recusada,erro:undefined}),
  'com recibo, aguardando leitura':i=>Object.assign(i,{...recusada,estado:'confirmado_aguardando_leitura',fase:'releitura',recibo:{aliases:{}},proximaTentativa:9e15,erro:undefined}),
  'bloqueada com recibo':i=>Object.assign(i,{...recusada,recibo:{aliases:{}}}),
  'recusada, mas em reserva (sendo conferida agora)':i=>Object.assign(i,{...recusada,dono:'outra-aba',reserva:'r',leaseAte:9e15}),
  'nunca enviada, em intervalo de tentativa':i=>Object.assign(i,{proximaTentativa:9e15}),
  'pausa por versão do sistema':i=>Object.assign(i,{proximaTentativa:9e15,erro:{status:404,codigo:'PGRST202',categoria:'versao',rejeicaoConfirmada:false,fase:'preparacao'}}),
 };
 for(const [nome,montar] of Object.entries(casos)){
  const {fila,editar,ler,relogio}=novaFila(),s=servidor();
  const {a,b,c}=await cadeia(fila);
  editar(a.id,montar);
  assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,`${nome}: alguém passou à frente`);
  const itens=await fila.listar(CONTA);
  assert.deepEqual([ler(b.id).estado,ler(c.id).estado,ler(c.id).ultrapassados],['pendente_local','pendente_local',undefined],nome);
  assert.equal(motivoEspera(ler(c.id),itens,relogio.agora)?.itemId,b.id,`${nome}: C deixou de esperar`);
  assert.equal(motivoEspera(ler(c.id),itens,relogio.agora)?.causaRaiz.itemId,a.id,`${nome}: a causa raiz de C é A`);
  assert.equal(motivoEspera(ler(b.id),itens,relogio.agora)?.itemId,a.id,nome);
  assert.deepEqual(s.envios,[],nome);
  await fila.fechar();
 }
});

test('PEND-10: a ordem entre gravações do mesmo registro continua valendo quando as edições se cruzam',async()=>{
 const casos={
  'C regrava o campo que B mudou':ed(R2,{telefone:'2222',email:'a@x'},{telefone:'3333',email:'a@x'}),
  // Sem a espera, C viraria "nada a gravar" e B, ao sair depois, traria 2222 de volta.
  'C desfaz o campo que B mudou':ed(R2,{telefone:'2222',email:'a@x'},{telefone:'1111',email:'a@x'}),
  'C apaga o registro que B edita':{colecao:'processos',id:R2,antes:{existe:true,valor:{id:R2,telefone:'2222'}},depois:{existe:false}},
  'C edita uma coleção sem identidade de registro':{colecao:'config',antes:{existe:true,valor:{a:1}},depois:{existe:true,valor:{a:2}}},
 };
 for(const [nome,edicaoC] of Object.entries(casos)){
  const {fila,editar,ler,relogio}=novaFila();
  const a=await enfileirar(fila,[ed(R1,{status:'Novo'},{status:'Inexistente'})]);
  const outro=edicaoC.id?ed(R2,{telefone:'1111',email:'a@x'},{telefone:'2222',email:'a@x'}):{colecao:'config',antes:{existe:true,valor:{a:0}},depois:{existe:true,valor:{a:1}}};
  const b=await enfileirar(fila,[ed(R1,{obs:''},{obs:'ligar'}),outro],{recursos:[recurso('processos',R1),recurso(outro.colecao,outro.id||'*')]});
  const c=await enfileirar(fila,[edicaoC],{unidade:recurso(edicaoC.colecao,edicaoC.id||'*'),recursos:[recurso(edicaoC.colecao,edicaoC.id||'*')]});
  assert.deepEqual(c.dependencias,[b.id],nome);
  editar(a.id,i=>Object.assign(i,recusada));
  assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,`${nome}: C passou à frente de B no mesmo campo`);
  assert.equal(motivoEspera(ler(c.id),await fila.listar(CONTA),relogio.agora)?.itemId,b.id,nome);
  await fila.fechar();
 }
});

test('PEND-10: continua esperando quem toca o registro recusado, quem cita registro que a recusa criaria e quem tem anexo ou dependência explícita',async()=>{
 const email=ed(R2,{telefone:'2222',email:'a@x'},{telefone:'2222',email:'b@x'});
 const casos={
  'C toca também o registro recusado':async fila=>cadeia(fila,{c:email,extraC:{recursos:[recurso('processos',R2),recurso('processos',R1)],intencao:{edicoes:[email,ed(R1,{obs:'ligar',cor:''},{obs:'ligar',cor:'azul'})],arquivos:{}}}}),
  'C cita o registro que B criaria':async fila=>{
   const a=await enfileirar(fila,[ed(R1,{status:'Novo'},{status:'Inexistente'})]);
   const b=await enfileirar(fila,[ed(R1,{obs:''},{obs:'ligar'}),ed(R2,{telefone:'1111',email:'a@x'},{telefone:'2222',email:'a@x'})],{criadas:[R3]});
   return {a,b,c:await enfileirar(fila,[email],{referencias:[R3]})};},
  'C leva anexo':async fila=>cadeia(fila,{c:email,extraC:{intencao:{edicoes:[email],arquivos:{f1:{key:'k',version:'v1',value:'x'}}}}}),
  'C tem dependência explícita':async fila=>{const r=await cadeia(fila,{c:email});return {...r,c:await enfileirar(fila,[ed(R3,{x:1},{x:2})],{dependencias:[r.b.id]})};},
  'C tem operações fixas (rascunho antigo)':async fila=>cadeia(fila,{c:email,extraC:{preparar:false,operacoes:[{table:'t',key:{id:'x'},changes:{}}]}}),
 };
 for(const [nome,montar] of Object.entries(casos)){
  const {fila,editar,ler,relogio}=novaFila();
  const {a,c}=await montar(fila);
  editar(a.id,i=>Object.assign(i,recusada));
  const reservado=await fila.reservar(CONTA,{dono:'d'});
  // Outras edições independentes da mesma montagem podem andar; a de teste, não.
  assert.notEqual(reservado?.id,c.id,`${nome}: C andou`);
  assert.ok(motivoEspera(ler(c.id),await fila.listar(CONTA),relogio.agora),`${nome}: C deixou de esperar`);
  await fila.fechar();
 }
 // A raiz cria o registro (nada existe no servidor): quem o cita depende dela diretamente.
 const {fila,editar,ler,relogio}=novaFila();
 const a=await enfileirar(fila,[{colecao:'nucleos',id:R1,antes:{existe:false},depois:{existe:true,valor:{id:R1,nome:'Núcleo'}}}],{criadas:[R1]});
 const b=await enfileirar(fila,[ed(R1,{nome:'Núcleo'},{nome:'Núcleo 1'},'nucleos'),ed(R2,{telefone:'1111',email:'a@x'},{telefone:'2222',email:'a@x'})]);
 const c=await enfileirar(fila,[ed(R2,{telefone:'2222',email:'a@x',nucleo:''},{telefone:'2222',email:'a@x',nucleo:R1})],{referencias:[R1]});
 assert.deepEqual([...c.dependencias].sort(),[a.id,b.id].sort());
 editar(a.id,i=>Object.assign(i,recusada));
 assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,'C cita um registro que só existiria com a gravação recusada');
 assert.equal(motivoEspera(ler(c.id),await fila.listar(CONTA),relogio.agora)?.causaRaiz.itemId,a.id);
 await fila.fechar();
});

test('PEND-10: quem passou à frente não volta a esperar, e o ultrapassado espera o resultado dele',async()=>{
 const {fila,ler,relogio}=novaFila(),s=servidor();
 const {a,b,c}=await cadeia(fila);
 s.recusar.add(a.id);s.semResposta.add(c.id);
 await passo(fila,s);
 const falha=await passo(fila,s);
 assert.ok(falha instanceof TypeError,'o envio de C ficou sem resposta');
 let C=ler(c.id);
 assert.deepEqual([C.estado,C.ultrapassados,Array.isArray(C.payload),C.enviadoEm!=null],['resultado_desconhecido',[b.id],true,true]);
 // Com a recusa de A ainda em revisão, C (já enviada) conclui sozinha: consulta o recibo e só então reenvia o mesmo pedido.
 relogio.agora=C.proximaTentativa+1;
 let itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(C,itens,relogio.agora),null,'C já saiu do aparelho: não volta a esperar B');
 // A recusa é descartada enquanto o resultado de C ainda é desconhecido: B não grava o mesmo registro ao lado dela.
 await fila.aceitarRemoto(CONTA,a.id);
 itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(ler(b.id),itens,relogio.agora)?.itemId,c.id,'B espera o resultado de C');
 assert.deepEqual(diagnosticoOperacao(ler(b.id),relogio.agora,itens).espera,{motivo:'dependencia',pedidos:[{id:c.id,estado:'resultado_desconhecido'}]});
 const consultas=[];
 const retomado=await passo(fila,s,{consultarRecibo:async item=>{consultas.push(item.id);return s.recibos.get(item.pedido)??null;}});
 assert.equal(retomado?.id,c.id,'C é a primeira a andar');
 assert.deepEqual([ler(c.id).estado,consultas,s.envios],['confirmado',[c.id],[a.id,c.id,c.id]],'recibo consultado (null explícito) antes do reenvio do mesmo pedido');
 assert.equal(ler(b.id).enviadoEm??null,null,'B não saiu enquanto C estava em curso');
 assert.equal((await passo(fila,s))?.id,b.id,'com C encerrada, B segue');
 assert.deepEqual([ler(b.id).estado,s.envios],['confirmado',[a.id,c.id,c.id,b.id]]);
 await fila.fechar();
});

test('PEND-10: o ultrapassado não espera quem passou à frente e foi recusado com prova, e depois de sair não espera mais',async()=>{
 const {fila,editar,ler,relogio}=novaFila(),s=servidor();
 const {a,b,c}=await cadeia(fila);
 s.recusar.add(a.id);s.recusar.add(c.id);
 await passo(fila,s);await passo(fila,s);
 assert.deepEqual([ler(c.id).estado,ler(c.id).erro.rejeicaoConfirmada,ler(c.id).ultrapassados],['bloqueado_validacao',true,[b.id]]);
 await fila.aceitarRemoto(CONTA,a.id);
 assert.equal(motivoEspera(ler(b.id),await fila.listar(CONTA),relogio.agora),null,'a recusa comprovada de C não gravou nada: B não espera por ela');
 // B sai e fica sem resposta; o mesmo pedido de C é rearmado (como no rearme do PEND-01): agora é C que espera B
 // (a anterior), sem espera circular.
 s.semResposta.add(b.id);
 await passo(fila,s);
 assert.equal(ler(b.id).estado,'resultado_desconhecido');
 editar(c.id,i=>Object.assign(i,{estado:'resultado_desconhecido',proximaTentativa:0}));
 const itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(ler(b.id),itens,relogio.agora),null,'B já saiu: não espera C');
 assert.equal(motivoEspera(ler(c.id),itens,relogio.agora)?.itemId,b.id,'C volta a esperar a anterior do mesmo registro');
 relogio.agora=ler(b.id).proximaTentativa+1;
 assert.equal((await passo(fila,s))?.id,b.id);
 assert.equal(ler(b.id).estado,'confirmado');
 // Com B encerrada, o pedido rearmado de C consulta o recibo e segue.
 s.recusar.delete(c.id);
 assert.equal((await passo(fila,s))?.id,c.id);
 assert.deepEqual([ler(c.id).estado,s.envios],['confirmado',[a.id,c.id,b.id,b.id,c.id]]);
 await fila.fechar();
});

test('PEND-10 com a Fase 0: recibo que já não segura (PEND-02) não impede a liberação; recusa rearmada (PEND-01) volta a segurar todos',async()=>{
 // B também depende de uma gravação com recibo cuja leitura divergiu: ela já não segura ninguém (PEND-02).
 let f=novaFila(),s=servidor();
 const gravada=await enfileirar(f.fila,[ed(R3,{x:1},{x:2})]);
 let {a,b,c}=await cadeia(f.fila);
 f.editar(gravada.id,i=>Object.assign(i,{estado:'confirmado_aguardando_leitura',fase:'releitura',recibo:{aliases:{}},payload:[{table:'t',key:{id:'x'},changes:{}}],preparado:{antes:{},depois:{}},
  enviadoEm:1,confirmadoEm:2,tentativas:1,falhas:3,proximaTentativa:9e15,erro:{status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'}}));
 f.editar(b.id,i=>Object.assign(i,{dependencias:[...i.dependencias,gravada.id]}));
 f.editar(a.id,i=>Object.assign(i,recusada));
 assert.equal((await f.fila.reservar(CONTA,{dono:'d'}))?.id,c.id,'a gravação com recibo no caminho de B não é resultado desconhecido');
 await f.fila.fechar();
 // A recusa volta a ser tentada (mesmo pedido, como no rearme do PEND-01) antes de C sair: C espera de novo.
 f=novaFila();s=servidor();({a,b,c}=await cadeia(f.fila));
 f.editar(a.id,i=>Object.assign(i,recusada));
 let itens=await f.fila.listar(CONTA);
 assert.equal(motivoEspera(f.ler(c.id),itens,f.relogio.agora),null);
 f.editar(a.id,i=>Object.assign(i,{estado:'resultado_desconhecido',proximaTentativa:0}));
 itens=await f.fila.listar(CONTA);
 assert.equal(motivoEspera(f.ler(c.id),itens,f.relogio.agora)?.causaRaiz.itemId,a.id,'com a raiz de novo em curso, ninguém passa à frente');
 // A passagem consulta o recibo de A (null), reenvia o mesmo pedido e, aceito, B e C seguem na ordem original.
 const ordem=[];
 for(let n=0;n<4;n++){const r=await passo(f.fila,s);if(r?.id)ordem.push(r.id);}
 assert.deepEqual(ordem,[a.id,b.id,c.id]);
 assert.deepEqual([f.ler(a.id).estado,f.ler(b.id).estado,f.ler(c.id).estado,f.ler(c.id).ultrapassados],['confirmado','confirmado','confirmado',undefined]);
 assert.deepEqual(s.envios,[a.id,b.id,c.id]);
 await f.fila.fechar();
});

// A mesma malha do hook (flushDiario): a passagem tenta tudo o que a fila
// entrega e, no fim, pergunta à agenda quando voltar. O relógio só anda por ela.
async function simular({fila,relogio,opcoes,duracao}){
 const fim=relogio.agora+duracao;let passagens=0;
 for(;;){
  passagens++;const tentados=[];
  for(let n=0;n<20;n++){
   let r;
   try{r=await processarIntencao(fila,{...sessao,...opcoes,ignorarIds:tentados,aoReservar:id=>tentados.push(id)});}catch{r=true;}
   if(!r)break;
  }
  const atraso=atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora);
  if(atraso===null||relogio.agora+atraso>fim)return {passagens,parou:atraso===null};
  relogio.agora+=atraso;
 }
}

test('PEND-10: relógio simulado — a liberação não cria laço nem reenvio',async()=>{
 // (1) C liberada e gravada: em 7 dias a fila passa uma vez e para.
 let f=novaFila(),s=servidor();
 let {a,b,c}=await cadeia(f.fila);
 s.recusar.add(a.id);
 let r=await simular({fila:f.fila,relogio:f.relogio,opcoes:s.opcoes,duracao:7*24*HORA});
 assert.deepEqual([r.parou,r.passagens<=2,s.envios,s.preparos],[true,true,[a.id,c.id],[a.id,c.id]],'cada pedido enviado uma vez; B nunca preparada nem enviada');
 assert.deepEqual([f.ler(a.id).estado,f.ler(b.id).estado,f.ler(c.id).estado],['bloqueado_validacao','pendente_local','confirmado']);
 await f.fila.fechar();
 // (2) C liberada, mas a preparação acha conflito de verdade no servidor: vai para revisão uma vez e para.
 f=novaFila();s=servidor();({a,b,c}=await cadeia(f.fila));
 s.recusar.add(a.id);s.conflitoNaPreparacao.add(c.id);
 r=await simular({fila:f.fila,relogio:f.relogio,opcoes:s.opcoes,duracao:7*24*HORA});
 assert.deepEqual([r.parou,r.passagens<=2,s.envios,s.preparos],[true,true,[a.id],[a.id,c.id]],'C foi preparada uma única vez e não foi enviada');
 assert.deepEqual([f.ler(b.id).estado,f.ler(c.id).estado,f.ler(c.id).erro.codigo],['pendente_local','bloqueado_conflito','PT409']);
 await f.fila.fechar();
 // (3) C liberada e sem rede no envio: as tentativas seguem o recuo de sempre (teto de 5 min), sempre com a consulta do recibo antes, e B não sai.
 f=novaFila();s=servidor();({a,b,c}=await cadeia(f.fila));
 s.recusar.add(a.id);
 const consultas=[];
 const semRede={...s.opcoes,consultarRecibo:async item=>{consultas.push(item.id);throw new TypeError('fetch failed');},enviar:async item=>{s.envios.push(item.pedido);if(item.id===a.id)throw erroCom('recusado',{status:400,code:'23514'});throw new TypeError('fetch failed');}};
 r=await simular({fila:f.fila,relogio:f.relogio,opcoes:semRede,duracao:2*HORA});
 assert.deepEqual(s.envios,[a.id,c.id],'sem resposta do servidor, C nunca é reenviada: só a consulta do recibo se repete');
 assert.ok(consultas.length>=10&&consultas.length<=60&&consultas.every(id=>id===c.id),`consultas de recibo de C em 2 h: ${consultas.length}`);
 assert.deepEqual([f.ler(b.id).estado,f.ler(b.id).enviadoEm??null,f.ler(c.id).estado],['pendente_local',null,'resultado_desconhecido']);
 await f.fila.fechar();
});

test('PEND-10: fila no formato atual abre sem mudar nenhum item que não foi reservado',async()=>{
 const {fila,editar,mem,nome,relogio}=novaFila();
 const {a,b,c}=await cadeia(fila);
 // Itens como os aparelhos têm hoje: nenhum traz `ultrapassados`.
 const anexo=await enfileirar(fila,[ed(R3,{x:1},{x:2})],{intencao:{edicoes:[ed(R3,{x:1},{x:2})],arquivos:{f1:{key:'k',version:'v1',value:'x'}}},recursos:[recurso('processos',R3),'arquivo:f1']});
 const legado=await enfileirar(fila,[ed(uuid(4),{x:1},{x:2})],{preparar:false,operacoes:[{table:'t',key:{id:'x'},changes:{}}],dependencias:[anexo.id]});
 editar(a.id,i=>Object.assign(i,recusada));
 editar(anexo.id,i=>Object.assign(i,{proximaTentativa:9e15}));
 const antes=new Map((await fila.listar(CONTA)).map(i=>[i.id,structuredClone(i)]));
 assert.ok([...antes.values()].every(i=>!('ultrapassados' in i)));
 const reservado=await fila.reservar(CONTA,{dono:'d'});
 assert.equal(reservado?.id,c.id);
 for(const i of await fila.listar(CONTA)){
  if(i.id===c.id)continue;
  assert.deepEqual(i,antes.get(i.id),`o item ${[a.id,b.id,anexo.id,legado.id].indexOf(i.id)} mudou ao abrir a fila`);
 }
 const C=mem.ler(nome,CONTA,c.id),{dono,reserva,leaseAte,fase,ultrapassados,...resto}=C;
 const original=antes.get(c.id);
 assert.deepEqual(resto,original,'em C só entram a reserva, a fase e o registro de quem ela ultrapassou');
 assert.deepEqual([dono,fase,ultrapassados,leaseAte>relogio.agora],['d','preparacao',[b.id],true]);
 // Nada do original muda: continua exportável como foi criado.
 assert.deepEqual(C.original,c.original);assert.equal(C.checksum,c.checksum);
 await fila.fechar();
});

test('PEND-10: regra pura — de quem um item pode passar à frente',()=>{
 const base=(id,ordem,edicoes,extra={})=>({conta:CONTA,id,pedido:id,ordem,estado:'pendente_local',tentativas:0,proximaTentativa:0,dependencias:[],
  original:{unidade:recurso(edicoes[0].colecao,edicoes[0].id),recursos:edicoes.map(e=>recurso(e.colecao,e.id)),modulo:'processos',dependencias:[],operacoes:[],preparar:true,intencao:{edicoes,arquivos:{}}},...extra});
 const A=base('a',1,[ed(R1,{s:1},{s:2})],recusada);
 const B=base('b',2,[ed(R1,{o:''},{o:'x'}),ed(R2,{t:1,e:1},{t:2,e:1})],{dependencias:['a']});
 const C=base('c',3,[ed(R2,{t:2,e:1},{t:2,e:2})],{dependencias:['b']});
 const pode=(itens,item,d,opcoes)=>criarLiberacao(itens,1000,()=>false,opcoes).ultrapassa(item,d);
 assert.equal(pode([A,B,C],C,B),true);
 assert.equal(pode([A,B,C],B,A),false,'a recusa nunca é ultrapassada');
 assert.equal(pode([A,B,C],C,A),false);
 assert.deepEqual(criarLiberacao([A,B,C],1000).passados(C),['b']);
 assert.deepEqual(criarLiberacao([A,B,C],1000).passados(B),[]);
 // Conflito recusado com prova também é recusa sem gravação.
 assert.equal(pode([{...A,estado:'bloqueado_conflito',erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}},B,C],C,B),true);
 // B só espera recusas: com outra dependência em curso, ausente ou sem nada que a segure, C não passa.
 const X=base('x',1.5,[ed(R3,{k:1},{k:2})],{estado:'resultado_desconhecido',payload:[{}],enviadoEm:1});
 assert.equal(pode([A,X,{...B,dependencias:['a','x']},C],C,{...B,dependencias:['a','x']}),false,'B também depende de resultado desconhecido');
 assert.equal(pode([A,{...B,dependencias:['a','sumiu']},C],C,{...B,dependencias:['a','sumiu']}),false,'dependência ausente');
 assert.equal(pode([A,{...B,dependencias:['a','sumiu']},C],C,{...B,dependencias:['a','sumiu']},{somenteVivos:true}),true,'na lista só de vivos, quem não está nela já foi encerrado');
 const livre={...B,dependencias:[],original:{...B.original,unidade:recurso('processos',R2),recursos:[recurso('processos',R2)],intencao:{edicoes:[B.original.intencao.edicoes[1]],arquivos:{}}}};
 assert.equal(pode([livre,C],C,livre),false,'B pode andar sozinha: C espera a vez');
 // B que já saiu, está em reserva ou tem carga fixada nunca é ultrapassada.
 for(const [nome,extra] of Object.entries({'em reserva':{leaseAte:2000},'carga fixada':{payload:[{}]},'enviada':{enviadoEm:1},'com recibo':{recibo:{aliases:{}}},'outro estado':{estado:'falha_transitoria'}}))
  assert.equal(pode([A,{...B,...extra},C],C,{...B,...extra}),false,nome);
 // Quem já fixou a carga só passa de quem ficou registrado; se o ultrapassado foi substituído, vale para o substituto.
 const enviada={...C,estado:'resultado_desconhecido',payload:[{}],enviadoEm:1,ultrapassados:['b']};
 assert.equal(pode([A,B,enviada],enviada,B),true);
 assert.equal(pode([A,B,{...enviada,ultrapassados:undefined}],{...enviada,ultrapassados:undefined},B),false,'carga fixada sem registro: regra de sempre');
 const antiga={...B,estado:'substituido',substituidaPor:'b2'},B2={...B,id:'b2',pedido:'b2'};
 assert.equal(pode([A,antiga,B2,enviada],enviada,B2),true);
 assert.equal(criarLiberacao([A,antiga,B2,enviada],1000).retidoPor(B2)?.id,'c','o substituto também espera o resultado de quem passou à frente');
 assert.equal(criarLiberacao([A,B,enviada],1000).retidoPor(B)?.id,'c');
 assert.equal(criarLiberacao([A,B,{...enviada,estado:'confirmado'}],1000).retidoPor(B),undefined);
 // Cadeia mais longa: D (R3) depende de C (R2 e R3), que passa à frente de B. D espera C, que vai andar.
 const C2=base('c',3,[ed(R2,{t:2,e:1},{t:2,e:2}),ed(R3,{k:1},{k:2})],{dependencias:['b']}),D=base('d',4,[ed(R3,{k:2,m:1},{k:2,m:2})],{dependencias:['c']});
 assert.equal(pode([A,B,C2,D],C2,B),true);
 assert.equal(pode([A,B,C2,D],D,C2),false,'C não está presa: D mantém a ordem atrás dela');
 // Comutação: mesma função de junção da preparação, nas duas ordens.
 assert.equal(edicoesComutam(C,B),true);
 assert.equal(edicoesComutam(base('c',3,[ed(R2,{t:2,e:1},{t:3,e:1})]),B),false,'mesmo campo');
 assert.equal(edicoesComutam(base('c',3,[ed(R2,{t:2,e:1},{t:1,e:1})]),B),false,'desfaz o campo');
 assert.equal(edicoesComutam(base('c',3,[ed(R3,{k:1},{k:2})]),B),false,'sem registro em comum não há motivo conhecido para a espera: continua esperando');
 // Listas com identidade (checklist, comentários): acrescentar itens diferentes muda a ordem final; continua esperando.
 const lista=(id,antes,depois)=>ed(id,{itens:antes.map(i=>({id:i}))},{itens:depois.map(i=>({id:i}))},'metas');
 assert.equal(edicoesComutam(base('c',3,[lista(R2,['1','2'],['1','2','3'])]),base('b',2,[lista(R2,['1'],['1','2'])])),false);
 // Itens fora do formato (tela, testes antigos) nunca liberam ninguém e não quebram.
 const torto={id:'t',estado:'pendente_local',dependencias:['a'],original:{modulo:'metas',dependencias:['a'],intencao:{edicoes:[]}}};
 assert.equal(pode([A,torto,{id:'u',estado:'pendente_local',dependencias:['t'],original:{modulo:'metas'}}],{id:'u',estado:'pendente_local',dependencias:['t'],original:{modulo:'metas'}},torto),false);
 assert.equal(criarLiberacao(null,1000).retidoPor(C),undefined);
});

test('PEND-10 na tela: a alteração liberada sai da lista de quem aguarda a recusa',async()=>{
 const {fila,ler}=novaFila(),s=servidor();
 const {a,b,c}=await cadeia(fila);
 s.recusar.add(a.id);
 await passo(fila,s);
 // A tela recebe só os itens não encerrados, e o relógio dela é o real.
 const pendencias=(await fila.listar(CONTA)).filter(i=>!terminal(i));
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend10-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
    import Pendencias from './src/PendenciasSincronizacao.jsx';
    export const render=sync=>renderToStaticMarkup(<Pendencias sync={sync}/>);`,
    resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  const {render}=createRequire(import.meta.url)(arquivo);
  const html=render({pendencias});
  assert.match(html,/Pendências de sincronização \(3\)/);
  assert.equal(html.match(/aguardando processos/g)?.length,1,'só B aparece aguardando a recusa');
  assert.match(html,/1 alteração seguinte aguarda este item\. Revise só este item para liberar a seguinte; ela continua guardada neste aparelho\./);
  assert.equal(html.match(/>Revisar esta alteração</g)?.length,2,'a recusa e a alteração liberada têm ação própria; quem espera, não');
  // Mesma cadeia com A em resultado desconhecido: as duas aparecem aguardando A.
  const incerta=pendencias.map(i=>i.id===a.id?{...i,estado:'resultado_desconhecido',proximaTentativa:Date.now()+60000,erro:{status:null,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'envio'}}:i);
  const html2=render({pendencias:incerta});
  assert.equal(html2.match(/aguardando processos/g)?.length,2);
  assert.match(html2,/2 alterações seguintes aguardam este item e serão enviadas automaticamente depois dele\./);
 }finally{await rm(dir,{recursive:true,force:true});}
 assert.equal(ler(b.id).estado,'pendente_local');assert.equal(ler(c.id).estado,'pendente_local');
 await fila.fechar();
});

// Diário real (junção por campo, codificação das operações e conferência da
// leitura de produção) sobre um servidor fictício com a mesma comparação do
// valor anterior da gravação real: a linha inteira de `dados`.
const F4=id(4),F5=id(11);
const duasFichas=()=>{
 const b=fixture();
 b.fin_receb_clientes.push({...b.fin_receb_clientes[0],id:F5,codigo:'TST01_002',nome:'Morador Dois'});
 b.integracao_moradores=[F4,F5].map(f=>({colecao:'processos',registro_id:f,dados:{nucleoId:'',endereco:{bairro:'',rua:''}},criado_por:id(1),referencia_tabela:'fin_receb_clientes',referencia_id:f}));
 return b;
};
function servidorFichas(recusarFicha){
 const sv={base:duasFichas(),envios:[]};
 sv.enviar=async(payload,pedido)=>{
  sv.envios.push(pedido);
  if(payload.some(o=>o.key.registro_id===recusarFicha()))throw erroCom('new row violates check constraint',{code:'23514',status:400});
  const linhas=payload.map(o=>({o,linha:sv.base.integracao_moradores.find(r=>r.registro_id===o.key.registro_id)}));
  if(linhas.some(({o,linha})=>!igualSemantico(linha.dados,o.expected.dados)))throw erroCom('Registro alterado por outra pessoa.',{code:'PT409',status:409});
  for(const {o,linha} of linhas)linha.dados=structuredClone(o.changes.dados);
  return {aliases:{}};
 };
 return sv;
}
const diarioFichas=(sv,fila)=>criarDiarioCompartilhado({conta:CONTA,ativo:()=>true,fila,atualizou(){},estadoSessao:()=>'valida',
 carregar:async()=>projetar(structuredClone(sv.base),blank()),
 preparar:async(st,dep)=>({operacoes:prepararEdicao(st.db,dep,st,st.db.usuarios[0]),sent:{},identicos:{}}),
 enviar:sv.enviar,consultarRecibo:async item=>fila.listar(CONTA).then(l=>l.find(i=>i.id===item.id)?.recibo??null),
 confirmar:async(item,st)=>{if(!alteracoesConfirmadas(item.preparado.antes,item.preparado.depois,st.db,item.recibo?.aliases||{},item.payload||[]))throw erroCom('A leitura ainda diverge.',{code:'LEITURA_DIVERGENTE',status:409});}});
const enderecos=sv=>Object.fromEntries(sv.base.integracao_moradores.map(r=>[r.registro_id===F4?'ficha4':'ficha5',r.dados.endereco]));

test('PEND-10 no diário: a edição liberada grava só os próprios campos e o resultado final é o mesmo da ordem original',async()=>{
 // A: bairro da ficha 4 (recusada). B: rua da ficha 4 e bairro da ficha 5, numa gravação só. C: outro campo da ficha 5.
 const montar=async mudarC=>{
  let recusar=F4;
  const sv=servidorFichas(()=>recusar),{fila}=novaFila(),d=diarioFichas(sv,fila);
  const v0=projetar(duasFichas(),blank()).db,ficha=(v,f)=>v.processos.find(p=>p.id===f);
  const v1=structuredClone(v0);ficha(v1,F4).endereco.bairro='Centro';
  const v2=structuredClone(v1);ficha(v2,F4).endereco.rua='Rua A';ficha(v2,F5).endereco.bairro='Norte';
  const v3=structuredClone(v2);mudarC(ficha(v3,F5).endereco);
  // B é um item de vários registros já guardado no aparelho (antes da divisão
  // em um pedido por registro, PEND-10 completo): as edições vão prontas e não se dividem.
  const a=await d.adicionar(v0,v1),b=await d.adicionar(v1,v2,{},{edicoes:extrairIntencao(v1,v2)}),c=await d.adicionar(v2,v3);
  return {sv,fila,d,a,b,c,liberarA:()=>{recusar=null;}};
 };
 // Campos diferentes: C anda com a recusa de A ainda em revisão.
 let t=await montar(e=>{e.rua='Rua B';});
 try{
  assert.deepEqual([t.b.dependencias,t.c.dependencias],[[t.a.id],[t.b.id]]);
  let itens=await t.d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(t.a).estado,de(t.a).erro.rejeicaoConfirmada,de(t.b).estado,de(t.c).estado],['bloqueado_validacao',true,'pendente_local','confirmado']);
  assert.deepEqual(t.sv.envios,[t.a.id,t.c.id]);
  assert.deepEqual(enderecos(t.sv),{ficha4:{bairro:'',rua:''},ficha5:{bairro:'',rua:'Rua B'}},'C gravou só a rua da ficha 5; o bairro que B ainda vai gravar não foi junto');
  // A tela continua mostrando a edição de B por cima da leitura do servidor.
  const tela=t.d.materializar(projetar(structuredClone(t.sv.base),blank()).db).processos.find(p=>p.id===F5).endereco;
  assert.deepEqual(tela,{bairro:'Norte',rua:'Rua B'});
  // A recusa é descartada; B grava os seus campos sobre a linha que C já mudou, sem conflito.
  await t.fila.aceitarRemoto(CONTA,t.a.id);t.liberarA();
  itens=await t.d.executar();
  assert.deepEqual([de(t.b).estado,t.sv.envios],['confirmado',[t.a.id,t.c.id,t.b.id]]);
  assert.deepEqual(enderecos(t.sv),{ficha4:{bairro:'',rua:'Rua A'},ficha5:{bairro:'Norte',rua:'Rua B'}},'o mesmo resultado de B e depois C');
 }finally{t.d.fechar();}
 // Mesmo campo (C desfaz o bairro que B mudou): C espera B, e o último valor do usuário é o que fica.
 t=await montar(e=>{e.bairro='';});
 try{
  let itens=await t.d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(t.b).estado,de(t.c).estado,t.sv.envios],['pendente_local','pendente_local',[t.a.id]],'C não passa à frente quando mexe no campo de B');
  await t.fila.aceitarRemoto(CONTA,t.a.id);t.liberarA();
  itens=await t.d.executar();
  assert.equal(de(t.b).estado,'confirmado');assert.ok(terminal(de(t.c)),'C encerra depois de B');
  assert.equal(t.sv.envios[1],t.b.id,'B sai antes de C');
  assert.deepEqual(enderecos(t.sv),{ficha4:{bairro:'',rua:'Rua A'},ficha5:{bairro:'',rua:''}},'a ficha 5 termina com o bairro que o usuário deixou por último');
 }finally{t.d.fechar();}
});
