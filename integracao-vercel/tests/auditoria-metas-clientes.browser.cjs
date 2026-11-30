const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function abrir(page, mobile, tela) {
  if (mobile) await page.getByRole('button', {name:'Abrir menu'}).click();
  await page.getByRole('navigation').getByRole('button', {name:tela,exact:true}).click();
}

// PEND-01: a ficha de teste começa com um status antigo já gravado ("Proposta enviada").
const FICHA_TESTE = '00000000-0000-4000-8000-000000000004';
const STATUS_ACEITOS = ['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'];
const comStatusAntigo = ficha=>{ window.baseFixture.integracao_moradores.find(r=>r.registro_id===ficha).dados.requerente={statusCRM:'Proposta enviada'}; };

async function iniciar(browser, mobile, preparar = comStatusAntigo) {
  const context = await browser.newContext({viewport:mobile ? {width:390,height:844} : {width:1440,height:1000}});
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto((process.env.TEST_ORIGIN || 'http://127.0.0.1:5178') + '/tests/browser.html?busca&mobile&confrontantes');
  await page.waitForFunction(()=>!!window.baseFixture);
  await page.evaluate(preparar,FICHA_TESTE);
  await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');
  await page.getByLabel('Senha',{exact:true}).fill('fixture');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('button',{name:'Atualizar dados',exact:true}).waitFor();
  return {context,page};
}

async function buscaGlobal(page) {
  await page.getByRole('button',{name:/Buscar cliente PF/}).click();
  return page.getByRole('combobox',{name:/Buscar cliente por nome, cônjuge ou código/});
}

async function testeBusca(page) {
  const busca = await buscaGlobal(page);
  await busca.fill('joao');
  await page.getByRole('option',{name:/João Avulso/}).waitFor();
  // UI-C11: o primeiro resultado já vem selecionado; as setas fixam a escolha.
  assert.match(await page.getByRole('option',{selected:true}).innerText(),/João Avulso/);
  await busca.press('ArrowDown');
  await busca.press('ArrowUp');
  assert.match(await page.getByRole('option',{selected:true}).innerText(),/João Avulso/);
  await page.evaluate(async()=>{
    const api = await import('/src/dados-compartilhados.js');
    const servidor = window.fetch;
    window.buscasTeste = 0;
    window.fetch = async(input,opcoes)=>{
      const url = new URL(typeof input==='string' ? input : input.url,location.href);
      const resposta = await servidor(input,opcoes);
      if (url.pathname.endsWith('/fin_receb_clientes') && url.searchParams.get('select')==='id,nome,codigo,municipio_id,remessa_id') {
        window.buscasTeste++;
        const linhas = await resposta.json();
        if(window.buscasTeste===1)await new Promise(r=>setTimeout(r,150));
        for(const row of linhas)if(row.codigo==='AVU_003')row.nome=window.buscasTeste===1?'João Antigo Transitório':'João da Revisão';
        return Response.json(linhas);
      }
      return resposta;
    };
    api.invalidarIndiceClientes();
    api.invalidarIndiceClientes();
    setTimeout(api.invalidarIndiceClientes,220);
  });
  await page.getByRole('option',{name:/João da Revisão/}).waitFor();
  assert.equal(await busca.inputValue(),'joao');
  assert.match(await page.getByRole('option',{selected:true}).innerText(),/João da Revisão/);
  assert.equal(await page.getByRole('option',{name:/João Antigo Transitório/}).count(),0);
  assert.equal(await page.evaluate(()=>window.buscasTeste),2);
  await page.getByRole('option',{name:/João da Silva/}).click();
  await page.getByRole('heading',{name:/João da Silva/}).waitFor();
}

async function testeCadastro(page,mobile) {
  const nome = page.getByLabel(/Nome completo/).first();
  await nome.fill('Rascunho do morador fictício');
  let avisos = 0;
  page.on('dialog',dialog=>{
    assert.match(dialog.message(),/Descartar o rascunho/);
    avisos++;
    if(avisos===1)void dialog.dismiss(); else void dialog.accept();
  });
  await abrir(page,mobile,'Início');
  assert.equal(await nome.inputValue(),'Rascunho do morador fictício');
  if (mobile && await page.getByRole('navigation').getByRole('button',{name:'Início',exact:true}).isVisible()) {
    await page.getByRole('navigation').getByRole('button',{name:'Início',exact:true}).click();
  } else {
    await abrir(page,mobile,'Início');
  }
  await page.getByRole('button',{name:/Buscar cliente PF/}).waitFor();
  assert.equal(avisos,2);
  page.removeAllListeners('dialog');
  const busca = await buscaGlobal(page);
  await busca.fill('tst01_001');
  await page.getByRole('option',{name:/João da Silva/}).click();
  assert.equal(await page.getByLabel(/Nome completo/).first().inputValue(),'João da Silva');
}

const opcoesStatus = campo=>campo.locator('option').evaluateAll(os=>os.map(o=>({texto:o.textContent,valor:o.value,livre:!o.disabled})));

// PEND-01: só os cinco status que o cartão do CRM aceita são selecionáveis; o valor antigo aparece como rótulo.
async function testeStatusCliente(page) {
  const status = page.getByLabel('Status do cliente',{exact:true});
  assert.equal(await status.isEnabled(),true);
  assert.equal(await status.inputValue(),'Proposta enviada');
  assert.deepEqual(await opcoesStatus(status),[
    {texto:'Não definido',valor:'',livre:false},
    ...STATUS_ACEITOS.map(s=>({texto:s,valor:s,livre:true})),
    {texto:'Proposta enviada (status antigo)',valor:'Proposta enviada',livre:false},
  ]);
  await page.getByText('Status antigo. Hoje equivale a "Negociação".',{exact:true}).waitFor();
  await status.selectOption('Negociação');
  assert.deepEqual(await opcoesStatus(status),[{texto:'Não definido',valor:'',livre:false},...STATUS_ACEITOS.map(s=>({texto:s,valor:s,livre:true}))]);
  await page.getByText('Mesma lista usada no CRM da Integral.',{exact:true}).waitFor();
}

async function testeStatusGravado(page) {
  assert.equal(await page.evaluate(ficha=>window.baseFixture.integracao_moradores.find(r=>r.registro_id===ficha).dados.requerente.statusCRM,FICHA_TESTE),'Negociação');
  const status = page.getByLabel('Status do cliente',{exact:true});
  assert.equal(await status.inputValue(),'Negociação');
  assert.deepEqual((await opcoesStatus(status)).filter(o=>o.livre).map(o=>o.valor),STATUS_ACEITOS);
}

// PEND-01: quem edita a ficha sem acesso ao CRM (aqui, Financeiro) vê o status desabilitado, com o motivo.
async function testeStatusSemCRM(browser) {
  const {context,page} = await iniciar(browser,false,ficha=>{
    window.baseFixture.profiles[0].tipo='Financeiro';
    window.baseFixture.integracao_moradores.find(r=>r.registro_id===ficha).dados.requerente={statusCRM:'Cliente novo'};
  });
  const busca = await buscaGlobal(page);
  await busca.fill('tst01_001');
  await page.getByRole('option',{name:/João da Silva/}).click();
  const status = page.getByLabel('Status do cliente',{exact:true});
  await status.waitFor();
  assert.equal(await page.getByLabel(/Nome completo/).first().isEnabled(),true,'o restante da ficha continua editável');
  assert.equal(await status.isDisabled(),true);
  assert.equal(await status.inputValue(),'Cliente novo');
  await page.getByText('Só quem tem acesso ao CRM (Comercial e Diretoria) altera o status do cliente.',{exact:true}).waitFor();
  await context.close();
}

async function testeConfirmacaoCadastro(page) {
  await page.evaluate(()=>{
    const servidor = window.fetch;
    window.escritasCadastro = 0;
    window.fetch = async (input,opcoes)=>{
      const url = new URL(typeof input==='string' ? input : input.url,location.href);
      if (url.pathname.endsWith('/integracao_gravar')) {
        const operacoes = JSON.parse(opcoes.body).operacoes;
        if (operacoes.some(o=>o.table==='fin_receb_clientes' && o.changes?.nome==='Morador sintético revisado')) {
          window.escritasCadastro++;
          await new Promise(resolve=>{window.liberarCadastro=resolve;});
        }
      }
      return servidor(input,opcoes);
    };
  });
  await page.getByLabel(/Nome completo/).first().fill('Morador sintético revisado');
  await page.getByRole('button',{name:'Salvar alterações',exact:true}).click();
  await page.waitForFunction(()=>window.escritasCadastro===1);
  const sucesso = page.getByText('Cadastro salvo. Gravação confirmada.',{exact:true});
  assert.equal(await sucesso.count(),0);
  assert.equal(await page.getByRole('button',{name:'Confirmando…',exact:true}).isDisabled(),true);
  await page.evaluate(()=>window.liberarCadastro());
  await sucesso.waitFor();
  assert.equal(await page.evaluate(()=>window.escritasCadastro),1);
}

async function testeMeta(page,mobile) {
  await abrir(page,mobile,'Metas');
  await page.getByRole('button',{name:'Nova Meta',exact:true}).click();
  const dialogo = page.getByRole('dialog',{name:'Nova Meta'});
  const titulo = dialogo.getByLabel('Título da meta');
  await titulo.fill('Rascunho fictício da meta');
  let pedidos = 0;
  page.on('dialog',dialog=>{
    assert.match(dialog.message(),/Descartar o rascunho/);
    pedidos++;
    if(pedidos<3)void dialog.dismiss(); else void dialog.accept();
  });
  await titulo.press('Escape');
  assert.equal(await titulo.inputValue(),'Rascunho fictício da meta');
  await dialogo.getByRole('button',{name:'Fechar',exact:true}).click();
  assert.equal(await titulo.inputValue(),'Rascunho fictício da meta');
  await dialogo.getByRole('button',{name:'Cancelar',exact:true}).click();
  await dialogo.waitFor({state:'hidden'});
  assert.equal(pedidos,3);
  await page.getByRole('button',{name:'Nova Meta',exact:true}).click();
  assert.equal(await titulo.inputValue(),'');
}

(async()=>{
  const browser = await chromium.launch({headless:true});
  try {
    for(const mobile of [false,true]) {
      const {context,page} = await iniciar(browser,mobile);
      await testeBusca(page);
      await testeCadastro(page,mobile);
      await testeStatusCliente(page);
      await testeConfirmacaoCadastro(page);
      await testeStatusGravado(page);
      await testeMeta(page,mobile);
      console.log(mobile?'Móvel':'Desktop','busca revisada, seleção preservada, descarte explícito, status do CRM restrito e cadastro confirmado após a resposta.');
      await context.close();
    }
    await testeStatusSemCRM(browser);
    console.log('Sem acesso ao CRM: status do cliente desabilitado, com o motivo.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
