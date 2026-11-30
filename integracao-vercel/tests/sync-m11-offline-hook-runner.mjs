import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../package.json',import.meta.url));
const {parseHTML}=require('linkedom');
const {window}=parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const cache=new Map();
const localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
Object.assign(globalThis,{window,document:window.document,location:new URL('http://localhost/?cenario=concorrente-independente&diario'),localStorage,HTMLElement:window.HTMLElement,CustomEvent:window.CustomEvent});
// Sem internet desde o início: o monitor de conexão lê navigator.onLine ao carregar.
Object.defineProperty(globalThis,'navigator',{value:{onLine:false,userAgent:'Node isolated test'},configurable:true});
window.localStorage=localStorage;window.location=globalThis.location;document.visibilityState='visible';
globalThis.fetch=(...args)=>window.fetch(...args);
await import(process.argv[2]);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<100&&!window.syncHarness?.ready;i++)await wait(30);
const h=window.syncHarness;assert.ok(h?.ready,'hook ready');
const fila=globalThis.filaTeste;
let n=0;
assert.ok(h.db.metas.length,'fixture com meta');
const editar=d=>{d.metas[0].titulo=`Meta revisada ${++n}`;return d;};
const entrada=()=>({id:crypto.randomUUID(),data:new Date().toISOString(),acao:'Meta editada',usuarioId:h.db.usuarios[0].id,usuario:'Equipe Teste',setor:'comercial'});
const medir=async p=>{const t=Date.now();try{await p;return {ms:Date.now()-t};}catch(erro){return {erro,ms:Date.now()-t};}};
// Sem permitirOffline, nada muda: o formulário continua recusando sem conexão.
let r=await medir(h.sync.mutateConfirmed(editar,entrada()));
assert.equal(r.erro?.code,'SEM_CONEXAO');assert.equal(fila.itens.length,0);
// SYNC-M10/M11: com permitirOffline, entra na fila e responde já "em segundo plano".
r=await medir(h.sync.mutateConfirmed(editar,entrada(),{permitirOffline:true}));
assert.equal(r.erro?.segundoPlano,true,String(r.erro?.code));assert.ok(r.ms<2000,`esperou ${r.ms} ms`);
assert.equal(typeof r.erro.retentarConfirmacao,'function');assert.equal(fila.itens.length,1);
// Sessão ausente (entrou sem internet): mesmos dois comportamentos.
h.definirSessao(null);
r=await medir(h.sync.mutateConfirmed(editar,entrada()));
assert.equal(r.erro?.code,'SESSAO_ENCERRADA');assert.equal(fila.itens.length,1);
r=await medir(h.sync.mutateConfirmed(editar,entrada(),{permitirOffline:true}));
assert.equal(r.erro?.segundoPlano,true,String(r.erro?.code));assert.equal(fila.itens.length,2);
// Retomar o mesmo pedido continua exigindo sessão; não reaplica nem cria outra intenção.
const repetida=await medir(r.erro.retentarConfirmacao());
assert.equal(repetida.erro?.code,'SESSAO_ENCERRADA');assert.equal(fila.itens.length,2);
// Falha ao guardar no aparelho continua aparecendo como falha, nunca "em segundo plano".
fila.falhar=true;
r=await medir(h.sync.mutateConfirmed(editar,entrada(),{permitirOffline:true}));
assert.equal(r.erro?.segundoPlano,undefined);assert.equal(r.erro?.code,'PERSISTENCIA_LOCAL');
console.log(JSON.stringify({ok:true,itens:fila.itens.length}));
process.exit(0);
