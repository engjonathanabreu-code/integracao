// PEND-29: nada só na memória no Campo offline. A foto vai para o IndexedDB na
// captura e o rascunho da unidade a cada resposta: o aplicativo fechado antes de
// salvar devolve tudo. A cópia completa fica sempre visível e pode ser importada.
// PEND-25: a importação junta por unidade e não troca trabalho deste aparelho.
// Somente dados fictícios.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
// PNG 1x1 fictício.
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const CAMPO='integracao-campo-offline-v1';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_TEST_EXECUTABLE_PATH?{executablePath:process.env.BROWSER_TEST_EXECUTABLE_PATH}:{})});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const abrir=async()=>{
   await page.goto((process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5186')+'/tests/browser.html?mobile');
   await page.evaluate(()=>{
    const b=window.baseFixture,n=b.processos_kanban[0],c=b.fin_receb_clientes[0];
    b.profiles[0].tipo='Topografia';
    b.integracao_moradores.push({colecao:'processos',registro_id:c.id,referencia_tabela:'fin_receb_clientes',referencia_id:c.id,dados:{nucleoId:n.id}});
    const fetchOriginal=window.fetch;
    window.fetch=(input,options)=>{
     const url=new URL(typeof input==='string'?input:input.url,location.href);
     if(url.pathname==='/api/resumo-moradores')return Promise.resolve(new Response(JSON.stringify({resumo:[]}),{headers:{'Content-Type':'application/json'}}));
     return fetchOriginal(input,options);
    };
   });
   // Depois de recarregar, a sessão guardada pode voltar sozinha.
   const email=page.getByLabel('E-mail',{exact:true}),menu=page.getByRole('navigation').getByRole('button',{name:/Campo offline/});
   await email.or(menu).first().waitFor({timeout:60000});
   if(await email.isVisible()){
    await email.fill('teste@example.invalid');
    await page.getByLabel('Senha',{exact:true}).fill('fixture');
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
   }
   await page.getByRole('navigation').getByRole('button',{name:/Campo offline/}).click();
  };
  await abrir();
  // A cópia de segurança aparece mesmo sem nenhum núcleo no aparelho.
  await page.getByRole('button',{name:'Baixar cópia completa',exact:true}).waitFor();
  await page.getByRole('button',{name:'Importar cópia',exact:true}).waitFor();
  const select=page.getByLabel('Núcleo para pré-carregar');
  const value=await select.locator('option').filter({hasText:'NUI01'}).getAttribute('value');
  await select.selectOption(value);
  await page.getByRole('button',{name:'Pré-carregar',exact:true}).click();
  await page.getByText('Morador Teste',{exact:true}).click();
  await page.getByText('Simular sem internet',{exact:true}).waitFor({state:'detached'}).catch(()=>{});
  const confrontante=page.locator('textarea[id^="confrontante-"]').first();
  await confrontante.fill('Rua fictícia do rascunho');
  await page.locator('input[type=file][capture]').setInputFiles({name:'fachada.png',mimeType:'image/png',buffer:PNG});
  await page.getByAltText('Fachada').waitFor();
  await page.waitForTimeout(800);
  // O aplicativo é fechado antes de salvar (câmera, pouca memória).
  await abrir();
  await page.getByText(/NUI01/).first().click();
  await page.getByText('Morador Teste',{exact:true}).click();
  await page.getByText(/Rascunho recuperado deste aparelho/).waitFor();
  assert.equal(await page.locator('textarea[id^="confrontante-"]').first().inputValue(),'Rua fictícia do rascunho');
  await page.getByAltText('Fachada').waitFor();
  assert.ok((await page.getByAltText('Fachada').getAttribute('src')).startsWith('data:image/'),'a foto volta do IndexedDB');
  // Salvo no aparelho sem internet: o rascunho deixa de existir.
  // Sair sem salvar mantém o rascunho.
  await page.getByRole('button',{name:/Unidades do/}).click();
  await page.getByRole('button',{name:'Sair sem salvar',exact:true}).click();
  await page.getByRole('button',{name:'Núcleos no aparelho',exact:true}).click();
  await page.getByText('Simular sem internet',{exact:true}).click();
  await page.getByText(/NUI01/).first().click();
  await page.getByText('Morador Teste',{exact:true}).click();
  await page.getByText(/Rascunho recuperado deste aparelho/).waitFor();
  await page.getByRole('button',{name:/Salvar no aparelho/}).click();
  await page.getByText(/salvo no aparelho/).first().waitFor();
  await page.getByRole('button',{name:/Unidades do/}).click();
  await page.getByText('Salvo no aparelho, aguardando envio',{exact:true}).waitFor();
  await page.getByText('Morador Teste',{exact:true}).click();
  await page.waitForTimeout(500);
  assert.equal(await page.getByText(/Rascunho recuperado deste aparelho/).count(),0);
  await page.getByRole('button',{name:/Unidades do/}).click();
  // Cópia completa: leva o pacote do Campo e a foto que a unidade ainda precisa.
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Baixar cópia completa',exact:true}).click()]);
  const copia=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  const pacote=JSON.parse(copia.pacotesAparelho.pacotes[CAMPO]);
  const [pk]=Object.values(pacote),[un]=pk.unidades.filter(u=>u.alterado);
  assert.equal(un.campo.confrontantes&&Object.values(un.campo.confrontantes).includes('Rua fictícia do rascunho'),true);
  const chave=un.campo.fotos[0].chave;
  assert.ok(copia.pacotesAparelho.fotos[chave].startsWith('data:image/'),'a cópia leva os bytes da foto ainda não enviada');
  // Importar uma cópia de outro aparelho: a unidade com trabalho deste aparelho fica como está.
  un.campo.confrontantes=Object.fromEntries(Object.keys(un.campo.confrontantes).map(k=>[k,'de outro aparelho']));un.alteradoEm=new Date(Date.now()+60000).toISOString();
  copia.pacotesAparelho.pacotes[CAMPO]=JSON.stringify(pacote);
  await page.locator('input[type=file][accept*="json"]').setInputFiles({name:'copia.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(copia))});
  await page.getByText(/Cópia importada: 0 unidade\(s\) e 0 cliente\(s\) trazidos\. 1 mantido\(s\) como estão neste aparelho/).waitFor();
  await page.getByText('Morador Teste',{exact:true}).click();
  assert.equal(await page.locator('textarea[id^="confrontante-"]').first().inputValue(),'Rua fictícia do rascunho');
  assert.deepEqual(errors,[]);
  console.log('PASS rascunho e foto no aparelho, cópia completa e importação por unidade');
  await context.close();
  // PEND-25: outro aparelho (contexto novo, sem nada guardado) abre com a cópia
  // antiga da conta no servidor. A unidade com levantamento não enviado vem por
  // unidade; o pacote deste aparelho continua sendo só dele.
  const outro=await browser.newContext({viewport:{width:1440,height:900}});
  const p2=await outro.newPage();p2.setDefaultTimeout(15000);
  const erros2=[];p2.on('pageerror',e=>erros2.push(e.message));
  await p2.goto((process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5186')+'/tests/browser.html?mobile');
  await p2.evaluate(async texto=>{
   const b=window.baseFixture,n=b.processos_kanban[0],c=b.fin_receb_clientes[0],dono=b.profiles[0].id,path=dono+'/copia-antiga-ficticia';
   b.profiles[0].tipo='Topografia';
   b.integracao_moradores.push({colecao:'processos',registro_id:c.id,referencia_tabela:'fin_receb_clientes',referencia_id:c.id,dados:{nucleoId:n.id}});
   await fetch('https://fixture.supabase.co/storage/v1/object/integracao/'+path,{method:'POST',body:texto});
   b.integracao_arquivos.push({colecao:'arquivos',registro_id:dono+'|integracao-campo-offline-v1',criado_por:dono,referencia_tabela:null,referencia_id:null,dados:{chave:'integracao-campo-offline-v1',path,hash:'0'.repeat(64),bytes:texto.length},updated_at:'2026-11-19T18:51:00Z'});
  },JSON.stringify(pacote));
  await p2.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');
  await p2.getByLabel('Senha',{exact:true}).fill('fixture');
  await p2.getByRole('button',{name:'Entrar',exact:true}).click();
  await p2.getByText('1 unidade(s) com levantamento não enviado foram trazidas da cópia antiga do pacote do Campo.',{exact:true}).waitFor({timeout:30000});
  await p2.getByRole('navigation').getByRole('button',{name:/Campo offline/}).click();
  await p2.getByText(/1 aguardando envio/).waitFor();
  assert.deepEqual(erros2,[]);
  console.log('PASS cópia antiga da conta juntada por unidade em outro aparelho');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
