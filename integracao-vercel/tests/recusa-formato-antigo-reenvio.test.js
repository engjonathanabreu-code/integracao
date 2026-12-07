// Aparelho com 23514 em "processos" parado desde 10/11/2026 (visto em 07/12/2026).
// O aplicativo daquele dia gravava a recusa só como {status, codigo}: sem a
// regra, sem a fase e sem a marca de recusa comprovada, e deixava a fase do item
// em "preparacao" mesmo depois do envio. As retomadas criadas depois (espelho do
// status do CRM em 30/11, CPF/CNPJ conferido só quando muda em 02/12, reenvio a
// cada build) exigem a marca nova, então esse item nunca foi reenviado, mesmo
// com o servidor já corrigido. Agora a recusa do formato antigo entra no reenvio
// por build: o mesmo pedido, com a consulta do recibo antes; se o servidor
// recusar de novo, o motivo passa a ficar guardado no formato atual.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {abrirFilaIntencoes,processarIntencao} from '../src/fila-intencoes.js';
import {podeReenviarPorVersao,recusaFormatoAntigo,revisaoDeRecusa,LIMITE_REENVIOS_VERSAO} from '../src/estado-sincronizacao.js';
import {criarIndexedDBMemoria} from './apoio-indexeddb-memoria.js';
import {CONTA,enfileirarMeta,erroCom} from './apoio-sync-fila.js';

const MAX=Number.MAX_SAFE_INTEGER;
// Como o código de 10/11/2026 deixava o item recusado no envio.
const antigo=(i,extra={})=>Object.assign(i,{estado:'bloqueado_validacao',fase:'preparacao',payload:[{table:'integracao_metas',key:{id:i.original.intencao.edicoes[0].id},changes:{titulo:'x'}}],
 preparado:{antes:{},depois:{}},tentativas:1,falhas:1,enviadoEm:900_000,proximaTentativa:MAX,erro:{status:400,codigo:'23514'}},extra);

test('regra pura: só a recusa 400/422 do formato antigo, de pedido que saiu do aparelho',()=>{
 const base={id:'a',pedido:'a',estado:'bloqueado_validacao',fase:'preparacao',payload:[{table:'t'}],tentativas:1,enviadoEm:1,proximaTentativa:MAX,
  erro:{status:400,codigo:'23514'},original:{modulo:'processos',preparar:true,intencao:{edicoes:[]}}};
 assert.equal(recusaFormatoAntigo(base),true);
 // Era por isto que ficava parado: a revisão de recusa e o reenvio não o reconheciam.
 assert.equal(revisaoDeRecusa(base),false);
 assert.equal(podeReenviarPorVersao(base,'B1',10),true);
 assert.equal(podeReenviarPorVersao({...base,erro:{status:422,codigo:'P0001'}},'B1',10),true);
 const negados={
  'sessão (401)':{...base,erro:{status:401,codigo:'PGRST301'}},'permissão (403)':{...base,erro:{status:403,codigo:'42501'}},'registro ausente (404)':{...base,erro:{status:404,codigo:'PGRST116'}},
  'sem resposta do servidor':{...base,erro:{status:null,codigo:'TRANSPORTE'}},'nunca enviado':{...base,enviadoEm:undefined,tentativas:0},'sem carga':{...base,payload:null},
  'com recibo':{...base,recibo:{aliases:{}}},'em reserva':{...base,leaseAte:11},'conflito':{...base,estado:'bloqueado_conflito',erro:{status:409,codigo:'PT409'}},
  'rascunho do protocolo antigo':{...base,original:{...base.original,legado:true}},'falha de versão':{...base,erro:{status:400,codigo:'42703'}},
  'já reenviado por este build':{...base,reenvioVersao:{versao:'B1',reenvios:1}},'teto de builds':{...base,reenvioVersao:{versao:'B0',reenvios:LIMITE_REENVIOS_VERSAO}},
 };
 for(const [nome,item] of Object.entries(negados))assert.equal(podeReenviarPorVersao(item,'B1',10),false,nome);
 // Formato atual não é "antigo": continua pelas regras de sempre.
 assert.equal(recusaFormatoAntigo({...base,erro:{status:400,codigo:'23514',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}}),false);
 assert.equal(recusaFormatoAntigo({...base,erro:undefined}),false);
});

function ambiente(){
 const mem=criarIndexedDBMemoria(),relogio={agora:1_000_000},nome='fila-formato-antigo-'+Math.random().toString(36).slice(2);
 let aberta=null;
 const abrir=async build=>{if(aberta)await aberta.fechar();aberta=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:build});await aberta.listar(CONTA);return aberta;};
 const s={passos:[],aceita:false};
 s.opcoes={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null,preparar:async()=>assert.fail('o pedido já saiu do aparelho: não é preparado de novo'),
  consultarRecibo:async i=>{s.passos.push('consulta:'+i.pedido);return null;},
  enviar:async i=>{s.passos.push('envio:'+i.pedido);if(!s.aceita)throw erroCom('new row for relation "fin_receb_clientes" violates check constraint "fin_receb_clientes_cpf_cnpj_tamanho_check"',{code:'23514',status:400});return {aliases:{}};},reler:async()=>{}};
 const passagem=async fila=>{for(let n=0;n<10;n++){let r;try{r=await processarIntencao(fila,s.opcoes);}catch{r=true;}if(!r)return;}};
 return {mem,relogio,abrir,s,passagem,ler:id=>mem.ler(nome,CONTA,id),editar:(id,fn)=>mem.editar(nome,CONTA,id,fn)};
}

test('servidor já corrigido: o build novo reenvia o mesmo pedido, com a consulta do recibo antes, e ele grava',async()=>{
 const a=ambiente(),f0=await a.abrir('B0'),i=await enfileirarMeta(f0);
 await a.editar(i.id,antigo);
 // O mesmo build de antes não mexe (a fila reaberta por ele continua em revisão).
 const f1=await a.abrir('B1');
 assert.equal((await a.ler(i.id)).estado,'resultado_desconhecido','o build novo recoloca o item na fila');
 a.s.aceita=true;await a.passagem(f1);
 assert.deepEqual(a.s.passos,['consulta:'+i.pedido,'envio:'+i.pedido],'consulta o recibo antes de reenviar o mesmo pedido');
 const fim=await a.ler(i.id);
 assert.equal(fim.estado,'confirmado');assert.equal(fim.pedido,i.pedido);
});

test('servidor recusa de novo: o motivo fica guardado no formato atual e o mesmo build não reenvia em laço',async()=>{
 const a=ambiente(),f0=await a.abrir('B0'),i=await enfileirarMeta(f0);
 await a.editar(i.id,antigo);
 const f1=await a.abrir('B1');await a.passagem(f1);
 const depois=await a.ler(i.id);
 assert.equal(depois.estado,'bloqueado_validacao');
 assert.equal(depois.erro.rejeicaoConfirmada,true);assert.equal(depois.erro.fase,'envio');assert.equal(depois.erro.codigo,'23514');
 assert.equal(depois.erro.regra,'fin_receb_clientes_cpf_cnpj_tamanho_check','agora a regra recusada fica registrada');
 assert.equal(recusaFormatoAntigo(depois),false);assert.equal(revisaoDeRecusa(depois),true,'passa a ter revisão e descarte na tela');
 assert.equal(a.s.passos.filter(p=>p.startsWith('envio:')).length,1);
 // Reabrir no mesmo build não reenvia.
 const f1b=await a.abrir('B1');await a.passagem(f1b);
 assert.equal(a.s.passos.filter(p=>p.startsWith('envio:')).length,1,'um reenvio por build');
 assert.equal((await a.ler(i.id)).estado,'bloqueado_validacao');
});
