const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// PEND-19: no formulário de evento, "A cada 15 dias" não é oferecido e o criador não se desmarca; a edição
// de reserva confere o horário no servidor antes de entrar na fila (ocupado: aviso na tela, nada gravado;
// livre: grava) e, sem rede, grava avisando que a reserva fica "a confirmar".
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true});try{const context=await browser.newContext({timezoneId:'America/Sao_Paulo',viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);await page.clock.setFixedTime(new Date('2026-12-02T15:00:00Z'));await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await page.goto('http://127.0.0.1:5178/tests/browser.html');
 const AGENDA='00000000-0000-4000-8000-000000000191',MINHA='00000000-0000-4000-8000-000000000192',OUTRA='00000000-0000-4000-8000-000000000193';
 await page.evaluate(({AGENDA,MINHA})=>{const b=window.baseFixture,eu=b.profiles[0].id;b.erp_agendas=[{id:AGENDA,nome:'Sala de reuniões',cor:'#2563b8'}];
  b.erp_eventos=[{id:MINHA,titulo:'Reserva da sala',descricao:'',agenda_id:AGENDA,inicio:'2026-12-02T13:00:00-03:00',fim:'2026-12-02T14:00:00-03:00',status:'ativo',publico:true,cor:'#2563b8',participantes:[eu],created_by:eu,recorrencia:'nenhuma'}];},{AGENDA,MINHA});
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('navigation').getByRole('button',{name:'Calendário',exact:true}).click();
 // Evento novo: só as repetições que o banco aceita; quem cria fica marcado e travado.
 await page.getByRole('button',{name:'Novo evento'}).click();let modal=page.getByRole('dialog');
 assert.deepEqual(await modal.locator('#evr option').evaluateAll(o=>o.map(x=>x.value)),['nenhuma','semanal','mensal']);
 const eu=modal.getByRole('checkbox',{name:'Equipe Teste'});assert.equal(await eu.isChecked(),true);assert.equal(await eu.isDisabled(),true);
 await modal.getByRole('button',{name:'Fechar',exact:true}).last().click();await modal.waitFor({state:'detached'});
 const abrir=async()=>{await page.locator('.bloco-evento').filter({hasText:'Reserva da sala'}).first().click();modal=page.getByRole('dialog');await modal.waitFor();return modal;};
 const horario=async(m,inicio,fim)=>{await m.getByLabel('Fim',{exact:true}).fill(fim);await m.getByLabel('Início',{exact:true}).fill(inicio);};
 const inicioServidor=()=>page.evaluate(id=>window.baseFixture.erp_eventos.find(e=>e.id===id).inicio,MINHA);
 await abrir();await horario(modal,'16:00','17:00');
 const salvar=modal.getByRole('button',{name:'Salvar',exact:true});assert.equal(await salvar.isDisabled(),false,'com os dados do aparelho o horário parece livre');
 // Outra pessoa reserva a sala às 16h agora: este aparelho ainda não leu essa reserva. (Entra só depois de o
 // botão estar liberado, para uma releitura do aparelho antes disso não esconder o caso.)
 await page.evaluate(({AGENDA,OUTRA})=>window.baseFixture.erp_eventos.push({id:OUTRA,titulo:'Reserva de outra pessoa',descricao:'',agenda_id:AGENDA,inicio:'2026-12-02T16:00:00-03:00',fim:'2026-12-02T17:00:00-03:00',status:'ativo',publico:true,cor:'#2563b8',participantes:[],created_by:window.baseFixture.profiles[0].id,recorrencia:'nenhuma'}),{AGENDA,OUTRA});
 const gravacoes=await page.locator('#diagnostico').textContent();
 await salvar.click();
 await modal.getByText('Sala de reuniões já está reservada neste horário por outro evento (conferido agora no servidor). Escolha outro horário ou outra agenda.').waitFor();
 assert.equal(await salvar.isDisabled(),true);await page.waitForTimeout(500);
 assert.equal(await page.locator('#diagnostico').textContent(),gravacoes,'nada foi gravado');assert.equal(await inicioServidor(),'2026-12-02T13:00:00-03:00');
 // Outro horário, livre no servidor: grava.
 await horario(modal,'18:00','19:00');assert.equal(await modal.getByText('conferido agora no servidor').count(),0);
 await salvar.click();await modal.waitFor({state:'detached'});
 await page.waitForFunction(id=>window.baseFixture.erp_eventos.find(e=>e.id===id).inicio==='2026-12-02T21:00:00.000Z',MINHA);
 // Sem rede: grava neste aparelho e avisa que a reserva fica a confirmar.
 await context.setOffline(true);
 await abrir();await horario(modal,'16:00','17:00');await modal.getByRole('button',{name:'Salvar',exact:true}).click();await modal.waitFor({state:'detached'});
 await page.getByText(/Reserva salva neste aparelho, a confirmar: sem conexão com o servidor/).first().waitFor();
 await context.setOffline(false);
 assert.deepEqual(errors,[]);console.log('pend19 calendário ok');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
