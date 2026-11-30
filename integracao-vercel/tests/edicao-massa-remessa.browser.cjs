const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// EDI-C10: número da remessa do Financeiro travado. EDI-C12: mover clientes selecionados para outra remessa.
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{
 for(const largura of [1280,390]){
  const p=await b.newPage({viewport:{width:largura,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  await p.goto((process.env.TEST_ORIGIN||'http://127.0.0.1:5182')+'/tests/browser.html?mover'+(largura<600?'&mobile':''));
  await p.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await p.getByLabel('Senha',{exact:true}).fill('fixture');await p.getByRole('button',{name:'Entrar',exact:true}).click();
  if(largura<600)await p.getByRole('button',{name:'Abrir menu'}).click();
  await p.getByRole('button',{name:'Clientes',exact:true}).first().click();await p.getByPlaceholder('Buscar município ou prefixo').waitFor();
  await p.getByRole('row').filter({hasText:'Município teste'}).getByText('Município teste',{exact:true}).click();
  await p.getByText('Município teste 01',{exact:true}).first().click();
  await p.getByRole('heading',{name:/Município teste 01/}).waitFor();

  // EDI-C10
  await p.getByRole('button',{name:'Editar',exact:true}).click();
  assert.equal(await p.locator('#rnum').isDisabled(),true,'número da remessa do Financeiro travado');
  await p.getByText(/O número vem do código desta remessa no Financeiro/).waitFor();
  assert.equal(await p.locator('#rtit').isDisabled(),false,'título continua editável');
  await p.getByRole('button',{name:'Voltar',exact:true}).click();

  // EDI-C12
  await p.getByRole('tab',{name:'Todos os moradores'}).click();
  await p.getByText('Morador Dois',{exact:true}).waitFor();
  await p.getByLabel('Selecionar TST01_002',{exact:true}).check();
  assert.match(await p.locator('h1').first().innerText(),/Município teste 01/,'marcar não abre a ficha');
  await p.getByRole('button',{name:'Mover para remessa ou núcleo'}).click();
  await p.locator('#mover-destino').selectOption({label:'Município teste 02, Remessa dois'});
  await p.getByText(/1 cliente será movido/).waitFor();
  if(largura===390){const sobra=await p.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);assert.ok(sobra<=1,`sem rolagem lateral no celular (${sobra}px)`);}
  await p.getByRole('button',{name:'Mover 1 cliente',exact:true}).click();
  await p.getByRole('status').filter({hasText:'1 cliente movido de 1.'}).waitFor();
  const cliente=await p.evaluate(()=>window.baseFixture.fin_receb_clientes.find(c=>c.nome==='Morador Dois'));
  assert.equal(cliente.remessa_id,'00000000-0000-4000-8000-000000000107');
  assert.equal(cliente.codigo,'TST01_002','mover não renumera');
  await p.getByRole('button',{name:'Fechar',exact:true}).first().click();
  await p.getByText('Morador Dois',{exact:true}).waitFor({state:'detached'});
  assert.deepEqual(errors,[]);await p.close();
 }
 console.log('Edição de remessa e mover clientes em massa: OK.');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});
