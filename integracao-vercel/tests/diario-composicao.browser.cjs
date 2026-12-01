// PEND-09 (fila): a correção feita na tela é composta com a gravação recusada.
// Hook real, diário real e IndexedDB real sobre o servidor fictício de
// tests/sincronizacao-ciclo.jsx (cenário `composicao`: a regra do banco recusa
// a etapa 9 da ficha). Nada é descartado: a pendência fecha porque o pedido
// composto é gravado. Nenhuma rede externa.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});let cenarios=0;try{
 const c=await browser.newContext();await c.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const p=await c.newPage();p.setDefaultTimeout(15000);
 await p.goto('http://127.0.0.1:5178/tests/sincronizacao-ciclo.html?diario&cenario=composicao');await p.waitForFunction(()=>window.syncHarness?.ready);
 // O rascunho antigo do cenário é enviado primeiro (etapa 1); depois a ficha é aberta para edição.
 await p.waitForFunction(()=>!syncHarness.sync.pendencias.length&&syncHarness.stats.writes===1);
 await p.evaluate(()=>syncHarness.sync.loadMunicipio('00000000-0000-4000-8000-000000000002'));
 const ficha='00000000-0000-4000-8000-000000000004';
 const etapa=n=>p.evaluate(([id,n])=>syncHarness.sync.mutate(d=>{d.processos.find(x=>x.id===id).etapa=n;return d;}),[ficha,n]);
 const fila=()=>p.evaluate(async()=>{
  window.filaComposicao||=(await import('/src/fila-intencoes.js')).abrirFilaIntencoes();
  return (await filaComposicao.listar('00000000-0000-4000-8000-000000000001')).filter(i=>i.original.preparar===true).map(i=>({id:i.id,estado:i.estado,erro:i.erro?.codigo||null,provada:i.erro?.rejeicaoConfirmada??null,por:i.substituidaPor||null,prova:i.decisao?.prova||null,tipo:i.decisao?.tipo||null,
   compoe:i.original.compoe||null,etapas:i.original.intencao.edicoes.filter(e=>e.colecao==='processos').map(e=>[e.antes.valor.etapa,e.depois.valor.etapa])}));
 });
 // 1. A gravação é recusada pelo servidor, com prova, e fica em revisão.
 await etapa(9);
 await p.waitForFunction(()=>syncHarness.sync.pendencias.some(i=>i.estado==='bloqueado_validacao'&&i.erro?.codigo==='23514'));
 let itens=await fila();const recusada=itens.find(i=>i.estado==='bloqueado_validacao');
 assert.deepEqual([recusada.provada,recusada.etapas],[true,[[1,9]]]);
 const antes=await p.evaluate(()=>({posts:syncHarness.stats.posts,writes:syncHarness.stats.writes,consultas:syncHarness.stats.requests.filter(r=>r.endsWith('/rpc/integracao_consultar_pedido')).length}));
 cenarios++;console.log('recusa comprovada em revisão',cenarios);
 // 2. O usuário corrige o mesmo registro pela tela. Nada é descartado e ninguém abre a revisão.
 await etapa(3);
 await p.waitForFunction(()=>!syncHarness.sync.pendencias.length&&syncHarness.base().integracao_moradores[0].dados.etapa===3);
 itens=await fila();
 const nova=itens.find(i=>i.compoe),correcao=itens.find(i=>i.etapas[0]?.[0]===9&&i.etapas[0][1]===3);
 assert.ok(nova&&correcao,JSON.stringify(itens));
 // Base da recusada, resultado da correção, num pedido novo; as duas arquivadas apontando para ele, com a prova de cada uma.
 assert.deepEqual([nova.estado,nova.etapas,nova.compoe],['confirmado',[[1,3]],[recusada.id,correcao.id]]);
 assert.deepEqual(itens.filter(i=>[recusada.id,correcao.id].includes(i.id)).map(i=>[i.estado,i.por,i.tipo,i.prova]),
  [['substituido',nova.id,'composta_em_pedido_novo','consulta_pedido_ausente'],['substituido',nova.id,'composta_em_pedido_novo','nunca_enviado']]);
 assert.ok(!itens.some(i=>i.estado==='dispensado'),'nada foi descartado');
 // Um envio a mais (o do pedido novo), depois de consultar o pedido recusado; o recusado nunca foi reenviado.
 const depois=await p.evaluate(()=>({posts:syncHarness.stats.posts,writes:syncHarness.stats.writes,ids:syncHarness.stats.postIds,consultas:syncHarness.stats.requests.filter(r=>r.endsWith('/rpc/integracao_consultar_pedido')).length}));
 assert.deepEqual([depois.posts-antes.posts,depois.writes-antes.writes,depois.ids.at(-1),depois.ids.filter(x=>x===recusada.id).length],[1,1,nova.id,1]);
 assert.ok(depois.consultas>antes.consultas,'a consulta do pedido recusado veio antes da composição');
 assert.equal(await p.locator('#etapa').textContent(),'Etapa: 3');
 cenarios++;console.log('correção composta, gravada e pendência fechada',cenarios);
 // 3. Reabrir o sistema não refaz nada.
 await p.reload();await p.waitForFunction(()=>window.syncHarness?.ready);await p.waitForFunction(()=>!syncHarness.sync.pendencias.length);
 assert.deepEqual(await p.evaluate(()=>[syncHarness.stats.writes,syncHarness.base().integracao_moradores[0].dados.etapa]),[depois.writes,3]);
 assert.deepEqual((await fila()).map(i=>[i.id,i.estado]),itens.map(i=>[i.id,i.estado]));
 cenarios++;console.log(JSON.stringify({ok:true,cenarios,hookReal:true,indexedDBReal:true}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
