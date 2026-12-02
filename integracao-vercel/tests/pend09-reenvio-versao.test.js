// PEND-09 (reenvio): a recusa comprovada no envio, sem recibo, ganha uma nova
// tentativa do mesmo pedido a cada build novo do aplicativo, com a consulta do
// recibo antes; no máximo 5 builds por item, depois só pela tela.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {abrirFilaIntencoes,processarIntencao} from '../src/fila-intencoes.js';
import {podeReenviarPorVersao,marcarReenvioVersao,reenviosPorVersao,LIMITE_REENVIOS_VERSAO,VERSAO_REGRAS_STATUS_CRM,classificarFalha} from '../src/estado-sincronizacao.js';
import {atrasoProximaPassagem} from '../src/agenda-passagem.js';
import {criarIndexedDBMemoria} from './apoio-indexeddb-memoria.js';
import {CONTA,uuid,enfileirarMeta,erroCom} from './apoio-sync-fila.js';

const MAX=Number.MAX_SAFE_INTEGER,DIA=86400000;
const P0001=()=>erroCom('Prazo da meta anterior ao início',{code:'P0001',status:400});

// A mesma fila aberta por builds diferentes do aplicativo (VERSAO_CLIENTE).
function filaPorBuild(){
 const mem=criarIndexedDBMemoria(),relogio={agora:1_000_000},nome='fila-pend09-'+Math.random().toString(36).slice(2);
 let aberta=null;
 const abrir=async build=>{if(aberta)await aberta.fechar();aberta=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:build});await aberta.listar(CONTA);return aberta;};
 return {mem,relogio,abrir,fila:()=>aberta,ler:id=>mem.ler(nome,CONTA,id),editar:(id,fn)=>mem.editar(nome,CONTA,id,fn),
  primeira:()=>abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:'B0'})};
}
// Estado que registrarFalha deixa depois da recusa comprovada no envio. Sem
// `reenvioVersao`, é o item gravado pelo código de antes (fila dos aparelhos).
const recusado=(i,extra={})=>Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',payload:[{table:'integracao_metas',key:{id:i.original.intencao.edicoes[0].id},changes:{titulo:'x'}}],
 preparado:{antes:{},depois:{}},tentativas:1,tentativasTotais:1,falhas:1,falhouEm:900_000,enviadoEm:900_000,proximaTentativa:MAX,
 erro:{...classificarFalha(P0001()),rejeicaoConfirmada:true,fase:'envio'}},extra);
// Servidor fictício: consulta do pedido sem recibo e recusa enquanto `aceita` for falso.
function servidor(){
 const s={passos:[],aceita:false,recibo:null};
 s.opcoes={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null,preparar:async()=>assert.fail('o pedido já saiu do aparelho: não é preparado de novo'),
  consultarRecibo:async i=>{s.passos.push('consulta:'+i.pedido);return s.recibo;},
  enviar:async i=>{s.passos.push('envio:'+i.pedido);if(!s.aceita)throw P0001();return {aliases:{}};},reler:async()=>{}};
 return s;
}
// Uma passagem do diário: tenta tudo o que a fila entrega.
async function passagem(fila,s){for(let n=0;n<10;n++){let r;try{r=await processarIntencao(fila,s.opcoes);}catch{r=true;}if(!r)return;}}

test('regra pura: recusa comprovada no envio, sem recibo e de outro build; marcador e teto',()=>{
 const base={id:'a',pedido:'a',estado:'bloqueado_validacao',fase:'envio',payload:[{table:'t'}],enviadoEm:1,proximaTentativa:MAX,
  erro:{status:400,codigo:'P0001',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'},original:{modulo:'metas',preparar:true,intencao:{edicoes:[]}}};
 assert.equal(podeReenviarPorVersao(base,'B1',10),true,'item gravado pelo código de antes, sem marcador');
 assert.equal(podeReenviarPorVersao({...base,reenvioVersao:{versao:'B1'}},'B1',10),false,'recusado por este build');
 assert.equal(podeReenviarPorVersao({...base,reenvioVersao:{versao:'B0'}},'B1',10),true,'recusado por outro build');
 assert.equal(podeReenviarPorVersao({...base,reenvioVersao:{versao:'B0',reenvios:LIMITE_REENVIOS_VERSAO-1}},'B1',10),true);
 assert.equal(podeReenviarPorVersao({...base,reenvioVersao:{versao:'B0',reenvios:LIMITE_REENVIOS_VERSAO}},'B1',10),false,'teto de 5 builds');
 const negados={
  'sem build':[base,''],'com recibo':[{...base,recibo:{aliases:{}}}],'em reserva':[{...base,leaseAte:11}],
  'recusa não comprovada':[{...base,erro:{...base.erro,rejeicaoConfirmada:false}}],
  'recusa na preparação':[{...base,fase:'preparacao',erro:{...base.erro,fase:'preparacao'}}],
  'nunca enviado':[{...base,enviadoEm:undefined}],'sem carga':[{...base,payload:null}],
  'rascunho antigo':[{...base,original:{...base.original,legado:true}}],'rascunho antigo sem erro':[{...base,erro:undefined}],
  'pendente':[{...base,estado:'resultado_desconhecido'}],'encerrado':[{...base,estado:'dispensado'}],
  // PEND-11: o conflito comprovado no envio é da junção automática (marcador conciliacaoAutomatica), em qualquer estado dela.
  'conflito PT409':[{...base,estado:'bloqueado_conflito',erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}}],
  'conflito PT409 com as 3 junções gastas':[{...base,estado:'bloqueado_conflito',conciliacaoAutomatica:{em:5,tentativas:3},erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}}],
  // PEND-07: falha de versão é da retomada por versão.
  'pausa de versão esgotada':[{...base,erro:{...base.erro,codigo:'42703',versaoCliente:'B0',versaoEsgotada:true}}],
  'objeto ausente do cliente antigo':[{...base,erro:{...base.erro,codigo:'PGRST202'}}],
  // PEND-01: a recusa do espelho do status do CRM é do rearme dele enquanto ele valer.
  'espelho do status do CRM':[{...base,original:{...base.original,modulo:'processos'},erro:{...base.erro,codigo:'23514',regra:'integracao_crm_cards_status_check'}}],
  'ficha em retomada de vínculo':[{...base,vinculoFixadoReavaliado:true}],
  // Permissão negada e registro indisponível não mudam com um build novo: ficam na revisão.
  'permissão negada':[{...base,erro:{...base.erro,status:403,codigo:'42501',categoria:'permissao'}}],
  'registro indisponível':[{...base,erro:{...base.erro,categoria:'registro_indisponivel'}}],
 };
 for(const [nome,[item,build='B1']] of Object.entries(negados))assert.equal(podeReenviarPorVersao(item,build,10),false,nome);
 // Gasto o rearme do espelho do CRM e recusado por outra regra, o item segue a regra geral.
 assert.equal(podeReenviarPorVersao({...negados['espelho do status do CRM'][0],statusCrmRegrasVersao:VERSAO_REGRAS_STATUS_CRM},'B1',10),true);
 const i=marcarReenvioVersao(structuredClone({...base,reenvioVersao:{versao:'B0',reenvios:2}}),'B1',10);
 assert.deepEqual([i.estado,i.reenvioVersao,i.proximaTentativa,i.payload,i.erro,i.id,i.pedido],['resultado_desconhecido',{versao:'B1',reenvios:3,em:10},10,base.payload,base.erro,'a','a']);
 assert.equal(reenviosPorVersao(i),3);assert.equal(reenviosPorVersao({reenvioVersao:{reenvios:'x'}}),0);
});

test('teto: um reenvio por build, com a consulta antes, no máximo 5 builds; abrir de novo no mesmo build e 30 dias de passagens não reenviam',async()=>{
 const f=filaPorBuild(),s=servidor(),f0=f.primeira();
 const it=await enfileirarMeta(f0,{metaId:uuid(1)});
 // O seguinte espera explicitamente pela recusa (não é composto com ela).
 const seguinte=await enfileirarMeta(f0,{metaId:uuid(1),de:'Depois',para:'Outra',dependencias:[it.id]});
 f.editar(it.id,i=>recusado(i));await f0.fechar();
 for(let n=1;n<=8;n++){
  const build='B'+n;
  // Duas aberturas do sistema e trinta dias de passagens em cada build.
  for(const abertura of [1,2]){
   const fila=await f.abrir(build);
   for(let dia=0;dia<30;dia++){
    await passagem(fila,s);
    const espera=atrasoProximaPassagem(await fila.listar(CONTA),f.relogio.agora);
    assert.equal(espera,null,`${build}, abertura ${abertura}, dia ${dia}: recusado de novo, nada fica agendado`);
    f.relogio.agora+=DIA;
   }
  }
  const d=f.ler(it.id),gastos=Math.min(n,LIMITE_REENVIOS_VERSAO);
  assert.deepEqual([d.estado,d.proximaTentativa,d.id,d.pedido,d.checksum],['bloqueado_validacao',MAX,it.id,it.id,it.checksum],build);
  assert.deepEqual(d.reenvioVersao.reenvios,gastos,build);
  assert.equal(d.reenvioVersao.versao,'B'+gastos,'o marcador guarda o último build que reenviou');
  assert.deepEqual(s.passos,Array.from({length:gastos},()=>['consulta:'+it.id,'envio:'+it.id]).flat(),build+': consulta antes de cada reenvio, um por build');
  assert.equal(f.ler(seguinte.id).estado,'pendente_local','o seguinte do mesmo registro continua esperando');
 }
 // Depois do teto, só pela tela: o pedido continua em revisão, com o original e a carga intactos.
 assert.deepEqual(f.ler(it.id).original,it.original);
 await f.fila().fechar();
});

test('build novo com o servidor corrigido: o mesmo pedido passa e libera o seguinte do mesmo registro',async()=>{
 const f=filaPorBuild(),s=servidor(),f0=f.primeira();
 const it=await enfileirarMeta(f0,{metaId:uuid(2)});
 f.editar(it.id,i=>recusado(i,{reenvioVersao:{versao:'B0'}}));
 const seguinte=await enfileirarMeta(f0,{metaId:uuid(2),de:'Depois',para:'Outra',dependencias:[it.id]});
 await f0.fechar();
 // Mesmo build da recusa: nada.
 let fila=await f.abrir('B0');await passagem(fila,s);
 assert.deepEqual([f.ler(it.id).estado,s.passos],['bloqueado_validacao',[]]);
 s.aceita=true;
 fila=await f.abrir('B1');
 assert.deepEqual([f.ler(it.id).estado,f.ler(it.id).reenvioVersao],['resultado_desconhecido',{versao:'B1',reenvios:1,em:f.relogio.agora}]);
 s.opcoes.preparar=async()=>({operacoes:[{table:'integracao_metas',key:{id:uuid(2)},changes:{titulo:'Outra'}}],antes:{},depois:{}});
 await passagem(fila,s);
 assert.deepEqual([f.ler(it.id).estado,f.ler(seguinte.id).estado],['confirmado','confirmado']);
 assert.deepEqual(s.passos,['consulta:'+it.id,'envio:'+it.id,'envio:'+seguinte.id],'o seguinte nunca saiu: não consulta');
 await fila.fechar();
});

test('recibo já no servidor encerra sem reenviar; consulta sem resposta não reenvia',async()=>{
 for(const [recibo,esperado] of [[{aliases:{}},'confirmado'],[undefined,'resultado_desconhecido']]){
  const f=filaPorBuild(),s=servidor(),f0=f.primeira(),it=await enfileirarMeta(f0,{metaId:uuid(3)});
  f.editar(it.id,i=>recusado(i));await f0.fechar();
  s.recibo=recibo;s.aceita=true;
  const fila=await f.abrir('B1');await passagem(fila,s);
  assert.deepEqual([f.ler(it.id).estado,s.passos.filter(p=>p.startsWith('envio')).length],[esperado,0],String(recibo));
  await fila.fechar();
 }
});

test('a correção que espera atrás da recusa é composta, não reenviada: o reenvio por versão não alcança o pedido composto',async()=>{
 const f=filaPorBuild(),f0=f.primeira();
 const recusa=await enfileirarMeta(f0,{metaId:uuid(4),de:'A',para:'B'});
 f.editar(recusa.id,i=>recusado(i));
 const correcao=await enfileirarMeta(f0,{metaId:uuid(4),de:'B',para:'C'});
 await f0.fechar();
 const fila=await f.abrir('B1');
 assert.deepEqual([f.ler(recusa.id).estado,f.ler(recusa.id).reenvioVersao],['bloqueado_validacao',undefined],'abrir em build novo não rearma: a composição vai consultar e compor');
 assert.equal(f.ler(correcao.id).estado,'pendente_local');
 // Sem a correção (descartada, por exemplo), a recusa volta a ganhar a tentativa do build.
 f.editar(correcao.id,i=>{i.estado='dispensado';});
 await f.abrir('B2');
 assert.deepEqual([f.ler(recusa.id).estado,f.ler(recusa.id).reenvioVersao.versao],['resultado_desconhecido','B2']);
 await f.fila().fechar();
});

test('uma recusa gravada por este código guarda o build que a viu; só outro build reenvia',async()=>{
 const f=filaPorBuild(),s=servidor(),f0=f.primeira(),it=await enfileirarMeta(f0,{metaId:uuid(5)});
 // Primeira saída do pedido, recusada pelo servidor no build B3.
 f.editar(it.id,i=>Object.assign(i,{payload:[{table:'integracao_metas',key:{id:uuid(5)},changes:{titulo:'x'}}],preparado:{antes:{},depois:{}},fase:'envio'}));
 await f0.fechar();
 let fila=await f.abrir('B3');
 await passagem(fila,s);
 assert.deepEqual([f.ler(it.id).estado,f.ler(it.id).reenvioVersao,s.passos.filter(p=>p.startsWith('envio')).length],['bloqueado_validacao',{versao:'B3'},1]);
 fila=await f.abrir('B3');await passagem(fila,s);
 assert.equal(s.passos.filter(p=>p.startsWith('envio')).length,1,'mesmo build: nenhum reenvio');
 fila=await f.abrir('B4');await passagem(fila,s);
 assert.equal(s.passos.filter(p=>p.startsWith('envio')).length,2,'build novo: um reenvio');
 assert.deepEqual(f.ler(it.id).reenvioVersao,{versao:'B4',reenvios:1,em:f.relogio.agora});
 await fila.fechar();
});

test('conflito PT409 comprovado no envio, com ou sem junções automáticas gastas, nunca é rearmado por build (fica com a junção do PEND-11)',async()=>{
 const f=filaPorBuild(),f0=f.primeira();
 const gasto=await enfileirarMeta(f0,{metaId:uuid(6)}),novo=await enfileirarMeta(f0,{metaId:uuid(7)});
 for(const [it,extra] of [[gasto,{conciliacaoAutomatica:{em:1,tentativas:3}}],[novo,{}]])
  f.editar(it.id,i=>Object.assign(recusado(i),{estado:'bloqueado_conflito',erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}},extra));
 const antes=[f.ler(gasto.id),f.ler(novo.id)];
 await f0.fechar();
 for(let n=1;n<=7;n++){await f.abrir('B'+n);f.relogio.agora+=DIA;}
 assert.deepEqual([f.ler(gasto.id),f.ler(novo.id)],antes);
 await f.fila().fechar();
});
