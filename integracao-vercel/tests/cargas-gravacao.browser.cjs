// PEND-32 — quantas cargas completas e quantas requisições uma gravação provoca.
// Mede três aparelhos: quem grava, outro aparelho com o tempo real conectado e
// uma segunda aba da mesma conta. Os avisos injetados são os que o banco manda
// para a gravação de uma meta com entrada de auditoria:
//  - banco atual: metas:[id da meta] e auxiliar:null (a auditoria avisa o módulo inteiro);
//  - banco com a migration 20261204122305_pend32_aviso_por_registro (aplicada em 04/12/2026): só metas:[id da meta].
// E, para outro módulo, um andamento: processos:null (atual) ou
// processos:['processos_kanban_andamentos:<id>'] (com o SQL).
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const URL_TESTE='http://127.0.0.1:5178/tests/cargas-gravacao.html';
const META='00000000-0000-4000-8000-000000000007',ANDAMENTO='00000000-0000-4000-8000-000000000040';
const AVISOS={
 atual:{meta:[['metas',[META]],['auxiliar',null]],andamento:[['processos',null],['auxiliar',null]]},
 novo:{meta:[['metas',[META]]],andamento:[['processos',['processos_kanban_andamentos:'+ANDAMENTO]]]},
};
(async()=>{
 const browser=await chromium.launch({headless:true});const resultados={};
 const pronto=p=>p.waitForFunction(()=>window.cargas?.ready&&window.cargas.sync.tempoReal==='conectado'&&window.cargas.medir().completas>=2,null,{timeout:20000});
 // Abertura + leitura completa da conexão do tempo real; depois, sossego.
 const abrir=async c=>{const p=await c.newPage();await p.goto(URL_TESTE);await pronto(p);await p.waitForTimeout(1500);return p;};
 const marco=p=>p.evaluate(()=>window.cargas.stats.requests.length);
 const medir=(p,desde)=>p.evaluate(d=>window.cargas.medir(d),desde);
 const avisar=(p,lista)=>p.evaluate(l=>{for(const [m,r] of l)window.cargas.aviso(m,r);},lista);
 const gravar=p=>p.evaluate(async()=>{const h=window.cargas;h.sync.mutate(d=>{d.metas[0].titulo='Meta alterada '+Date.now();return d;},{id:'aud-'+Date.now(),acao:'Meta alterada',usuarioId:h.actor.id,usuario:h.actor.nome,data:new Date().toISOString()});await h.sync.flush();});
 const semPendencias=p=>p.waitForFunction(()=>!window.cargas.sync.pendencias.length,null,{timeout:20000});
 try{
  for(const banco of ['atual','novo']){
   // 1. Aparelho que grava (recebe também o eco do próprio aviso).
   {const c=await browser.newContext(),p=await abrir(c),m=await marco(p);
    await gravar(p);await semPendencias(p);await avisar(p,AVISOS[banco].meta);await p.waitForTimeout(2500);
    resultados[`${banco}: quem grava`]=await medir(p,m);await c.close();}
   // 2. Outro aparelho: só os avisos do tempo real.
   for(const tipo of ['meta','andamento']){const c=await browser.newContext(),p=await abrir(c),m=await marco(p);
    await avisar(p,AVISOS[banco][tipo]);await p.waitForTimeout(2500);
    resultados[`${banco}: outro aparelho (${tipo})`]=await medir(p,m);await c.close();}
   // 3. Segunda aba da mesma conta (mesmo navegador): a fila avisa a outra aba.
   {const c=await browser.newContext(),a=await abrir(c),b=await abrir(c);await b.waitForTimeout(1500);const ma=await marco(a),mb=await marco(b);
    await gravar(a);await semPendencias(a);await avisar(a,AVISOS[banco].meta);await avisar(b,AVISOS[banco].meta);await a.waitForTimeout(3000);
    resultados[`${banco}: segunda aba`]=await medir(b,mb);resultados[`${banco}: aba que grava`]=await medir(a,ma);await c.close();}
  }
  const linha=(k,v)=>`${k.padEnd(40)} cargas completas: ${v.completas}  requisições: ${v.requisicoes}`;
  for(const [k,v] of Object.entries(resultados)){console.log(linha(k,v));if(process.env.PEND32_SO_MEDIR==='1')console.log('   ',JSON.stringify(v.porTabela));}
  const r=resultados;
  // Depois da correção nenhuma gravação provoca carga completa em outro aparelho
  // nem na segunda aba, e o aviso por registro custa menos que o do módulo.
  if(process.env.PEND32_SO_MEDIR!=='1'){
   for(const k of ['novo: quem grava','novo: outro aparelho (meta)','novo: outro aparelho (andamento)','novo: segunda aba','novo: aba que grava'])assert.equal(r[k].completas,0,k);
   assert.ok(r['novo: outro aparelho (meta)'].requisicoes<r['atual: outro aparelho (meta)'].requisicoes,'meta: menos requisições sem o aviso de auxiliar');
   assert.ok(r['novo: outro aparelho (andamento)'].requisicoes<r['atual: outro aparelho (andamento)'].requisicoes,'andamento: leitura por registro');
   assert.equal(r['novo: outro aparelho (meta)'].porTabela.integracao_notificacoes||0,0,'sem reler notificações inteiras');
   assert.equal(r['novo: outro aparelho (andamento)'].porTabela.processos_kanban||0,0,'andamento não relê os processos');
   assert.equal(r['novo: outro aparelho (andamento)'].porTabela.integracao_nucleos||0,0,'andamento não relê os núcleos');
   assert.equal(r['atual: segunda aba'].completas,0,'segunda aba com tempo real conectado não faz carga completa');
   assert.ok((r['novo: outro aparelho (meta)'].porTabela.integracao_auditoria||0)>=1,'auditoria nova chega pela leitura incremental');
  }
  console.log('Cargas por gravação medidas: OK');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
