import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,copyFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {identificadorBuild,carimbarSaida} from '../scripts/versao-build.mjs';
import configurar from '../vite.config.js';

const regraBanco=/^[a-zA-Z0-9._-]{1,64}$/; // check das duas tabelas de dispositivos
const sw=fileURLToPath(new URL('../public/sw.js',import.meta.url));
const agora=new Date('2026-12-01T03:12:45.678Z');
function pasta(t){const dir=mkdtempSync(join(tmpdir(),'versao-build-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));copyFileSync(sw,join(dir,'sw.js'));return dir;}

test('identificador junta o commit curto da Vercel e o carimbo do build',()=>{
 assert.equal(identificadorBuild({VERCEL_GIT_COMMIT_SHA:'12EB153A9F0C4D5E6F708192A3B4C5D6E7F80910'},agora),'12eb153-20261201T0312Z');
 assert.notEqual(identificadorBuild({VERCEL_GIT_COMMIT_SHA:'12eb153a9f0c'},agora),identificadorBuild({VERCEL_GIT_COMMIT_SHA:'12eb153a9f0c'},new Date(agora.getTime()+60000)),'republicar o mesmo commit muda a versão');
});
test('sem commit da Vercel o build usa o valor de reserva, sem repetir o VITE_BUILD_ID fixo',()=>{
 for(const env of [{},{VERCEL_GIT_COMMIT_SHA:''},{VERCEL_GIT_COMMIT_SHA:'não é um commit'},{VITE_BUILD_ID:'8784e27-sync-v4'}])assert.equal(identificadorBuild(env,agora),'local-20261201T0312Z');
});
test('identificador cabe na regra do banco, inclusive com o sufixo do suporte remoto',()=>{
 for(const env of [{},{VERCEL_GIT_COMMIT_SHA:'a'.repeat(40)}]){
  const id=identificadorBuild(env,agora);
  assert.match(id,regraBanco);
  assert.equal(id.slice(0,59),id,'o corte do suporte remoto não muda a versão');
  assert.match(id.slice(0,59)+'-crm1',regraBanco);
 }
});
test('saída do build recebe o cache com a versão, a lista de arquivos e o version.json',t=>{
 const dir=pasta(t);
 carimbarSaida({dir,arquivos:['/assets/index-abc.js','/assets/index-abc.css'],id:'12eb153-20261201T0312Z',agora});
 const texto=readFileSync(join(dir,'sw.js'),'utf8');
 assert.match(texto,/const CACHE = "integracao-12eb153-20261201T0312Z";/);
 assert.match(texto,/"\/assets\/index-abc\.js", "\/assets\/index-abc\.css"\]/);
 assert.doesNotMatch(texto,/__ARQUIVOS__|integracao-conexao-v2/);
 assert.deepEqual(JSON.parse(readFileSync(join(dir,'version.json'),'utf8')),{versao:'12eb153-20261201T0312Z',geradoEm:'2026-12-01T03:12:45.678Z'});
});
test('build não publica versão fora da regra',t=>{
 const dir=pasta(t);
 for(const id of ['','com espaço','a'.repeat(60),undefined])assert.throws(()=>carimbarSaida({dir,arquivos:[],id}),/inválido/);
 assert.equal(existsSync(join(dir,'version.json')),false);
 assert.match(readFileSync(join(dir,'sw.js'),'utf8'),/__ARQUIVOS__/,'sw.js fica intacto');
});
test('configuração do build usa o mesmo identificador no aplicativo, no cache e no version.json',t=>{
 const dir=pasta(t);
 const config=configurar({command:'build',mode:'production'});
 const versao=JSON.parse(config.define['import.meta.env.VITE_BUILD_ID']);
 assert.match(versao,/^(local|[0-9a-f]{7})-\d{8}T\d{4}Z$/);
 const plugin=config.plugins.flat().find(p=>p?.name==='integracao-offline');
 plugin.configResolved({root:dir,build:{outDir:'.'}});
 plugin.generateBundle({}, {'assets/index-abc.js':{},'assets/mammoth-x.js':{}});
 plugin.buildEnd();plugin.closeBundle();
 assert.equal(JSON.parse(readFileSync(join(dir,'version.json'),'utf8')).versao,versao);
 const texto=readFileSync(join(dir,'sw.js'),'utf8');
 assert.ok(texto.includes(`const CACHE = "integracao-${versao}";`));
 assert.ok(texto.includes('"/assets/index-abc.js"]')&&!texto.includes('mammoth'));
});
test('build que falhou não carimba a saída',t=>{
 const dir=pasta(t);
 const plugin=configurar({command:'build',mode:'production'}).plugins.flat().find(p=>p?.name==='integracao-offline');
 plugin.configResolved({root:dir,build:{outDir:'.'}});plugin.buildEnd(new Error('falha'));plugin.closeBundle();
 assert.equal(existsSync(join(dir,'version.json')),false);
});
test('em desenvolvimento a versão continua vindo do .env ou do valor de reserva do código',()=>{
 assert.deepEqual(configurar({command:'serve',mode:'development'}).define,{});
});
