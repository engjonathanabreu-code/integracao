// Exercita o hook e o IndexedDB reais com servidor simulado e bloqueio de rede externa.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const origin=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5197';

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 try {
  const page=await browser.newPage();
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.addInitScript(()=>{
   const offline=()=>sessionStorage.getItem('teste-endereco-offline')==='sim';
   Object.defineProperty(navigator,'onLine',{get:()=>!offline()});
   let implementacao=window.fetch.bind(window);
   Object.defineProperty(window,'fetch',{
    get(){return (entrada,config)=>offline()?Promise.reject(new TypeError('Sem rede no teste')):implementacao(entrada,config);},
    set(fn){implementacao=fn;},
   });
  });
  await page.goto(origin+'/tests/sincronizacao-ciclo.html?diario&recibos&cenario=fantasma');
  const ready=()=>page.waitForFunction(()=>window.syncHarness?.ready);
  await ready();
  await page.waitForFunction(()=>syncHarness.stats.writes===1&&!syncHarness.sync.pendencias.length);

  const erro=await page.evaluate(async()=>{
   const h=syncHarness;
   sessionStorage.setItem('teste-endereco-offline','sim');
   const {observarConexao}=await import('/src/conexao-rede.js');
   await new Promise(resolve=>{
    observarConexao(disponivel=>{if(!disponivel)resolve();});
    window.dispatchEvent(new Event('offline'));
   });
   try{
    await h.sync.mutateConfirmed(d=>{
     const p=d.processos[0], unidades=p.unidades||[];
     p.requerente.enderecoResidencial={logradouro:'Rua Residência Fictícia',numero:'77'};
     p.unidades=[...unidades,{id:'un-b-teste',area:'100',enderecoImovel:{logradouro:'Rua Lote B Fictícia',numero:'12'}}];
     return d;
    },{acao:'Cadastro alterado',processoId:h.db.processos[0].id,detalhe:'Endereços de residência e unidade'},{permitirOffline:true});
    return 'confirmado';
   }catch(e){return e.code;}
  });
  assert.equal(erro,'CONFIRMACAO_SEGUNDO_PLANO','offline não pode mostrar confirmação');
  await page.waitForFunction(()=>syncHarness.sync.pendencias.length===1);
  assert.equal(await page.evaluate(()=>syncHarness.stats.writes),1,'nenhuma gravação extra offline');

  await page.reload();
  await ready();
  await page.waitForFunction(()=>syncHarness.sync.pendencias.length===1);
  assert.equal(await page.evaluate(()=>syncHarness.stats.writes),1);
  await page.evaluate(async()=>{
   (await import('/src/conexao-rede.js')).observarConexao(()=>{});
   sessionStorage.removeItem('teste-endereco-offline');
   window.dispatchEvent(new Event('online'));
  });
  await page.waitForFunction(()=>syncHarness.stats.writes===2&&!syncHarness.sync.pendencias.length);
  const recebido=await page.evaluate(()=>JSON.parse(localStorage.getItem('harness-server')).integracao_moradores[0].dados);
  assert.deepEqual(recebido.requerente.enderecoResidencial,{logradouro:'Rua Residência Fictícia',numero:'77'});
  assert.deepEqual(recebido.unidades.find(u=>u.id==='un-b-teste').enderecoImovel,{logradouro:'Rua Lote B Fictícia',numero:'12'});
  assert.equal(recebido.enderecoImovel,undefined,'o endereço compartilhado não vira o endereço do Lote B');
  assert.equal(await page.evaluate(()=>syncHarness.stats.posts),1,'um pedido após a recarga e reconexão');
  console.log('Residência e endereço do lote sobreviveram ao F5 offline e foram confirmados juntos, sem regravação.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
