const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 const origin=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5204';
 try {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const alvo=origin+'/tests/observacoes-checklist.html';
  await page.goto(alvo);
  const item=page.getByRole('checkbox',{name:'Concluir item: Conferir identificação'});
  assert.equal(await item.isEnabled(),true);
  assert.equal(await page.getByRole('button',{name:'Editar observação'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Excluir observação'}).count(),0);
  await page.getByText('Conferir identificação',{exact:true}).tap();
  await page.waitForFunction(()=>window.checklistFixture?.confirmar);
  assert.equal(await item.isChecked(),false,'não mostra gravação otimista');
  assert.equal(await item.isDisabled(),true);
  await page.evaluate(()=>window.checklistFixture.confirmar());
  await page.getByText('Checklist salvo.',{exact:true}).waitFor();
  assert.equal(await item.isChecked(),true);
  const pedidos=await page.evaluate(()=>window.checklistFixture.chamadas);
  assert.equal(pedidos.length,1);assert.equal(pedidos[0].payload.p_item_id,'identidade');
  assert.equal(await page.getByRole('checkbox',{name:'Concluir item: Conferir endereço'}).isChecked(),false);
  await page.reload();await page.waitForFunction(()=>document.querySelector('input[type=checkbox]')?.checked);
  await page.evaluate(()=>{window.checklistFixture.falhar=true;});
  await item.click();
  await page.getByRole('alert').filter({hasText:'outra sessão'}).waitFor();
  assert.equal(await item.isChecked(),true,'conflito preserva valor confirmado');
  await page.goto(alvo+'?consulta');
  await item.waitFor();assert.equal(await item.isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.checklistFixture.chamadas.length),0);
  assert.deepEqual(errors,[]);
  console.log('PASS colaborador confirma somente a marcação, consulta não edita');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
