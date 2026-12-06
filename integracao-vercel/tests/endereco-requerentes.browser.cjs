const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const JSZip=require('jszip');

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(15000);
  const origin=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5187';
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/tests/browser.html');
  await page.getByLabel('E-mail',{exact:true}).waitFor();
  await page.evaluate(()=>{
   const b=window.baseFixture,c=b.fin_receb_clientes[0];c.cpf_cnpj='52998224725';
   const qual={rg:'123456',profissao:'Analista',mae:'Mãe Fictícia'};
   const row={colecao:'processos',registro_id:c.id,referencia_id:c.id,referencia_tabela:'fin_receb_clientes',dados:{
    nucleoId:b.processos_kanban[0].id, etapa:0, requerente:{...qual,estadoCivil:'União estável',renda:'5305,12'},
    conjuge:{...qual,nome:'Cônjuge Exemplo',cpf:'11144477735'}, corequerentes:[{id:'cr-ana',tipo:'normal',pessoa:{...qual,nome:'Outra Exemplo',cpf:'39053344705',estadoCivil:'Solteiro(a)',renda:'870,83'},conjuge:{}}],
    social:{rendaFamiliar:'2400'},endereco:{logradouro:'Rua Comum',municipio:'Cidade Comum',uf:'SC'},enderecoImovel:{logradouro:'Rua do Imóvel'}
   }};
   b.integracao_moradores=b.integracao_moradores.filter(x=>x.registro_id!==c.id);b.integracao_moradores.push(row);
  });
  await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');
  await page.getByLabel('Senha',{exact:true}).fill('fixture');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  async function abrir(){
   await page.getByRole('button',{name:/Buscar cliente PF/}).click();
   await page.getByRole('combobox',{name:'Buscar cliente por nome, cônjuge ou código'}).fill('Morador');
   await page.getByRole('option',{name:/Morador Teste/}).click();
   await page.getByRole('tab',{name:/Cadastro/}).click();
  }
  await abrir();
  const endereco=(nome)=>page.getByRole('group',{name:'Residência de '+nome,exact:true});
  const ligar=(g)=>g.getByRole('checkbox',{name:'Informar endereço diferente do compartilhado'});
  const titular=endereco('Morador Teste'),conjuge=endereco('Cônjuge Exemplo');
  assert.equal(await ligar(titular).isChecked(),false);
  assert.equal(await titular.getByLabel('Logradouro',{exact:true}).count(),0);
  const preencher=async(g,rua,cidade,uf)=>{
   await ligar(g).check();
   for(const [nome,valor] of [['Logradouro',rua],['Número','21'],['Bairro','Bairro Teste'],['Município',cidade],['UF',uf],['CEP','89140000']])
    await g.getByLabel(nome,{exact:true}).fill(valor);
  };
  await preencher(titular,'Rua Titular','Cidade Titular','PR');
  await preencher(conjuge,'Rua Cônjuge','Cidade Conjuge','SC');
  await page.getByRole('button',{name:'Outra Exemplo',exact:true}).click();
  const outra=endereco('Outra Exemplo');await preencher(outra,'Rua Outra','Cidade Outra','RS');
  const salvar=page.getByRole('button',{name:'Salvar alterações',exact:true});
  await salvar.press('Enter');
  const dados=()=>{const b=window.baseFixture;return b.integracao_moradores.find(x=>x.registro_id===b.fin_receb_clientes[0].id)?.dados;};
  await page.waitForFunction(()=>window.baseFixture.integracao_moradores.find(x=>x.registro_id===window.baseFixture.fin_receb_clientes[0].id)?.dados?.corequerentes?.[0]?.pessoa?.enderecoResidencial?.logradouro==='Rua Outra');
  await page.getByText(/Gravação confirmada/).first().waitFor();
  let d=await page.evaluate(dados);
  assert.equal(d.requerente.enderecoResidencial.logradouro,'Rua Titular');
  assert.equal(d.conjuge.enderecoResidencial.logradouro,'Rua Cônjuge');
  assert.equal(d.endereco.logradouro,'Rua Comum');
  assert.equal(d.enderecoImovel.logradouro,'Rua do Imóvel');
  await page.getByRole('tab',{name:/Comercial/}).click();
  for (const nomeDoc of ['Declaração de residência','Declaração de renda']) {
   for (const [id,nome,rua,cidade,outro] of [
    ['requerente','Morador Teste','Rua Titular','Cidade Titular/PR','Outra Exemplo'],
    ['corequerentes:cr-ana','Outra Exemplo','Rua Outra','Cidade Outra/RS','Morador Teste'],
   ]) {
    const seletor=page.getByRole('combobox',{name:`Declarante para ${nomeDoc}`});
    await seletor.selectOption(id);
    const card=page.locator('.card').filter({has:seletor}).last();
    const conteudo=await card.innerText();assert.doesNotMatch(conteudo,/Falta preencher/,`${nomeDoc} - ${id}: ${conteudo}`);
    await card.getByRole('button',{name:'Ver e baixar'}).click();
    const modal=page.getByRole('dialog',{name:nomeDoc,exact:true});
    await modal.getByTitle(`Prévia de ${nomeDoc}`).waitFor();
    const download=page.waitForEvent('download');
    await modal.getByRole('button',{name:'Baixar Word',exact:true}).click();
    const arquivo=await download;
    const zip=await JSZip.loadAsync(await fs.readFile(await arquivo.path()));
    const texto=(await zip.file('word/document.xml').async('string')).replace(/<[^>]+>/g,'');
    for (const trecho of [nome,rua,cidade]) assert.ok(texto.includes(trecho),trecho);
    assert.ok(!texto.includes(outro),outro);
    assert.doesNotMatch(texto,/Rua Cônjuge|Cônjuge Exemplo/);
    if (nomeDoc.endsWith('renda')) {
     assert.match(texto,/renda mensal individual/);
     assert.ok(texto.includes(id==='requerente'?'5.305,12':'870,83'));
     assert.doesNotMatch(texto,/2\.400,00/);
    }
    await modal.getByRole('button',{name:'Fechar',exact:true}).last().click();
   }
  }
  await page.getByRole('tab',{name:/Cadastro/}).click();
  await ligar(conjuge).uncheck();await salvar.press('Enter');
  await page.waitForFunction(()=>window.baseFixture.integracao_moradores.find(x=>x.registro_id===window.baseFixture.fin_receb_clientes[0].id)?.dados?.conjuge?.enderecoResidencial===null);
  d=await page.evaluate(dados);
  assert.equal(d.requerente.enderecoResidencial.logradouro,'Rua Titular');
  assert.equal(d.corequerentes[0].pessoa.enderecoResidencial.logradouro,'Rua Outra');
  assert.equal(d.endereco.logradouro,'Rua Comum');
  assert.equal(d.enderecoImovel.logradouro,'Rua do Imóvel');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS endereço por pessoa, compartilhado e retorno ao padrão',width);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
