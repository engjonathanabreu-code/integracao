const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
// PEND-05 — componente real com relógio simulado: o tique é de 120 s e a nova
// tentativa, depois de uma recusa do ponto seguro, de 20 s.
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let publicada=null,consultas=0;
  await page.route('**/version.json',r=>{consultas++;return publicada===null?r.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}):r.fulfill({contentType:'application/json',headers:{'Cache-Control':'no-cache'},body:JSON.stringify({versao:publicada})});});
  // O ponto seguro é o do suporte remoto; aqui só se observa quando e como ele é chamado.
  await page.route('**/src/suporte-remoto-executor.js',r=>r.fulfill({contentType:'application/javascript',body:`
   window.pontoSeguro={chamadas:[],libera:false};
   export async function atualizarSuporteComSeguranca(opcoes){window.pontoSeguro.chamadas.push(opcoes.preparo);return window.pontoSeguro.libera;}
  `}));
  await page.clock.install();
  await page.goto('http://127.0.0.1:5178/tests/atualizacao-aplicativo.html');
  await page.waitForFunction(()=>window.pronto);
  const local=await page.evaluate(()=>versaoLocal),nova='nova-20261201T0312Z';
  const tique=async(ms=120000)=>{const antes=consultas;await page.clock.fastForward(ms);await page.waitForFunction(n=>n,await new Promise(r=>{const t=setInterval(()=>{if(consultas>antes){clearInterval(t);r(true);}},20);}));};
  const chamadas=()=>page.evaluate(()=>pontoSeguro.chamadas.length);
  const aviso=page.locator('[data-atualizacao-aplicativo]');

  // Sem version.json (desenvolvimento) e com a mesma versão: nada aparece, nada recarrega.
  await tique();assert.equal(await aviso.count(),0);
  publicada=local;await tique();assert.equal(await aviso.count(),0);assert.equal(await chamadas(),0);

  // Versão nova com alteração aguardando envio: só o aviso.
  publicada=nova;await page.evaluate(()=>{filaFixture.pendencias=[{id:'pendente'}];});
  // A primeira leitura de uma versão diferente não decide nada (worker antigo pode
  // devolver a cópia da checagem anterior); a segunda leitura seguida mostra o aviso.
  await tique();await page.waitForTimeout(300);assert.equal(await aviso.count(),0,'uma leitura só não mostra o aviso');
  await tique();await aviso.waitFor();
  assert.match(await aviso.innerText(),/Há uma versão nova do Integração/);assert.equal(await chamadas(),0,'com pendência o ponto seguro nem é chamado');
  // O botão passa pelo mesmo ponto seguro e, recusado, explica o que fazer.
  await page.getByRole('button',{name:'Atualizar agora'}).click();
  await page.getByText('Ainda não foi possível atualizar com segurança.',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>pontoSeguro.chamadas),[{comPendencias:true}],'o botão aceita a fila já gravada no aparelho');
  await page.getByRole('button',{name:'Agora não'}).click();assert.equal(await aviso.count(),0);
  await tique();assert.equal(await aviso.count(),0,'dispensa vale para esta versão');assert.equal(await chamadas(),1);

  // Fila vazia, mas com campo de preenchimento visível: continua sem recarregar.
  await page.evaluate(()=>{filaFixture.pendencias=[];document.getElementById('tela').innerHTML='<input aria-label="Campo aberto">';});
  await tique();assert.equal(await chamadas(),1,'campo visível impede a recarga automática');

  // Fila vazia e sem edição: tenta o ponto seguro; recusado, tenta mais duas vezes a cada 20 s e para.
  await page.evaluate(()=>{document.getElementById('tela').innerHTML='';});
  await tique();await page.waitForFunction(()=>pontoSeguro.chamadas.length===2);
  await page.clock.fastForward(20000);await page.waitForFunction(()=>pontoSeguro.chamadas.length===3);
  await page.clock.fastForward(20000);await page.waitForFunction(()=>pontoSeguro.chamadas.length===4);
  await page.clock.fastForward(20000);await page.waitForTimeout(300);assert.equal(await chamadas(),4,'no máximo três tentativas por tique');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('integracao-atualizacao-tentada')),null,'recusa não registra tentativa');

  // Ponto seguro libera: a recarga é disparada uma vez, com a tentativa registrada antes.
  await page.evaluate(()=>{pontoSeguro.libera=true;});
  await tique();await page.waitForFunction(()=>pontoSeguro.chamadas.length===5);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('integracao-atualizacao-tentada')),nova);
  assert.deepEqual(await page.evaluate(()=>pontoSeguro.chamadas.at(-1)),{automatica:true});
  // A aba continua na versão antiga (a recarga simulada não trocou o código): não repete sozinha.
  await tique();await page.waitForTimeout(300);assert.equal(await chamadas(),5,'sem laço de recarga');

  // Troca de conta descarta o aviso e o verificador anteriores.
  await page.evaluate(()=>{pontoSeguro.libera=false;filaFixture.pendencias=[{id:'pendente'}];renderizarAviso('outra-conta');});
  assert.equal(await aviso.count(),0);
  await tique();await tique();await aviso.waitFor();assert.equal(await chamadas(),5);
  assert.deepEqual(errors,[]);await context.close();
 }
 // Ponto seguro real (gancho de sincronização), com uma alteração recusada parada na fila.
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:900}}),p=await context.newPage();
  await p.goto('http://127.0.0.1:5178/tests/sincronizacao-ciclo.html?diario&cenario=permissao');
  const parada=()=>p.waitForFunction(()=>window.syncHarness?.ready&&syncHarness.sync.pendencias.length===1&&syncHarness.sync.pendencias[0].estado==='bloqueado_validacao');
  await parada();
  const original=await p.evaluate(()=>syncHarness.sync.pendencias[0]);
  const preparar=opcoes=>p.evaluate(o=>syncHarness.sync.prepararAtualizacaoSuporte(o),opcoes);
  const copias=()=>p.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('-recuperacao-v1-')).sort());
  assert.equal(await preparar({automatica:true}),false,'sozinha, a versão não troca com alteração aguardando envio');
  assert.equal(await preparar(),false,'o pedido do suporte continua exigindo a fila encerrada');
  await p.evaluate(()=>{const campo=document.createElement('input');campo.id='campo-aberto';document.body.append(campo);});
  assert.equal(await preparar({comPendencias:true}),false,'campo de preenchimento visível impede também o botão');
  await p.evaluate(()=>document.getElementById('campo-aberto').remove());
  assert.equal(await preparar({comPendencias:true}),true,'pelo botão, a fila gravada no aparelho permite recarregar');
  assert.deepEqual(await copias(),[],'com pendências a própria fila é a recuperação: nenhuma cópia extra');
  // A recarga que o botão dispara não perde nem reenvia a alteração parada.
  await p.reload();await parada();
  const depois=await p.evaluate(()=>syncHarness.sync.pendencias[0]);
  assert.equal(depois.id,original.id);assert.deepEqual(depois.original,original.original);assert.deepEqual(depois.payload,original.payload);
  assert.equal(await p.evaluate(()=>syncHarness.stats.writes),0);assert.equal(await p.evaluate(()=>syncHarness.db.processos[0].etapa),1);
  // Fila encerrada: a troca automática guarda uma só cópia por conta, regravada a cada vez.
  await p.evaluate(async id=>{syncHarness.flags.deny=false;await syncHarness.sync.abrirPendencia(id);},original.id);await p.waitForFunction(()=>syncHarness.sync.previaPendencia);
  await p.evaluate(()=>syncHarness.sync.resolverPendencia(Object.fromEntries(syncHarness.sync.previaPendencia.conflitos.map(c=>[c.chave,'remoto']))));
  await p.waitForFunction(()=>!syncHarness.sync.pendencias.length&&!syncHarness.sync.previaPendencia);
  await p.waitForFunction(async()=>await syncHarness.sync.prepararAtualizacaoSuporte({automatica:true})===true,null,{polling:250});
  assert.equal(await preparar({automatica:true}),true);
  const guardadas=await copias();assert.equal(guardadas.length,1);assert.match(guardadas[0],/^integracao-atualizacao-recuperacao-v1-[0-9a-f-]{36}$/);
  await context.close();
 }
 console.log(JSON.stringify({ok:true,desktopEMobile:true,semVersaoNovaSemAviso:true,pendenciaSoAvisa:true,campoVisivelNaoRecarrega:true,recusaTentaDeNovo:true,semLacoDeRecarga:true,trocaDeConta:true,botaoComPendenciaGravada:true,recargaPreservaPendencia:true,copiaUnicaPorConta:true}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
