const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// PEND-17: ficha de um cliente antigo com CPF gravado fora da regra do banco (9 dígitos).
// A ficha avisa e aponta o documento; mudar a situação é recusado na tela, sem gravação
// e sem pendência; corrigido o CPF, a ficha grava e o aviso some. Dados fictícios.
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
 await aviso.getByText(/O CPF gravado deste cliente tem 9 dígitos, e o banco só aceita CPF com 11 ou CNPJ com 14\. Até ele ser corrigido, não dá para salvar mudanças de nome, código, remessa, situação ou condições de venda/).waitFor();
 assert.doesNotMatch(await aviso.innerText(),/123/);
 const gravacoes=()=>page.evaluate(()=>document.getElementById('diagnostico').textContent);
 const antes=await gravacoes();
 // Mudar a situação grava em fin_receb_clientes: recusado na tela, com a explicação.
 await page.getByRole('button',{name:/^Situação: Ativo/}).click();
 const modal=page.getByRole('dialog');
 await modal.getByText('Inativo',{exact:true}).click();await modal.getByLabel('Motivo').fill('Mudança de teste fictícia');
 await modal.getByRole('button',{name:'Salvar situação'}).click();
 await modal.getByRole('alert').getByText(/CPF do requerente: o CPF gravado deste cliente não tem 11 dígitos.*Corrija o CPF na aba Cadastro/).waitFor();
 await page.waitForTimeout(800);
 assert.equal(await gravacoes(),antes,'nada foi enviado ao servidor');
 // Sair do modal descarta o rascunho (nada foi guardado).
 page.once('dialog',d=>{assert.match(d.message(),/Descartar o rascunho/);d.accept();});
 await modal.getByRole('button',{name:'Voltar'}).click();
 await modal.waitFor({state:'detached'});
 await page.getByRole('button',{name:/^Situação: Ativo/}).waitFor();
 // "Corrigir o documento" leva ao CPF; corrigido, a ficha grava e o aviso some.
 await aviso.getByRole('button',{name:'Corrigir o documento'}).click();
 const cpf=page.locator('[id="requerente.cpf"]');
 await page.waitForFunction(()=>document.activeElement?.id==='requerente.cpf');
 await cpf.fill('529.982.247-25');
 await page.getByRole('button',{name:'Salvar alterações'}).click();
 await page.waitForFunction(()=>/fin_receb_clientes/.test(document.getElementById('diagnostico').textContent));
 await aviso.waitFor({state:'detached'});
 assert.deepEqual(errors,[]);console.log('pend17 documento antigo ok');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
