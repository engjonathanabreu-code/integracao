const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// Abas internas (pedido do dono de 03/12/2026): no computador, a IA lê um documento numa
// ficha enquanto a pessoa trabalha em outra aba; o rascunho da ficha continua lá; a mesma
// ficha não abre duas vezes; fechar uma aba com rascunho pergunta antes. No celular a
// navegação segue numa tela só. Dados fictícios.
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 await page.goto((process.env.TEST_ORIGIN||'http://127.0.0.1:5178')+'/tests/browser.html?busca&mover'+(width<600?'&mobile':''));
 await page.waitForFunction(()=>!!window.baseFixture);
 // A IA responde só quando o teste liberar: a leitura fica "em andamento" enquanto se navega.
 await page.evaluate(()=>{const original=window.fetch;let liberar;window.iaLiberada=new Promise(r=>{liberar=r;});window.liberarIA=()=>liberar();window.pedidosIA=0;
  window.fetch=async(input,options)=>{if(!/\/api\/ia$/.test(String(input)))return original(input,options);const body=JSON.parse(options?.body||'{}');
   if(body.action==='documentos_config')return Response.json({model:'modelo-ficticio',ocr_model:'modelo-ficticio',version:'documentos-cliente-v4'});
   window.pedidosIA++;await window.iaLiberada;
   return Response.json({model:'modelo-ficticio',content:[{type:'text',text:JSON.stringify({tipo:'outro',legivel:true,pessoa:'requerente',confianca:0.95,campos:{nome:'João da Silva',naturalidade:'Ilhota/SC'},regras:[],alertas:[]})}]});};});
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:'Atualizar dados',exact:true}).waitFor();
 const barra=page.getByRole('tablist',{name:'Abas abertas'}),abas=barra.getByRole('tab');
 const abrirJoao=async()=>{await page.getByRole('button',{name:/Buscar cliente PF/}).first().click();await page.getByRole('combobox',{name:/Buscar cliente por nome, cônjuge ou código/}).fill('joao');await page.getByRole('option',{name:/João da Silva/}).click();await page.getByRole('heading',{level:1,name:/João da Silva/}).waitFor();};
 if(width<600){
  // Celular: sem barra de abas, sem "Nova aba"; Ctrl+clique não abre aba; a navegação é a de sempre.
  assert.equal(await page.locator('.abas-internas').count(),0);
  await abrirJoao();
  await page.getByRole('button',{name:'Abrir menu'}).click();
  await page.getByRole('navigation').getByRole('button',{name:'Metas',exact:true}).click({modifiers:['Control']});
  await page.getByRole('heading',{level:2,name:'Metas'}).waitFor();
  assert.equal(await page.locator('.abas-internas').count(),0,'Ctrl+clique no celular não abre aba');
  await page.getByRole('button',{name:'Voltar à tela anterior'}).click();
  await page.getByRole('heading',{level:1,name:/João da Silva/}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sem rolagem lateral');
  await page.screenshot({path:`/tmp/abas-internas-${width}.png`});
  assert.deepEqual(errors,[]);console.log('PASS',width,'celular sem abas');await page.close();continue;
 }
 assert.deepEqual(await abas.allInnerTexts(),['Início']);
 await abrirJoao();
 const tituloFicha=(await abas.first().innerText()).trim();
 assert.match(tituloFicha,/^\w+_\d+ João$/);
 // Rascunho na ficha.
 await page.getByLabel('Profissão',{exact:true}).fill('Pescador fictício');
 // A IA começa a ler um documento.
 await page.getByRole('tab',{name:'Documentos',exact:true}).click();
 await page.locator('#painel-aba-ativa input[type=file]').setInputFiles({name:'identidade-ficticia.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 documento ficticio')});
 await page.getByRole('button',{name:'Analisar com IA'}).click();
 await page.waitForFunction(()=>window.pedidosIA===1);
 await page.locator('#painel-aba-ativa').getByRole('button',{name:'Abrir nova aba',exact:true}).click();
 await page.getByRole('button',{name:/Buscar cliente PF/}).first().waitFor();
 assert.equal(await abas.count(),2);
 assert.equal(await abas.nth(1).getAttribute('aria-selected'),'true');
 // A aba da ficha mostra a leitura da IA e o rascunho.
 await barra.getByLabel('IA lendo documento').waitFor();
 await barra.getByLabel('com alterações não salvas').waitFor();
 // Na aba nova, trabalha normalmente; o rascunho da outra aba não pergunta nada.
 let perguntas=0;const contar=d=>{perguntas++;d.dismiss();};page.on('dialog',contar);
 await page.getByRole('navigation').getByRole('button',{name:'Metas',exact:true}).click();
 await page.getByRole('heading',{level:2,name:'Metas'}).waitFor();
 assert.equal(perguntas,0,'navegar numa aba não confere o rascunho de outra');
 assert.equal((await abas.nth(1).innerText()).trim(),'Metas');
 // Ctrl+clique abre a tela numa aba nova.
 await page.getByRole('navigation').getByRole('button',{name:'Calendário',exact:true}).click({modifiers:['Control']});
 await page.waitForFunction(()=>document.querySelectorAll('[role=tablist][aria-label="Abas abertas"] [role=tab]').length===3);
 assert.equal((await abas.nth(2).innerText()).trim(),'Calendário');
 // Voltar é de cada aba: a do Calendário não tem para onde voltar.
 assert.ok(await page.getByRole('button',{name:'Voltar à tela anterior'}).isDisabled());
 // A mesma ficha não abre de novo: leva para a aba onde ela está.
 await abas.nth(1).click();
 await page.getByRole('navigation').getByRole('button',{name:'Início',exact:true}).click();
 await abrirJoao();
 assert.equal(await abas.count(),3,'sem segunda cópia da ficha');
 assert.equal(await abas.first().getAttribute('aria-selected'),'true');
 // A leitura continuou e o rascunho ficou.
 assert.equal(await page.getByLabel('Profissão',{exact:true}).count(),0,'está na sub-aba Documentos');
 await page.evaluate(()=>window.liberarIA());
 await page.waitForFunction(()=>!document.querySelector('[data-ia-analisando]'));
 await page.getByText('Resultado da análise').waitFor();
 await page.getByText('Confiança 95%',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.pedidosIA),1,'uma leitura só');
 // Só a aba à vista está na página: os campos não se repetem.
 assert.equal(await page.locator('[data-aba-interna]').count(),1);
 assert.equal(await page.locator('#pessoa-doc').count(),1);
 // Fechar a aba com rascunho pergunta; cancelar mantém a aba.
 page.off('dialog',contar);
 page.once('dialog',d=>{assert.match(d.message(),/rascunho/);d.dismiss();});
 await barra.getByRole('button',{name:`Fechar aba ${tituloFicha}`}).click();
 assert.equal(await abas.count(),3);
 await page.getByRole('tab',{name:/^Cadastro não salvo/}).click();
 assert.equal(await page.getByLabel('Profissão',{exact:true}).inputValue(),'Pescador fictício','o rascunho ficou');
 await page.screenshot({path:`/tmp/abas-internas-${width}.png`});
 // Fecha as outras abas; a última não tem botão de fechar.
 await barra.getByRole('button',{name:'Fechar aba Calendário'}).click();
 await barra.getByRole('button',{name:'Fechar aba Início'}).click();
 assert.equal(await abas.count(),1);
 assert.equal(await barra.getByRole('button',{name:/Fechar aba/}).count(),0);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sem rolagem lateral');
 assert.deepEqual(errors,[]);console.log('PASS',width,'abas internas');
 await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
