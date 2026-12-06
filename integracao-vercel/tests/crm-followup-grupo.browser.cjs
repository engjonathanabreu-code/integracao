const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const origin=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5194';

(async()=>{
 const b=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 try{for(const width of [1440,390]){
  const p=await b.newPage({viewport:{width,height:900}});p.setDefaultTimeout(20000);
  await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const erros=[];p.on('pageerror',e=>erros.push(e.message));
  await p.goto(origin+'/tests/browser.html?crm&mobile');
  await p.getByLabel('E-mail',{exact:true}).waitFor();
  await p.evaluate(()=>{
   const f=window.baseFixture,id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
   f.integracao_crm_cards.push({...f.integracao_crm_cards[1],id:id(202),lead_nome:'Contato com prazo'});
   f.integracao_crm_followups.push({id:id(984),card_id:id(202),prazo_dias:4,previsto_em:'2026-12-20T11:00:00Z',status:'pendente'});
   const fetch=window.fetch.bind(window);let perder=true;window.chamadasGrupo=[];
   window.fetch=async(input,opts)=>{
    if(!String(input).endsWith('/rpc/integracao_crm_followup'))return fetch(input,opts);
    const p=JSON.parse(opts.body);
    window.chamadasGrupo.push(p);
    const anterior=f.integracao_crm_followups.find(x=>x.pedido_id===p.p_pedido);
    if(anterior)return new Response(JSON.stringify(anterior.id),{headers:{'content-type':'application/json'}});
    const resposta=await fetch(input,opts);
    if(perder&&p.p_card===id(201)){perder=false;throw new TypeError('Resposta perdida após gravar.');}
    return resposta;
   };
  });
  await p.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await p.getByLabel('Senha',{exact:true}).fill('fixture');
  await p.getByRole('button',{name:'Entrar',exact:true}).click();
  if(width<600)await p.getByRole('button',{name:'Abrir menu'}).click();
  await p.getByRole('navigation').getByRole('button',{name:'CRM',exact:true}).click();
  await p.getByRole('button',{name:'Agendar FollowUp em grupo',exact:true}).click();
  const d=p.getByRole('dialog',{name:'Agendar FollowUp em grupo'});
  assert.equal(await d.getByRole('checkbox',{name:'Contato com prazo'}).count(),0);
  await d.getByRole('checkbox',{name:/Morador Teste/}).check();
  assert.ok(await d.getByRole('button',{name:'Agendar 1 no grupo',exact:true}).isDisabled());
  await d.getByRole('checkbox',{name:'Lead de demonstração',exact:true}).check();
  await d.getByLabel('Prazo de FollowUp',{exact:true}).selectOption('2');
  await d.getByRole('button',{name:'Agendar 2 no grupo',exact:true}).click();
  await d.getByText('1 de 2 agendamentos confirmados. Confira os resultados abaixo.',{exact:true}).waitFor();
  await d.getByRole('button',{name:'Tentar só os não confirmados',exact:true}).click();
  await d.getByText('Agendamentos confirmados: 2 de 2.',{exact:true}).waitFor();
  const {rows,req}=await p.evaluate(()=>({rows:window.baseFixture.integracao_crm_followups,req:window.chamadasGrupo}));
  assert.equal(rows.length,3);assert.deepEqual(rows.map(r=>[r.prazo_dias,r.status]),[[4,'pendente'],[2,'pendente'],[2,'pendente']]);
  assert.equal(req.length,3);assert.equal(req[1].p_pedido,req[2].p_pedido);
  assert.equal(req.filter(x=>x.p_card.endsWith('000200')).length,1);
  assert.ok(req.every(x=>x.p_anterior===null&&x.p_resumo===''));
  assert.deepEqual(erros,[]);
  assert.ok((await d.boundingBox()).width<=width);
  await p.close();console.log('PASS grupo com confirmação parcial, tentativa idempotente e pendência preservada',width);
 }}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
