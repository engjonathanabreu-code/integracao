const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const assert=require('node:assert/strict');
// PEND-26: o relato e o aviso de aparelho parado não dependem mais de VITE_DIAGNOSTICO_SINCRONIZACAO.
const abrir=async(b,semSql)=>{const p=await b.newPage();await p.goto('http://127.0.0.1:5178/tests/diagnostico-interface.html');await p.waitForFunction(()=>window.pronto);
 await p.evaluate(s=>{window.bancoSemSqlNovo=s;window.montar();},semSql);return p;};
(async()=>{const b=await chromium.launch({headless:true});try{
 // Banco com o SQL da fase final aplicado.
 const p=await abrir(b,false);
 await p.waitForFunction(()=>relatorioCalls.some(c=>c.opts.method==='POST'&&String(c.url).includes('integracao_sincronizacao_dispositivos')));
 const envio=await p.evaluate(()=>relatorioCalls.find(c=>c.opts.method==='POST'));const body=JSON.parse(envio.opts.body);assert.equal(envio.opts.headers.Authorization,'Bearer token-ficticio');assert.equal(JSON.stringify(body).includes('conteudo-privado'),false);assert.deepEqual(body.resumo,[{estado:'bloqueado_validacao',modulo:'metas',codigo:'23503',quantidade:1}]);
 assert.deepEqual(Object.keys(body.ambiente).sort(),['dependentes','discoCotaMb','discoUsadoMb','instalado','navegador','pendenciaMaisAntiga','persistente','plataforma','raizes']);
 assert.equal(JSON.stringify(body.ambiente).includes('Mozilla'),false,'o agente do navegador não sai do aparelho');
 // Ao entrar: as próprias instalações paradas, com o ambiente relatado.
 const aviso=p.getByRole('status',{name:'Seus aparelhos com pendência parada'});await aviso.waitFor();
 await aviso.getByText(/Aparelho 00000000 \(Android, Chrome · não instalado · armazenamento não persistente · 80 MB em uso · 1 raiz\(es\), 3 dependente\(s\)\) · sem contato há 3 dias/).waitFor();
 await p.screenshot({path:'diagnostico-aparelho-parado.png',fullPage:true});
 await aviso.getByRole('button',{name:'Este aparelho não existe mais'}).click();
 await aviso.getByText(/As 4 alteração\(ões\) que estão só nesse aparelho não serão enviadas/).waitFor();
 await aviso.getByLabel('Motivo (opcional)').fill('celular trocado');await aviso.getByRole('button',{name:'Confirmar'}).click();
 await aviso.waitFor({state:'detached'});
 const descarte=await p.evaluate(()=>relatorioCalls.find(c=>c.opts.method==='POST'&&String(c.url).includes('descartes')));
 assert.deepEqual(JSON.parse(descarte.opts.body),{usuario_id:'00000000-0000-4000-8000-000000000001',instalacao_id:'00000000-0000-4000-8000-000000000011',motivo:'celular trocado'});
 // Painel da Diretoria.
 await p.getByText('Diagnóstico dos dispositivos',{exact:true}).click();await p.getByRole('button',{name:'Consultar relatos'}).click();await p.getByText('Pessoa sem contato · sem relato · Estado desconhecido',{exact:true}).waitFor();
 await p.getByText('Nenhum aparelho com pendência parada há mais de 2 dias nos relatos consultados.').waitFor();
 await p.screenshot({path:'diagnostico-dispositivos.png',fullPage:true});
 // Banco de hoje (sem o SQL): relato sem ambiente, aviso sem o botão, nenhum erro na tela.
 const q=await abrir(b,true);
 await q.waitForFunction(()=>relatorioCalls.some(c=>c.opts.method==='POST'&&!('ambiente' in JSON.parse(c.opts.body))));
 // Sem a coluna, o relato de sempre chega (antes ou depois de o aparelho descobrir que ela falta).
 const posts=await q.evaluate(()=>relatorioCalls.filter(c=>c.opts.method==='POST').map(c=>JSON.parse(c.opts.body)));
 assert.ok(posts.length<=2);assert.deepEqual(posts.at(-1).resumo,[{estado:'bloqueado_validacao',modulo:'metas',codigo:'23503',quantidade:1}]);
 const avisoQ=q.getByRole('status',{name:'Seus aparelhos com pendência parada'});await avisoQ.getByText(/sem contato há 3 dias/).waitFor();
 assert.equal(await avisoQ.getByRole('button',{name:'Este aparelho não existe mais'}).count(),0);
 assert.equal(await q.getByText('Diagnóstico indisponível.',{exact:false}).count(),0);
 await avisoQ.getByRole('button',{name:'Fechar'}).click();await avisoQ.waitFor({state:'detached'});
 console.log('Relato com ambiente sem conteúdo da fila; aviso das próprias instalações paradas; descarte registrado; banco de hoje funciona sem o SQL novo.');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
