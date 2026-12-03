// PEND-24 (decisão D7): o aparelho guarda a sessão para renovar sozinho e
// reabrir conectado; abas do mesmo aparelho não reusam token já trocado.
// Somente dados fictícios; nenhuma rede real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {definirSessao,requisicao,temSessao,estadoSessao,lerSessaoGuardada,guardarSessaoAtual,esquecerSessaoGuardada,restaurarSessaoGuardada} from '../src/dados-compartilhados.js';

const memoria=new Map();
globalThis.localStorage={getItem:k=>memoria.has(k)?memoria.get(k):null,setItem:(k,v)=>memoria.set(k,String(v)),removeItem:k=>memoria.delete(k)};
const sessao=(id,n=1,expires_in=3600)=>({user:{id},access_token:`acesso-${id}-${n}`,refresh_token:`renova-${id}-${n}`,expires_in});
async function comFetch(fn,corpo){const original=global.fetch;global.fetch=fn;try{return await corpo();}finally{global.fetch=original;definirSessao(null);memoria.clear();}}

test('guardar, ler e esquecer a sessão do aparelho',async()=>{
 await comFetch(async()=>Response.json([]),async()=>{
  definirSessao(sessao('A'));assert.equal(lerSessaoGuardada(),null,'só guarda depois de confirmar a conta');
  guardarSessaoAtual();const g=lerSessaoGuardada();
  assert.equal(g.conta,'A');assert.equal(g.refresh_token,'renova-A-1');assert.ok(g.expires_at>Date.now());
  definirSessao(null);assert.ok(lerSessaoGuardada(),'fechar a sessão da aba não apaga a do aparelho');
  esquecerSessaoGuardada();assert.equal(lerSessaoGuardada(),null);
 });
});

test('ao abrir: token ainda válido é usado sem rede; vencido é renovado e guardado de novo',async()=>{
 let pedidos=[];
 await comFetch(async(url,op)=>{pedidos.push(JSON.parse(op.body).refresh_token);return Response.json(sessao('A',2));},async()=>{
  definirSessao(sessao('A'));guardarSessaoAtual();definirSessao(null);
  const dados=await restaurarSessaoGuardada();assert.equal(dados.user.id,'A');assert.equal(temSessao(),true);assert.deepEqual(pedidos,[]);
  assert.equal(await restaurarSessaoGuardada({conta:'B'}),null,'outra conta não usa esta sessão');
  definirSessao(sessao('A',1,-1));guardarSessaoAtual();definirSessao(null);
  await restaurarSessaoGuardada({conta:'A'});
  assert.deepEqual(pedidos,['renova-A-1']);assert.equal(lerSessaoGuardada().refresh_token,'renova-A-2');
 });
});

test('servidor recusa a sessão guardada: ela é esquecida; falta de rede a mantém',async()=>{
 await comFetch(async()=>new Response('{}',{status:400}),async()=>{
  definirSessao(sessao('A',1,-1));guardarSessaoAtual();definirSessao(null);
  assert.equal(await restaurarSessaoGuardada(),null);assert.equal(lerSessaoGuardada(),null);assert.equal(temSessao(),false);
 });
 await comFetch(async()=>{throw new TypeError('Failed to fetch');},async()=>{
  definirSessao(sessao('A',1,-1));guardarSessaoAtual();definirSessao(null);
  await assert.rejects(restaurarSessaoGuardada(),TypeError);assert.ok(lerSessaoGuardada());
 });
});

test('aba com token já trocado por outra aba adota a sessão nova em vez de reusar o antigo',async()=>{
 const usados=[];
 await comFetch(async(url,op)=>{
  if(String(url).includes('/auth/')){usados.push(JSON.parse(op.body).refresh_token);return Response.json(sessao('A',9));}
  return Response.json([{ok:op?.headers?.Authorization}]);
 },async()=>{
  // Esta aba: sessão 1 perto de vencer. Outra aba já renovou: o aparelho guarda a sessão 2.
  definirSessao(sessao('A',1,30));
  memoria.set('integracao-sessao-aparelho',JSON.stringify({conta:'A',access_token:'acesso-A-2',refresh_token:'renova-A-2',expires_at:Date.now()+3600_000,em:Date.now()}));
  const r=await requisicao('profiles');
  assert.deepEqual(usados,[],'nenhum token reusado');assert.equal(r[0].ok,'Bearer acesso-A-2');
  // Guardada também perto de vencer: renova com a mais nova (2), nunca com a 1 desta aba.
  definirSessao(sessao('A',1,30));
  memoria.set('integracao-sessao-aparelho',JSON.stringify({conta:'A',access_token:'acesso-A-2',refresh_token:'renova-A-2',expires_at:Date.now()+30_000,em:Date.now()}));
  await requisicao('profiles');
  assert.deepEqual(usados,['renova-A-2']);assert.equal(lerSessaoGuardada().refresh_token,'renova-A-9');
 });
});

test('renovação recusada esquece a sessão guardada e pede nova entrada',async()=>{
 await comFetch(async url=>String(url).includes('/auth/')?new Response('{}',{status:401}):Response.json([]),async()=>{
  definirSessao(sessao('A',1,30));guardarSessaoAtual();
  await assert.rejects(requisicao('profiles'),{code:'SESSAO_EXPIRADA'});
  assert.equal(estadoSessao(),'invalida');assert.equal(lerSessaoGuardada(),null);
 });
});

test('tela: entra sozinho ao abrir, reentrada na mesma tela e saída esquece a sessão',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(app,/const dados = await restaurarSessaoGuardada\(\); if \(dados\) await entrar\(await perfilDaSessaoERP\(dados\)\);/);
 assert.match(app,/\{!AMBIENTE\.DEMO && <ReentradaSessao usuario=\{usuario\} \/>\}/);
 assert.match(app,/if \(dados\.user\?\.id !== conta\) throw new Error\("Entre com a mesma conta desta tela/);
 assert.match(app,/esquecerSessaoGuardada\(\); compartilhado\.close\(\); setUsuarioId\(null\); setAviso\("Sessão encerrada depois de 2 horas sem uso/);
 assert.match(app,/esquecerSessaoGuardada\(\); compartilhado\.close\(\);\n    setUsuarioId\(null\); setMenuAberto\(false\)/);
 assert.match(app,/if \(p\.ativo === false\) \{ esquecerSessaoGuardada\(\);/);
});
