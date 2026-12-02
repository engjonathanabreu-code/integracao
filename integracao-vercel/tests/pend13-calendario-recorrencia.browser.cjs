const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// PEND-13: o formulário de evento avisa os limites de repetição que o banco confere na criação
// (registro de validadores) e não deixa criar o evento até a data ser corrigida.
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true});try{const page=await browser.newPage({timezoneId:'America/Sao_Paulo',viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);await page.clock.setFixedTime(new Date('2026-12-02T15:00:00Z'));await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await page.goto('http://127.0.0.1:5178/tests/browser.html');
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('navigation').getByRole('button',{name:'Calendário',exact:true}).click();await page.getByRole('button',{name:'Novo evento'}).click();
 const modal=page.getByRole('dialog'),criar=modal.getByRole('button',{name:'Criar evento',exact:true});
 await modal.getByLabel('Título').fill('Reunião semanal');await modal.getByLabel('Dia',{exact:true}).fill('2026-12-02');await modal.getByLabel('Repetir',{exact:true}).selectOption('semanal');
 await modal.getByLabel('Repetir até').fill('2029-12-02');
 await modal.getByText('Repetir até: a repetição pode durar no máximo dois anos. Escolha uma data até 02/12/2028').waitFor();assert.equal(await criar.isDisabled(),true);
 await modal.getByLabel('Repetir até').fill('2026-12-01');
 await modal.getByText('Repetir até: a data final da repetição não pode ser antes do dia do evento (02/12/2026)').waitFor();assert.equal(await criar.isDisabled(),true);
 await modal.getByLabel('Repetir até').fill('2028-12-02');
 await page.waitForFunction(()=>!document.querySelector('[role="dialog"] .msg-erro'));assert.equal(await criar.isDisabled(),false);
 assert.deepEqual(errors,[]);console.log('pend13 calendário ok');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
