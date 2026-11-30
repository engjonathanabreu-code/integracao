// BD-M8: auditoria e histórico de metas lidos só a partir da última marca nas leituras por grupo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {definirSessao,lerBase} from '../src/dados-compartilhados.js';
import {filtroIncremental,marcaDaLeitura,avancarMarca,paisNovos,MARGEM_INCREMENTAL_MS,VALIDADE_INCREMENTAL_MS} from '../src/leitura-incremental.js';
import {tabelasDosGrupos} from '../src/sincronizacao-regras.js';
import {uuid} from './apoio-sync-fila.js';

const entrar=()=>definirSessao({user:{id:uuid(900)},access_token:'token',refresh_token:'r',expires_in:3600});
const comFetch=async(fn,corpo)=>{const original=globalThis.fetch;globalThis.fetch=fn;entrar();try{return await corpo();}finally{globalThis.fetch=original;definirSessao(null);}};
const caminho=url=>{const u=new URL(String(url));return {t:u.pathname.replace(/^\/rest\/v1\//,''),q:decodeURIComponent(u.search)};};
const aud=(id,em)=>({colecao:'auditoria',registro_id:id,dados:{acao:id},criado_por:uuid(1),referencia_tabela:null,referencia_id:null,updated_at:em});

test('BD-M8: marca vem do maior instante do servidor e o filtro recua a margem',()=>{
 const agora=Date.parse('2026-11-30T12:00:00Z');
 const marca=marcaDaLeitura('integracao_auditoria',[aud('a','2026-11-30T11:00:00+00:00'),aud('b','2026-11-30T11:50:00.5+00:00'),{updated_at:'lixo'}],agora);
 assert.deepEqual(marca,{ate:'2026-11-30T11:50:00.500Z',completaEm:agora});
 assert.equal(marcaDaLeitura('integracao_auditoria',[],agora),null,'tabela vazia não tem marca: a próxima leitura é inteira');
 assert.equal(marcaDaLeitura('metas',[{updated_at:'2026-11-30T11:00:00Z'}]),null,'só tabelas de inclusão');
 const anterior={integracao_auditoria:[],_leituraIncremental:{integracao_auditoria:marca}};
 const filtro=filtroIncremental('integracao_auditoria',anterior,agora+1000);
 assert.equal(decodeURIComponent(filtro),`&updated_at=gte.${new Date(Date.parse(marca.ate)-MARGEM_INCREMENTAL_MS).toISOString()}`);
 assert.equal(filtroIncremental('integracao_auditoria',anterior,agora+VALIDADE_INCREMENTAL_MS),null,'marca vencida exige leitura inteira');
 assert.equal(filtroIncremental('integracao_auditoria',anterior,agora-1),null,'relógio que voltou não comprova marca');
 assert.equal(filtroIncremental('integracao_auditoria',{_leituraIncremental:anterior._leituraIncremental},agora),null,'sem linhas anteriores lê tudo');
 assert.equal(filtroIncremental('integracao_notificacoes',anterior,agora),null);
 assert.deepEqual(avancarMarca('integracao_auditoria',marca,[aud('c','2026-11-30T11:40:00Z')]),marca,'linha da margem não recua a marca');
 assert.deepEqual(avancarMarca('integracao_auditoria',marca,[aud('c','2026-11-30T11:59:00Z')]),{ate:'2026-11-30T11:59:00.000Z',completaEm:agora},'a validade continua a da leitura inteira');
 const M1=uuid(1),M2=uuid(2);
 assert.deepEqual(paisNovos('meta_historico',{metas:[{id:M1}]},{metas:[{id:M1},{id:M2}]}),[M2]);
 const metas=[{id:M1}];assert.deepEqual(paisNovos('meta_historico',{metas},{metas}),[],'metas não relidas: nada novo');
});

test('BD-M8: aviso da auditoria lê só o que mudou; leitura completa e marca vencida leem tudo',async()=>{
 const pedidos=[],agora=Date.now();
 const marcaEm=new Date(agora-60_000).toISOString();
 const anterior={integracao_auditoria:[aud('a','2026-11-01T10:00:00Z'),aud('b',marcaEm)],integracao_arquivos:[],integracao_notificacoes:[],
  _leituraIncremental:{integracao_auditoria:{ate:marcaEm,completaEm:agora-60_000}}};
 const r=await comFetch(async url=>{const p=caminho(url);pedidos.push(p);
  if(p.t==='integracao_auditoria')return Response.json([aud('b',marcaEm),aud('c',new Date(agora).toISOString())]);
  return Response.json([]);
 },()=>lerBase({tabelas:tabelasDosGrupos(['auxiliar']),anterior}));
 const aud1=pedidos.filter(p=>p.t==='integracao_auditoria');
 assert.equal(aud1.length,1);assert.match(aud1[0].q,/&updated_at=gte\./);
 assert.deepEqual(r.integracao_auditoria.map(x=>x.registro_id),['a','b','c'],'antigas ficam, repetidas não duplicam');
 assert.equal(r._leituraIncremental.integracao_auditoria.ate,new Date(agora).toISOString());
 assert.equal(r._leituraIncremental.integracao_auditoria.completaEm,agora-60_000);
 assert.ok(!pedidos.some(p=>p.t==='integracao_notificacoes'&&/gte/.test(p.q)),'outras tabelas do grupo continuam inteiras');
 assert.equal(anterior.integracao_auditoria.length,2,'a base anterior não é alterada');

 for(const caso of [{anterior:{...anterior,_leituraIncremental:{integracao_auditoria:{ate:marcaEm,completaEm:agora-VALIDADE_INCREMENTAL_MS-1}}}},{anterior:{...anterior,_leituraIncremental:{}}}]){
  pedidos.length=0;
  const s=await comFetch(async url=>{const p=caminho(url);pedidos.push(p);return Response.json(p.t==='integracao_auditoria'?[aud('z','2026-11-30T09:00:00Z')]:[]);},()=>lerBase({tabelas:['integracao_auditoria'],anterior:caso.anterior}));
  assert.ok(pedidos.filter(p=>p.t==='integracao_auditoria').every(p=>!/gte/.test(p.q)));
  assert.deepEqual(s.integracao_auditoria.map(x=>x.registro_id),['z'],'leitura inteira substitui (linhas apagadas somem)');
  assert.equal(s._leituraIncremental.integracao_auditoria.ate,'2026-11-30T09:00:00.000Z');
 }
});

test('BD-M8: histórico de metas incremental relê inteiro o histórico de meta que passou a ser visível',async()=>{
 const pedidos=[],agora=Date.now(),M1=uuid(1),M2=uuid(2),marcaEm=new Date(agora-30_000).toISOString();
 const h=(id,meta,em)=>({id:uuid(id),meta_id:meta,acao:'Criada',descricao:'',autor_id:uuid(9),created_at:em});
 const tabelas=tabelasDosGrupos(['metas']);
 const anterior={...Object.fromEntries(tabelas.map(t=>[t,[]])),metas:[{id:M1}],meta_historico:[h(10,M1,'2026-10-01T00:00:00Z')],
  _leituraIncremental:{meta_historico:{ate:marcaEm,completaEm:agora-30_000}}};
 const r=await comFetch(async url=>{const p=caminho(url);pedidos.push(p);
  if(p.t==='metas')return Response.json([{id:M1},{id:M2}]);
  if(p.t==='meta_historico'&&/created_at=gte/.test(p.q))return Response.json([h(11,M1,new Date(agora).toISOString())]);
  if(p.t==='meta_historico'&&/meta_id=in\./.test(p.q))return Response.json([h(20,M2,'2026-09-01T00:00:00Z')]);
  return Response.json([]);
 },()=>lerBase({tabelas,anterior}));
 const hist=pedidos.filter(p=>p.t==='meta_historico');
 assert.equal(hist.length,2);assert.match(hist[0].q,/created_at=gte\./);assert.match(hist[1].q,new RegExp(`meta_id=in\\.\\(${M2}\\)`));
 assert.deepEqual(r.meta_historico.map(x=>x.id).sort(),[uuid(10),uuid(11),uuid(20)].sort());
});

test('BD-M8: leitura completa (sem tabelas) não usa marca anterior',async()=>{
 const pedidos=[];
 const anterior={integracao_auditoria:[aud('a','2026-11-30T10:00:00Z')],_leituraIncremental:{integracao_auditoria:{ate:new Date().toISOString(),completaEm:Date.now()}}};
 const r=await comFetch(async url=>{const p=caminho(url);pedidos.push(p);
  if(p.t==='rpc/integracao_atribuicoes_contrato_ler')return Response.json({});
  if(p.t==='integracao_auditoria')return Response.json([aud('b','2026-11-30T11:00:00Z')]);
  return Response.json([]);
 },()=>lerBase({anterior}));
 assert.ok(pedidos.filter(p=>p.t.startsWith('integracao_auditoria')||p.t==='meta_historico').every(p=>!/gte/.test(p.q)));
 assert.deepEqual(r.integracao_auditoria.map(x=>x.registro_id),['b']);
 assert.equal(r._leituraIncremental.integracao_auditoria.ate,'2026-11-30T11:00:00.000Z');
});
