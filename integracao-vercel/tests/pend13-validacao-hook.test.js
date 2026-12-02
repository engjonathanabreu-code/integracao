// PEND-13: o hook real passa a gravação da tela pelo registro de validadores do
// diário e, se ela for recusada, não deixa o valor recusado na tela.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const src=fileURLToPath(new URL('../src/',import.meta.url));
test('hook real: gravação recusada pelo validador não entra na fila e a tela volta',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'integracao-pend13-'));
 try{
  const bundle=join(dir,'harness.mjs');
  await build({entryPoints:['tests/sincronizacao-ciclo.jsx'],bundle:true,jsx:'automatic',format:'esm',platform:'node',define:{'import.meta.env':'{}'},outfile:bundle,logLevel:'silent',plugins:[{
   name:'diario-local-isolado',setup(b){b.onLoad({filter:/diario-compartilhado\.js$/},()=>({loader:'js',resolveDir:src,contents:`
    import {validarEdicoes,erroValidacaoLocal} from './validadores.js';
    import {extrairIntencao} from './intencoes-edicao.js';
    export function criarDiarioCompartilhado(o){
     const fila=globalThis.filaTeste={itens:[],chamadas:0};
     return {migrar:async()=>{},atualizar:async()=>{o.atualizou(fila.itens);return fila.itens;},itens:()=>fila.itens,materializar:x=>x,adicionarArquivos:async()=>{},executar:async()=>fila.itens,
      adicionar:(antes,depois,arquivos,opcoes={})=>{
       if(opcoes.validar){fila.chamadas++;const p=validarEdicoes(extrairIntencao(antes,depois));if(p.length)throw erroValidacaoLocal(p);}
       const item={id:crypto.randomUUID(),estado:'pendente_local',original:{modulo:'metas',intencao:{edicoes:[]}}};fila.itens.push(item);o.atualizou(fila.itens);return Promise.resolve(item);},
      snapshotPendencias:async()=>({intencoes:fila.itens,naoPersistidas:[]}),exportar:async()=>({intencoes:fila.itens,naoPersistidas:[]}),fechar:()=>{}};
    }
   `}));}
  }]});
  const {stdout}=await exec(process.execPath,[fileURLToPath(new URL('./pend13-validacao-hook-runner.mjs',import.meta.url)),pathToFileURL(bundle).href],{timeout:20000});
  assert.match(stdout,/"ok":true/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
