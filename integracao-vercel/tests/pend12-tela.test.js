// PEND-12 (tela, frente 9 da Fase 1): toda pendência com ação.
// Regras puras da tela (src/acoes-pendencias.js) e o que a fila faz quando a
// tela pede uma saída. Fila real com IndexedDB em memória e relógio simulado,
// sobre a fila fictícia de referência (tests/fixtures/fila-ficticia-fase1.json);
// somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {provaParaDescartar,provaParaArquivarComCopia,levaArquivo,DIAS_ARQUIVAR_COM_COPIA} from '../src/saidas-pendencias.js';
import {recuperarAnexosMetas} from '../src/recuperacao-anexos-metas.js';
import {carregarFilaFicticia,CONTA,CONTAS} from './apoio-fila-ficticia.js';
import {terminal,LIMITE_REENVIOS_VERSAO} from '../src/estado-sincronizacao.js';
import {acoesPendencia,situacaoPendencia,motivoSemSaida,textoSemSaida,tentandoSozinho,pedeRevisao,reenviosEsgotados,gruposRecusasIguais,gravacoesJuntadas,textoConfirmarDescarte,TEXTO_TENTANDO_SOZINHO} from '../src/acoes-pendencias.js';
import {textoDescartarRecusa} from '../src/correcao-pendencia.js';
import {auditoriasSemEnvio,TEXTO_NADA_A_ENVIAR} from '../src/acoes-pendencias.js';
import {criarConfirmacoesMutacoes,MENSAGEM_SEGUNDO_PLANO} from '../src/confirmacao-mutacoes.js';
import {novaFila,CONTA as CONTA_SYNC,uuid} from './apoio-sync-fila.js';

const DIA=86400000;

// Defeito achado na integração da onda 1: o anexo de meta ainda não preparado
// aceitava o descarte de "nunca enviado"; os bytes ficavam no armazenamento
// local e, com o item encerrado, a cópia de recuperação deixava de reuni-los.
test('PEND-12 anexo de meta ainda não enviado: sem descarte nem arquivamento, e a cópia continua reunindo os bytes',async()=>{
 const f=await carregarFilaFicticia(),agora=f.relogio.agora,id=f.id('meta-anexo');
 try{
  const item=(await f.fila.listar(CONTA)).find(i=>i.id===id);
  assert.equal(item.estado,'pendente_local');
  assert.equal(levaArquivo(item),true,'leva arquivo: os bytes estão só neste aparelho');
  assert.equal(provaParaDescartar(item,agora),null);
  assert.equal(provaParaArquivarComCopia(item,agora+DIAS_ARQUIVAR_COM_COPIA*DIA),null);
  // A fila decide de novo e nega, sem mudar o item.
  const antes=f.ler('meta-anexo');
  for(const saida of ['descarte','arquivar_com_copia']){
   assert.equal((await f.fila.provaSemGravacao(CONTA,id,{saida})).prova,null,saida);
   await assert.rejects(f.fila.encerrarSemGravacao(CONTA,id,{saida,copiaBaixada:true}),{code:'REVISAO_NECESSARIA'});
  }
  f.relogio.agora+=DIAS_ARQUIVAR_COM_COPIA*DIA;
  await assert.rejects(f.fila.encerrarSemGravacao(CONTA,id,{saida:'arquivar_com_copia',copiaBaixada:true}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(f.ler('meta-anexo'),antes,'o item fica exatamente como estava');
  // A cópia de recuperação continua levando os bytes do anexo.
  const chave='integracao-meta-arq-v1-ficticio',storage={get:async k=>k===chave?'data:application/pdf;base64,AAAA':null};
  const copia=await recuperarAnexosMetas({diario:await f.fila.exportar(CONTA),conta:CONTA,storage});
  assert.deepEqual(Object.keys(copia.arquivos),[chave]);
  // Outros itens de meta sem anexo novo continuam com a saída de antes.
  const comentario=(await f.fila.listar(CONTA)).find(i=>i.id===f.id('meta-comentario'));
  assert.equal(provaParaDescartar(comentario,f.relogio.agora),'nunca_enviado');
  // Uma edição de meta que só mantém um anexo já existente não leva arquivo novo.
  const anexo={id:'a1',chave:'integracao-meta-arq-v1-antigo'};
  const mantem={original:{intencao:{edicoes:[{colecao:'metas',id:'m',antes:{existe:true,valor:{id:'m',arquivos:[anexo]}},depois:{existe:true,valor:{id:'m',arquivos:[anexo],titulo:'novo'}}}],arquivos:{}}}};
  assert.equal(levaArquivo(mantem),false);
  // Meta nova já com anexo, e rascunho antigo que acrescenta anexo: levam arquivo.
  assert.equal(levaArquivo({original:{intencao:{edicoes:[{colecao:'metas',id:'m',antes:{existe:false},depois:{existe:true,valor:{id:'m',arquivos:[anexo]}}}]}}}),true);
  assert.equal(levaArquivo({original:{legado:{before:{metas:[{id:'m',arquivos:[]}]},after:{metas:[{id:'m',arquivos:[anexo]}]}},intencao:{edicoes:[]}}}),true);
 }finally{await f.fila.fechar();}
});

// Um item de cada tipo da fila fictícia, aberto pelo código integrado.
async function abertos(){
 const f=await carregarFilaFicticia(),lista=[];
 for(const conta of CONTAS)for(const i of await f.fila.listar(conta))if(!terminal(i))lista.push(i);
 return {f,lista,R:i=>f.rotuloDe(i.id,i.conta)};
}
const SAIDAS=['corrigir','descartar','arquivar','dispensar_legado'];

test('PEND-12 tela: nenhuma pendência da fila fictícia fica sem botão nem sem dizer o que acontece',async()=>{
 const {f,lista,R}=await abertos(),agora=f.relogio.agora;
 try{
  const porMotivo={},sozinhos=[];
  for(const i of lista){
   const acoes=acoesPendencia(i,{itens:lista,agora}),tipos=acoes.map(a=>a.tipo);
   assert.ok(tipos.includes('baixar'),R(i)+': sempre há "Baixar cópia"');
   const motivo=motivoSemSaida(i,agora);
   if(tentandoSozinho(i,agora)){sozinhos.push(R(i));assert.deepEqual(tipos,['baixar'],R(i)+': não pede ação');assert.equal(pedeRevisao(i,agora),false);assert.equal(situacaoPendencia(i,{agora}),TEXTO_TENTANDO_SOZINHO);continue;}
   if(motivo){(porMotivo[motivo]||=[]).push(R(i));assert.ok(!tipos.some(t=>['descartar','arquivar'].includes(t)),R(i));assert.ok(situacaoPendencia(i,{agora}).length>40,R(i)+': diz por que não sai');}
   else assert.ok(tipos.some(t=>SAIDAS.includes(t)),R(i)+': tem uma saída');
   // Confirmação de toda saída que encerra, em português e sem código de erro como texto principal.
   for(const a of acoes.filter(a=>['descartar','arquivar','dispensar_legado'].includes(a.tipo)))assert.match(a.confirmar,/^(Descartar|Arquivar|Baixar)/,R(i));
  }
  for(const lista of Object.values(porMotivo))lista.sort();
  // Os mesmos grupos do teste (g) de tests/fase0-integracao.test.js, cada um com o seu texto.
  assert.deepEqual(porMotivo,{
   gravado:['foto-v1','legado-tentativa-com-recibo','leitura-divergente','leitura-divergente-notificacao','recibo-lote-vazio'],
   leva_arquivo:['campo-parado-v7','campo-v3','comercial-v1','corr-anexo','foto-v2','meta-anexo','recusa-anexo'],
   resultado_desconhecido:['desconhecido-rede','falha-429','pausa-versao','recusa-crm','recusa-notificacao','recusa-varios','reserva-abandonada','resposta-perdida','sessao-401','tempo-limite'],
   em_reserva:['reserva-ativa']});
  // PEND-11: conflito no envio com junção automática ainda por fazer (até 3 tentativas): tentando sozinho.
  assert.deepEqual(sozinhos.sort(),['conflito-envio-ficha','conflito-envio-meta','conflito-envio-nucleo']);
  assert.match(textoSemSaida('leva_arquivo'),/não pode ser descartada nem arquivada/);
  assert.match(textoSemSaida('resultado_desconhecido',{criadoEm:agora},agora),new RegExp(`em ${DIAS_ARQUIVAR_COM_COPIA} dias`));
  // Passado o prazo, quem tinha resultado desconhecido ganha "Arquivar com cópia", que baixa a cópia antes.
  const noPrazo=agora+DIAS_ARQUIVAR_COM_COPIA*DIA;
  for(const r of porMotivo.resultado_desconhecido){
   const i=lista.find(x=>R(x)===r),a=acoesPendencia(i,{itens:lista,agora:noPrazo}).find(a=>a.tipo==='arquivar');
   assert.ok(a,r);assert.equal(a.prova,'consulta_pedido');assert.match(a.confirmar,/Primeiro a cópia completa de recuperação é baixada; depois o sistema consulta o servidor/);
   assert.equal(motivoSemSaida(i,noPrazo),null);
  }
  // Quem só espera outro item: descartar (nunca saiu) e baixar; sem revisão e sem "Enviar agora".
  const dep=lista.find(i=>R(i)==='dep-b'),raiz=lista.find(i=>R(i)==='recusa-varios');
  assert.deepEqual(acoesPendencia(dep,{itens:lista,agora,raiz}).map(a=>a.tipo),['descartar','baixar']);
  // Pedido livre que nunca saiu: pode ser enviado agora ou descartado sem rede.
  assert.deepEqual(acoesPendencia(lista.find(i=>R(i)==='pendente-ficha'),{itens:lista,agora}).map(a=>a.tipo),['revisar','enviar','descartar','baixar']);
  // Em reserva por outra aba: nada de enviar nem descartar.
  assert.deepEqual(acoesPendencia(lista.find(i=>R(i)==='reserva-ativa'),{itens:lista,agora}).map(a=>a.tipo),['revisar','baixar']);
  // O rascunho antigo ilegível: dispensar o aviso depois de baixar o original.
  const aviso={id:'legado:x',estado:'legado_revisao',original:{modulo:'Rascunho antigo',intencao:{edicoes:[]}},tentativas:0};
  assert.deepEqual(acoesPendencia(aviso,{agora}).map(a=>a.tipo),['revisar','dispensar_legado','baixar']);
 }finally{await f.fila.fechar();}
});

test('PEND-09 na tela: reenvio automático esgotado tem texto próprio; "Corrigir e reenviar" vem primeiro',async()=>{
 const {f,lista,R}=await abertos(),agora=f.relogio.agora;
 try{
  const base=lista.find(i=>R(i)==='recusa-evento');
  const esgotado={...base,reenvioVersao:{versao:'outra',reenvios:LIMITE_REENVIOS_VERSAO,em:agora}};
  assert.equal(reenviosEsgotados(esgotado),true);
  assert.match(situacaoPendencia(esgotado,{agora}),/já reenviou esta alteração sozinho em 5 atualizações do aplicativo/);
  assert.equal(reenviosEsgotados({...esgotado,reenvioVersao:{reenvios:LIMITE_REENVIOS_VERSAO-1}}),false);
  assert.doesNotMatch(situacaoPendencia(base,{agora}),/reenviou/);
  assert.deepEqual(acoesPendencia(esgotado,{itens:lista,agora,corrigir:true}).map(a=>[a.tipo,!!a.principal]),[['corrigir',true],['revisar',false],['descartar',false],['baixar',false]]);
 }finally{await f.fila.fechar();}
});

test('PEND-12 tela: recusas iguais (mesmo módulo, código, categoria e regra conhecida) ganham ação em lote, com a contagem e a cópia antes',()=>{
 const agora=1_000_000,enviado=(id,erro,extra={})=>({id,estado:'bloqueado_validacao',tentativas:1,tentativasTotais:1,enviadoEm:10,criadoEm:1,payload:[{table:'processos'}],preparado:{antes:{},depois:{}},
  erro:{status:400,categoria:'validacao',rejeicaoConfirmada:true,fase:'envio',...erro},original:{modulo:'processos',preparar:true,intencao:{edicoes:[],arquivos:{}}},...extra});
 const regra={codigo:'23514',regra:'processos_etapa_check'};
 const itens=[enviado('a',regra),enviado('b',regra),enviado('c',{codigo:'23514',regra:'outra'}),enviado('d',{codigo:'P0001'}),
  enviado('e',regra,{recibo:{aliases:{}}}),enviado('f',regra,{leaseAte:agora+1}),enviado('g',{...regra,rejeicaoConfirmada:false}),
  enviado('h',regra,{original:{modulo:'metas',preparar:true,intencao:{edicoes:[],arquivos:{}}}})];
 const grupos=gruposRecusasIguais(itens,{agora});
 assert.equal(grupos.length,1);
 assert.deepEqual(grupos[0].ids,['a','b'],'com recibo, em reserva, sem prova da recusa, outra regra e outro módulo ficam fora');
 assert.equal(grupos[0].rotulo,'Descartar as 2 sem enviar');
 assert.match(grupos[0].titulo,/^2 alterações de processos recusadas pelo mesmo motivo$/);
 assert.match(grupos[0].confirmar,/Primeiro a cópia completa de recuperação é baixada\. Depois, para cada uma, o sistema consulta o servidor/);
 assert.doesNotMatch(grupos[0].titulo,/23514/,'o código não é o texto principal');
 assert.deepEqual(gruposRecusasIguais([itens[0],itens[2]],{agora}),[],'uma só não é lote');
 // A contagem de gravações inclui as que um pedido composto juntou.
 const composto=enviado('k',regra,{original:{modulo:'processos',preparar:true,compoe:['x','y','z'],intencao:{edicoes:[],arquivos:{}}}});
 assert.match(gruposRecusasIguais([itens[0],composto],{agora})[0].confirmar,/elas juntam 4 gravações/);
 // Causa não identificada não forma lote: dois P0001 sem regra (registro indisponível x regra de negócio), dois
 // 23503 iguais, ou a mesma regra em categorias diferentes.
 const indisponivel=enviado('m1',{codigo:'P0001',categoria:'registro_indisponivel'}),negocio=enviado('m2',{codigo:'P0001',categoria:'validacao'});
 assert.deepEqual(gruposRecusasIguais([indisponivel,negocio],{agora}),[]);
 assert.deepEqual(gruposRecusasIguais([enviado('r1',{codigo:'23503'}),enviado('r2',{codigo:'23503'})],{agora}),[]);
 assert.deepEqual(gruposRecusasIguais([enviado('c1',regra),enviado('c2',{...regra,categoria:'outra'})],{agora}),[]);
 assert.deepEqual(gruposRecusasIguais([enviado('k1',{codigo:'23514',restricao:'processos_kanban_prioridade_check'}),enviado('k2',{codigo:'23514',restricao:'processos_kanban_prioridade_check'})],{agora}).map(g=>g.ids),[['k1','k2']],'restrição conhecida forma lote');
});

test('PEND-09 e 11 na tela: o pedido novo da junção automática avisa que junta várias gravações, seguindo original.substitui',()=>{
 const composto={id:'A',estado:'substituido',substituidaPor:'B',original:{modulo:'processos',compoe:['x','y','z'],intencao:{edicoes:[]}}};
 const juntado={id:'B',estado:'substituido',substituidaPor:'C',original:{modulo:'processos',substitui:'A',intencao:{edicoes:[]}}};
 const novo={id:'C',estado:'bloqueado_conflito',original:{modulo:'processos',substitui:'B',intencao:{edicoes:[]}}};
 assert.equal(gravacoesJuntadas(novo,[composto,juntado,novo]),3);
 assert.match(textoDescartarRecusa(novo,[composto,juntado,novo]),/Ela junta 3 gravações deste registro/);
 // Sem a fila inteira, ou sem pedido composto na cadeia, o texto é o de uma alteração só.
 assert.match(textoDescartarRecusa(novo),/^Descartar somente esta alteração/);
 assert.equal(gravacoesJuntadas({...novo,original:{...novo.original,substitui:'Z'}},[composto,novo]),1);
 // Cadeia circular não trava.
 assert.equal(gravacoesJuntadas({id:'P',original:{substitui:'Q'}},[{id:'Q',original:{substitui:'P'}}]),1);
 assert.match(textoConfirmarDescarte(novo,'consulta_pedido',[composto,juntado,novo]),/junta 3 gravações/);
});

// A lista de verdade (componente React renderizado no servidor) com a fila fictícia aberta.
async function renderizador(){
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend12-tela-')),arquivo=join(dir,'ui.cjs');
 await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
   import Pendencias from './src/PendenciasSincronizacao.jsx';
   export const render=(sync,agora,abrirRegistro)=>renderToStaticMarkup(<Pendencias sync={sync} agora={agora} abrirRegistro={abrirRegistro}/>);`,
   resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
 return {render:createRequire(import.meta.url)(arquivo).render,limpar:()=>rm(dir,{recursive:true,force:true})};
}
const nada=async()=>true;
const syncCom=(pendencias,todas=pendencias)=>({pendencias,todasIntencoes:()=>todas,abrirPendencia:nada,flush:nada,descartarPendencia:nada,arquivarPendencia:nada,dispensarAvisoLegado:nada,descartarEmLote:async()=>({descartadas:[],mantidas:[]}),reopen:nada,fecharPrevia:()=>{}});

test('PEND-12 tela: na lista, cada pendência da fila fictícia tem o seu grupo de botões',async()=>{
 const {f,lista,R}=await abertos(),agora=f.relogio.agora,{render,limpar}=await renderizador();
 try{
  for(const conta of CONTAS){
   const pendencias=lista.filter(i=>i.conta===conta);if(!pendencias.length)continue;
   const html=render(syncCom(pendencias,await f.fila.listar(conta)),agora,()=>{});
   const grupos=html.match(/role="group" aria-label="Ações: [^"]*">(.*?)<\/div>/g)||[];
   assert.equal(grupos.length,pendencias.length,conta+': um grupo de ações por pendência, dependentes incluídos');
   for(const g of grupos)assert.match(g,/<button[^>]*>Baixar cópia<\/button>/,conta);
   if(conta===CONTA){
    assert.equal(html.match(/Tentando resolver sozinho/g)?.length,3);
    assert.match(html,/não pode ser descartada nem arquivada por aqui/);
    assert.match(html,/Outra aba ou janela deste aparelho está enviando esta alteração agora/);
    assert.match(html,/já foi gravada no servidor \(há recibo\)/);
    assert.match(html,/a resposta do servidor ainda não foi confirmada/);
    assert.match(html,/>Descartar sem enviar</);
    assert.match(html,/>Descartar esta alteração</,'quem só espera também pode ser descartado');
    assert.match(html,/>Enviar agora</);
   }
  }
  // Passado o prazo, "Arquivar com cópia" aparece na lista.
  const pendencias=lista.filter(i=>i.conta===CONTA);
  assert.match(render(syncCom(pendencias),agora+DIAS_ARQUIVAR_COM_COPIA*DIA,()=>{}),/>Arquivar com cópia</);
  // Recusas iguais ganham o botão do lote.
  const recusa=pendencias.find(i=>R(i)==='recusa-evento'),outra={...recusa,id:'outra-recusa-igual'};
  assert.match(render(syncCom([recusa,outra]),agora,()=>{}),/2 alterações de eventos recusadas pelo mesmo motivo\.<\/strong>.*>Descartar as 2 sem enviar</s);
 }finally{await f.fila.fechar();await limpar();}
});

test('PEND-12 tela: recusa comprovada atrás de uma raiz que voltou a segurar fica como raiz própria, com "Revisar" e o texto da recusa',async()=>{
 const {processarIntencao}=await import('../src/fila-intencoes.js'),{reciboLiberaSeguintes,revisaoDeRecusa}=await import('../src/estado-sincronizacao.js');
 const {enfileirarMeta,erroCom}=await import('./apoio-sync-fila.js');
 const f=novaFila(),{fila,relogio,ler}=f,recibos=new Map(),rede={leitura:false},{render,limpar}=await renderizador();
 try{
  let B=null;
  const sessao={conta:CONTA_SYNC,dono:'t',sessaoAtual:()=>true,travas:null,
   preparar:async item=>({operacoes:[{table:'metas',key:{id:uuid(1)},changes:{titulo:item.id}}],antes:{metas:[]},depois:{metas:[]}}),
   consultarRecibo:async item=>recibos.get(item.pedido)??null,
   enviar:async item=>{if(item.pedido===B.id)throw Object.assign(new Error('new row violates check constraint'),{status:400,code:'23514'});const r={aliases:{}};recibos.set(item.pedido,r);return r;},
   reler:async()=>{if(rede.leitura){rede.leitura=false;throw new TypeError('fetch failed');}throw erroCom('diverge',{code:'LEITURA_DIVERGENTE',status:409});}};
  // A grava com recibo e leitura divergente (libera o seguinte); B, do mesmo registro, sai e é recusado.
  const A=await enfileirarMeta(fila,{para:'Um'});B=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
  for(let n=0;n<4;n++){try{await processarIntencao(fila,sessao);}catch{}relogio.agora+=1000;}
  assert.deepEqual([reciboLiberaSeguintes(ler(A.id)),ler(B.id).estado,revisaoDeRecusa(ler(B.id))],[true,'bloqueado_validacao',true]);
  // A conferência seguinte de A cai por rede: A volta a segurar o seguinte.
  rede.leitura=true;relogio.agora=ler(A.id).proximaTentativa;
  try{await processarIntencao(fila,sessao);}catch{}
  assert.equal(reciboLiberaSeguintes(ler(A.id)),false);
  const itens=await fila.listar(CONTA_SYNC),html=render(syncCom(itens),relogio.agora,()=>{});
  assert.doesNotMatch(html,/<ul aria-label="Aguardando /,'B não aparece como quem só espera A');
  assert.doesNotMatch(html,/será enviada depois que ela for concluída|seguinte aguarda este item/);
  const acoesB=html.match(new RegExp(`role="group" aria-label="Ações: metas “Dois”[^"]*">(.*?)</div>`))?.[1]||'';
  assert.match(acoesB,/>Revisar esta alteração</);
  assert.match(acoesB,/>Descartar sem enviar</);
 }finally{await fila.fechar();await limpar();}
});

// Recado da onda 2: a correção que deixa o registro como estava antes da
// recusa é encerrada sem envio (composicao_sem_mudanca), mas a espera do
// formulário só terminava no tempo limite, em "enviando em segundo plano".
test('PEND-12 composição sem mudança: a espera do formulário termina dizendo que não havia nada a enviar',async()=>{
 const M=uuid(7),{fila}=novaFila();
 const meta=(status)=>({existe:true,valor:{id:M,status}}),aud=id=>({colecao:'auditoria',id,antes:{existe:false},depois:{existe:true,valor:{id}}});
 const pedido=(id,de,para,a)=>fila.enfileirar({conta:CONTA_SYNC,id,unidade:JSON.stringify(['metas',M]),recursos:[JSON.stringify(['metas',M])],modulo:'metas',operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[{colecao:'metas',id:M,antes:meta(de),depois:meta(para)},aud(a)],arquivos:{}},compor:true});
 try{
  // Formulário 1 grava "rascunho"; o formulário 2 volta para "ok": nada muda contra a base.
  let timer=null;
  const c=criarConfirmacoesMutacoes({timeout:45000,setTimer:fn=>{timer=fn;return 1;},clearTimer:()=>{timer=null;}});
  const espera=c.aguardar('aud-2',{metas:[{id:M,status:'rascunho'}]},{metas:[{id:M,status:'ok'}]});
  await pedido('p1','ok','rascunho','aud-1');
  const n=await pedido('p2','rascunho','ok','aud-2');
  assert.equal(n.decisao?.tipo,'composicao_sem_mudanca');
  const itens=await fila.listar(CONTA_SYNC);
  assert.deepEqual(auditoriasSemEnvio(itens).sort(),['aud-1','aud-2'],'a gravação desfeita e a que a desfez');
  assert.deepEqual(auditoriasSemEnvio(itens.map(i=>i.id==='p2'?{...i,estado:'pendente_local',decisao:undefined}:i)),[],'só a composição sem mudança encerra a espera');
  // Antes: só o tempo limite terminava a espera, como trabalho em segundo plano.
  const antes=criarConfirmacoesMutacoes({setTimer:fn=>{fn();return 1;},clearTimer:()=>{}});
  await assert.rejects(antes.aguardar('aud-x',{},{a:1}),e=>e.message===MENSAGEM_SEGUNDO_PLANO);
  // Depois: a espera termina na hora, sem envio e sem erro; uma segunda vez não faz nada.
  assert.deepEqual(auditoriasSemEnvio(itens).filter(id=>c.concluirSemEnvio(id)),['aud-2'],'só a operação que este formulário espera');
  assert.deepEqual(await espera,{confirmado:true,semAlteracoes:true,semEnvio:true,id:'aud-2'});
  assert.equal(timer,null,'o tempo limite foi cancelado');
  assert.equal(c.concluirSemEnvio('aud-2'),false);
  assert.equal(c.confirmada('aud-2'),true,'"Confirmar mesmo pedido" não espera de novo');
  assert.match(TEXTO_NADA_A_ENVIAR,/^Nada a enviar/);
  assert.doesNotMatch(TEXTO_NADA_A_ENVIAR,/segundo plano/);
 }finally{await fila.fechar();}
});
