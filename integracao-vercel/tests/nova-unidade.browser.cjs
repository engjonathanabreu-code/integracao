const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// Nova unidade do mesmo cliente (decisão do dono de 02/12/2026, Fase 3): da ficha,
// "Nova unidade em outra remessa" abre o Novo cliente já preenchido com os dados
// da pessoa, só com as outras remessas do município; o cadastro novo nasce com
// código novo na remessa escolhida e a ficha de origem não muda. Dados fictícios.
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 await page.goto((process.env.TEST_ORIGIN||'http://127.0.0.1:5178')+'/tests/browser.html?busca&mover&mobile');
 await page.waitForFunction(()=>!!window.baseFixture);
 await page.evaluate(()=>{window.baseFixture.fin_receb_clientes[0].cpf_cnpj='529.982.247-25';});
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).waitFor();
 await page.getByRole('button',{name:/Buscar cliente PF/}).first().click();
 await page.getByRole('combobox',{name:/Buscar cliente por nome, cônjuge ou código/}).fill('joao');
 await page.getByRole('option',{name:/João da Silva/}).click();
 const titulo=page.getByRole('heading',{level:1,name:/João da Silva/});await titulo.waitFor();
 const codigoOrigem=(await titulo.innerText()).split(' ')[0];
 await page.getByRole('button',{name:'Nova unidade em outra remessa'}).click();
 const modal=page.getByRole('dialog');
 await modal.getByRole('heading',{name:`Nova unidade de ${codigoOrigem}`}).waitFor();
 await modal.locator(`[data-nova-unidade="${codigoOrigem}"]`).getByText(/os dados pessoais, do cônjuge, da família e os documentos pessoais são copiados/).waitFor();
 // Só as outras remessas do município: a de origem não aparece.
 const opcoes=await modal.getByLabel('Remessa').locator('option').allInnerTexts();
 assert.equal(opcoes.length,1,'só a outra remessa do município: '+opcoes.join(' | '));
 assert.match(opcoes[0],/02/);
 assert.equal(await modal.getByLabel('Nome do cliente').inputValue(),'João da Silva');
 assert.equal(await modal.getByLabel('CPF (obrigatório)').inputValue(),'529.982.247-25');
 // A própria origem não pede a confirmação de CPF repetido.
 await page.waitForTimeout(600);
 assert.equal(await modal.getByText('Cadastrar como outro cliente mesmo assim').count(),0);
 const codigoNovo=(await modal.locator('.inp').filter({hasText:/_/}).last().innerText()).trim();
 assert.notEqual(codigoNovo,codigoOrigem);
 page.once('dialog',d=>d.accept());
 await modal.getByRole('button',{name:/Continuar para os documentos/}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Concluir sem documentos',exact:true}).click();
 const novoTitulo=page.getByRole('heading',{level:1,name:new RegExp(`^${codigoNovo}`)});await novoTitulo.waitFor();
 assert.match(await novoTitulo.innerText(),/João da Silva/);
 await page.waitForFunction(()=>/fin_receb_clientes/.test(document.getElementById('diagnostico').textContent));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sem rolagem lateral');
 await page.screenshot({path:`/tmp/nova-unidade-${width}.png`,fullPage:false});
 assert.deepEqual(errors,[]);console.log('PASS',width,'nova unidade',codigoOrigem,'->',codigoNovo);
 await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
