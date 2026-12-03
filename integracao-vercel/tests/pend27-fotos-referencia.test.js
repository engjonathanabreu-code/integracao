import test from 'node:test';import assert from 'node:assert/strict';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,prepararArmazenamento,ligarArquivosSemReferencia,reiniciarLigacaoReferencias} from '../src/arquivos-compartilhados.js';
import {definirSessao} from '../src/dados-compartilhados.js';
import {readFileSync} from 'node:fs';

const C1='10000000-0000-0000-0000-000000000001';
const memoria=()=>{const data=new Map();return {data,get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};};
const estado=(processos=[],arquivos=[])=>({db:{processos},base:{integracao_arquivos:arquivos},bindings:[{collection:'processos',id:'p1',table:'fin_receb_clientes',row:{id:C1}}]});

test('PEND-27: a foto informada com a ficha na captura nasce com a referência da ficha',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>Response.json({});definirSessao({access_token:'fixture',expires_in:3600});
 try{
  await abrirArquivos({erpRef:'autor'},{integracao_arquivos:[]},memoria());
  await agendarArquivo('integracao-foto-v4-a','data:image/jpeg;base64,AAAA',{ficha:'p1'});
  await agendarArquivo('integracao-foto-v4-b','data:image/jpeg;base64,BBBB');
  assert.equal(capturarArquivos()['integracao-foto-v4-a'].ficha,'p1');
  assert.equal(Object.hasOwn(capturarArquivos()['integracao-foto-v4-b'],'ficha'),false);
  // A ficha ainda não cita a foto (a gravação dela vem depois na fila).
  const {operations}=await prepararArmazenamento(estado(),{processos:[]});
  const por=Object.fromEntries(operations.map(o=>[o.key.registro_id,o.changes]));
  assert.equal(por['integracao-foto-v4-a'].referencia_tabela,'fin_receb_clientes');
  assert.equal(por['integracao-foto-v4-a'].referencia_id,C1);
  assert.equal(por['integracao-foto-v4-b'].referencia_tabela,null);
  // Ficha criada no aparelho, ainda sem cadastro no servidor: sem referência, sem erro.
  await agendarArquivo('integracao-foto-v4-c','data:image/jpeg;base64,CCCC',{ficha:'p-nova'});
  const c=(await prepararArmazenamento(estado(),{processos:[]})).operations.find(o=>o.key.registro_id==='integracao-foto-v4-c');
  assert.equal(c.changes.referencia_tabela,null);
  // Cópia privada do Campo nunca recebe referência nem a dica.
  await agendarArquivo('integracao-campo-offline-v1','{}',{ficha:'p1'});
  assert.equal(Object.hasOwn(capturarArquivos()['autor|integracao-campo-offline-v1'],'ficha'),false);
 }finally{fecharArquivos();definirSessao(null);globalThis.fetch=original;}
});

test('PEND-27: foto própria sem referência é ligada uma vez à ficha que a cita; função ausente desliga',async()=>{
 const chamadas=[];
 try{
  reiniciarLigacaoReferencias();
  await abrirArquivos({erpRef:'autor'},{integracao_arquivos:[]},memoria());
  const linhas=()=>[
   {colecao:'arquivos',registro_id:'integracao-foto-v4-x',criado_por:'autor',referencia_tabela:null,referencia_id:null},
   {colecao:'arquivos',registro_id:'integracao-foto-v4-y',criado_por:'outra',referencia_tabela:null,referencia_id:null},
   {colecao:'arquivos',registro_id:'integracao-foto-v4-z',criado_por:'autor',referencia_tabela:null,referencia_id:null},// ninguém cita
   {colecao:'arquivos',registro_id:'autor|integracao-campo-offline-v1',criado_por:'autor',referencia_tabela:null,referencia_id:null},
   {colecao:'arquivos',registro_id:'integracao-foto-v4-w',criado_por:'autor',referencia_tabela:'fin_receb_clientes',referencia_id:C1}];
  const fichas=[{id:'p1',campo:{fotos:[{chave:'integracao-foto-v4-x'},{chave:'integracao-foto-v4-y'},{chave:'integracao-foto-v4-w'}]}}];
  const chamar=async corpo=>{chamadas.push(corpo);return true;};
  const s=estado(fichas,linhas());
  assert.equal(await ligarArquivosSemReferencia(s,{chamar}),1);
  assert.deepEqual(chamadas,[{p_registro_id:'integracao-foto-v4-x',p_tabela:'fin_receb_clientes',p_referencia:C1}]);
  assert.equal(await ligarArquivosSemReferencia(estado(fichas,linhas()),{chamar}),0,'não repete na mesma sessão');
  assert.equal(chamadas.length,1);

  reiniciarLigacaoReferencias();
  let tentativas=0;
  const ausente=async()=>{tentativas++;throw Object.assign(Error('função ausente'),{code:'PGRST202',status:404});};
  assert.equal(await ligarArquivosSemReferencia(estado(fichas,linhas()),{chamar:ausente}),0);
  assert.equal(await ligarArquivosSemReferencia(estado(fichas,linhas()),{chamar:ausente}),0);
  assert.equal(tentativas,1,'banco sem o SQL: uma tentativa e para');
 }finally{fecharArquivos();reiniciarLigacaoReferencias();}
});

test('PEND-27: a captura de campo informa a ficha ao guardar a foto',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(app,/armazenamento\.set\([^;]*\{ ?ficha: ?p\.id ?\}\)/);
 assert.match(app,/await agendarArquivo\(chave,valor,opcoes\)/);
});
