import test from 'node:test';import assert from 'node:assert/strict';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,prepararArmazenamento,confirmarArquivos,obterArquivo,podarArquivosLocais,resumoArquivosLocais,arquivosPendentesGravados} from '../src/arquivos-compartilhados.js';
import {separarDataUrl,guardarConteudo,lerConteudo,hashTexto,chaveConteudo,hashesParaPodar,DIAS_PODA} from '../src/arquivos-locais.js';
import {definirSessao} from '../src/dados-compartilhados.js';

const DIA=24*60*60*1000;
const memoria=(inicial=[])=>{const data=new Map(inicial);return {data,get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};};
const FOTO='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

test('PEND-28: data URL guardada em binário volta idêntica; texto e base64 fora do padrão ficam como texto',async()=>{
 const d=separarDataUrl(FOTO);
 assert.equal(d.cabecalho,'data:image/jpeg;base64,');assert.equal(d.tipo,'image/jpeg');assert.equal(d.bytes.length,13);
 assert.equal(separarDataUrl('data:image/png;base64,AAA'),null,'sem preenchimento: não é reconstruível igual');
 assert.equal(separarDataUrl('data:text/plain;base64,QQ==\n'),null);
 assert.equal(separarDataUrl('texto qualquer'),null);
 const anterior=globalThis.indexedDB;globalThis.indexedDB={};// força o caminho com Blob
 try{
  const s=memoria();
  for(const valor of [FOTO,'<kml>texto ç</kml>']){
   const ref=await guardarConteudo(s,'conta',valor);
   const registro=s.data.get(chaveConteudo('conta',ref.hash));
   assert.ok(registro.conteudo instanceof Blob,'um registro por arquivo, com Blob');
   assert.equal(ref.hash,(await hashTexto(valor)).hash);
   assert.equal(await lerConteudo(s,'conta',ref.hash),valor);
  }
  assert.equal(s.data.get(chaveConteudo('conta',(await hashTexto(FOTO)).hash)).conteudo.size,13,'binário, sem os 33% do base64');
  // Registro corrompido (conteúdo não bate com o hash) não é entregue.
  const ref=await hashTexto(FOTO);s.data.get(chaveConteudo('conta',ref.hash)).cabecalho='data:image/png;base64,';
  assert.equal(await lerConteudo(s,'conta',ref.hash),null);
 }finally{if(anterior===undefined)delete globalThis.indexedDB;else globalThis.indexedDB=anterior;}
});

test('PEND-28: fila antiga com valores migra para referências sem perder nada; mesma foto em duas chaves vira um registro',async()=>{
 const legado={'integracao-foto-v4-a':{key:'integracao-foto-v4-a',value:FOTO,version:'v1',expected:null},
  'integracao-foto-v4-b':{key:'integracao-foto-v4-b',value:FOTO,version:'v2',expected:null},
  'integracao-kml-v1-n':{key:'integracao-kml-v1-n',value:null,version:'v3',expected:{path:'x'}}};
 const s=memoria([['integracao-fila-arquivos-conta',JSON.stringify(legado)]]);
 try{
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.deepEqual(capturarArquivos(),legado,'em memória nada muda');
  const gravada=JSON.parse(s.data.get('integracao-fila-arquivos-v2-conta'));
  assert.equal(JSON.stringify(gravada).includes(FOTO),false,'a fila guardada só tem referências');
  assert.equal(gravada['integracao-foto-v4-a'].ref.hash,gravada['integracao-foto-v4-b'].ref.hash);
  assert.equal([...s.data.keys()].filter(k=>k.startsWith('integracao-arquivo-conta-')).length,1);
  assert.equal(gravada['integracao-kml-v1-n'].value,null,'remoção guardada como está');
  assert.equal(s.data.get('integracao-fila-arquivos-conta'),'{}','chave antiga esvaziada depois da cópia nova');
  assert.equal(await arquivosPendentesGravados(),true);
  fecharArquivos();await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.deepEqual(capturarArquivos(),legado,'reabrir lê as referências');
  // Build antigo (outra aba) grava a chave antiga depois da migração: entra.
  s.data.set('integracao-fila-arquivos-conta',JSON.stringify({'integracao-foto-v4-a':{key:'integracao-foto-v4-a',value:'data:image/jpeg;base64,AAAA',version:'v9',expected:null}}));
  fecharArquivos();await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.equal(capturarArquivos()['integracao-foto-v4-a'].value,'data:image/jpeg;base64,AAAA');
  assert.equal(capturarArquivos()['integracao-foto-v4-b'].value,FOTO);
 }finally{fecharArquivos();}
});

test('PEND-28: migração que falha mantém a chave antiga intacta; registro ausente nunca vira arquivo vazio',async()=>{
 const legado={'integracao-foto-v4-a':{key:'integracao-foto-v4-a',value:FOTO,version:'v1',expected:null}};
 const s=memoria([['integracao-fila-arquivos-conta',JSON.stringify(legado)]]);const set=s.set;
 s.set=async(k,v)=>{if(k.startsWith('integracao-fila-arquivos-v2-'))throw new DOMException('cota','QuotaExceededError');return set(k,v);};
 try{
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.deepEqual(capturarArquivos(),legado);
  assert.deepEqual(JSON.parse(s.data.get('integracao-fila-arquivos-conta')),legado);
  assert.equal(await arquivosPendentesGravados(),true,'a cópia guardada ainda é a antiga, igual à memória');
  fecharArquivos();s.set=set;
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.equal(s.data.get('integracao-fila-arquivos-conta'),'{}');
  // O registro do conteúdo some (dados do navegador apagados em parte): a entrada fica guardada como está.
  for(const k of [...s.data.keys()])if(k.startsWith('integracao-arquivo-conta-'))s.data.delete(k);
  fecharArquivos();await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  assert.deepEqual(capturarArquivos(),{});
  await agendarArquivo('integracao-foto-v4-z','data:image/jpeg;base64,AAAA');
  const gravada=JSON.parse(s.data.get('integracao-fila-arquivos-v2-conta'));
  assert.ok(gravada['integracao-foto-v4-a'].ref,'entrada ilegível regravada como estava');
  assert.equal(gravada['integracao-foto-v4-a'].version,'v1');
 }finally{fecharArquivos();}
});

test('PEND-28 (D6): bytes de arquivo confirmado saem depois de 30 dias; o registro fica e o arquivo volta pelo servidor',async()=>{
 const original=globalThis.fetch;let baixou=0;
 globalThis.fetch=async(url,op={})=>{if(String(url).includes('/storage/v1/object/authenticated/')){baixou++;return new Response(separarDataUrl(FOTO).bytes);}return Response.json({});};
 definirSessao({access_token:'fixture',expires_in:3600});
 const s=memoria(),key='integracao-foto-v4-p',agora=Date.now();
 try{
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},s);
  await agendarArquivo(key,FOTO);
  await agendarArquivo('integracao-foto-v4-viva','data:image/jpeg;base64,AAAA');
  const sent={[key]:capturarArquivos()[key]};
  const st={base:{integracao_arquivos:[]},bindings:[],db:{}};
  const {operations}=await prepararArmazenamento(st,{},sent);const dados=operations[0].changes.dados;
  assert.equal(dados.formato,'binario','foto sobe em binário (PEND-30)');
  const base={integracao_arquivos:[{colecao:'arquivos',registro_id:key,dados}]};
  await confirmarArquivos(sent,base);
  fecharArquivos();await abrirArquivos({erpRef:'conta'},base,s);
  assert.equal(await obterArquivo(key),FOTO,'até 30 dias a cópia do aparelho serve');
  assert.equal(baixou,0);
  assert.deepEqual(await podarArquivosLocais({agora:agora+29*DIA}),[]);
  const podados=await podarArquivosLocais({agora:agora+(DIAS_PODA+1)*DIA});
  assert.equal(podados.length,1,'só o confirmado; o que está na fila não');
  const registro=JSON.parse(s.data.get(chaveConteudo('conta',podados[0])));
  assert.equal(registro.conteudo,null);assert.equal(registro.hash,podados[0]);assert.ok(registro.tamanho>0);assert.ok(registro.podadoEm);
  assert.deepEqual(await resumoArquivosLocais(),{arquivos:1,bytes:new TextEncoder().encode('data:image/jpeg;base64,AAAA').length,podados:1});
  assert.equal(await obterArquivo(key),FOTO,'baixa de novo do servidor');
  assert.equal(baixou,1);
  assert.equal(capturarArquivos()['integracao-foto-v4-viva'].value,'data:image/jpeg;base64,AAAA');
 }finally{fecharArquivos();definirSessao(null);globalThis.fetch=original;}
});

test('PEND-28: regra da poda só olha confirmados, fora da fila, com 30 dias',()=>{
 const agora=100*DIA;
 const indice={a:{confirmadoEm:agora-31*DIA},b:{confirmadoEm:agora-31*DIA},c:{criadoEm:0},d:{confirmadoEm:agora-10*DIA},e:{confirmadoEm:0,podadoEm:1}};
 assert.deepEqual(hashesParaPodar(indice,new Set(['b']),{agora}),['a']);
});
