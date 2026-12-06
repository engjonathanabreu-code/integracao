const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(15000);
  const origin=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5187';
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/tests/browser.html');
  await page.getByLabel('E-mail',{exact:true}).waitFor();
  await page.evaluate(()=>{
   const b=window.baseFixture,c=b.fin_receb_clientes[0];
   const row={colecao:'processos',registro_id:c.id,referencia_id:c.id,referencia_tabela:'fin_receb_clientes',dados:{
    nucleoId:b.processos_kanban[0].id,etapa:0,endereco:{logradouro:'Rua Residencial'},enderecoImovel:{logradouro:'Rua Comum'},
    unidades:[{id:'lote-a',area:'120',memorial:'',loteQuadra:''}]
   }};
   b.integracao_moradores=b.integracao_moradores.filter(x=>x.registro_id!==c.id);b.integracao_moradores.push(row);
  });
  await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');
  await page.getByLabel('Senha',{exact:true}).fill('fixture');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:/Buscar cliente PF/}).click();
  await page.getByRole('combobox',{name:'Buscar cliente por nome, cônjuge ou código'}).fill('Morador');
  await page.getByRole('option',{name:/Morador Teste/}).click();
  await page.getByRole('tab',{name:/Unidade/}).click();
  await page.getByRole('button',{name:'Adicionar unidade',exact:true}).click();
  const grupo=page.getByRole('group',{name:/Endereço do imóvel da unidade .*B$/});
  await grupo.getByText(/Rua Comum/).waitFor();
  const alternar=grupo.getByRole('checkbox',{name:'Informar endereço próprio desta unidade'});
  assert.equal(await alternar.isChecked(),false);
  await alternar.check();
  const salvar=page.getByRole('button',{name:'Salvar unidades',exact:true});
  assert.equal(await salvar.isDisabled(),true,'abrir os campos não gera gravação vazia');
  await grupo.getByLabel('Logradouro',{exact:true}).fill('Rua exclusiva B');
  await grupo.getByLabel('Número',{exact:true}).fill('8');
  await salvar.press('Enter');
  await page.waitForFunction(()=>window.baseFixture.integracao_moradores.find(x=>x.registro_id===window.baseFixture.fin_receb_clientes[0].id)?.dados?.unidades?.[1]?.enderecoImovel?.logradouro==='Rua exclusiva B');
  await page.getByText('Unidades salvas.',{exact:true}).first().waitFor();
  const dados=()=>{const b=window.baseFixture;return b.integracao_moradores.find(x=>x.registro_id===b.fin_receb_clientes[0].id).dados;};
  const gravado=await page.evaluate(dados);
  assert.equal(gravado.unidades[0].id,'lote-a');
  assert.equal(gravado.unidades[0].enderecoImovel,undefined);
  assert.equal(gravado.endereco.logradouro,'Rua Residencial');
  assert.equal(gravado.enderecoImovel.logradouro,'Rua Comum');
  await alternar.uncheck();
  await salvar.press('Enter');
  await page.waitForFunction(()=>window.baseFixture.integracao_moradores.find(x=>x.registro_id===window.baseFixture.fin_receb_clientes[0].id)?.dados?.unidades?.[1]?.enderecoImovel===null);
  await grupo.getByText(/Rua Comum/).waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS cadastro e confirmação do endereço do lote B',width);
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
