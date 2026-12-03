import test from 'node:test';import assert from 'node:assert/strict';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,obterArquivo} from '../src/arquivos-compartilhados.js';

test('PEND-30: anexo de devolutiva não entra na fila do bucket integracao (sobe só uma vez, pelo documentos)',async()=>{
 const data=new Map(),storage={get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};
 try{
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},storage);
  await agendarArquivo('integracao-devolutiva-v1-k1','data:application/pdf;base64,JVBERi0=');
  assert.deepEqual(capturarArquivos(),{});
  assert.equal(await obterArquivo('integracao-devolutiva-v1-k1'),undefined,'a leitura segue a cópia local do aparelho');
  await agendarArquivo('integracao-foto-v4-f1','data:image/jpeg;base64,AAAA');
  assert.deepEqual(Object.keys(capturarArquivos()),['integracao-foto-v4-f1']);
 }finally{fecharArquivos();}
});

test('PEND-30: entrada antiga de devolutiva já na fila continua até ser enviada',async()=>{
 const id='integracao-devolutiva-v1-antiga',data=new Map([['integracao-fila-arquivos-conta',JSON.stringify({[id]:{key:id,value:'data:application/pdf;base64,JVBERi0=',version:'v1',expected:null}})]]);
 const storage={get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};
 try{
  await abrirArquivos({erpRef:'conta'},{integracao_arquivos:[]},storage);
  assert.equal(capturarArquivos()[id].value,'data:application/pdf;base64,JVBERi0=');
 }finally{fecharArquivos();}
});
