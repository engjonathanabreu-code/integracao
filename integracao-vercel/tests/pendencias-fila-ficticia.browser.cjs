// PEND-12 (tela): toda pendência com ação. A fila fictícia de referência do
// Agente 1 (tests/fixtures/fila-ficticia-fase1.json, um item de cada tipo, nas
// quatro contas) é aberta pela fila e pelo diário reais, com IndexedDB real, e
// mostrada pelo componente real de pendências com o estilo do aplicativo, em
// 390 px. Confere: nenhuma pendência fica sem botão; cada uma diz o que
// acontece; nada passa da largura da tela; toda saída que encerra pede
// confirmação (cancelar não muda nada); descartar, arquivar com cópia e
// dispensar o aviso antigo encerram de verdade na fila, e a cópia vem antes.
// Harness: tests/pendencias-fila-ficticia.jsx. Nenhuma rede externa.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
const dados=require('./fixtures/fila-ficticia-fase1.json');
const DIAS=15;
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});let cenarios=0;try{
 const c=await browser.newContext({viewport:{width:390,height:844}});await c.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const p=await c.newPage();p.setDefaultTimeout(15000);const erros=[];p.on('pageerror',e=>erros.push(e.message));
 let aceitar=true;const dialogos=[];p.on('dialog',d=>{dialogos.push(d.message());aceitar?d.accept():d.dismiss();});
 const abrir=async(conta,dias=0)=>{
  await p.goto(`http://127.0.0.1:5178/tests/pendencias-fila-ficticia.html?conta=${conta}&dias=${dias}`);
  await p.waitForFunction(()=>window.harness?.pronto||window.harness?.falha);
  assert.equal(await p.evaluate(()=>window.harness.falha||null),null);
  // A lista fica recolhida até ser aberta (pendências sob demanda).
  if((await pendentes()).length)await p.getByText('Pendências de sincronização',{exact:false}).click();
 };
 const grupos=()=>p.getByRole('group',{name:/^Ações: /});
 const pendentes=()=>p.evaluate(()=>harness.pendencias());
 const chamadas=()=>p.evaluate(()=>harness.chamadas.map(x=>({...x})));
 // Nenhuma pendência sem botão; "Baixar cópia" em todas; nada além de 390 px.
 const conferirLista=async rotulo=>{
  const n=(await pendentes()).length,g=grupos();
  assert.equal(await g.count(),n,`${rotulo}: um grupo de botões por pendência (${n})`);
  for(let k=0;k<n;k++){
   const botoes=g.nth(k).getByRole('button');
   assert.ok(await botoes.count()>=1,`${rotulo}: pendência ${k} sem botão`);
   assert.equal(await g.nth(k).getByRole('button',{name:'Baixar cópia',exact:true}).count(),1,`${rotulo}: pendência ${k} sem "Baixar cópia"`);
  }
  const largura=await p.evaluate(()=>({doc:document.documentElement.scrollWidth,tela:window.innerWidth,
   fora:[...document.querySelectorAll('section[aria-label="Sincronização de alterações"] *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>window.innerWidth+0.5;}).map(e=>e.tagName+':'+(e.textContent||'').slice(0,40))}));
  assert.ok(largura.doc<=largura.tela,`${rotulo}: rolagem lateral (${largura.doc} > ${largura.tela})`);
  assert.deepEqual(largura.fora,[],`${rotulo}: nada passa da largura da tela`);
  return n;
 };
 const texto=t=>p.getByText(t,{exact:false}).first().waitFor();

 // 1. Aparelho de uso diário: todos os estados.
 await abrir('conta-fixture');
 const n=await conferirLista('conta A');
 assert.ok(n>=20,`a conta A tem todos os tipos (${n})`);
 await texto('Tentando resolver sozinho');
 await texto('não pode ser descartada nem arquivada por aqui');
 await texto('Outra aba ou janela deste aparelho está enviando esta alteração agora');
 await texto('já foi gravada no servidor (há recibo)');
 await texto('a resposta do servidor ainda não foi confirmada');
 await texto('“Arquivar com cópia” aparece em');
 // Quem só espera: diz de quem depende e pode ser descartado.
 const espera=p.locator('ul[aria-label^="Aguardando "]').first();
 await espera.getByText('se não quiser mais enviá-la, você pode descartá-la',{exact:false}).first().waitFor();
 assert.ok(await espera.getByRole('button',{name:'Descartar esta alteração',exact:true}).count()>=1);
 assert.equal(await espera.getByRole('button',{name:'Revisar esta alteração',exact:true}).count(),0,'quem só espera não é revisado');
 cenarios++;console.log('conta A: toda pendência com botão e texto, em 390 px',cenarios);
 // Cancelar a confirmação não muda nada.
 const alvo=grupos().filter({has:p.getByRole('button',{name:'Descartar sem enviar',exact:true})}).first();
 const nomeAlvo=await alvo.getAttribute('aria-label');
 aceitar=false;await alvo.getByRole('button',{name:'Descartar sem enviar',exact:true}).click();
 assert.match(dialogos.at(-1),/^Descartar/);
 assert.equal((await pendentes()).length,n);assert.deepEqual((await chamadas()).filter(x=>x.tipo==='descartar'),[]);
 // Confirmado: encerra na fila de verdade, sem enviar.
 aceitar=true;await p.getByRole('group',{name:nomeAlvo,exact:true}).first().getByRole('button',{name:'Descartar sem enviar',exact:true}).click();
 await p.waitForFunction(n=>harness.pendencias().length===n-1,n);
 const descartada=(await chamadas()).find(x=>x.tipo==='descartar');
 assert.equal(await p.evaluate(id=>harness.estado(id),descartada.id),'dispensado');
 assert.equal(await p.getByRole('alert').count(),0);
 await conferirLista('conta A depois do descarte');
 cenarios++;console.log('descartar pede confirmação e encerra na fila',cenarios);
 // "Enviar agora" e "Baixar cópia".
 await grupos().getByRole('button',{name:'Enviar agora',exact:true}).first().click();
 await grupos().first().getByRole('button',{name:'Baixar cópia',exact:true}).click();
 await p.waitForFunction(()=>['enviar','copia'].every(t=>harness.chamadas.some(x=>x.tipo===t)));
 cenarios++;console.log('enviar agora e baixar cópia',cenarios);

 // 2. Passados os 15 dias (F1-B): "Arquivar com cópia" para o que tem prova; a cópia vem antes.
 await abrir('conta-fixture',DIAS);
 const m=await conferirLista('conta A, 15 dias depois');
 const arquivar=grupos().filter({has:p.getByRole('button',{name:'Arquivar com cópia',exact:true})});
 const quantos=await arquivar.count();assert.ok(quantos>=1,'há o que arquivar');
 let arquivadas=0,negadas=0;
 for(let k=0;k<quantos;k++){
  const g=grupos().filter({has:p.getByRole('button',{name:'Arquivar com cópia',exact:true})}).first();
  if(!await g.count())break;
  const antes=(await chamadas()).length;
  await g.getByRole('button',{name:'Arquivar com cópia',exact:true}).click();
  assert.match(dialogos.at(-1),/^Arquivar esta pendência, parada há 15 dias ou mais\? Primeiro a cópia completa de recuperação é baixada/);
  await p.waitForFunction(a=>harness.chamadas.length>=a+2,antes);
  const novas=(await chamadas()).slice(antes);
  assert.deepEqual(novas.slice(0,2).map(x=>x.tipo),['arquivar','copia'],'a cópia é baixada antes de encerrar');
  const id=novas[0].id,pedido=await p.evaluate(id=>harness.pedidoDe(id),id);
  if(dados.recibosNoServidor[pedido]){
   // O servidor gravou: nada é arquivado e a tela diz por quê.
   await p.getByRole('alert').waitFor();assert.notEqual(await p.evaluate(id=>harness.estado(id),id),'dispensado');negadas++;break;
  }
  await p.waitForFunction(id=>!harness.pendencias().some(i=>i.id===id),id);
  assert.equal(await p.evaluate(id=>harness.estado(id),id),'dispensado');arquivadas++;
 }
 assert.ok(arquivadas>=1,`arquivadas ${arquivadas}, negadas ${negadas}`);
 assert.equal((await pendentes()).length,m-arquivadas);
 await conferirLista('conta A depois de arquivar');
 cenarios++;console.log('arquivar com cópia depois de 15 dias',cenarios,{arquivadas,negadas});

 // 3. Rascunho antigo importado com recibo.
 await abrir('conta-fixture-b');assert.ok(await conferirLista('conta B')>=1,'a conta B tem pendências');
 cenarios++;console.log('conta B',cenarios);

 // 4. Rascunho antigo ilegível: o aviso tem saída (baixar o original e dispensar).
 await abrir('conta-fixture-c');
 assert.equal(await conferirLista('conta C'),1);
 const antesC=(await chamadas()).length;
 await grupos().first().getByRole('button',{name:'Baixar original e dispensar aviso',exact:true}).click();
 assert.match(dialogos.at(-1),/^Baixar o original deste rascunho antigo/);
 await p.waitForFunction(()=>!harness.pendencias().length);
 assert.deepEqual((await chamadas()).slice(antesC).map(x=>x.tipo),['dispensar_legado','copia']);
 assert.equal(await grupos().count(),0);
 cenarios++;console.log('conta C: aviso antigo dispensado depois da cópia',cenarios);

 // 5. Aparelho de campo parado: trabalho de campo não sai da tela; todas com botão e com o motivo.
 for(const dias of [0,DIAS]){
  await abrir('conta-fixture-campo',dias);assert.ok(await conferirLista(`campo, ${dias} dias`)>=1,'o aparelho de campo tem pendências');
  await texto('não pode ser descartada nem arquivada por aqui');
 }
 cenarios++;console.log('campo parado',cenarios);

 assert.deepEqual(erros,[]);
 console.log(JSON.stringify({ok:true,cenarios,filaReal:true,diarioReal:true,indexedDBReal:true,largura:390}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
