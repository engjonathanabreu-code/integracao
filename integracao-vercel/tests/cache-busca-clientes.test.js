import test from 'node:test';
import assert from 'node:assert/strict';
import {definirSessao,lerIndiceClientes,obterIndiceClientes,invalidarIndiceClientes,gravarOperacoes} from '../src/dados-compartilhados.js';
const entrar=id=>definirSessao({user:{id},access_token:id,expires_in:3600});
test('reuses completed and concurrent directory requests; refreshes after expiry and explicit invalidation',async()=>{
 const fetchOriginal=global.fetch,now=Date.now;let requests=0,time=1000000;
 global.fetch=async()=>{requests++;return Response.json([]);};Date.now=()=>time;entrar('a');
 try{
  const [a,b]=await Promise.all([lerIndiceClientes(),lerIndiceClientes()]);assert.strictEqual(a,b);assert.equal(requests,2);
  assert.strictEqual(await lerIndiceClientes(),a);assert.strictEqual(obterIndiceClientes(),a);assert.equal(requests,2);
  entrar('a');await lerIndiceClientes();assert.equal(requests,2,'token renewal preserves cache');
  time+=300001;assert.strictEqual(obterIndiceClientes(),a,'stale data immediately available during refresh');await lerIndiceClientes();assert.equal(requests,4);
  // VIZ-C9: after invalidation the previous list stays visible, but the next lookup always reads again.
  const atual=obterIndiceClientes();invalidarIndiceClientes();assert.strictEqual(obterIndiceClientes(),atual,'previous list kept while the new one loads');const c=await lerIndiceClientes();assert.equal(requests,6);assert.notStrictEqual(c,atual);assert.strictEqual(obterIndiceClientes(),c);
  await gravarOperacoes([{table:'integracao_moradores'}],'test');assert.strictEqual(obterIndiceClientes(),c);await lerIndiceClientes();assert.equal(requests,9,'a write (1 request) still forces a fresh read (2)');
 }finally{global.fetch=fetchOriginal;Date.now=now;definirSessao(null);}
});
test('logout and account switch cannot repopulate the new session from an old request',async()=>{
 const original=global.fetch;let release;
 global.fetch=async()=>{await new Promise(resolve=>{release ||= [];release.push(resolve);});return Response.json([]);};entrar('a');
 try{
  const pending=lerIndiceClientes();definirSessao(null);entrar('b');release.forEach(r=>r());await assert.rejects(pending,/sessão da busca mudou/);assert.equal(obterIndiceClientes(),null);
  global.fetch=async()=>Response.json([]);await lerIndiceClientes();assert(obterIndiceClientes());definirSessao(null);assert.equal(obterIndiceClientes(),null);await assert.rejects(lerIndiceClientes(),/Entre novamente/);
 }finally{global.fetch=original;definirSessao(null);}
});
test('failed requests can retry instead of retaining a rejected promise',async()=>{
 const original=global.fetch;entrar('a');global.fetch=async()=>{throw new Error('offline');};
 try{await assert.rejects(lerIndiceClientes(),/offline/);global.fetch=async()=>Response.json([]);assert.deepEqual(await lerIndiceClientes(),{clientes:[],complementos:[]});}
 finally{global.fetch=original;definirSessao(null);}
});

test('realtime invalidation during loading automatically refreshes and coalesces concurrent searches',async()=>{
 const original=global.fetch;const releases=[];let requests=0;entrar('a');
 global.fetch=async url=>{
  const n=++requests;
  if(n<=2)await new Promise(resolve=>releases.push(resolve));
  return Response.json(url.includes('/fin_receb_clientes?')?[{id:n<=2?'old':'valdir',nome:n<=2?'Nome anterior':'Valdir Bernardes',codigo:'ILH03_0896'}]:[]);
 };
 try{
  const first=lerIndiceClientes();assert.equal(requests,2);
  invalidarIndiceClientes();invalidarIndiceClientes();invalidarIndiceClientes();
  const second=lerIndiceClientes();assert.strictEqual(first,second,'notifications retain one in-flight job');
  releases.forEach(r=>r());
  const [a,b]=await Promise.all([first,second]);
  assert.strictEqual(a,b);assert.equal(requests,4,'one fresh reload after coalesced notifications');
  assert.equal(a.clientes[0].nome,'Valdir Bernardes');assert.strictEqual(obterIndiceClientes(),a);
 }finally{global.fetch=original;definirSessao(null);}
});
test('continuous realtime changes do not starve search or cache a superseded read',async()=>{
 const original=global.fetch;let requests=0,churn=true;entrar('a');
 global.fetch=async()=>{requests++;if(churn)invalidarIndiceClientes();return Response.json([]);};
 try{
  assert.deepEqual(await lerIndiceClientes(),{clientes:[],complementos:[]});
  assert.equal(requests,6);assert.equal(obterIndiceClientes(),null);
  churn=false;await lerIndiceClientes();assert.equal(requests,8);assert(obterIndiceClientes());
 }finally{global.fetch=original;definirSessao(null);}
});
test('completion of an old session cannot clear the new account in-flight request',async()=>{
 const original=global.fetch;const a=[],b=[];entrar('a');
 global.fetch=async(url,options)=>{
  const account=options.headers.Authorization.endsWith('a')?'a':'b';
  await new Promise(resolve=>(account==='a'?a:b).push(resolve));
  return Response.json([]);
 };
 try{
  const old=lerIndiceClientes();const rejected=assert.rejects(old,/sessão da busca mudou/);
  entrar('b');const fresh=lerIndiceClientes();a.forEach(r=>r());await rejected;
  assert.strictEqual(lerIndiceClientes(),fresh);b.forEach(r=>r());await fresh;assert(obterIndiceClientes());
 }finally{global.fetch=original;definirSessao(null);}
});
test('desempenho: aviso com ids corrige só essas linhas do índice, sem reler tudo',async()=>{
 const {corrigirIndiceClientes,corrigirLinhasIndice,versaoIndiceClientes}=await import('../src/dados-compartilhados.js');
 const original=global.fetch,urls=[];entrar('a');
 const c1='11111111-1111-4111-8111-111111111111',c2='22222222-2222-4222-8222-222222222222';
 const ficha=(registro_id,referencia_id,nome)=>({registro_id,referencia_id,nome,nomeConjuge:null,tipoPessoa:'PF',municipioId:'m1',remessaId:null,nucleoId:'n1',codigo:'X',arquivamento:null});
 try{
  global.fetch=async url=>{urls.push(String(url));return Response.json(String(url).includes('/fin_receb_clientes?')?[{id:c1,nome:'A'},{id:c2,nome:'B'}]:[ficha('p1',c1,'A'),ficha('p2',c2,'B'),ficha('p3',null,'C')]);};
  const antes=await lerIndiceClientes();assert.equal(urls.length,2);
  const v=versaoIndiceClientes();urls.length=0;
  // p2 foi renomeada; p3 sumiu (apagada ou oculta pela RLS).
  global.fetch=async url=>{urls.push(String(url));const u=decodeURIComponent(String(url));
   if(u.includes('/fin_receb_clientes?'))return Response.json([{id:c2,nome:'B novo'}]);
   if(u.includes('registro_id=in.'))return Response.json([ficha('p2',c2,'B novo')]);
   return Response.json([ficha('p2',c2,'B novo')]);};
  assert.equal(await corrigirIndiceClientes([c2,'p3']),true);
  assert.equal(urls.length,3,'só as linhas avisadas');assert.ok(urls.every(u=>u.includes('=in.')));
  const depois=obterIndiceClientes();assert.notStrictEqual(depois,antes);assert.ok(versaoIndiceClientes()>v);
  assert.deepEqual(depois.clientes.map(c=>c.nome),['A','B novo']);
  assert.deepEqual(depois.complementos.map(f=>[f.registro_id,f.dados.requerente.nome]),[['p1','A'],['p2','B novo']]);
  urls.length=0;assert.strictEqual(await lerIndiceClientes(),depois);assert.equal(urls.length,0,'busca seguinte usa o índice corrigido');
  // Sem ids, ou falha na leitura: volta a invalidar como antes.
  global.fetch=async()=>{throw new Error('offline');};
  assert.equal(await corrigirIndiceClientes(['p1']),false);
  global.fetch=async url=>{urls.push(String(url));return Response.json([]);};urls.length=0;await lerIndiceClientes();assert.equal(urls.length,2,'falha na correção força leitura completa');
  assert.equal(await corrigirIndiceClientes(null),false);urls.length=0;await lerIndiceClientes();assert.equal(urls.length,2);
  // Função pura: linha nova vai para o fim, ordem das outras se mantém.
  assert.deepEqual(corrigirLinhasIndice({clientes:[{id:'a'},{id:'b'}],complementos:[]},['z'],[{id:'z'}],[]).clientes.map(c=>c.id),['a','b','z']);
 }finally{global.fetch=original;definirSessao(null);}
});
