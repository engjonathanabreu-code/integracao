import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/resumo-moradores.js';
const response=()=>({headers:{},code:0,body:null,setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(v){this.body=v;return this;}});
test('summary API rejects unauthenticated and unsupported requests before fetching',async()=>{for(const req of [{method:'POST',headers:{}},{method:'GET',headers:{authorization:'Bearer fake'}}]){const res=response();await handler(req,res);assert([401,405].includes(res.code));assert.equal(res.headers['Cache-Control'],'private, no-store');}});
test('summary API forwards only caller credentials and fetches every page',async()=>{
 const old=global.fetch,seen=[];global.fetch=async(url,o)=>{seen.push({auth:o.headers.Authorization,...JSON.parse(o.body)});const inicio=JSON.parse(o.body).inicio;return Response.json({revisao:'fixture-revision',clientes:[],complementos:Array.from({length:Math.min(500,1001-inicio)},(_,i)=>({colecao:'processos',registro_id:`fixture-${inicio+i}`,dados:{}})),total:inicio===0?1001:null});};
 try{const res=response();await handler({method:'POST',headers:{authorization:'Bearer caller-fixture'},body:{contexto:{nucleos:[]}}},res);assert.equal(res.code,200);assert.ok(Array.isArray(res.body.resumo));assert.deepEqual(seen.map(p=>p.inicio).sort((a,b)=>a-b),[0,500,1000]);assert(seen.every(p=>p.auth==='Bearer caller-fixture'&&(p.inicio===0?p.revisao===null:p.revisao==='fixture-revision')));}finally{global.fetch=old;}
});
test('summary API reports upstream failure without returning an empty successful dashboard',async()=>{const old=global.fetch;global.fetch=async()=>Response.json({message:'private detail'}, {status:500});try{const res=response();await handler({method:'POST',headers:{authorization:'Bearer caller-fixture'},body:{contexto:{nucleos:[]}}},res);assert.equal(res.code,503);assert(!JSON.stringify(res.body).includes('private detail'));}finally{global.fetch=old;}});

test('summary rejects same-count replacement between pages',async()=>{const old=global.fetch;global.fetch=async(u,o)=>{const {inicio}=JSON.parse(o.body);return Response.json({revisao:inicio?'changed':'original',clientes:[],complementos:Array.from({length:inicio?1:500},(_,i)=>({colecao:'processos',registro_id:String(inicio+i),dados:{}})),total:inicio?null:501});};try{const r=response();await handler({method:'POST',headers:{authorization:'Bearer fixture'},body:{contexto:{nucleos:[]}}},r);assert.equal(r.code,409);}finally{global.fetch=old;}});
test('BD-C2: summary API reads clients in pages of 500 and falls back to the previous contract on 404',async()=>{
 const old=global.fetch;
 const clientes=Array.from({length:1203},(_,i)=>({id:'c'+String(i).padStart(4,'0'),municipio_id:'m',nome:'Pessoa fictícia'}));
 const complementos=Array.from({length:600},(_,i)=>({colecao:'processos',registro_id:'r'+String(i).padStart(4,'0'),dados:{}}));
 try{
  let seen=[];
  global.fetch=async(u,o)=>{const p=JSON.parse(o.body);seen.push(p);return Response.json({revisao:'rev',clientes:clientes.slice(p.inicio,p.inicio+500),complementos:complementos.slice(p.inicio,p.inicio+500),total:p.inicio?null:600,total_clientes:p.inicio?null:1203});};
  let res=response();await handler({method:'POST',headers:{authorization:'Bearer fixture'},body:{contexto:{nucleos:[]}}},res);
  assert.equal(res.code,200);assert.deepEqual(seen.map(p=>p.inicio).sort((a,b)=>a-b),[0,500,1000]);assert(seen.every(p=>p.clientes_paginados===true));
  // A page with fewer clients than announced is never summarized as complete.
  global.fetch=async(u,o)=>{const p=JSON.parse(o.body);return Response.json({revisao:'rev',clientes:clientes.slice(p.inicio,p.inicio+(p.inicio===1000?100:500)),complementos:complementos.slice(p.inicio,p.inicio+500),total:p.inicio?null:600,total_clientes:p.inicio?null:1203});};
  res=response();await handler({method:'POST',headers:{authorization:'Bearer fixture'},body:{contexto:{nucleos:[]}}},res);assert.equal(res.code,502);
  seen=[];
  global.fetch=async(u,o)=>{const p=JSON.parse(o.body);seen.push(p);if(p.clientes_paginados)return Response.json({code:'PGRST202'},{status:404});return Response.json({revisao:'rev',clientes:p.inicio?[]:clientes,complementos:complementos.slice(p.inicio,p.inicio+500),total:p.inicio?null:600});};
  res=response();await handler({method:'POST',headers:{authorization:'Bearer fixture'},body:{contexto:{nucleos:[]}}},res);
  assert.equal(res.code,200);assert.deepEqual(seen.map(p=>[p.inicio,!!p.clientes_paginados]),[[0,true],[0,false],[500,false]]);
 }finally{global.fetch=old;}
});
