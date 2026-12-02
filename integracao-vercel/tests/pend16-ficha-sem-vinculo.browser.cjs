// PEND-16: a ficha sem vínculo com o Financeiro avisa na tela e não deixa salvar: a
// alteração não vira pendência nem gravação. Fixture isolada; dados fictícios.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
for(const mobile of [false,true]){
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:1000}});page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto((process.env.TEST_URL||'http://127.0.0.1:5178')+'/tests/browser.html'+(mobile?'?mobile':''));
 await page.getByLabel('E-mail',{exact:true}).waitFor();
 await page.evaluate(()=>{
  const b=window.baseFixture,c=b.fin_receb_clientes[0],ficha='00000000-0000-4000-8000-000000000150';
  // Ficha do Integração sem referência ao cliente do Financeiro (como as 7 de referência nula em produção).
  b.integracao_moradores.push({colecao:'processos',registro_id:ficha,criado_por:b.profiles[0].id,referencia_tabela:null,referencia_id:null,
   dados:{id:ficha,municipioId:c.municipio_id,remessaId:c.remessa_id,codigo:'TST01_150',nucleoId:'',etapa:0,situacao:'Ativo',requerente:{nome:'Ficha Sem Vínculo',cpf:'529.982.247-25',telefone:''}}});
  // A carga do município em produção também traz as fichas de referência nula do município (integracao_moradores_carga).
  const anterior=window.fetch;window.gravacoesFicha=0;
  window.fetch=async(input,options={})=>{
   const u=new URL(typeof input==='string'?input:input.url,location.href);
   if(u.pathname.endsWith('/rpc/integracao_gravar')&&String(options.body||'').includes(ficha))window.gravacoesFicha++;
   const r=await anterior(input,options);
   if(!u.pathname.endsWith('/rpc/integracao_moradores_carga'))return r;
   const {municipio,inicio}=JSON.parse(options.body),corpo=await r.json();
   if(!inicio)corpo.complementos=[...corpo.complementos,...b.integracao_moradores.filter(e=>e.referencia_id==null&&e.dados?.municipioId===municipio&&!corpo.complementos.some(x=>x.registro_id===e.registro_id))];
   return Response.json(corpo);
  };
 });
 await page.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('button',{name:/Buscar cliente PF/}).click();await page.getByRole('combobox',{name:'Buscar cliente por nome, cônjuge ou código'}).fill('Ficha Sem');await page.getByRole('option',{name:/Ficha Sem Vínculo/}).click();
 await page.getByRole('heading',{name:/Ficha Sem Vínculo/}).waitFor();
 const aviso=page.locator('[data-ficha-sem-vinculo="sim"]');await aviso.waitFor();
 assert.match(await aviso.innerText(),/não está ligada a um cliente do Financeiro/);assert.match(await aviso.innerText(),/Diretoria/);
 await page.screenshot({path:`pend16-aviso-ficha-sem-vinculo${mobile?'-celular':''}.png`,fullPage:false});
 // Tenta salvar uma alteração: a tela recusa, explica e nada entra na fila.
 const telefone=page.getByLabel('Telefone',{exact:true}).first();await telefone.fill('(48) 99999-0000');
 // Os controles fixos da fixture (botão "Verificar arquivo isolado", painel de diagnóstico) cobrem a barra de
 // ações no canto da tela: o Salvar é acionado pelo teclado, como faria quem navega com Tab.
 await page.getByRole('button',{name:'Salvar alterações',exact:true}).focus();await page.keyboard.press('Enter');
 await page.getByRole('alert').filter({hasText:/não está ligada a um cliente do Financeiro, por isso a alteração não pode ser salva/}).first().waitFor();
 await page.waitForTimeout(800);
 const estado=await page.evaluate(()=>({gravacoes:window.gravacoesFicha,moradores:window.baseFixture.integracao_moradores.find(e=>e.registro_id==='00000000-0000-4000-8000-000000000150').dados.requerente.telefone}));
 assert.deepEqual(estado,{gravacoes:0,moradores:''});
 // O rascunho continua na tela (nada se perde) e a barra explica o motivo.
 assert.equal(await page.getByLabel('Telefone',{exact:true}).first().inputValue(),'(48) 99999-0000');
 assert.deepEqual(errors,[]);await page.close();
 // A ficha com vínculo não mostra o aviso.
 const outra=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:1000}});outra.setDefaultTimeout(20000);
 await outra.goto((process.env.TEST_URL||'http://127.0.0.1:5178')+'/tests/browser.html'+(mobile?'?mobile':''));
 await outra.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await outra.getByLabel('Senha',{exact:true}).fill('fixture');await outra.getByRole('button',{name:'Entrar',exact:true}).click();
 await outra.getByRole('button',{name:/Buscar cliente PF/}).click();await outra.getByRole('combobox',{name:'Buscar cliente por nome, cônjuge ou código'}).fill('Morador Teste');await outra.getByRole('option',{name:/Morador Teste/}).click();
 await outra.getByRole('heading',{name:/Morador Teste/}).waitFor();await outra.getByRole('tab',{name:/Cadastro/}).first().waitFor();
 assert.equal(await outra.locator('[data-ficha-sem-vinculo]').count(),0);await outra.close();
}
console.log(JSON.stringify({ok:true,avisoNaFicha:true,salvarRecusadoSemPendencia:true,fichaComVinculoSemAviso:true}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
