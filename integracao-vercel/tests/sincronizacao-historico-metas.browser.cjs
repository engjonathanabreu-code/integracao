// USO-M4: a leitura geral não baixa o histórico inteiro das metas; ao abrir a
// meta, o histórico dela é lido e aparece. Dados fictícios, simulador local.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext(),page=await context.newPage();
  await page.goto('http://127.0.0.1:5178/tests/browser.html?mobile');
  await page.evaluate(()=>{
   baseFixture.profiles[0].tipo='Projetos';baseFixture.meta_setores[0].nome='Projeto';
   const meta=baseFixture.metas[0],d=new Date(),dia=d.getDay();d.setDate(d.getDate()-(dia===0?6:dia-1));
   meta.semana_inicio=d.toISOString().slice(0,10);meta.titulo='Meta com histórico fictício';
   const h=(n,acao,descricao,em)=>({id:`00000000-0000-4000-8000-0000000009${n}`,meta_id:meta.id,meta_titulo:meta.titulo,entidade_tipo:'avulsa',entidade_id:null,acao,descricao,autor_id:baseFixture.profiles[0].id,created_at:em});
   baseFixture.meta_historico.push(h(11,'Criada','Registro antigo fictício','2026-09-14T12:00:00Z'),h(12,'Comentário','Comentário antigo fictício','2026-09-15T12:00:00Z'),h(13,'Conclusão solicitada','Pedido fictício','2026-09-16T12:00:00Z'));
   window.pedidosHistorico=[];const buscar=window.fetch;
   window.fetch=(input,options)=>{const u=String(typeof input==='string'?input:input.url);if(u.includes('/meta_historico'))window.pedidosHistorico.push(decodeURIComponent(u));return buscar(input,options);};
  });
  await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('navigation').getByRole('button',{name:'Metas',exact:true}).click();
  await page.locator('.meta-card-corpo').filter({hasText:'Meta com histórico fictício'}).first().waitFor();
  const gerais=await page.evaluate(()=>window.pedidosHistorico.slice());
  assert.ok(gerais.length>0,'a leitura geral pede o resumo do histórico');
  assert.ok(gerais.every(u=>/acao=ilike\.\*conclus\*|meta_id=in\.|created_at=gte\./.test(u)),'nenhuma leitura inteira do histórico: '+gerais.join(' | '));
  await page.locator('.meta-card-corpo').filter({hasText:'Meta com histórico fictício'}).first().click();
  const dialogo=page.getByRole('dialog');await dialogo.waitFor();
  await dialogo.getByText('Comentário antigo fictício',{exact:false}).waitFor();
  await dialogo.getByText('Registro antigo fictício',{exact:false}).waitFor();
  const aoAbrir=await page.evaluate(()=>window.pedidosHistorico.slice());
  assert.ok(aoAbrir.some(u=>/meta_id=in\.\(00000000-0000-4000-8000-000000000007\)/.test(u)),'ao abrir, o histórico da meta é lido por meta_id');
  assert.equal(await dialogo.getByText('Carregando histórico…').count(),0);
  console.log(JSON.stringify({ok:true,leituraGeralSemHistoricoInteiro:true,historicoAoAbrir:true,semDadosReais:true}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
