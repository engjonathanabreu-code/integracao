// CRM (02/12/2026): conversão de lead sem cadastro duplicado, em 390 px.
// Fixture isolada (tests/crm-browser-fixture.js): nenhum dado ou pedido de produção.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
const LIGAR='É este cliente — ligar a venda',NOVO=/Não é este cadastro: é outro cliente ou uma nova unidade \(outro lote\) deste cliente — criar cadastro novo/;
async function entrar(p,extra=''){
 await p.goto('http://127.0.0.1:5178/tests/browser.html?crm'+extra);
 await p.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await p.getByLabel('Senha',{exact:true}).fill('fixture');
 await p.getByRole('button',{name:'Entrar',exact:true}).click();await p.getByRole('button',{name:'CRM',exact:true}).click();
 // Menu lateral só no desktop: entra no CRM e então reduz para a largura de celular.
 await p.getByRole('button',{name:'Cadastrar lead',exact:true}).waitFor();await p.setViewportSize({width:390,height:844});
}
async function cadastrarLead(p,nome,telefone){
 await p.getByRole('button',{name:'Cadastrar lead',exact:true}).click();await p.getByLabel('Nome do lead').fill(nome);await p.getByLabel('Telefone',{exact:true}).fill(telefone);
 await p.getByLabel('Município do lead').selectOption({index:1});await p.getByRole('checkbox',{name:'Bia Comercial',exact:true}).check();
 await p.getByRole('button',{name:'Salvar lead',exact:true}).click();await p.getByText(/Lead cadastrado para Bia Comercial/).waitFor();
 if(await p.getByRole('button',{name:'Detalhada',exact:true}).count())await p.getByRole('button',{name:'Detalhada',exact:true}).click();
}
async function pedirContrato(p,nome){
 const f=p.getByRole('form',{name:`Negociação de ${nome}`});
 await f.getByLabel('Status',{exact:true}).selectOption('Contrato');await f.getByRole('button',{name:/Usar remessa mais recente/}).click();
 await f.getByRole('button',{name:'Salvar negociação e status'}).click();return f;
}
const pedidos=p=>p.evaluate(()=>window.baseFixture.integracao_crm_conversao_pedidos.map(x=>({rpc:x.rpc,cliente:x.p_cliente||null})));
const clientes=p=>p.evaluate(()=>window.baseFixture.fin_receb_clientes.length);
const semRolagemLateral=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{
 const p=await b.newPage({viewport:{width:1440,height:1000}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await entrar(p);
 const antes=await clientes(p);
 // 1. O vendedor escreveu o código do cliente no nome do lead: o painel aparece antes de gravar.
 await cadastrarLead(p,'TST01_001 Morador','47999990000');
 const f=await pedirContrato(p,'TST01_001 Morador');
 const painel=f.getByRole('region',{name:'Este cliente já está cadastrado?'});await painel.waitFor();
 await painel.getByText('TST01_001 · Morador Teste',{exact:true}).waitFor();await painel.getByText(/Motivo: código citado no nome do lead/).waitFor();
 await painel.getByText(/No CRM com Ana Comercial/).waitFor();
 assert.equal(await f.getByRole('button',{name:'Salvar negociação e status'}).count(),0,'sem salvar direto enquanto o painel pede a escolha');
 assert.deepEqual(await pedidos(p),[],'nada foi convertido ainda');assert.equal(await semRolagemLateral(p),true,'cabe em 390 px');
 await painel.scrollIntoViewIfNeeded();await p.screenshot({path:'/tmp/crm-conversao-candidatos-390.png'});
 // "Voltar sem salvar" fecha o painel e devolve o botão de salvar.
 await painel.getByRole('button',{name:'Voltar sem salvar'}).click();await f.getByRole('button',{name:'Salvar negociação e status'}).click();await painel.waitFor();
 await painel.getByRole('button',{name:`${LIGAR}: TST01_001 · Morador Teste`}).click();
 // Espera o pedido chegar ao servidor fictício: o botão da ficha já existia antes do clique (cliente existente).
 await p.waitForFunction(()=>window.baseFixture.integracao_crm_conversao_pedidos.length===1);
 await p.getByRole('button',{name:'Abrir ficha de Morador Teste'}).first().waitFor();
 assert.deepEqual(await pedidos(p),[{rpc:'integracao_crm_converter_lead_existente',cliente:'00000000-0000-4000-8000-000000000004'}]);
 assert.equal(await clientes(p),antes,'nenhum cadastro novo');
 // 2. Mesmo nome (sem o texto entre parênteses), mas é outra unidade: cria cadastro novo pela RPC confirmada.
 await cadastrarLead(p,'Morador Teste (lote 2)','47988887777');
 const g=await pedirContrato(p,'Morador Teste (lote 2)');
 const painel2=g.getByRole('region',{name:'Este cliente já está cadastrado?'});await painel2.getByText(/Motivo: mesmo nome/).waitFor();
 await painel2.getByRole('button',{name:NOVO}).click();
 await p.waitForFunction(()=>window.baseFixture.integracao_crm_conversao_pedidos.length===2);
 assert.deepEqual((await pedidos(p))[1],{rpc:'integracao_crm_converter_lead_novo',cliente:null});
 assert.equal(await clientes(p),antes+1);
 // 3. Sem candidato, converte direto pela RPC confirmada (nunca pela antiga).
 await cadastrarLead(p,'Pessoa Sem Cadastro','47911112222');
 await pedirContrato(p,'Pessoa Sem Cadastro');
 await p.waitForFunction(()=>window.baseFixture.integracao_crm_conversao_pedidos.length===3);
 assert.equal((await pedidos(p))[2].rpc,'integracao_crm_converter_lead_novo');
 assert.deepEqual(errors,[]);
 // 4. O servidor recusa (corrida ou candidato que a tela não viu): o mesmo painel aparece com os candidatos do DETAIL.
 const q=await b.newPage({viewport:{width:1440,height:1000}}),errosQ=[];q.on('pageerror',e=>errosQ.push(e.message));
 await entrar(q,'&corridaDuplicado');
 await cadastrarLead(q,'Pessoa Diferente','47933334444');
 const h=await pedirContrato(q,'Pessoa Diferente');
 const painel3=h.getByRole('region',{name:'Este cliente já está cadastrado?'});await painel3.getByText('TST01_001 · Morador Teste',{exact:true}).waitFor();
 await painel3.getByText(/Motivo: mesmo telefone/).waitFor();
 await q.getByText(/Este cliente já parece estar cadastrado\. Escolha abaixo/).first().waitFor();
 assert.equal(await semRolagemLateral(q),true);
 await painel3.getByRole('button',{name:`${LIGAR}: TST01_001 · Morador Teste`}).click();
 await q.waitForFunction(()=>window.baseFixture.integracao_crm_conversao_pedidos.some(x=>x.rpc==='integracao_crm_converter_lead_existente'));
 assert.deepEqual((await pedidos(q)).map(x=>x.rpc),['integracao_crm_converter_lead_novo','integracao_crm_converter_lead_existente']);
 assert.deepEqual(errosQ,[]);
 console.log('Conversão sem duplicar: painel, ligar ao existente, cadastro novo e recusa do servidor em 390 px: OK');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
