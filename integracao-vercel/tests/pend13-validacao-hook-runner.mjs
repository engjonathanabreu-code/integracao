// PEND-13: hook real. Uma gravação que o validador recusa não entra na fila, a tela
// volta ao valor anterior e o formulário recebe o erro como "não enviado".
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../package.json',import.meta.url));
const {parseHTML}=require('linkedom');
const {window}=parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const cache=new Map();
const localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
Object.assign(globalThis,{window,document:window.document,location:new URL('http://localhost/?cenario=concorrente-independente&diario'),localStorage,HTMLElement:window.HTMLElement,CustomEvent:window.CustomEvent});
Object.defineProperty(globalThis,'navigator',{value:{onLine:false,userAgent:'Node isolated test'},configurable:true});
window.localStorage=localStorage;window.location=globalThis.location;document.visibilityState='visible';
globalThis.fetch=(...args)=>window.fetch(...args);
await import(process.argv[2]);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<100&&!window.syncHarness?.ready;i++)await wait(30);
let h=window.syncHarness;assert.ok(h?.ready,'hook ready');
const fila=globalThis.filaTeste;
assert.ok(h.db.metas.length,'fixture com meta');
const statusAntes=h.db.metas[0].status;
const entrada=()=>({id:crypto.randomUUID(),data:new Date().toISOString(),acao:'Meta editada',usuarioId:h.db.usuarios[0].id,usuario:'Equipe Teste',setor:'comercial'});
const medir=async p=>{try{await p;return {};}catch(erro){return {erro};}};
// Status que o banco recusa: nada na fila, a tela volta e o erro diz o campo.
let r=await medir(h.sync.mutateConfirmed(d=>{d.metas[0].status='Feito';return d;},entrada(),{permitirOffline:true}));
assert.equal(r.erro?.code,'VALIDACAO_LOCAL');assert.equal(r.erro?.naoEnviada,true);
assert.match(r.erro.message,/^Status da meta: escolha/);
assert.equal(fila.chamadas,1,'o hook pediu a validação ao diário');assert.equal(fila.itens.length,0);
await wait(50);h=window.syncHarness;
assert.equal(h.db.metas[0].status,statusAntes,'a tela volta ao valor anterior');
assert.match(h.sync.error,/^Status da meta/);
// Mesmo caminho pelo mutate simples (telas sem confirmação).
assert.throws(()=>h.sync.mutate(d=>{d.metas[0].status='';return d;}),{code:'VALIDACAO_LOCAL'});
await wait(50);h=window.syncHarness;assert.equal(h.db.metas[0].status,statusAntes);assert.equal(fila.itens.length,0);
// Valor aceito: entra na fila normalmente.
r=await medir(h.sync.mutateConfirmed(d=>{d.metas[0].status='Concluído';return d;},entrada(),{permitirOffline:true}));
assert.equal(r.erro?.segundoPlano,true,String(r.erro?.code));assert.equal(fila.itens.length,1);
console.log(JSON.stringify({ok:true,itens:fila.itens.length}));
process.exit(0);
