// PEND-03: até 23/11 a fila "enviava" lote vazio e guardava {aliases:{}} como
// recibo, sem chamar o servidor. Esses itens ficaram em "aguardando leitura"
// para sempre e seguram o que vem depois na mesma unidade. Na abertura, o
// diário consulta o pedido: só o `null` explícito do servidor encerra o item.
// Fila real (IndexedDB em memória) + diário real; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,CONTA,uuid} from './apoio-sync-fila.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {reciboSemGravacao} from '../src/recibo-operacoes.js';
import {terminal,requerRevisaoFila} from '../src/estado-sincronizacao.js';

const MAX=Number.MAX_SAFE_INTEGER,U=uuid(7),UNIDADE=JSON.stringify(['usuarios',U]);
const edicao=(campo,de,para)=>({colecao:'usuarios',id:U,antes:{existe:true,valor:{id:U,[campo]:de}},depois:{existe:true,valor:{id:U,[campo]:para}}});
const enfileirar=(fila,campo,de,para)=>fila.enfileirar({conta:CONTA,unidade:UNIDADE,recursos:[UNIDADE],modulo:'usuarios',operacoes:[],preparar:true,base:{},intencao:{edicoes:[edicao(campo,de,para)],arquivos:{}}});
// O item como está nos aparelhos: lote vazio, recibo local sem protocolo, releitura esgotada.
const preso=(i,extra={})=>Object.assign(i,{estado:'confirmado_aguardando_leitura',fase:'releitura',payload:[],recibo:{aliases:{}},
 preparado:{antes:{usuarios:[]},depois:{usuarios:[]},sent:{}},tentativas:1,tentativasTotais:1,falhas:5,enviadoEm:10,confirmadoEm:11,falhouEm:12,proximaTentativa:MAX,
 erro:{status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'}},extra);
const semRede=()=>{throw new TypeError('Failed to fetch');};

function abrirDiario(fila,consultar){
 const servidor={usuarios:[{id:U,funcao:'Analista',tema:'claro'}],auditoria:[]},chamadas={consultas:[],envios:0,leituras:0};
 const diario=criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  // Só a preferência `tema` vira operação; `funcao` vem do perfil e nunca é gravada.
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:(depois.usuarios||[]).flatMap(u=>{
   const antes=state.db.usuarios.find(x=>x.id===u.id);
   return antes&&antes.tema!==u.tema?[{table:'integracao_usuarios',key:{registro_id:u.id},changes:{dados:{tema:u.tema}}}]:[];
  })}),
  enviar:async payload=>{chamadas.envios++;for(const op of payload)Object.assign(servidor.usuarios[0],op.changes.dados);return {aliases:{}};},
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);return consultar.atual(item);},
  confirmar:async()=>{}});
 return {diario,servidor,chamadas};
}
// Um item preso e, atrás dele, uma preferência nova do mesmo usuário. Os testes não
// dependem de o seguinte esperar ou não pelo item preso (PEND-02 muda isso).
async function cenario(resposta){
 const f=novaFila(),antigo=await enfileirar(f.fila,'funcao','Analista','Advogado'),seguinte=await enfileirar(f.fila,'tema','claro','escuro');
 await f.editar(antigo.id,i=>preso(i));
 const consultar={atual:resposta};
 return {...f,antigo,seguinte,consultar,...abrirDiario(f.fila,consultar)};
}

test('PEND-03: só o item com lote vazio e recibo local sem protocolo é candidato',()=>{
 const base=preso({original:{modulo:'usuarios',intencao:{edicoes:[edicao('funcao','Analista','Advogado')],arquivos:{}}}});
 assert.equal(reciboSemGravacao(base),true);
 assert.equal(reciboSemGravacao({...base,erro:{codigo:'INTENCAO_SEM_OPERACOES',categoria:'validacao'}}),true,'depois de um "retomar" manual continua candidato');
 for(const [motivo,mudanca] of Object.entries({
  'lote com operações':{payload:[{table:'metas',key:{id:U},changes:{titulo:'x'}}]},
  'payload ainda não fixado':{payload:undefined},
  'recibo do servidor (tipado)':{recibo:{protocoloRecibo:1,pedido:'p',aliases:{},resultados:[],confirmadoEm:'2026-11-30T00:00:00Z'}},
  'sem recibo':{recibo:undefined},
  'recibo malformado':{recibo:[]},
  'resultado desconhecido':{estado:'resultado_desconhecido'},
  'recusado':{estado:'bloqueado_validacao'},
  'já encerrado':{estado:'dispensado'},
  // Um arquivo pode ainda precisar de envio: continua visível em revisão.
  'intenção com arquivo':{original:{modulo:'arquivos',intencao:{edicoes:[],arquivos:{'campo:1':{key:'k',value:'bytes',version:'v1'}}}}},
  'arquivo marcado como enviado':{preparado:{antes:{},depois:{},sent:{'campo:1':{key:'k',version:'v1'}}}},
 }))assert.equal(reciboSemGravacao({...base,...mudanca}),false,motivo);
 assert.equal(reciboSemGravacao(null),false);
});

test('PEND-03: a fila só encerra com o null explícito da consulta, preserva o original e é idempotente',async()=>{
 const {fila,editar,ler,relogio}=novaFila(),it=await enfileirar(fila,'funcao','Analista','Advogado'),normal=await enfileirar(fila,'tema','claro','escuro');
 await editar(it.id,i=>preso(i));
 const antes=await ler(it.id);
 for(const resposta of [undefined,'',false,{aliases:{}},{protocoloRecibo:1}]){
  assert.equal(await fila.dispensarReciboSemGravacao(CONTA,it.id,resposta),null);
  assert.deepEqual(await ler(it.id),antes,'sem null explícito nada muda');
 }
 // Reserva ativa de outro consumidor: não mexe.
 await editar(it.id,i=>{i.leaseAte=relogio.agora+60000;});
 assert.equal(await fila.dispensarReciboSemGravacao(CONTA,it.id,null),null);
 await editar(it.id,i=>{delete i.leaseAte;});
 // Item comum (nunca enviado) nunca é encerrado por este caminho.
 assert.equal(await fila.dispensarReciboSemGravacao(CONTA,normal.id,null),null);
 assert.equal((await ler(normal.id)).estado,'pendente_local');
 assert.equal(await fila.dispensarReciboSemGravacao(CONTA,'inexistente',null),null);

 relogio.agora+=5000;
 const fechado=await fila.dispensarReciboSemGravacao(CONTA,it.id,null),gravado=await ler(it.id);
 assert.deepEqual(fechado,gravado);
 assert.equal(gravado.estado,'dispensado');
 assert.deepEqual(gravado.decisao,{tipo:'recibo_sem_gravacao',em:relogio.agora,estadoAnterior:'confirmado_aguardando_leitura'});
 // Nada é apagado: intenção original, pedido, recibo local e último erro ficam guardados.
 for(const campo of ['original','checksum','pedido','ordem','payload','recibo','preparado','erro','tentativas','enviadoEm','confirmadoEm'])assert.deepEqual(gravado[campo],antes[campo],campo);
 assert.equal(gravado.lidoEm,undefined,'dispensado, nunca "confirmado"');
 assert.equal(await fila.dispensarReciboSemGravacao(CONTA,it.id,null),null,'segunda chamada não faz nada');
 assert.deepEqual(await ler(it.id),gravado);
});

test('PEND-03 caso 1: o servidor responde null — encerra como dispensado e o seguinte anda na mesma passagem',async()=>{
 const a=await cenario(async()=>null);
 try{
  const original=structuredClone((await a.ler(a.antigo.id)).original);
  await a.diario.executar();
  const antigo=await a.ler(a.antigo.id),seguinte=await a.ler(a.seguinte.id);
  assert.equal(antigo.estado,'dispensado');assert.equal(antigo.decisao.tipo,'recibo_sem_gravacao');
  assert.deepEqual(antigo.original,original);assert.deepEqual(antigo.recibo,{aliases:{}});assert.equal(antigo.pedido,a.antigo.id);
  // Só leitura para o item antigo: uma consulta do mesmo pedido, nenhum envio dele.
  assert.deepEqual(a.chamadas.consultas,[a.antigo.id]);
  assert.equal(seguinte.estado,'confirmado');assert.equal(a.chamadas.envios,1,'o único envio é o da preferência nova');
  assert.equal(a.servidor.usuarios[0].tema,'escuro');assert.equal(a.servidor.usuarios[0].funcao,'Analista','nada do item antigo foi gravado');
  const itens=await a.fila.listar(CONTA);
  assert.equal(itens.every(terminal),true);assert.equal(itens.some(requerRevisaoFila),false);
 }finally{a.diario.fechar();}
});

test('PEND-03 caso 2: o servidor tem recibo (ou recusa a consulta) — não mexe e não pergunta de novo nesta abertura',async()=>{
 for(const resposta of [
  async item=>({protocoloRecibo:1,pedido:item.pedido,aliases:{},resultados:[],confirmadoEm:'2026-11-30T12:00:00Z'}),
  async()=>({aliases:{}}),
  async()=>{throw Object.assign(new Error('Pedido já utilizado para outra alteração'),{status:409,code:'PT409'});},
 ]){
  const a=await cenario(resposta);
  try{
   const antes=await a.ler(a.antigo.id);
   await a.diario.executar();await a.diario.executar();
   assert.deepEqual(await a.ler(a.antigo.id),antes,'o item fica exatamente como estava');
   assert.deepEqual(a.chamadas.consultas.filter(p=>p===a.antigo.id),[a.antigo.id],'uma consulta por abertura');
   assert.equal(a.servidor.usuarios[0].funcao,'Analista','nada do item antigo foi gravado');
  }finally{a.diario.fechar();}
 }
});

test('PEND-03 caso 3: sem rede — não mexe; pergunta de novo depois e encerra quando o servidor responde',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const a=await cenario(semRede);
 try{
  const antes=await a.ler(a.antigo.id);
  await a.diario.executar();
  const consultas=()=>a.chamadas.consultas.filter(p=>p===a.antigo.id).length;
  assert.deepEqual(await a.ler(a.antigo.id),antes,'sem resposta nada muda');
  assert.equal(consultas(),1);
  // A passagem seguinte, logo depois, não repete a consulta.
  a.consultar.atual=async()=>null;
  await a.diario.executar();
  assert.equal(consultas(),1);assert.deepEqual(await a.ler(a.antigo.id),antes);
  t.mock.timers.tick(119_000);
  await a.diario.executar();
  assert.equal(consultas(),1,'antes de 2 minutos ainda não');
  t.mock.timers.tick(1_000);
  await a.diario.executar();
  assert.equal(consultas(),2);
  assert.equal((await a.ler(a.antigo.id)).estado,'dispensado');assert.equal((await a.ler(a.seguinte.id)).estado,'confirmado');
 }finally{a.diario.fechar();}
});

test('PEND-03: sessão indisponível não consulta; reabrir a fila depois de encerrar não consulta nem altera de novo',async()=>{
 const f=novaFila(),antigo=await enfileirar(f.fila,'funcao','Analista','Advogado');
 await f.editar(antigo.id,i=>preso(i));
 const antes=await f.ler(antigo.id),consultas=[];let sessao='invalida';
 const abrir=fila=>criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},estadoSessao:()=>sessao,carregar:async()=>assert.fail('não lê'),preparar:async()=>assert.fail('não prepara'),
  enviar:async()=>assert.fail('não envia'),consultarRecibo:async item=>{consultas.push(item.pedido);return null;},confirmar:async()=>assert.fail('não confirma')});
 let diario=abrir(f.fila),fechado;
 try{
  await diario.executar();
  assert.deepEqual(consultas,[]);assert.deepEqual(await f.ler(antigo.id),antes);
  sessao='valida';
  await diario.executar();
  assert.deepEqual(consultas,[antigo.id]);
  fechado=await f.ler(antigo.id);assert.equal(fechado.estado,'dispensado');
 }finally{diario.fechar();}
 // Nova abertura (outra conexão, outro diário): idempotente.
 diario=abrir(f.abrir());
 try{
  await diario.executar();
  assert.deepEqual(consultas,[antigo.id]);assert.deepEqual(await f.ler(antigo.id),fechado);
 }finally{diario.fechar();}
});
