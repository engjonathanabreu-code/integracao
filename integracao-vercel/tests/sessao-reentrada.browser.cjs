// PEND-24 (decisão D7): o aparelho guarda a sessão; ao recarregar conectado,
// entra sozinho; sessão recusada com a tela aberta pede só a senha, por cima
// da mesma tela; Sair esquece a sessão guardada. Dados fictícios, rede isolada.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
const ORIGEM=process.env.BROWSER_TEST_ORIGIN||'http://127.0.0.1:5178';
(async()=>{const b=await chromium.launch({headless:true});try{for(const width of [1440,390]){
 const ctx=await b.newContext({viewport:{width,height:900}}),p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 const nav=async(name)=>{if(width<600)await p.getByRole('button',{name:'Abrir menu',exact:true}).click();await p.getByRole('navigation').getByRole('button',{name,exact:true}).click();if(width<600)await p.waitForFunction(()=>document.querySelector('nav.nav').getBoundingClientRect().right<=0);};
 await p.goto(ORIGEM+'/tests/browser.html');
 await p.getByLabel('E-mail',{exact:true}).fill('teste@example.invalid');await p.getByLabel('Senha',{exact:true}).fill('fixture');await p.getByRole('button',{name:'Entrar',exact:true}).click();
 await p.getByRole('navigation').waitFor({state:'attached'});
 const guardada=await p.evaluate(()=>JSON.parse(localStorage.getItem('integracao-sessao-aparelho')||'null'));
 assert.ok(guardada?.refresh_token&&guardada.conta,'a sessão ficou guardada no aparelho');
 // Recarregar conectado: entra sozinho, sem a tela de entrada.
 await p.reload();await p.getByRole('navigation').waitFor({state:'attached'});
 assert.equal(await p.getByLabel('Senha',{exact:true}).count(),0,'não pediu senha ao reabrir');
 await nav('Clientes');await p.getByRole('row').filter({hasText:'Município teste'}).waitFor();
 // O servidor passa a recusar o token e a renovação: a próxima leitura invalida a sessão.
 await p.evaluate(()=>{const f=window.fetch;window.__recusar=true;window.fetch=async(u,o={})=>{const url=new URL(typeof u==='string'?u:u.url,location.href);
  if(window.__recusar&&url.hostname.endsWith('.supabase.co')){if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token')return new Response('{}',{status:401});if(url.pathname.startsWith('/rest/'))return Response.json({message:'JWT expired',code:'PGRST301'},{status:401});}
  return f(u,o);};});
 await p.getByRole('button',{name:/Atualizar dados/}).first().click().catch(()=>{});
 const janela=p.getByRole('dialog',{name:'Entre novamente'});await janela.waitFor();
 assert.equal(await p.evaluate(()=>localStorage.getItem('integracao-sessao-aparelho')),null,'sessão recusada é esquecida');
 assert.ok(await p.getByRole('row').filter({hasText:'Município teste'}).isVisible(),'a mesma tela continua por baixo');
 // Outra conta não serve.
 await p.evaluate(()=>{window.__recusar=false;const f=window.fetch;window.__outra=true;window.fetch=async(u,o={})=>{const url=new URL(typeof u==='string'?u:u.url,location.href);if(window.__outra&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password')return Response.json({access_token:'outra',refresh_token:'outra',expires_in:3600,user:{id:'00000000-0000-4000-8000-000000000999'}});return f(u,o);};});
 await janela.getByLabel('Senha',{exact:true}).fill('fixture');await janela.getByRole('button',{name:'Entrar',exact:true}).click();
 await janela.getByText(/Entre com a mesma conta desta tela/).waitFor();
 await p.evaluate(()=>{window.__outra=false;});
 await janela.getByRole('button',{name:'Entrar',exact:true}).click();
 await janela.waitFor({state:'detached'});
 assert.ok(await p.getByRole('row').filter({hasText:'Município teste'}).isVisible(),'voltou à mesma tela, sem recarregar');
 assert.ok(await p.evaluate(()=>!!localStorage.getItem('integracao-sessao-aparelho')),'nova sessão guardada');
 await p.screenshot({path:(process.env.BROWSER_TEST_OUTPUT||'.')+`/sessao-reentrada-${width}.png`}).catch(()=>{});
 // Sair esquece a sessão guardada; recarregar volta para a tela de entrada.
 if(width<600)await p.getByRole('button',{name:'Abrir menu',exact:true}).click();
 p.once('dialog',d=>d.accept());await p.getByRole('button',{name:/^Sair/}).first().click();
 await p.getByLabel('Senha',{exact:true}).waitFor();
 assert.equal(await p.evaluate(()=>localStorage.getItem('integracao-sessao-aparelho')),null,'Sair esquece a sessão');
 await p.reload();await p.getByLabel('Senha',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);await ctx.close();
}console.log(JSON.stringify({ok:true,reabreSozinho:true,reentradaMesmaTela:true,outraContaRecusada:true,sairEsquece:true}));}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});
