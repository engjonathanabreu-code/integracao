const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true});let casos=0;
 try{
  const abrir=async()=>{const c=await browser.newContext(),p=await c.newPage();await p.goto('http://127.0.0.1:5178/tests/metas-leitura.html');await p.waitForFunction(()=>window.metasLeitura?.ready);return {c,p};};
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{
    const h=metasLeitura;h.flags.chat503=true;h.stats.requests.length=0;
    await h.storage.set('integracao-meta-arq-v1-fixture','data:text/plain;base64,b3JpZ2luYWw=');
    h.sync.mutate(d=>{const m=d.metas[0];m.titulo='Meta atualizada';m.arquivos.push({id:h.id(31),chave:'integracao-meta-arq-v1-fixture',nome:'arquivo.txt',tipo:'text/plain',tamanho:8,por:h.actor.nome,data:'2026-11-12T18:00:00.000Z'});m.historico.unshift({id:h.id(32),acao:'Editada',descricao:'Alteração fictícia',autor:h.actor.nome,autorId:h.actor.id,data:'2026-11-12T18:00:00.000Z'});return d;},{id:h.id(33),acao:'Meta alterada',usuarioId:h.actor.id,usuario:h.actor.nome,data:'2026-11-12T18:00:00.000Z'});
    await h.sync.flush();
   });
   await p.waitForFunction(()=>!metasLeitura.sync.pendencias.length&&metasLeitura.stats.posts===1);
   const r=await p.evaluate(()=>({titulo:metasLeitura.base.metas[0].titulo,requests:metasLeitura.stats.requests,operations:metasLeitura.stats.operations,uploads:metasLeitura.stats.uploads,arquivo:metasLeitura.db.metas[0].arquivos[0]}));
   assert.equal(r.titulo,'Meta atualizada');assert.equal(r.requests.some(x=>x.t==='erp_mensagens'),false);
   for(const t of ['profiles','integracao_atribuicoes_contrato_ler','meta_checklist','meta_arquivos','integracao_metas','integracao_auditoria','integracao_arquivos'])assert.ok(r.requests.some(x=>x.t===t),t);
   assert.ok(r.requests.filter(x=>x.t==='integracao_atribuicoes_contrato_ler').length>=2,'permissão fresca na preparação e na releitura');
   assert.equal(r.uploads,1);assert.ok(r.operations[0].some(x=>x.table==='meta_arquivos'));assert.ok(r.operations[0].some(x=>x.table==='meta_historico'));assert.ok(r.operations[0].some(x=>x.table==='integracao_auditoria'));
   assert.match(r.arquivo.chave,/^erp-storage\|documentos\|/);casos++;await c.close();
  }
  for(const flag of ['checklist503','perfis403','contrato403','trocarSessao']){
   const {c,p}=await abrir();
   await p.evaluate(async flag=>{const h=metasLeitura;h.flags[flag]=true;h.sync.mutate(d=>{d.metas[0].titulo='Original preservado';return d;});await h.sync.flush();},flag);
   // Contrato C1: 503 é transitória e não esgota nem exige revisão, então pode não haver mensagem
   // de erro; basta a falha registrada no item preservado (ou o erro exibido).
   await p.waitForFunction(()=>metasLeitura.sync.error.length>0||metasLeitura.sync.pendencias.some(i=>i.erro?.categoria==='transitoria'));
   const r=await p.evaluate(async()=>{const {abrirFilaIntencoes}=await import('/src/fila-intencoes.js');const f=abrirFilaIntencoes();try{return {posts:metasLeitura.stats.posts,titulo:metasLeitura.base.metas[0].titulo,itens:await f.listar(metasLeitura.id(1)),outra:await f.listar(metasLeitura.id(2))};}finally{await f.fechar();}});
   assert.equal(r.posts,0,flag);assert.equal(r.titulo,'Meta Teste');assert.ok(r.itens.some(i=>i.original.intencao.edicoes.some(e=>e.colecao==='metas'&&e.depois.valor.titulo==='Original preservado')));assert.ok(r.itens.every(i=>i.estado!=='confirmado'));assert.equal(r.outra.length,0);casos++;await c.close();
  }
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{const h=metasLeitura;h.flags.falharLeituraAposRecibo=true;h.sync.mutate(d=>{d.metas[0].titulo='Gravada com leitura pendente';return d;});await h.sync.flush();});
   await p.waitForFunction(()=>metasLeitura.sync.pendencias.some(i=>i.recibo&&i.estado==='confirmado_aguardando_leitura'));
   assert.equal(await p.evaluate(()=>metasLeitura.stats.posts),1);
   await p.evaluate(async()=>{const h=metasLeitura;h.flags.falharLeituraAposRecibo=false;h.flags.checklist503=false;await h.sync.flush();});
   await p.waitForFunction(()=>!metasLeitura.sync.pendencias.length);
   assert.equal(await p.evaluate(()=>metasLeitura.stats.posts),1,'recibo existente exige só nova leitura');casos++;await c.close();
  }
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{const h=metasLeitura;h.flags.chat503=true;h.stats.requests.length=0;h.sync.mutate(d=>{d.metas[0].titulo='Mista preservada';d.nucleos[0].prioridade='Alta';return d;});await h.sync.flush();});
   // Contrato C1: 503 é transitória e não esgota nem exige revisão, então pode não haver mensagem
   // de erro; basta a falha registrada no item preservado (ou o erro exibido).
   // PEND-10 (um pedido por registro): a meta e o núcleo da mesma gravação vão em
   // pedidos próprios. A meta sai com a leitura por escopo; o núcleo continua pedindo
   // a leitura completa, que falha (503), e fica preservado sem envio.
   await p.waitForFunction(()=>metasLeitura.stats.posts===1&&metasLeitura.sync.pendencias.some(i=>i.erro?.categoria==='transitoria'&&i.original?.intencao?.edicoes?.some(e=>e.colecao==='nucleos')));
   const mista=await p.evaluate(()=>({posts:metasLeitura.stats.posts,tabelas:metasLeitura.stats.operations.flat().map(x=>x.table),titulo:metasLeitura.base.metas[0].titulo}));
   assert.equal(mista.posts,1);assert.equal(mista.titulo,'Mista preservada');
   assert.ok(mista.tabelas.includes('metas')&&!mista.tabelas.some(t=>/nucleo|processos_kanban/.test(t)),mista.tabelas.join(','));
   assert.ok(await p.evaluate(()=>metasLeitura.stats.requests.some(x=>x.t==='erp_mensagens')),'o pedido do núcleo mantém a leitura completa');casos++;await c.close();
  }
  // Without a receipt, the exact read can reconcile an offline save without a POST.
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{
    const h=metasLeitura;h.base.metas.push({...h.base.metas[0],id:h.id(99),titulo:'Segunda meta'});
    await h.sync.refresh({force:true});
   });
   await p.waitForFunction(()=>metasLeitura.db.metas.length===2);
   await c.setOffline(true);
   // O servidor já contém o valor antes da edição local: a retomada automática (C5) pode
   // enviar sem esperar o debounce, então a ordem não pode depender desse intervalo.
   await p.evaluate(()=>{const h=metasLeitura;h.base.metas[0].titulo='Já gravada';h.sync.mutate(d=>{d.metas[0].titulo='Já gravada';return d;});});
   await p.waitForFunction(()=>metasLeitura.db.metas[0].titulo==='Já gravada');
   await c.setOffline(false);
   // A lista de pendências fica vazia também antes de a edição ser persistida; espere o
   // próprio item da fila chegar a um estado terminal.
   const lerItem=()=>p.evaluate(async()=>{
    const {abrirFilaIntencoes}=await import('/src/fila-intencoes.js'),f=abrirFilaIntencoes();
    try{const [i]=await f.listar(metasLeitura.id(1));return i?{estado:i.estado,prova:i.decisao?.tipo,recibo:!!i.recibo,posts:metasLeitura.stats.posts}:null;}
    finally{await f.fechar();}
   });
   let r=null;
   for(const fim=Date.now()+30000;Date.now()<fim;){r=await lerItem();if(r&&['confirmado','dispensado','substituido'].includes(r.estado))break;await p.waitForTimeout(100);}
   await p.waitForFunction(()=>!metasLeitura.sync.pendencias.length);
   assert.deepEqual(r,{estado:'confirmado',prova:'metas_ja_presentes_no_servidor',recibo:false,posts:0});casos++;await c.close();
  }
  // A true divergent value stays queued; once the same data become visible,
  // the PT409 is reconciled without resending and the original is retained.
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{const h=metasLeitura;h.base.metas[0].titulo='Versão concorrente';h.sync.mutate(d=>{d.metas[0].titulo='Minha versão';return d;});await h.sync.flush();});
   await p.waitForFunction(()=>metasLeitura.sync.pendencias.some(i=>i.estado==='bloqueado_conflito'));
   assert.equal(await p.evaluate(()=>metasLeitura.stats.posts),0);
   await p.evaluate(async()=>{const h=metasLeitura;h.base.metas[0].titulo='Minha versão';await h.sync.flush();});
   await p.waitForFunction(()=>!metasLeitura.sync.pendencias.length);
   assert.equal(await p.evaluate(()=>metasLeitura.stats.posts),0);casos++;await c.close();
  }
  // The same genuine conflict is discoverable but is not an additional live
  // alert after routine retries, focus, a reconnect, reload, or a new tab.
  {
   const {c,p}=await abrir();
   await p.evaluate(async()=>{const h=metasLeitura;h.base.metas[0].titulo='Conflito a preservar';h.sync.mutate(d=>{d.metas[0].titulo='Original sem aviso duplicado';return d;});await h.sync.flush();});
   const confira=async page=>{
    await page.getByText('Pendências de sincronização (1)',{exact:true}).waitFor();
    assert.equal(await page.getByText('Pendências de sincronização (1)',{exact:true}).count(),1);
    assert.equal(await page.getByRole('alert').count(),0);
   };
   await confira(p);
   await p.evaluate(()=>metasLeitura.sync.flush());await confira(p);
   await c.setOffline(true);await c.setOffline(false);await confira(p);
   await p.reload();await p.waitForFunction(()=>window.metasLeitura?.ready);await confira(p);
   const outra=await c.newPage();await outra.goto('http://127.0.0.1:5178/tests/metas-leitura.html');
   await outra.waitForFunction(()=>window.metasLeitura?.ready);await confira(outra);
   await outra.getByText('Pendências de sincronização (1)',{exact:true}).click();
   await outra.getByRole('button',{name:'Revisar esta alteração',exact:true}).waitFor();
   assert.equal(await outra.evaluate(()=>metasLeitura.stats.posts),0);
   await outra.getByRole('button',{name:'Revisar esta alteração',exact:true}).click();
   await outra.getByRole('region',{name:'Prévia da recuperação'}).waitFor();
   // Hold one actual refresh after its IndexedDB snapshot. Another tab
   // durably confirms the conflict, broadcasting while this one is busy.
   await outra.evaluate(()=>{
    const h=metasLeitura,fetchOriginal=window.fetch;let esperando=false;
    const canal=new BroadcastChannel('integracao-diario-v2:'+h.actor.erpRef);
    canal.onmessage=()=>{window.qaBroadcast=true;canal.close();};
    window.fetch=async(input,options)=>{
     if(!esperando&&String(input).split('?')[0].endsWith('/metas')){
      esperando=true;await new Promise(r=>window.qaLiberarLeitura=r);
     }
     return fetchOriginal(input,options);
    };
    window.qaAntesRefresh=h.stats.requests.filter(r=>r.t==='metas').length;
    void h.sync.refresh({force:true});
   });
   await outra.waitForFunction(()=>typeof window.qaLiberarLeitura==='function');
   await p.evaluate(async()=>{
    const h=metasLeitura,agora=Date.now;Date.now=()=>agora()+300000;
    h.base.metas[0].titulo='Original sem aviso duplicado';await h.sync.flush();
   });
   await p.waitForFunction(()=>!metasLeitura.sync.pendencias.length);
   await outra.waitForFunction(()=>window.qaBroadcast===true);
   await outra.waitForTimeout(650);
   await outra.evaluate(()=>window.qaLiberarLeitura());
   await outra.waitForFunction(()=>!metasLeitura.sync.pendencias.length&&metasLeitura.stats.requests.filter(r=>r.t==='metas').length>=window.qaAntesRefresh+2);
   assert.equal(await outra.getByRole('region',{name:'Prévia da recuperação'}).count(),0);
   assert.equal(await outra.getByRole('alert').count(),0);
   assert.equal(await p.evaluate(()=>metasLeitura.stats.posts),0);
   casos++;await c.close();
  }
  console.log(JSON.stringify({ok:true,casos,hookReal:true,indexedDBReal:true,chatIsoladoSomenteMetas:true,autorizacaoAtual:true,arquivosPreservados:true,reciboSemReenvio:true,mistasCompletas:true,semDadosReais:true}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
