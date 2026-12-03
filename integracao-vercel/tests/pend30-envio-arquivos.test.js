// PEND-30: fotos em binário (convivendo com o texto antigo), pré-envio em
// paralelo e envio retomável acima de 6 MB. Dados fictícios, sem rede.
import test from 'node:test';import assert from 'node:assert/strict';
import {corpoDoArquivo,metadadosDoArquivo,metadadosTexto,bytesGuardados,tamanhoGuardado,valorDoObjeto} from '../src/formato-arquivos.js';
import {divergenciasArquivos} from '../src/arquivos-intencoes.js';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,prepararArmazenamento,preEnviarArquivos} from '../src/arquivos-compartilhados.js';
import {definirSessao,conteudoStorage,ENVIO_RETOMAVEL_BYTES} from '../src/dados-compartilhados.js';

const FOTO='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const memoria=()=>{const data=new Map();return {data,get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};};
function servidor(rotas={}){
 const chamadas=[];
 globalThis.fetch=async(url,op={})=>{
  url=String(url);chamadas.push({url,metodo:op.method||'GET',headers:op.headers||{},corpo:op.body});
  if(url.includes('/rest/v1/'))return Response.json({});
  for(const [trecho,fn] of Object.entries(rotas))if(url.includes(trecho))return fn(url,op);
  return Response.json({Key:'ok'});
 };
 return chamadas;
}
const comSessao=async fn=>{const original=globalThis.fetch;definirSessao({access_token:'fixture',expires_in:3600});try{await fn();}finally{fecharArquivos();definirSessao(null);globalThis.fetch=original;}};

test('PEND-30: foto vira binário com o tipo real; outros arquivos seguem em texto; leitura volta ao mesmo valor',async()=>{
 const c=corpoDoArquivo('integracao-foto-v4-a',FOTO);
 assert.equal(c.formato,'binario');assert.equal(c.tipo,'image/jpeg');assert.equal(c.bytes.length,13);
 assert.equal(corpoDoArquivo('integracao-kml-v1-n','<kml/>').formato,'texto');
 assert.equal(corpoDoArquivo('integracao-foto-v4-a','data:image/png;base64,AAA').formato,'texto','base64 fora do padrão: texto, sem perda');
 const {dados}=await metadadosDoArquivo('conta','integracao-foto-v4-a',FOTO);
 assert.deepEqual(Object.keys(dados).sort(),['bytes','cabecalho','chave','formato','hash','path','tipo']);
 assert.equal(dados.bytes,13);assert.equal(dados.path,'conta/'+dados.hash);
 assert.equal(valorDoObjeto(dados,bytesGuardados(dados,FOTO).buffer),FOTO);
 assert.equal(tamanhoGuardado(dados,FOTO),13);
 const texto=await metadadosTexto('conta','integracao-foto-v4-a',FOTO);
 assert.equal(texto.formato,undefined);assert.equal(texto.bytes,FOTO.length);
 assert.equal(valorDoObjeto(texto,FOTO),FOTO,'linha antiga (texto) é lida como antes');
 assert.equal(bytesGuardados(dados,'data:image/png;base64,AAAA'),null,'cabeçalho diferente não é o mesmo arquivo');
});

test('PEND-30: a confirmação aceita a linha binária ou a de texto do mesmo valor, e nada além',async()=>{
 const sent={'integracao-foto-v4-a':{key:'integracao-foto-v4-a',value:FOTO,version:'1'}};
 const bin=(await metadadosDoArquivo('conta','integracao-foto-v4-a',FOTO)).dados,txt=await metadadosTexto('conta','integracao-foto-v4-a',FOTO);
 const linha=dados=>({integracao_arquivos:[{registro_id:'integracao-foto-v4-a',dados}]});
 assert.deepEqual(await divergenciasArquivos(sent,linha(bin),'conta'),[]);
 assert.deepEqual(await divergenciasArquivos(sent,linha(txt),'conta'),[],'pedido preparado por build antigo');
 assert.equal((await divergenciasArquivos(sent,linha({...bin,hash:'x'}),'conta')).length,1);
});

test('PEND-30: o envio da foto vai em binário com Content-Type da imagem; o KML segue em texto',()=>comSessao(async()=>{
 const chamadas=servidor();
 await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},memoria());
 await agendarArquivo('integracao-foto-v4-a',FOTO);await agendarArquivo('integracao-kml-v1-n','<kml/>');
 const {operations}=await prepararArmazenamento({base:{integracao_arquivos:[]},bindings:[]},{});
 const posts=chamadas.filter(c=>c.metodo==='POST'&&c.url.includes('/storage/v1/object/integracao/'));
 const foto=posts.find(c=>c.headers['Content-Type']==='image/jpeg'),kml=posts.find(c=>c.headers['Content-Type']==='text/plain;charset=utf-8');
 assert.ok(foto&&kml);assert.equal(foto.corpo.length,13);
 assert.equal(operations.find(o=>o.key.registro_id==='integracao-foto-v4-a').changes.dados.formato,'binario');
 assert.equal(operations.find(o=>o.key.registro_id==='integracao-kml-v1-n').changes.dados.formato,undefined);
}));

test('PEND-30: pré-envio paralelo (até 3 de cada vez) dos pedidos que esperam; a preparação não envia de novo',()=>comSessao(async()=>{
 servidor();
 await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},memoria());
 const item=(n,extra={})=>({conta:'conta',id:'p'+n,estado:'pendente_local',original:{intencao:{arquivos:{['integracao-foto-v4-'+n]:{key:'integracao-foto-v4-'+n,value:`data:image/jpeg;base64,AAA${n}`,version:'v'+n}}}},...extra});
 const itens=[1,2,3,4,5,6].map(n=>item(n));
 itens.push(item(7,{payload:[{}]}),item(8,{estado:'bloqueado_conflito'}),item(9,{leaseAte:Date.now()+60000}),item(10,{conta:'outra'}),item(11,{original:{intencao:{arquivos:{x:{key:'integracao-foto-v4-1',value:'data:image/jpeg;base64,AAA1',version:'w'}}}}}));
 let ativos=0,pico=0;const enviados=[];
 const enviar=async(path)=>{ativos++;pico=Math.max(pico,ativos);await new Promise(r=>setTimeout(r,5));ativos--;if(path.endsWith('falha'))throw new Error('rede');enviados.push(path);};
 assert.equal(await preEnviarArquivos(itens,{enviar}),6);
 assert.equal(pico,3,'três envios simultâneos');
 assert.equal(new Set(enviados).size,6,'o mesmo conteúdo sobe uma vez');
 // A preparação do pedido 1 não envia de novo o que já subiu.
 const chamadas=servidor();
 await agendarArquivo('integracao-foto-v4-1','data:image/jpeg;base64,AAA1');
 await prepararArmazenamento({base:{integracao_arquivos:[]},bindings:[]},{},{'integracao-foto-v4-1':capturarArquivos()['integracao-foto-v4-1']});
 assert.equal(chamadas.filter(c=>c.url.includes('/storage/v1/object/')).length,0);
 // Falha no pré-envio não falha nada: o pedido envia na vez dele.
 assert.equal(await preEnviarArquivos([item(20)],{enviar:async()=>{throw new Error('rede');}}),0);
}));

test('PEND-30: acima de 6 MB o envio é retomável e continua de onde parou; sem o recurso, envio único',()=>comSessao(async()=>{
 const guardado=new Map(),ls=globalThis.localStorage;
 globalThis.localStorage={getItem:k=>guardado.get(k)??null,setItem:(k,v)=>guardado.set(k,String(v)),removeItem:k=>guardado.delete(k)};
 try{
  const total=ENVIO_RETOMAVEL_BYTES*2+100,bytes=new Uint8Array(total).fill(7);
  let offset=0,cair=true;
  const chamadas=servidor({
   '/storage/v1/upload/resumable/sessao':(url,op)=>{
    if(op.method==='HEAD')return new Response(null,{status:200,headers:{'Upload-Offset':String(offset)}});
    assert.equal(op.headers['Upload-Offset'],String(offset));
    if(cair&&offset>0){cair=false;throw new TypeError('rede caiu');}
    offset+=op.body.length;return new Response(null,{status:204,headers:{'Upload-Offset':String(offset)}});
   },
   '/storage/v1/upload/resumable':(url,op)=>{
    assert.equal(op.headers['Upload-Length'],String(total));
    assert.match(op.headers['Upload-Metadata'],/^bucketName aW50ZWdyYWNhbw==,objectName /);
    return new Response(null,{status:201,headers:{Location:'https://erp.exemplo/storage/v1/upload/resumable/sessao'}});
   }});
  await assert.rejects(conteudoStorage('conta/grande',bytes,{tipo:'application/pdf'}),/rede caiu/);
  assert.equal(offset,ENVIO_RETOMAVEL_BYTES,'primeiro pedaço de 6 MB entregue');
  assert.equal(guardado.size,1,'endereço do envio guardado para retomar');
  assert.equal(await conteudoStorage('conta/grande',bytes,{tipo:'application/pdf'}),'conta/grande');
  assert.equal(offset,total);assert.equal(guardado.size,0);
  const criacoes=chamadas.filter(c=>c.metodo==='POST'&&c.url.endsWith('/upload/resumable'));
  assert.equal(criacoes.length,1,'a segunda tentativa retoma, não recomeça');
  assert.equal(chamadas.filter(c=>c.metodo==='PATCH').reduce((s,c)=>s+c.corpo.length,0),total+ENVIO_RETOMAVEL_BYTES,'só o pedaço que caiu é reenviado');

  // Servidor sem envio retomável: um POST só, como antes.
  const semTus=servidor({'/storage/v1/upload/resumable':()=>new Response(null,{status:404})});
  assert.equal(await conteudoStorage('conta/outro',bytes),'conta/outro');
  assert.equal(semTus.filter(c=>c.metodo==='POST'&&c.url.includes('/storage/v1/object/integracao/conta/outro')).length,1);
  // Objeto já existe (mesmo conteúdo): sucesso sem enviar bytes.
  const existe=servidor({'/storage/v1/upload/resumable':()=>new Response(null,{status:409})});
  assert.equal(await conteudoStorage('conta/igual',bytes),'conta/igual');
  assert.equal(existe.filter(c=>c.metodo==='PATCH').length,0);
  // Até 6 MB: POST único, sem passar pelo retomável.
  const pequeno=servidor();
  await conteudoStorage('conta/pequeno',new Uint8Array(10),{tipo:'image/jpeg'});
  assert.equal(pequeno.filter(c=>c.url.includes('resumable')).length,0);
 }finally{if(ls===undefined)delete globalThis.localStorage;else globalThis.localStorage=ls;}
}));
