// PEND-04: gravação com recibo cuja leitura diverge não estaciona. Hook, tela e
// IndexedDB reais; servidor e tempo real fictícios dentro da página.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const origin=process.env.TEST_ORIGIN||'http://127.0.0.1:5178';
const CONTA='00000000-0000-4000-8000-000000000001',TOPICO='realtime:integracao-revisoes';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext(),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // O tempo real fictício fica sob controle do teste: nada é aberto até ele mandar.
  await page.addInitScript(()=>{
   window.__sockets=[];
   class Falso{static OPEN=1;constructor(){this.readyState=0;this.enviadas=[];window.__sockets.push(this);}
    send(m){const d=JSON.parse(m);this.enviadas.push(d);if(d.event==='heartbeat')setTimeout(()=>this.onmessage?.({data:JSON.stringify({topic:'phoenix',event:'phx_reply',ref:d.ref,payload:{status:'ok'}})}),0);}
    close(){this.readyState=3;}}
   Object.defineProperty(window,'WebSocket',{configurable:true,get:()=>Falso,set(){}});
  });
  await page.goto(origin+'/tests/sincronizacao-ciclo.html?diario&cenario=fantasma');
  await page.waitForFunction(()=>window.syncHarness?.ready&&!syncHarness.sync.pendencias.length&&syncHarness.stats.writes===1);
  // Grava e, logo depois do recibo, o servidor volta a mostrar o valor anterior.
  const divergir=titulo=>page.evaluate(async titulo=>{
   const h=syncHarness,anterior=h.base().metas[0].titulo,buscar=window.fetch;let armada=true;
   window.fetch=async(input,options)=>{
    const r=await buscar(input,options);
    if(armada&&String(input).includes('/rpc/integracao_gravar')){armada=false;window.fetch=buscar;const atual=JSON.parse(localStorage.getItem('harness-server'));atual.metas[0].titulo=anterior;localStorage.setItem('harness-server',JSON.stringify(atual));}
    return r;
   };
   h.sync.mutate(d=>{d.metas[0].titulo=titulo;return d;});await h.sync.flush();
  },titulo);
  const servidorMostra=titulo=>page.evaluate(titulo=>{const b=JSON.parse(localStorage.getItem('harness-server'));b.metas[0].titulo=titulo;localStorage.setItem('harness-server',JSON.stringify(b));},titulo);
  const pendente=()=>page.evaluate(()=>{const i=syncHarness.sync.pendencias.find(i=>i.recibo);return i&&{id:i.id,estado:i.estado,falhas:i.falhas,proxima:i.proximaTentativa,codigo:i.erro?.codigo};});
  const contar=()=>page.evaluate(()=>({writes:syncHarness.stats.writes,posts:syncHarness.stats.posts,consultas:syncHarness.stats.requests.filter(p=>p.endsWith('/rpc/integracao_consultar_pedido')).length}));
  // Altera o item direto no IndexedDB, nunca durante uma reserva ativa, e espera a tela enxergar.
  const ajustar=async(id,mudanca)=>{
   for(let n=0;n<60;n++){
    const feito=await page.evaluate(({conta,id,mudanca})=>new Promise((resolve,reject)=>{
     const request=indexedDB.open('integracao-intencoes-v2');request.onerror=()=>reject(request.error);
     request.onsuccess=()=>{const db=request.result,tx=db.transaction('intencoes','readwrite'),store=tx.objectStore('intencoes'),get=store.get([conta,id]);let ok=false;
      get.onsuccess=()=>{const i=get.result,agora=Date.now();if(!i||i.leaseAte>agora)return;
       Object.assign(i,{falhas:mudanca.falhas,falhouEm:agora+mudanca.falhouHaMs,proximaTentativa:mudanca.max?Number.MAX_SAFE_INTEGER:agora+mudanca.esperaMs,...mudanca.extra});store.put(i);ok=true;};
      tx.oncomplete=()=>{db.close();resolve(ok);};tx.onerror=()=>reject(tx.error);};
    }),{conta:CONTA,id,mudanca});
    if(feito)break;
    await page.waitForTimeout(250);assert.ok(n<59,'o item ficou reservado o tempo todo');
   }
   await page.waitForFunction(async({id,max})=>{
    const r=await syncHarness.sync.executarSuporte({tipo:'diagnostico'});
    const i=syncHarness.sync.pendencias.find(i=>i.id===id);
    return r.codigo==='DIAGNOSTICO'&&!!i&&(max?i.proximaTentativa===Number.MAX_SAFE_INTEGER||i.falhas>5:i.proximaTentativa>Date.now()+5*3600000);
   },{id,max:!!mudanca.max},{polling:500,timeout:20000});
  };
  const seisHoras={falhas:12,falhouHaMs:-600000,esperaMs:6*3600000};

  // 1. Divergência: gravado e conferindo, sem pedir revisão.
  await divergir('Alteração com recibo');
  await page.waitForFunction(()=>syncHarness.sync.pendencias.some(i=>i.recibo&&i.erro?.codigo==='LEITURA_DIVERGENTE'));
  const item=await pendente(),inicio=await contar();
  await page.locator('summary').filter({hasText:'Pendências de sincronização'}).click();
  await page.getByText('Gravado; conferindo').waitFor();
  assert.equal(await page.getByRole('button',{name:'Retomar tentativas automáticas'}).count(),0);
  assert.doesNotMatch(await page.evaluate(()=>syncHarness.sync.error),/Abra Pendências para revisar/);
  assert.equal(await page.getByText(/ainda não foi confirmada pelo servidor/).count(),0);

  // 2. Item parado por uma versão anterior, já com o marcador desta versão de
  // regras: o aplicativo reabre sozinho, compara de novo e não estaciona.
  await ajustar(item.id,{falhas:5,falhouHaMs:-600000,max:true,extra:{tentativas:5,releituraDivergenteVerificada:true,releituraRegrasVersao:2}});
  await page.waitForFunction(id=>{const i=syncHarness.sync.pendencias.find(i=>i.id===id);return i?.falhas===6&&i.proximaTentativa!==Number.MAX_SAFE_INTEGER&&i.erro?.codigo==='LEITURA_DIVERGENTE';},item.id,{timeout:30000});
  let agora=await pendente();
  assert.equal(agora.estado,'confirmado_aguardando_leitura');
  assert.equal(await page.getByText('Gravado; conferindo').count(),1);

  // 3. Espera longa: nada é lido até um sinal. O foco refaz só a leitura e fecha.
  await ajustar(item.id,seisHoras);
  await servidorMostra('Alteração com recibo');
  // A passagem curta já agendada termina; depois dela a tela não é republicada a cada 3 s.
  await page.waitForTimeout(3500);
  await page.evaluate(()=>{window.__publicacoes=0;let ref=syncHarness.db;window.__vigia=setInterval(()=>{if(syncHarness.db!==ref){ref=syncHarness.db;window.__publicacoes++;}},100);});
  let antes=await contar();
  await page.waitForTimeout(4500);
  assert.deepEqual(await contar(),antes,'durante a espera longa não há consulta nem envio');
  assert.equal(await page.evaluate(()=>{clearInterval(window.__vigia);return window.__publicacoes;}),0,'durante a espera longa a passagem de 3 s não fica rodando');
  assert.equal((await pendente()).id,item.id);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>!syncHarness.sync.pendencias.length,{},{timeout:20000});
  let depois=await contar();
  assert.deepEqual([depois.writes,depois.posts],[inicio.writes,inicio.posts],'o foco não reenvia a gravação');
  assert.ok(depois.consultas>antes.consultas,'o recibo guardado foi revalidado antes de fechar');
  assert.equal(await page.evaluate(()=>syncHarness.db.metas[0].titulo),'Alteração com recibo');

  // 4. Aviso do tempo real: de outro módulo não antecipa; do mesmo módulo, sim.
  await divergir('Segunda alteração');
  await page.waitForFunction(()=>syncHarness.sync.pendencias.some(i=>i.recibo&&i.erro?.codigo==='LEITURA_DIVERGENTE'));
  const segundo=await pendente(),base2=await contar();
  assert.notEqual(segundo.id,item.id);
  // Conecta o tempo real fictício (junção e confirmação do servidor).
  await page.evaluate(topico=>{
   const s=window.__sockets.findLast(s=>s.readyState===0);s.readyState=1;s.onopen();
   const ref=s.enviadas.find(m=>m.event==='phx_join').ref;
   s.onmessage({data:JSON.stringify({topic:topico,event:'phx_reply',ref,payload:{status:'ok'}})});
   s.onmessage({data:JSON.stringify({topic:topico,event:'system',payload:{status:'ok'}})});
   window.__vivo=s;
  },TOPICO);
  await page.waitForFunction(()=>syncHarness.sync.tempoReal==='conectado');
  const avisarModulo=modulo=>page.evaluate(({topico,modulo})=>window.__vivo.onmessage({data:JSON.stringify({topic:topico,event:'postgres_changes',payload:{data:{record:{modulo,versao:1}}}})}),{topico:TOPICO,modulo});
  await ajustar(segundo.id,seisHoras);
  await servidorMostra('Segunda alteração');
  antes=await contar();
  await avisarModulo('calendario');
  await page.waitForTimeout(4500);
  assert.equal((await contar()).consultas,antes.consultas,'aviso de outro módulo não refaz a leitura desta gravação');
  assert.equal((await pendente()).id,segundo.id);
  await avisarModulo('metas');
  await page.waitForFunction(()=>!syncHarness.sync.pendencias.length,{},{timeout:20000});
  depois=await contar();
  assert.deepEqual([depois.writes,depois.posts],[base2.writes,base2.posts],'o aviso não reenvia a gravação');
  assert.equal(await page.evaluate(()=>syncHarness.db.metas[0].titulo),'Segunda alteração');

  const finais=await page.evaluate(async({conta,ids})=>{const {abrirFilaIntencoes}=await import('/src/fila-intencoes.js');const f=abrirFilaIntencoes();try{return (await f.listar(conta)).filter(i=>ids.includes(i.id)).map(i=>({estado:i.estado,recibo:!!i.recibo,falhas:i.falhas,lido:!!i.lidoEm,decisao:i.decisao?.tipo||null}));}finally{await f.fechar();}},{conta:CONTA,ids:[item.id,segundo.id]});
  assert.deepEqual(finais,[1,2].map(()=>({estado:'confirmado',recibo:true,falhas:12,lido:true,decisao:null})),'fecha pela leitura que confere, não por decisão manual');
  await page.reload();await page.waitForFunction(()=>window.syncHarness?.ready&&!syncHarness.sync.pendencias.length);
  assert.equal(await page.evaluate(()=>Number(localStorage.getItem('harness-writes'))),depois.writes,'recarregar não reenvia');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(JSON.stringify({ok:true,hookReal:true,indexedDBReal:true,gravadoConferindo:true,reaberturaSemLimitePorVersao:true,foco:true,avisoDoMesmoModulo:true,zeroReenvio:true,semDadosReais:true}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
