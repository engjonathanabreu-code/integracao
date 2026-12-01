// PEND-09 (tela): recusa, "Corrigir e reenviar" pela revisão, correção salva no
// formulário e pendência fechada sem descartar nada. Hook real, diário real,
// IndexedDB real e o componente real de pendências sobre o servidor fictício de
// tests/sincronizacao-ciclo.jsx (cenário `composicao`: a regra do banco recusa a
// etapa 9 da ficha). O formulário da ficha é o do harness (o aplicativo abre a
// ficha pela mesma rota). Nenhuma rede externa.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});let cenarios=0;try{
 const c=await browser.newContext({viewport:{width:390,height:844}});await c.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const p=await c.newPage();p.setDefaultTimeout(15000);const erros=[];p.on('pageerror',e=>erros.push(e.message));
 await p.goto('http://127.0.0.1:5178/tests/sincronizacao-ciclo.html?diario&cenario=composicao');await p.waitForFunction(()=>window.syncHarness?.ready);
 await p.waitForFunction(()=>!syncHarness.sync.pendencias.length&&syncHarness.stats.writes===1);
 await p.evaluate(()=>syncHarness.sync.loadMunicipio('00000000-0000-4000-8000-000000000002'));
 const ficha='00000000-0000-4000-8000-000000000004';
 const fila=()=>p.evaluate(async()=>{
  window.filaCorrecao||=(await import('/src/fila-intencoes.js')).abrirFilaIntencoes();
  return (await filaCorrecao.listar('00000000-0000-4000-8000-000000000001')).filter(i=>i.original.preparar===true).map(i=>({id:i.id,estado:i.estado,por:i.substituidaPor||null,tipo:i.decisao?.tipo||null,
   compoe:i.original.compoe||null,etapas:i.original.intencao.edicoes.filter(e=>e.colecao==='processos').map(e=>[e.antes.valor.etapa,e.depois.valor.etapa])}));
 });
 // 1. A gravação da etapa 9 é recusada pelo servidor, com prova, e fica em revisão.
 await p.evaluate(([id])=>syncHarness.sync.mutate(d=>{d.processos.find(x=>x.id===id).etapa=9;return d;}),[ficha]);
 await p.waitForFunction(()=>syncHarness.sync.pendencias.some(i=>i.estado==='bloqueado_validacao'&&i.erro?.codigo==='23514'));
 const recusada=(await fila()).find(i=>i.estado==='bloqueado_validacao');
 assert.deepEqual(recusada.etapas,[[1,9]]);
 const antes=await p.evaluate(()=>({writes:syncHarness.stats.writes,ids:[...syncHarness.stats.postIds]}));
 cenarios++;console.log('recusa comprovada em revisão',cenarios);
 // 2. Na revisão, a ação principal é "Corrigir e reenviar"; "Confirmar retomada" continua, sem destaque.
 await p.getByText('Pendências de sincronização',{exact:false}).click();
 // PEND-12: "Corrigir e reenviar" também está na lista, no grupo de ações do item.
 await p.getByRole('group',{name:/^Ações: /}).getByRole('button',{name:'Corrigir e reenviar'}).waitFor();
 await p.getByRole('button',{name:'Revisar esta alteração'}).first().click();
 const corrigir=p.getByRole('region',{name:'Prévia da recuperação'}).getByRole('button',{name:'Corrigir e reenviar'});
 await corrigir.waitFor();
 assert.match(await corrigir.getAttribute('class'),/btn-primario/);
 assert.doesNotMatch(await p.getByRole('button',{name:'Confirmar retomada deste item'}).getAttribute('class'),/btn-primario/);
 await p.getByText('reenvia exatamente o valor recusado',{exact:false}).waitFor();
 // Sem rolagem lateral em 390 px.
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'sem rolagem lateral');
 cenarios++;console.log('revisão com Corrigir e reenviar em destaque',cenarios);
 // 3. O botão fecha a prévia e abre o registro no formulário, com o valor salvo (o recusado).
 await corrigir.click();
 const formulario=p.getByRole('form',{name:'Formulário da ficha'});
 await formulario.waitFor();
 assert.equal(await p.getByRole('region',{name:'Prévia da recuperação'}).count(),0,'a prévia fecha');
 const campo=p.getByLabel('Etapa da ficha');
 assert.equal(await campo.inputValue(),'9');
 // 4. O usuário corrige e salva. A composição consulta o pedido recusado, junta e envia; a pendência fecha.
 await campo.fill('3');await p.getByRole('button',{name:'Salvar ficha'}).click();
 await p.waitForFunction(()=>!syncHarness.sync.pendencias.length&&syncHarness.base().integracao_moradores[0].dados.etapa===3);
 const itens=await fila();
 const nova=itens.find(i=>i.compoe),correcao=itens.find(i=>i.etapas[0]?.[0]===9&&i.etapas[0][1]===3);
 assert.ok(nova&&correcao,JSON.stringify(itens));
 assert.deepEqual([nova.estado,nova.etapas,nova.compoe],['confirmado',[[1,3]],[recusada.id,correcao.id]]);
 assert.deepEqual(itens.filter(i=>[recusada.id,correcao.id].includes(i.id)).map(i=>[i.estado,i.por,i.tipo]),
  [['substituido',nova.id,'composta_em_pedido_novo'],['substituido',nova.id,'composta_em_pedido_novo']]);
 assert.ok(!itens.some(i=>i.estado==='dispensado'),'nada foi descartado');
 const depois=await p.evaluate(()=>({writes:syncHarness.stats.writes,ids:[...syncHarness.stats.postIds]}));
 assert.deepEqual([depois.writes-antes.writes,depois.ids.at(-1),depois.ids.filter(x=>x===recusada.id).length],[1,nova.id,1],'um envio a mais, o do pedido novo; o recusado nunca foi reenviado');
 assert.equal(await p.locator('#etapa').textContent(),'Etapa: 3');
 assert.equal(await p.getByRole('button',{name:'Corrigir e reenviar'}).count(),0);
 assert.deepEqual(erros,[]);
 cenarios++;console.log(JSON.stringify({ok:true,cenarios,hookReal:true,indexedDBReal:true}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
