const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// PEND-17: ficha de um cliente antigo com CPF gravado fora da regra do banco (9 dígitos).
// Depois do SQL do gatilho (02/12/2026) o banco só confere o documento quando ele muda:
// a ficha avisa e aponta o documento, e mudar a situação grava normalmente, com o aviso
// mantido. Dados fictícios.
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 await page.goto((process.env.TEST_ORIGIN||'http://127.0.0.1:5178')+'/tests/browser.html?busca&mobile');
 await page.waitForFunction(()=>!!window.baseFixture);
 await page.evaluate(()=>{window.baseFixture.fin_receb_clientes[0].cpf_cnpj='123.456.789';});
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).waitFor();
 await page.getByRole('button',{name:/Buscar cliente PF/}).click();
 await page.getByRole('combobox',{name:/Buscar cliente por nome, cônjuge ou código/}).fill('joao');
 await page.getByRole('option',{name:/João da Silva/}).click();
 await page.getByRole('heading',{name:/João da Silva/}).waitFor();
 // Aviso na ficha, apontando o documento, sem repetir o número.
 const aviso=page.locator('[data-documento-gravado="fora-da-regra"]');
 await aviso.getByText(/O CPF gravado deste cliente tem 9 dígitos, e o banco só aceita CPF com 11 ou CNPJ com 14\. Corrija o CPF na aba Cadastro/).waitFor();
 assert.doesNotMatch(await aviso.innerText(),/123|não dá para salvar/);
 const gravacoes=()=>page.evaluate(()=>document.getElementById('diagnostico').textContent);
 const antes=await gravacoes();
 // Mudar a situação grava em fin_receb_clientes normalmente: o documento antigo não barra.
 // (A aba Cadastro continua pedindo o CPF certo para salvar o formulário inteiro.)
 await page.getByRole('button',{name:/^Situação: Ativo/}).click();
 const modal=page.getByRole('dialog');
 await modal.getByText('Inativo',{exact:true}).click();await modal.getByLabel('Motivo').fill('Mudança de teste fictícia');
 await modal.getByRole('button',{name:'Salvar situação'}).click();
 await modal.waitFor({state:'detached'});
 await page.waitForFunction(antes=>document.getElementById('diagnostico').textContent!==antes&&/fin_receb_clientes/.test(document.getElementById('diagnostico').textContent),antes);
 await page.getByRole('button',{name:/^Situação: Inativo/}).waitFor();
 assert.equal(await aviso.count(),1,'o aviso continua enquanto o CPF não for corrigido');
 assert.deepEqual(errors,[]);console.log('pend17 documento antigo ok');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
