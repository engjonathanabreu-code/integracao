// PEND-06: o hook real deixa de percorrer a fila a cada 3 s quando só há item
// esperando outro, e continua tentando no prazo o item em recuo de rede.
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
test('hook real: 1 bloqueado com 1 dependente não repete passagens; recuo de rede é tentado no prazo',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'integracao-pend06-'));
 try{
  const bundle=join(dir,'harness.mjs');
  // Diário substituído por uma fila em memória que só conta as passagens: a
  // regra de agendamento exercitada é a do hook, com os itens que ele enxerga.
  await build({entryPoints:['tests/sincronizacao-ciclo.jsx'],bundle:true,jsx:'automatic',format:'esm',platform:'node',define:{'import.meta.env':'{}'},outfile:bundle,logLevel:'silent',plugins:[{
   name:'diario-local-isolado',setup(b){b.onLoad({filter:/diario-compartilhado\.js$/},()=>({loader:'js',contents:`
    export function criarDiarioCompartilhado(o){
     const t=globalThis.diarioTeste={itens:[],passagens:[],aoExecutar:null,notificar:o.notificar};
     const atualizar=async()=>{o.atualizou(t.itens);return t.itens;};
     t.atualizar=atualizar;
     return {migrar:async()=>{},atualizar,itens:()=>t.itens,materializar:x=>x,adicionarArquivos:async()=>{},esperar:async()=>{},
      executar:async()=>{t.passagens.push(Date.now());t.aoExecutar?.();await atualizar();return t.itens;},
      retomarAutomaticas:async()=>{},retomarTransitorias:async()=>({total:0}),verificarReleiturasTemporarias:async()=>0,verificarPreparacoesAoReconectar:async()=>0,
      snapshotPendencias:async()=>({intencoes:t.itens,naoPersistidas:[]}),exportar:async()=>({intencoes:t.itens,naoPersistidas:[]}),fechar:()=>{}};
    }
   `}));}
  }]});
  const {stdout}=await exec(process.execPath,[fileURLToPath(new URL('./pend06-passagem-hook-runner.mjs',import.meta.url)),pathToFileURL(bundle).href],{timeout:60000});
  assert.match(stdout,/"ok":true/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
