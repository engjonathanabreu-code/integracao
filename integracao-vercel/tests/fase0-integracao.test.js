// Fase 0 das pendências de 30/11/2026: o que só aparece com as frentes juntas.
// (a) PEND-02 (recibo não segura) com PEND-04 (leitura divergente segue sendo
//     conferida) e PEND-03 (recibo local de lote vazio);
// (b) PEND-06 (passagem no vencimento real) com a espera longa do PEND-04, a
//     pausa do PEND-07 e o rearme do PEND-01;
// (c) PEND-07 (retomada quando a versão muda) com o identificador real do PEND-05;
// (d) a recarga automática do PEND-05 diante dos estados novos das outras frentes.
//
// Fase 1, onda 1 (01/12/2026), no fim do arquivo:
// (e) PEND-10 (dependente liberado) com PEND-12 (saídas da fila): o descarte da
//     raiz recusada, de quem foi ultrapassado e de quem passou à frente;
// (f) PEND-11 (nova versão das regras de junção) com PEND-12 (base do item
//     descartado): as duas reavaliações do conflito antigo não se somam;
// (g) a fila fictícia de referência (formato do commit f0ef086) no código das
//     quatro frentes juntas: saídas por item, sete dias sem laço e sem reenvio.
// Fase 1, onda 2:
// (h) PEND-09 (reenvio por build) com PEND-01 (rearme do espelho do CRM) e
//     PEND-07 (retomada da pausa por versão): nunca dois caminhos no mesmo build.
// Fase 1, onda 2 integrada (frentes 5, 7 e 6 juntas), pelo diário real:
// (i) composição (PEND-09) com a liberação de dependentes (PEND-10);
// (j) composição com a junção automática depois de PT409 (PEND-11);
// (k) reenvio por build com a composição (a pausa e o rearme estão em (h));
// (l) descarte (PEND-12) seguido de nova edição, com e sem composição.
// Fase 1, onda 3 integrada (frentes 8 e 9 juntas, sobre as ondas 1 e 2):
// (m) um pedido por registro (PEND-10 completo) com a composição;
// (n) um pedido por registro com grupo atômico e aviso separado, na tela (PEND-12):
//     o aviso espera a recusa, a composição sem mudança o encerra, o lote de
//     recusas iguais e o descarte seguido de nova edição;
// (o) nenhuma das interações das ondas 2 e 3 provoca recarga automática com edição aberta;
// (p) reenvio por build (PEND-09) e pausa por versão (PEND-07) nas partes de uma gravação dividida.
// Fase 2, onda 1 (02/12/2026; frentes 1, 2 e 3 juntas):
// (q) validadores (PEND-13) e contrato app × banco (PEND-14): a mesma lista e o mesmo formato dos dois lados;
// (r) recusa com identidade (PEND-15): a recusa do servidor chega com o nome de regra e o campo do validador,
//     e o validador recusando a gravação nova não toca na pendência já gravada, que a Fase 1 compõe;
// (s) a fila fictícia aberta pelo diário com o registro de validadores: nada muda e nada nasce.
// Fase 2, onda 2 (frentes 5, 4, 6, 7 e 8 juntas), no fim do arquivo:
// (t) validadores novos recusando antes da fila sem tocar na pendência gravada;
// (u) recusa com regra nova composta pela Fase 1, com e sem renumeração, diante do reenvio por build;
// (v) rearme do SVINC depois da religação, sem laço e por um caminho só;
// (w) a fila fictícia aberta com as regras da onda 2.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {processarIntencao} from '../src/fila-intencoes.js';
import {abrirFilaIntencoes} from '../src/fila-intencoes.js';
import {criarIndexedDBMemoria} from './apoio-indexeddb-memoria.js';
import {atrasoProximaPassagem,PISO_PASSAGEM_MS} from '../src/agenda-passagem.js';
import {classificarFalha,requerRevisaoFila,leituraDivergenteComRecibo,reciboLiberaSeguintes,motivoEspera,terminal,pausaDeVersao,
 podeRetomarFalhaVersao,ESPERA_RELEITURA_LONGA_MS,VERSAO_REGRAS_STATUS_CRM,VERSAO_REGRAS_CONFIRMACAO,conflitoPreEnvio} from '../src/estado-sincronizacao.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {provaParaDescartar,provaParaArquivarComCopia,DIAS_ARQUIVAR_COM_COPIA,levaArquivo} from '../src/saidas-pendencias.js';
import {carregarFilaFicticia,CONTAS} from './apoio-fila-ficticia.js';
import {VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';
import {reciboSemGravacao} from '../src/recibo-operacoes.js';
import {decidirAtualizacao,criarVerificadorAtualizacao} from '../src/atualizacao-aplicativo.js';
import {filaPermiteAtualizar} from '../src/suporte-remoto-local.js';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
import {identificadorBuild} from '../scripts/versao-build.mjs';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';
import {textoDescartarRecusa} from '../src/correcao-pendencia.js';
import {extrairIntencao} from '../src/intencoes-edicao.js';
import {correcaoPelaTela} from '../src/correcao-pendencia.js';
import {acoesPendencia,gruposRecusasIguais,auditoriasSemEnvio} from '../src/acoes-pendencias.js';
import {criarConfirmacoesMutacoes} from '../src/confirmacao-mutacoes.js';
import {criarSaidasLista} from '../src/saidas-lista-pendencias.js';
import {STATUS_META,FORMATO_CODIGO_CLIENTE,LIMITE_OCORRENCIAS_SERIE,RECORRENCIAS_EVENTO,REGRAS_VALIDADORES,validarRegistro,simularBancoConfereDocumentoEmTodaGravacao} from '../src/validadores.js';
import {STATUS_CRM} from '../src/crm-regras.js';
import {regraDaFalha,REGRAS_VALIDACAO,detalhesValidacaoLocal} from '../src/diagnostico-validacao.js';
import {diagnosticoOperacao} from '../src/diagnostico-sincronizacao.js';
import {restricoesDoCatalogo,restricoesDasMigrations,regrasDaColuna,valorAceito,listaConstante,listaAposTrecho} from '../scripts/contrato-app-banco.mjs';
import {readFileSync,readdirSync} from 'node:fs';

const MAX=Number.MAX_SAFE_INTEGER,MIN=60000,HORA=3600000;
const sessao={conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,travas:null};
const semRede=()=>{throw new Error('callback de rede não esperado neste teste');};
const divergiu=()=>erroCom('O recibo existe, mas a leitura ainda diverge.',{code:'LEITURA_DIVERGENTE',status:409});
const ativos=itens=>itens.filter(i=>!terminal(i));
// A mesma malha do hook (flushDiario): a passagem tenta tudo o que a fila
// entrega e, no fim, pergunta à agenda quando voltar. O relógio só anda por ela.
async function simular({fila,relogio,opcoes,duracao,antesDaPassagem=()=>{}}){
 const fim=relogio.agora+duracao,tentativas=[];let passagens=0;
 for(;;){
  await antesDaPassagem(passagens);
  passagens++;const tentados=[];
  for(let n=0;n<20;n++){
   let r;
   try{r=await processarIntencao(fila,{...sessao,...opcoes,ignorarIds:tentados,aoReservar:id=>{tentados.push(id);tentativas.push({id,em:relogio.agora});}});}catch{r=true;}
   if(!r)break;
  }
  const atraso=atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora);
  if(atraso===null||relogio.agora+atraso>fim)break;
  relogio.agora+=atraso;
 }
 return {passagens,tentativas};
}
// Servidor fictício de metas: grava, guarda o recibo por pedido e a leitura do
// pedido `diverge` nunca confere (projeção diferente, campo regravado depois).
function servidorMetas(f){
 const s={envios:[],preparos:[],leituras:[],diverge:new Set(),semRedeNaLeitura:new Set(),recibos:new Map()};
 s.opcoes={
  preparar:async item=>{s.preparos.push(item.id);return {operacoes:[{table:'metas',key:{id:uuid(1)},changes:{titulo:item.id}}],antes:{metas:[]},depois:{metas:[]}};},
  consultarRecibo:async item=>s.recibos.get(item.pedido)??null,
  enviar:async item=>{s.envios.push(item.pedido);const recibo={aliases:{}};s.recibos.set(item.pedido,recibo);return recibo;},
  reler:async item=>{s.leituras.push({id:item.id,em:f.relogio.agora});if(s.semRedeNaLeitura.delete(item.id))throw new TypeError('fetch failed');if(s.diverge.has(item.id))throw divergiu();}};
 return s;
}

test('(a)+(b) PEND-02, 04 e 06: leitura que nunca confere não segura o seguinte, não pede revisão e não mantém a fila passando',async()=>{
 const f=novaFila({aleatorio:()=>1}),{fila,relogio,ler}=f,s=servidorMetas(f);
 const a=await enfileirarMeta(fila,{para:'Um'}),b=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 s.diverge.add(a.id);
 const inicio=relogio.agora;
 const dia=await simular({fila,relogio,opcoes:s.opcoes,duracao:24*HORA});
 const A=ler(a.id),B=ler(b.id);
 // PEND-02: o seguinte do mesmo registro saiu logo depois do recibo do anterior, com leitura nova.
 assert.equal(B.estado,'confirmado');
 assert.deepEqual(s.envios,[a.id,b.id],'cada pedido foi enviado uma única vez, na ordem');
 assert.deepEqual(s.preparos,[a.id,b.id]);
 const envioDeB=dia.tentativas.find(t=>t.id===b.id).em;
 assert.ok(envioDeB-inicio<=2*PISO_PASSAGEM_MS,`o seguinte saiu ${envioDeB-inicio} ms depois, sem esperar a conferência do anterior`);
 // PEND-04: o anterior continua gravado e conferindo, com espera finita e sem revisão.
 assert.deepEqual([A.estado,!!A.recibo,A.erro.codigo,A.pedido],['confirmado_aguardando_leitura',true,'LEITURA_DIVERGENTE',a.id]);
 assert.equal(leituraDivergenteComRecibo(A),true);assert.equal(requerRevisaoFila(A),false);
 assert.ok(A.proximaTentativa<MAX&&A.proximaTentativa-relogio.agora<=ESPERA_RELEITURA_LONGA_MS,'a próxima conferência tem data');
 // PEND-06: em 24 h a fila passou só nos vencimentos da conferência (dobra até 30 min, depois a cada 6 h).
 const leiturasDeA=s.leituras.filter(l=>l.id===a.id).length;
 assert.ok(leiturasDeA>=12&&leiturasDeA<=20,`conferências do anterior em 24 h: ${leiturasDeA}`);
 assert.ok(dia.passagens<=leiturasDeA+2,`${dia.passagens} passagens para ${leiturasDeA} conferências: nenhuma passagem vazia a cada 3 s`);
 // Com a espera de 6 h em curso, a agenda marca exatamente o vencimento dela.
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),A.proximaTentativa-relogio.agora);
 assert.ok(A.proximaTentativa-relogio.agora>2*MIN);

 // Um terceiro pedido do mesmo registro, criado durante a espera longa, também não espera por ela.
 const c=await enfileirarMeta(fila,{de:'Dois',para:'Tres'});
 let itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(itens.find(i=>i.id===c.id),itens),null);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),PISO_PASSAGEM_MS,'pedido novo e livre: a agenda volta no piso, não nas 6 h');
 assert.equal((await processarIntencao(fila,{...sessao,...s.opcoes})).id,c.id);
 assert.equal(ler(c.id).estado,'confirmado');
 assert.deepEqual(s.envios,[a.id,b.id,c.id]);
 assert.equal(s.leituras.filter(l=>l.id===a.id).length,leiturasDeA,'a conferência do anterior não foi adiantada pelo pedido novo');
 await fila.fechar();
});

test('(a) PEND-02 e 04: conferência que falha por rede volta a segurar o seguinte só até a próxima leitura, sem ação de ninguém',async()=>{
 const f=novaFila({aleatorio:()=>1}),{fila,relogio,ler}=f,s=servidorMetas(f);
 const a=await enfileirarMeta(fila,{para:'Um'});
 s.diverge.add(a.id);
 await simular({fila,relogio,opcoes:s.opcoes,duracao:HORA});
 assert.equal(leituraDivergenteComRecibo(ler(a.id)),true);
 // A conferência seguinte cai sem rede: o erro passa a ser de transporte e a regra estreita do PEND-02 volta a segurar.
 s.semRedeNaLeitura.add(a.id);
 relogio.agora=ler(a.id).proximaTentativa;
 await assert.rejects(processarIntencao(fila,{...sessao,...s.opcoes}));
 let A=ler(a.id);
 assert.deepEqual([A.estado,A.erro.categoria,reciboLiberaSeguintes(A)],['confirmado_aguardando_leitura','transitoria',false]);
 assert.ok(A.proximaTentativa-relogio.agora<=5*MIN,'falha de rede usa o recuo curto, não a espera de 6 h');
 const d=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 const espera=relogio.agora;
 let itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(itens.find(i=>i.id===d.id),itens)?.itemId,a.id,'enquanto a leitura do anterior ainda pode conferir sozinha, o seguinte espera');
 assert.equal(requerRevisaoFila(A),false);
 // A agenda acorda no recuo do anterior; a leitura volta a divergir e o seguinte sai na mesma malha.
 await simular({fila,relogio,opcoes:s.opcoes,duracao:10*MIN});
 A=ler(a.id);
 assert.equal(ler(d.id).estado,'confirmado');
 assert.ok(ler(d.id).lidoEm-espera<=5*MIN+2*PISO_PASSAGEM_MS,`o seguinte esperou ${ler(d.id).lidoEm-espera} ms`);
 assert.deepEqual([A.estado,A.erro.codigo,requerRevisaoFila(A)],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE',false]);
 assert.deepEqual(s.envios,[a.id,d.id],'o anterior nunca é reenviado');
 await fila.fechar();
});

// PEND-03: o item como ficou nos aparelhos (lote vazio, recibo local, releitura esgotada).
const U=uuid(7),UNIDADE_USUARIO=JSON.stringify(['usuarios',U]);
const edicaoUsuario=(campo,de,para)=>({colecao:'usuarios',id:U,antes:{existe:true,valor:{id:U,[campo]:de}},depois:{existe:true,valor:{id:U,[campo]:para}}});
const enfileirarUsuario=(fila,campo,de,para)=>fila.enfileirar({conta:CONTA,unidade:UNIDADE_USUARIO,recursos:[UNIDADE_USUARIO],modulo:'usuarios',operacoes:[],preparar:true,base:{},intencao:{edicoes:[edicaoUsuario(campo,de,para)],arquivos:{}}});
const preso=i=>Object.assign(i,{estado:'confirmado_aguardando_leitura',fase:'releitura',payload:[],recibo:{aliases:{}},
 preparado:{antes:{usuarios:[]},depois:{usuarios:[]},sent:{}},tentativas:1,tentativasTotais:1,falhas:5,enviadoEm:10,confirmadoEm:11,falhouEm:12,proximaTentativa:MAX,
 erro:{status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'}});

test('(a)+(b) PEND-02, 03, 04 e 06: recibo local de lote vazio não entra na espera longa, não segura o seguinte e encerra depois sem reenvio',async()=>{
 const {fila,relogio,ler,editar}=novaFila();
 const antigo=await enfileirarUsuario(fila,'funcao','Analista','Advogado');
 await editar(antigo.id,preso);
 let A=ler(antigo.id);
 // PEND-04 não o trata como "gravado; conferindo": nada foi gravado. Continua pedindo atenção até ser encerrado.
 assert.deepEqual([reciboSemGravacao(A),leituraDivergenteComRecibo(A),requerRevisaoFila(A)],[true,false,true]);
 // PEND-06: sozinho, não agenda passagem nenhuma (nem a de reparo da releitura, que exige lote com operações).
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),null);
 // PEND-02: o seguinte do mesmo usuário anda mesmo que a consulta do pedido antigo ainda não tenha podido encerrá-lo.
 const seguinte=await enfileirarUsuario(fila,'tema','claro','escuro');
 let itens=await fila.listar(CONTA);
 assert.equal(motivoEspera(itens.find(i=>i.id===seguinte.id),itens),null);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),PISO_PASSAGEM_MS);
 const envios=[];
 const feito=await processarIntencao(fila,{...sessao,
  preparar:async()=>({operacoes:[{table:'integracao_usuarios',key:{registro_id:U},changes:{dados:{tema:'escuro'}}}],antes:{usuarios:[]},depois:{usuarios:[]}}),
  consultarRecibo:async()=>null,enviar:async item=>{envios.push(item.pedido);return {aliases:{}};},reler:async()=>{}});
 assert.deepEqual([feito.id,feito.estado],[seguinte.id,'confirmado']);
 assert.deepEqual(envios,[seguinte.id],'só o pedido novo é enviado; o lote vazio antigo nunca');
 assert.deepEqual(ler(antigo.id),A,'o item antigo não foi tocado pelo envio do seguinte');
 // PEND-03: o servidor responde null para o pedido antigo; ele é encerrado e a fila fica limpa.
 assert.equal((await fila.dispensarReciboSemGravacao(CONTA,antigo.id,null)).estado,'dispensado');
 itens=await fila.listar(CONTA);
 assert.equal(itens.every(terminal),true);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),null);
 await fila.fechar();
});

// PEND-01: ficha recusada pelo espelho do status do CRM, como registrarFalha a deixou.
const REGRA='integracao_crm_cards_status_check';
const recusaEspelho=()=>erroCom('new row for relation "integracao_crm_cards" violates check constraint "'+REGRA+'"',{code:'23514',status:400});
const opsFicha=n=>[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(n)},expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:'Cliente Ativo'}},updated_at:'2026-11-30T12:00:00.000Z'}}];
const enfileirarFicha=(fila,n=1)=>fila.enfileirar({conta:CONTA,unidade:JSON.stringify(['processos',uuid(n)]),recursos:[JSON.stringify(['processos',uuid(n)])],
 modulo:'processos',operacoes:opsFicha(n),base:{},intencao:{edicoes:[],arquivos:{}}});
const recusado=i=>Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',payload:structuredClone(i.original.operacoes),preparado:{antes:{},depois:{},sent:{}},
 tentativas:1,tentativasTotais:1,falhas:1,falhouEm:900_000,enviadoEm:900_000,proximaTentativa:MAX,erro:{...classificarFalha(recusaEspelho()),rejeicaoConfirmada:true,fase:'envio'}});

test('(b) PEND-01 e 06: o rearme do status do CRM é atendido pela primeira passagem; recusado de novo, a fila para de passar até a abertura seguinte',async()=>{
 const f=novaFila(),{abrir,editar,ler,relogio}=f;
 const item=await enfileirarFicha(f.fila),seguinte=await enfileirarFicha(f.fila);
 await editar(item.id,recusado);
 assert.equal(atrasoProximaPassagem(await f.fila.listar(CONTA),relogio.agora),null,'antes do rearme: bloqueado e dependente não agendam nada');
 await f.fila.fechar();
 // Aparelho abre na versão nova, com o SQL ainda não aplicado.
 let fila=abrir(),itens=await fila.listar(CONTA);
 assert.deepEqual([ler(item.id).estado,ler(item.id).statusCrmRegrasVersao],['resultado_desconhecido',VERSAO_REGRAS_STATUS_CRM]);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),PISO_PASSAGEM_MS,'o pedido rearmado tem vencimento próprio');
 const passos=[];let sqlAplicado=false;
 const servidor={preparar:semRede,consultarRecibo:async i=>{passos.push('recibo:'+i.pedido);return null;},enviar:async i=>{passos.push('envio:'+i.pedido);if(!sqlAplicado)throw recusaEspelho();return {aliases:{}};},reler:async()=>{}};
 let r=await simular({fila,relogio,opcoes:servidor,duracao:24*HORA});
 assert.deepEqual(passos,['recibo:'+item.id,'envio:'+item.id],'um único reenvio, depois da consulta do recibo');
 assert.equal(r.passagens,1,'recusado de novo, nada mais é agendado: sem laço de reenvio');
 assert.deepEqual([ler(item.id).estado,ler(item.id).proximaTentativa,ler(seguinte.id).estado],['bloqueado_validacao',MAX,'pendente_local']);
 assert.equal(ler(item.id).statusCrmRegrasVersao,undefined,'a recusa do próprio espelho não gasta o rearme');
 // A mesma abertura não tenta de novo, nem com a fila listada outra vez.
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),null);
 await fila.fechar();
 // O SQL entra depois (ordem da especificação: aplicativo, depois SQL). Na
 // abertura seguinte o mesmo pedido passa e o seguinte da mesma ficha sai junto.
 sqlAplicado=true;
 fila=abrir();itens=await fila.listar(CONTA);
 assert.equal(ler(item.id).estado,'resultado_desconhecido');
 r=await simular({fila,relogio,opcoes:servidor,duracao:HORA});
 assert.deepEqual(passos.slice(2),['recibo:'+item.id,'envio:'+item.id,'envio:'+seguinte.id]);
 assert.deepEqual([ler(item.id).estado,ler(seguinte.id).estado],['confirmado','confirmado']);
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),null);
 await fila.fechar();
});

test('(b) PEND-01 e 06: com o SQL aplicado, o pedido rearmado passa e o seguinte da mesma ficha sai na mesma malha',async()=>{
 const f=novaFila(),{abrir,editar,ler,relogio}=f;
 const item=await enfileirarFicha(f.fila),seguinte=await enfileirarFicha(f.fila);
 await editar(item.id,recusado);await f.fila.fechar();
 const fila=abrir();await fila.listar(CONTA);
 const envios=[];
 const r=await simular({fila,relogio,opcoes:{preparar:semRede,consultarRecibo:async()=>null,enviar:async i=>{envios.push(i.pedido);return {aliases:{}};},reler:async()=>{}},duracao:HORA});
 assert.deepEqual(envios,[item.id,seguinte.id]);
 assert.deepEqual([ler(item.id).estado,ler(seguinte.id).estado],['confirmado','confirmado']);
 assert.equal(r.passagens,1);
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),null);
 await fila.fechar();
});

const colunaAusente=()=>erroCom('column "x" does not exist',{status:400,code:'42703'});
const prepararMeta=async item=>({operacoes:[{table:'metas',key:{id:uuid(1)},changes:{titulo:item.id}}],antes:{},depois:{}});

test('(b) PEND-06 e 07: a pausa por versão agenda a passagem no fim da pausa, não a cada 3 s',async()=>{
 const f=novaFila(),{fila,relogio,ler}=f,item=await enfileirarMeta(fila);
 const consultas=[],envios=[];
 const opcoes={preparar:prepararMeta,consultarRecibo:async i=>{consultas.push(i.pedido);return null;},enviar:async i=>{envios.push({em:relogio.agora});throw colunaAusente();},reler:semRede};
 const inicio=relogio.agora;
 const r=await simular({fila,relogio,opcoes,duracao:2*HORA});
 const pausado=ler(item.id);
 assert.deepEqual([pausado.estado,pausado.erro.categoria,pausado.erro.versaoCliente,pausaDeVersao(pausado),requerRevisaoFila(pausado)],['resultado_desconhecido','versao',VERSAO_CLIENTE,true,false]);
 // 1, 2, 4, 8 e 16 min, depois a cada 30 min: em 2 h são 8 envios, o primeiro e os de 1, 3, 7, 15, 31, 61 e 91 min.
 assert.deepEqual(envios.map(e=>Math.round((e.em-inicio)/MIN)),[0,1,3,7,15,31,61,91]);
 assert.equal(r.passagens,envios.length,'uma passagem por tentativa: nenhuma passagem vazia durante a pausa');
 assert.equal(consultas.length,envios.length-1,'toda nova tentativa consulta o recibo antes de reenviar');
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),pausado.proximaTentativa-relogio.agora);
 await fila.fechar();
});

test('(c) PEND-05 e 07: a pausa por versão retoma ao abrir a fila com outro identificador de build; no mesmo build continua em pausa',async()=>{
 // O identificador que o build grava em VERSAO_CLIENTE e em /version.json muda a cada build, mesmo do mesmo commit.
 const env={VERCEL_GIT_COMMIT_SHA:'8784e27aa11bb22cc33dd44ee55ff66778899001'};
 const buildAnterior=identificadorBuild(env,new Date('2026-11-30T15:01:00Z')),buildNovo=identificadorBuild(env,new Date('2026-12-01T09:30:00Z'));
 assert.notEqual(buildAnterior,buildNovo);
 assert.match(buildAnterior,/^8784e27-\d{8}T\d{4}Z$/);
 // A fila e o verificador de atualização leem a mesma constante, que o build substitui pelo identificador real.
 for(const arquivo of ['fila-intencoes.js','atualizacao-aplicativo.js'])
  assert.match(await readFile(new URL('../src/'+arquivo,import.meta.url),'utf8'),/import \{VERSAO_CLIENTE\} from '\.\/diagnostico-sincronizacao\.js';/,arquivo);
 assert.match(await readFile(new URL('../src/diagnostico-sincronizacao.js',import.meta.url),'utf8'),/export const VERSAO_CLIENTE=import\.meta\.env\?\.VITE_BUILD_ID\|\|/);
 assert.match(await readFile(new URL('../vite.config.js',import.meta.url),'utf8'),/"import\.meta\.env\.VITE_BUILD_ID": JSON\.stringify\(id\)/);

 const {fila,abrir,relogio,ler,editar}=novaFila(),item=await enfileirarMeta(fila);
 await assert.rejects(processarIntencao(fila,{...sessao,preparar:prepararMeta,consultarRecibo:semRede,enviar:async()=>{throw colunaAusente();},reler:semRede}));
 const pausado=ler(item.id);
 assert.equal(pausado.erro.versaoCliente,VERSAO_CLIENTE,'a falha guarda a versão do aplicativo que a viu');
 assert.equal(podeRetomarFalhaVersao({...pausado,erro:{...pausado.erro,versaoCliente:buildAnterior}},buildAnterior,relogio.agora),false,'mesmo build: continua em pausa');
 assert.equal(podeRetomarFalhaVersao({...pausado,erro:{...pausado.erro,versaoCliente:buildAnterior}},buildNovo,relogio.agora),true,'build novo do mesmo commit: retoma');
 assert.equal(podeRetomarFalhaVersao({...pausado,erro:{...pausado.erro,versaoCliente:'8784e27-sync-v4'}},buildNovo,relogio.agora),true,'falha vista pelo aplicativo de antes do PEND-05 (VITE_BUILD_ID fixo): retoma');
 await fila.fechar();
 // O aparelho recarregou: a falha tinha sido registrada pelo build anterior.
 editar(item.id,i=>{i.erro.versaoCliente=buildAnterior;});
 const nova=abrir(),itens=await nova.listar(CONTA),retomado=ler(item.id);
 assert.deepEqual([retomado.estado,retomado.proximaTentativa,retomado.erro.versaoCliente,retomado.pedido],['resultado_desconhecido',relogio.agora,VERSAO_CLIENTE,item.id]);
 assert.deepEqual(retomado.payload,pausado.payload);
 // PEND-06: a retomada é atendida pela primeira passagem, que consulta o recibo antes de reenviar.
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),PISO_PASSAGEM_MS);
 const passos=[];
 const feito=await processarIntencao(nova,{...sessao,preparar:semRede,consultarRecibo:async()=>{passos.push('recibo');return null;},enviar:async()=>{passos.push('envio');return {aliases:{}};},reler:async()=>{}});
 assert.deepEqual([feito.estado,passos],['confirmado',['recibo','envio']]);
 await nova.fechar();
});

test('(d) PEND-05 diante das outras frentes: pausa por versão, conferência, rearme e recibo de lote vazio nunca recarregam sozinhos',async()=>{
 const f=novaFila({aleatorio:()=>1}),{relogio,ler,editar,abrir}=f,s=servidorMetas(f);
 // Um item de cada frente, em registros diferentes.
 const conferindo=await enfileirarMeta(f.fila,{metaId:uuid(1)});s.diverge.add(conferindo.id);
 await assert.rejects(processarIntencao(f.fila,{...sessao,...s.opcoes}));
 const pausado=await enfileirarMeta(f.fila,{metaId:uuid(2)});
 await assert.rejects(processarIntencao(f.fila,{...sessao,preparar:prepararMeta,consultarRecibo:semRede,enviar:async()=>{throw colunaAusente();},reler:semRede}));
 const ficha=await enfileirarFicha(f.fila,3);await editar(ficha.id,recusado);
 const vazio=await enfileirarUsuario(f.fila,'funcao','Analista','Advogado');await editar(vazio.id,preso);
 await f.fila.fechar();
 const fila=abrir(),itens=await fila.listar(CONTA);
 assert.deepEqual([conferindo,pausado,ficha,vazio].map(i=>[ler(i.id).estado,ler(i.id).erro.categoria]),
  [['confirmado_aguardando_leitura','leitura'],['resultado_desconhecido','versao'],['resultado_desconhecido','validacao'],['confirmado_aguardando_leitura','leitura']]);
 const publicada=identificadorBuild({VERCEL_GIT_COMMIT_SHA:'abcdef0123456789'},new Date('2026-12-01T09:30:00Z'));
 for(const item of itens){
  // É o que o hook entrega em `pendencias` (tudo o que não é terminal) e o que o ponto seguro confere.
  const pendencias=ativos([item]).length;
  assert.equal(pendencias,1,item.estado);
  assert.equal(decidirAtualizacao({versaoLocal:VERSAO_CLIENTE,versaoPublicada:publicada,pendencias,editando:false}),'avisar',`${item.estado}/${item.erro?.categoria}`);
  assert.equal(filaPermiteAtualizar([item],false),false,'o ponto seguro automático exige a fila encerrada');
  assert.equal(filaPermiteAtualizar([item],true),true,'pelo botão, basta estar gravado no aparelho');
 }
 // Mesmo o item que não espera envio nem pede revisão ("Gravado; conferindo") conta como pendência para a recarga.
 const C=ler(conferindo.id);
 assert.deepEqual([requerRevisaoFila(C),avisoAguardandoEnvio([C])],[false,'']);
 // De ponta a ponta: com a fila assim o ponto de recarga nem é chamado; o aviso aparece.
 const memoria=new Map(),avisos=[];let recargas=0,fila_=itens,editando=false;
 const verificador=criarVerificadorAtualizacao({versaoLocal:VERSAO_CLIENTE,lerVersao:async()=>publicada,pendencias:()=>ativos(fila_).length,editando:()=>editando,
  recarregar:async()=>{recargas++;return filaPermiteAtualizar(fila_,false);},
  memoria:{getItem:k=>memoria.get(k)??null,setItem:(k,v)=>memoria.set(k,v),removeItem:k=>memoria.delete(k)},online:()=>true,visivel:()=>true,onAviso:a=>avisos.push(a)});
 // A versão publicada só vale na segunda leitura seguida (worker antigo pode devolver a da checagem anterior).
 assert.equal(await verificador.passo(),'nada');assert.deepEqual([recargas,avisos],[0,[]]);
 assert.equal(await verificador.passo(),'avisar');
 assert.deepEqual([recargas,avisos],[0,[{versao:publicada}]]);
 // Fila encerrada, mas com edição aberta: continua só avisando.
 fila_=itens.map(i=>({...i,estado:'confirmado'}));editando=true;
 assert.equal(await verificador.passo(),'avisar');assert.equal(recargas,0);
 // Fila encerrada e sem edição (inclui o lote vazio dispensado pelo PEND-03): recarrega uma vez.
 await fila.dispensarReciboSemGravacao(CONTA,vazio.id,null);
 fila_=(await fila.listar(CONTA)).map(i=>i.id===vazio.id?i:{...i,estado:'confirmado'});editando=false;
 assert.equal(ler(vazio.id).estado,'dispensado');
 assert.equal(await verificador.passo(),'recarregar');assert.equal(recargas,1);
 await fila.fechar();
});

// ───────────────────────── Fase 1, onda 1 ─────────────────────────
const DIA=24*HORA,M1=uuid(1),M2=uuid(2);
// Diário real sobre um servidor fictício de metas, como em pend12-saidas-fila.test.js:
// recusa o status "invalido" com a regra do banco (23514), compara o registro inteiro
// no envio (PT409) e guarda o recibo por pedido. `semResposta`: o pedido não chega;
// `respostaPerdida`: o servidor grava e a resposta se perde; `semConsulta`: a
// consulta do pedido fica sem resposta; `aoEnviar(pedido)`: o que outra pessoa grava
// no servidor no instante em que o pedido chega (antes da comparação).
// Onda 2: o registro que não existe na leitura é criado (`insert`), e `abrirDiario`
// abre outro diário sobre a mesma fila guardada (outro build, `versaoCliente`).
function ambienteMetas(){
 const f=novaFila(),servidor={metas:[{id:M1,status:'ok',nome:'Ana',obs:''},{id:M2,status:'ok',nome:'Bia',obs:''}]};
 const chamadas={leituras:0,envios:[],consultas:[]},ganchos={semResposta:new Set(),respostaPerdida:new Set(),semConsulta:new Set(),recibos:new Map(),aoEnviar:null};
 const atual=id=>servidor.metas.find(r=>r.id===id),semRedeAgora=()=>new TypeError('Failed to fetch');
 const abrirDiario=fila=>criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:(depois.metas||[]).flatMap(r=>{
   const antes=(state.db.metas||[]).find(x=>x.id===r.id);
   return !antes?[{table:'metas',key:{id:r.id},insert:true,changes:r}]:JSON.stringify(antes)!==JSON.stringify(r)?[{table:'metas',key:{id:r.id},expected:antes,changes:r}]:[];
  })}),
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);
   if(ganchos.semResposta.has(pedido))throw semRedeAgora();
   ganchos.aoEnviar?.(pedido);
   for(const op of payload){
    if(String(op.changes.status).startsWith('invalido'))throw erroCom('new row violates check constraint "metas_status_check"',{status:400,code:'23514'});
    if(!op.insert&&JSON.stringify(atual(op.key.id))!==JSON.stringify(op.expected))throw erroCom('Registro alterado por outra pessoa.',{status:409,code:'PT409'});
   }
   for(const op of payload)if(op.insert)servidor.metas.push(structuredClone(op.changes));else Object.assign(atual(op.key.id),op.changes);
   const recibo={aliases:{}};ganchos.recibos.set(pedido,recibo);
   if(ganchos.respostaPerdida.delete(pedido))throw semRedeAgora();
   return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);if(ganchos.semConsulta.has(item.pedido))throw semRedeAgora();return ganchos.recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});
 const a={...f,servidor,chamadas,ganchos,atual,abrirDiario,itens:()=>f.fila.listar(CONTA)};
 a.diario=abrirDiario(f.fila);
 // Como a tela: a base da edição é o que está materializado (servidor + pendências). Uma gravação pode tocar vários registros.
 a.alterar=async(...mudancas)=>{
  await a.diario.atualizar();
  const antes=a.diario.materializar(servidor),depois=structuredClone(antes);
  for(const [id,mudanca] of mudancas)Object.assign(depois.metas.find(m=>m.id===id),mudanca);
  return a.diario.adicionar(antes,depois);
 };
 // Onda 3 (PEND-10 completo): a gravação de vários registros feita agora vira um
 // pedido por registro. `alterarInteira` é o item de vários registros que o
 // aparelho já guardava antes disso: entra pronto, sem se dividir.
 a.alterarInteira=async(...mudancas)=>{
  await a.diario.atualizar();
  const antes=a.diario.materializar(servidor),depois=structuredClone(antes);
  for(const [id,mudanca] of mudancas)Object.assign(depois.metas.find(m=>m.id===id),mudanca);
  return a.diario.adicionar(antes,depois,{},{edicoes:extrairIntencao(antes,depois)});
 };
 a.criar=async registro=>{
  await a.diario.atualizar();
  const antes=a.diario.materializar(servidor),depois=structuredClone(antes);
  depois.metas.push(structuredClone(registro));
  return a.diario.adicionar(antes,depois);
 };
 a.tela=async()=>{await a.diario.atualizar();return a.diario.materializar(servidor).metas;};
 return a;
}
// A cadeia do PEND-10 pela tela: A muda o status de M1 (o servidor decide); B, num
// item de vários registros já guardado (alterarInteira), muda o nome de M1 e o de M2; C muda só a observação de M2.
async function cadeiaMetas(a,statusDeA='invalido'){
 const A=await a.alterar([M1,{status:statusDeA}]);
 await a.diario.executar();
 const B=await a.alterarInteira([M1,{nome:'Ana Maria'}],[M2,{nome:'Bia Souza'}]),C=await a.alterar([M2,{obs:'ligar'}]);
 assert.deepEqual([a.ler(B.id).dependencias,a.ler(C.id).dependencias],[[A.id],[B.id]],'B nasce atrás de A (M1) e C atrás de B (M2)');
 return {A,B,C};
}
// A ordem dos registros materializados não importa aqui.
const porId=lista=>[...lista].sort((x,y)=>x.id.localeCompare(y.id));
const guardado=(depois,antes)=>{for(const campo of ['original','checksum','pedido','ordem','payload','preparado','criadoEm'])assert.deepEqual(depois[campo],antes[campo],campo);};

test('(e) PEND-10 e 12: a raiz recusada é descartada pela saída nova; quem passou à frente não é refeito, quem esperava anda e o valor recusado não volta',async()=>{
 const a=ambienteMetas();
 try{
  const {A,B,C}=await cadeiaMetas(a);
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.rejeicaoConfirmada,!!a.ler(A.id).recibo],['bloqueado_validacao',true,false]);
  // PEND-10: C não toca o registro recusado nem cruza campo com B em M2: passa à frente. B espera A.
  await a.diario.executar();
  assert.deepEqual([a.ler(C.id).estado,a.ler(C.id).ultrapassados,a.ler(B.id).estado,a.ler(B.id).payload??null],['confirmado',[B.id],'pendente_local',null]);
  assert.deepEqual(a.chamadas.envios,[A.id,C.id]);
  assert.deepEqual(a.atual(M2),{id:M2,status:'ok',nome:'Bia',obs:'ligar'});
  let itens=await a.itens();
  assert.equal(motivoEspera(a.ler(B.id),itens,a.relogio.agora)?.itemId,A.id);
  assert.equal(atrasoProximaPassagem(itens,a.relogio.agora),null,'só resta quem espera a revisão da recusa: nenhuma passagem agendada');
  // PEND-12: descarte da recusa sem a prévia aberta. O pedido chegou a sair do aparelho: só o null da consulta encerra.
  const antesA=a.ler(A.id),antesB=a.ler(B.id),antesC=a.ler(C.id);
  a.relogio.agora+=5000;
  await a.diario.descartar(A.id);
  const dA=a.ler(A.id);
  assert.deepEqual([dA.estado,dA.decisao],['dispensado',{tipo:'manter_remoto',em:a.relogio.agora,saida:'descarte',prova:'consulta_pedido_ausente',estadoAnterior:'bloqueado_validacao'}]);
  guardado(dA,antesA);assert.deepEqual(dA.erro,antesA.erro);
  assert.deepEqual(a.chamadas.consultas,[A.id],'uma consulta, do pedido descartado');
  assert.deepEqual([a.ler(B.id),a.ler(C.id)],[antesB,antesC],'o descarte da raiz não regrava quem esperava nem quem passou à frente');
  // Na tela: o valor recusado saiu; a edição de B continua; a de C é a do servidor.
  assert.deepEqual(porId(await a.tela()),[{id:M1,status:'ok',nome:'Ana Maria',obs:''},{id:M2,status:'ok',nome:'Bia Souza',obs:'ligar'}]);
  // Quem esperava pela raiz anda, com leitura nova: grava só os próprios campos, sobre o que C já gravou.
  itens=await a.itens();
  assert.equal(motivoEspera(a.ler(B.id),itens,a.relogio.agora),null);
  assert.ok(atrasoProximaPassagem(itens,a.relogio.agora)!==null,'a agenda marca passagem para B');
  await a.diario.executar();
  const b=a.ler(B.id);
  assert.equal(b.estado,'confirmado');
  assert.deepEqual(b.payload.map(op=>[op.key.id,op.expected,op.changes]).sort((x,y)=>x[0].localeCompare(y[0])),[
   [M1,{id:M1,status:'ok',nome:'Ana',obs:''},{id:M1,status:'ok',nome:'Ana Maria',obs:''}],
   [M2,{id:M2,status:'ok',nome:'Bia',obs:'ligar'},{id:M2,status:'ok',nome:'Bia Souza',obs:'ligar'}]],'a base de B tinha o status recusado; o pedido não o leva');
  assert.deepEqual(a.servidor.metas,[{id:M1,status:'ok',nome:'Ana Maria',obs:''},{id:M2,status:'ok',nome:'Bia Souza',obs:'ligar'}]);
  assert.deepEqual(a.chamadas.envios,[A.id,C.id,B.id],'cada pedido saiu uma vez; o recusado não foi reenviado e C não foi refeita');
  guardado(a.ler(C.id),antesC);assert.equal(b.checksum,antesB.checksum);assert.deepEqual(b.original,antesB.original);
  itens=await a.itens();
  assert.deepEqual(itens.map(i=>i.estado),['dispensado','confirmado','confirmado']);
  assert.equal(atrasoProximaPassagem(itens,a.relogio.agora),null);
  assert.deepEqual((await a.fila.exportar(CONTA)).intencoes.find(i=>i.id===A.id).original,antesA.original,'o original do pedido descartado continua exportável');
 }finally{a.diario.fechar();}
});

test('(e) PEND-10 e 12: com o resultado de quem passou à frente desconhecido, ele não aceita descarte nem arquivamento; o ultrapassado espera por ele mesmo depois do descarte da raiz',async()=>{
 const a=ambienteMetas();
 try{
  const {A,B,C}=await cadeiaMetas(a);
  // C passa à frente, o servidor grava e a resposta se perde.
  a.ganchos.respostaPerdida.add(C.id);
  await a.diario.executar();
  const c=a.ler(C.id);
  assert.deepEqual([c.estado,c.ultrapassados,Array.isArray(c.payload),!!c.recibo],['resultado_desconhecido',[B.id],true,false]);
  assert.deepEqual(a.atual(M2).obs,'ligar','o servidor gravou; o aparelho não sabe');
  // PEND-12 negado: resultado desconhecido não tem descarte, e "Arquivar com cópia" só depois do prazo.
  let copias=0;const baixarCopia=async()=>{copias++;return true;};
  assert.deepEqual([provaParaDescartar(c,a.relogio.agora),provaParaArquivarComCopia(c,a.relogio.agora)],[null,null]);
  await assert.rejects(a.diario.descartar(C.id),{code:'REVISAO_NECESSARIA'});
  await assert.rejects(a.diario.arquivarComCopia(C.id,{baixarCopia}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual([a.ler(C.id),copias,a.chamadas.consultas],[c,0,[]],'nada mudou, nada foi baixado, nada foi consultado');
  // A raiz é descartada pela saída nova. B deixa de esperar A, mas não grava M2 ao lado do pedido em curso de C.
  await a.diario.descartar(A.id);
  assert.equal(a.ler(A.id).estado,'dispensado');
  let itens=await a.itens();
  assert.equal(motivoEspera(a.ler(B.id),itens,a.relogio.agora)?.itemId,C.id,'B espera o resultado de C');
  await a.diario.executar();
  assert.deepEqual([a.ler(B.id).estado,a.ler(B.id).enviadoEm??null,a.chamadas.envios],['pendente_local',null,[A.id,C.id]]);
  // B, que nunca saiu do aparelho, continua com a saída própria (sem rede); aqui o usuário não a usa.
  assert.equal(provaParaDescartar(a.ler(B.id),a.relogio.agora),'nunca_enviado');
  // Passado o prazo, "Arquivar com cópia" de C baixa a cópia, consulta o pedido e é negado: o servidor tem o recibo.
  a.relogio.agora+=DIAS_ARQUIVAR_COM_COPIA*DIA;
  const antesC=a.ler(C.id);
  assert.equal(provaParaArquivarComCopia(antesC,a.relogio.agora),'consulta_pedido');
  await assert.rejects(a.diario.arquivarComCopia(C.id,{baixarCopia}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual([a.ler(C.id),copias,a.chamadas.consultas],[antesC,1,[A.id,C.id]],'o que o servidor gravou não é arquivado como "nada foi gravado"');
  // A fila resolve sozinha: consulta o recibo de C (sem reenviar) e só então B sai, sobre o que C gravou.
  await a.diario.executar();
  assert.deepEqual([a.ler(C.id).estado,a.ler(B.id).estado],['confirmado','confirmado']);
  assert.deepEqual(a.chamadas.envios,[A.id,C.id,B.id],'C não foi reenviada; B saiu depois dela');
  assert.deepEqual(a.servidor.metas,[{id:M1,status:'ok',nome:'Ana Maria',obs:''},{id:M2,status:'ok',nome:'Bia Souza',obs:'ligar'}]);
 }finally{a.diario.fechar();}
});

test('(e) PEND-10 e 12: raiz com resultado desconhecido — ninguém anda e ela não aceita descarte; descartado o elo do meio, o último segue sem trazer o valor descartado; depois do prazo, só o null da consulta arquiva a raiz',async()=>{
 const a=ambienteMetas();
 try{
  // A sai do aparelho e fica sem resposta (o servidor não gravou); a consulta do pedido também não responde.
  const A=await a.alterar([M1,{status:'novo'}]);
  a.ganchos.semResposta.add(A.id);a.ganchos.semConsulta.add(A.id);
  await a.diario.executar();
  const B=await a.alterarInteira([M1,{nome:'Ana Maria'}],[M2,{nome:'Bia Souza'}]),C=await a.alterar([M2,{obs:'ligar'}]);
  assert.equal(a.ler(A.id).estado,'resultado_desconhecido');
  a.relogio.agora=a.ler(A.id).proximaTentativa+1;
  await a.diario.executar();
  // PEND-10: com a raiz em resultado desconhecido, C não passa à frente de B.
  let itens=await a.itens();
  assert.deepEqual([a.ler(A.id).estado,a.ler(B.id).estado,a.ler(C.id).estado,a.ler(C.id).ultrapassados],['resultado_desconhecido','pendente_local','pendente_local',undefined]);
  assert.deepEqual([motivoEspera(a.ler(B.id),itens,a.relogio.agora)?.itemId,motivoEspera(a.ler(C.id),itens,a.relogio.agora)?.causaRaiz.itemId],[A.id,A.id]);
  assert.deepEqual(a.chamadas.envios,[A.id],'sem a resposta da consulta, o pedido não é reenviado');
  // PEND-12 negado para a raiz: nem descarte, nem arquivamento antes do prazo.
  let copias=0;const baixarCopia=async()=>{copias++;return true;};
  const antesA=a.ler(A.id);
  await assert.rejects(a.diario.descartar(A.id),{code:'REVISAO_NECESSARIA'});
  await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual([a.ler(A.id),copias],[antesA,0]);
  // O usuário descarta B (nunca saiu do aparelho: sem rede). C só estava ligada à raiz por B.
  const consultas=a.chamadas.consultas.length,leituras=a.chamadas.leituras;
  await a.diario.descartar(B.id);
  assert.deepEqual([a.ler(B.id).estado,a.ler(B.id).decisao.prova,a.chamadas.consultas.length,a.chamadas.leituras],['dispensado','nunca_enviado',consultas,leituras]);
  itens=await a.itens();
  assert.equal(motivoEspera(a.ler(C.id),itens,a.relogio.agora),null,'C não divide nada com a raiz');
  await a.diario.executar();
  assert.equal(a.ler(C.id).estado,'confirmado');
  assert.deepEqual(a.atual(M2),{id:M2,status:'ok',nome:'Bia',obs:'ligar'},'a base de C tinha o nome que B escreveu; o pedido não o leva');
  assert.deepEqual(a.atual(M1),{id:M1,status:'ok',nome:'Ana',obs:''});
  // A raiz continua em resultado desconhecido. Passado o prazo, com a consulta ainda sem resposta, nada é arquivado.
  a.relogio.agora+=DIAS_ARQUIVAR_COM_COPIA*DIA;
  const parada=a.ler(A.id);
  assert.equal(parada.estado,'resultado_desconhecido');
  await assert.rejects(a.diario.arquivarComCopia(A.id,{baixarCopia}),{code:'RECIBO_INCONCLUSIVO'});
  assert.deepEqual([a.ler(A.id),copias],[parada,1]);
  // Quando a consulta responde null explícito, a raiz é arquivada com a cópia e nunca mais é enviada.
  a.ganchos.semConsulta.clear();
  await a.diario.arquivarComCopia(A.id,{baixarCopia});
  const arquivada=a.ler(A.id);
  assert.deepEqual([arquivada.estado,arquivada.decisao],['dispensado',{tipo:'manter_remoto',em:a.relogio.agora,saida:'arquivar_com_copia',prova:'consulta_pedido_ausente',estadoAnterior:'resultado_desconhecido',copiaBaixada:true,diasLimite:DIAS_ARQUIVAR_COM_COPIA}]);
  guardado(arquivada,parada);
  a.ganchos.semResposta.clear();
  for(let n=0;n<3;n++){a.relogio.agora+=DIA;await a.diario.executar();}
  assert.deepEqual(a.chamadas.envios,[A.id,C.id]);
  assert.deepEqual(a.atual(M1),{id:M1,status:'ok',nome:'Ana',obs:''});
  assert.equal(atrasoProximaPassagem(await a.itens(),a.relogio.agora),null);
 }finally{a.diario.fechar();}
});

test('(f) PEND-11 e 12: o conflito antigo que veio de um descarte ganha uma única nova preparação ao abrir com o código novo, não uma por regra; se persistir, fica em revisão',async()=>{
 // Como o cliente publicado (f0ef086) deixou: conflito achado na preparação, antes de qualquer envio, com a versão de regras anterior.
 const conflitoDoClienteAnterior=i=>Object.assign(i,{estado:'bloqueado_conflito',fase:'preparacao',falhas:1,falhouEm:i.criadoEm+1,proximaTentativa:MAX,conflitoRegrasVersao:VERSAO_REGRAS_CONFIRMACAO-1,
  erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'preparacao'}});
 for(const persiste of [false,true]){
  const a=ambienteMetas();
  try{
   const A=await a.alterar([M1,{status:'invalido'}]);
   await a.diario.executar();
   // A correção do usuário, feita em cima do valor recusado; depois a recusa foi descartada pela prévia.
   const B=await a.alterar([M1,{status:'bom'}]);
   await a.fila.aceitarRemoto(CONTA,A.id);
   assert.equal(a.ler(A.id).decisao.tipo,'manter_remoto');
   a.editar(B.id,conflitoDoClienteAnterior);
   assert.equal(conflitoPreEnvio(a.ler(B.id)),true);
   if(persiste)a.atual(M1).status='de outra pessoa';
   const original=structuredClone(a.ler(B.id).original),leituras=a.chamadas.leituras;
   // Abertura da fila pelo código novo: as duas regras valem para o mesmo item, e ele é rearmado uma vez só.
   await a.fila.fechar();a.relogio.agora+=5000;
   await a.itens();
   let b=a.ler(B.id);
   assert.deepEqual([b.estado,b.conflitoRegrasVersao,b.baseDescartadaReavaliada,b.proximaTentativa,b.payload??null],['pendente_local',VERSAO_REGRAS_CONFIRMACAO,true,a.relogio.agora,null],
    'a preparação pedida pela versão das regras já lê a edição sobre a base do item descartado: o marcador do PEND-12 é gravado junto');
   await a.diario.executar();
   // Trinta dias de aberturas e passagens.
   for(let dia=0;dia<30;dia++){a.relogio.agora+=DIA;await a.fila.fechar();await a.diario.executar();}
   b=a.ler(B.id);
   // Uma leitura para a única nova preparação; quando o pedido sai, mais a leitura de conferência depois do recibo.
   assert.equal(a.chamadas.leituras,leituras+(persiste?1:2),persiste?'conflito real: preparado uma vez só em trinta dias':'conflito desfeito: preparado uma vez e conferido');
   assert.deepEqual(b.original,original,'o original não é reescrito');
   if(persiste){
    assert.deepEqual([b.estado,b.erro.codigo,b.erro.fase,b.falhas,b.payload??null],['bloqueado_conflito','PT409','preparacao',2,null]);
    assert.deepEqual([a.chamadas.envios,a.atual(M1).status],[[A.id],'de outra pessoa']);
    assert.equal(atrasoProximaPassagem(await a.itens(),a.relogio.agora),null,'parado em revisão: nenhuma passagem agendada por ele');
   }else{
    assert.deepEqual([b.estado,a.chamadas.envios,a.atual(M1).status],['confirmado',[A.id,B.id],'bom']);
    assert.deepEqual([b.payload[0].expected.status,b.payload[0].changes.status],['ok','bom'],'o pedido parte do valor do servidor, não do valor recusado');
   }
  }finally{a.diario.fechar();}
 }
});

// (g) A fila fictícia de referência é a fila no formato que os aparelhos têm hoje
// (commit f0ef086; rótulos e descrições em tests/fixtures/fila-ficticia-fase1.json).
// O que muda nela ao abrir está em tests/fila-ficticia-fase1.test.js; aqui, o que as
// frentes juntas fazem com ela depois de aberta.
test('(g) fila fictícia no código integrado: a saída de cada item (PEND-12) e as pendências que ainda não têm saída pela fila',async()=>{
 const f=await carregarFilaFicticia(),agora=f.relogio.agora;
 const abertos=[];for(const conta of CONTAS)abertos.push(...await f.fila.listar(conta));
 const aberta=f.fotografia(),saidas={},semSaida=[];
 for(const i of abertos){
  const rotulo=f.rotuloDe(i.id,i.conta);
  const prova=async saida=>(await f.fila.provaSemGravacao(i.conta,i.id,{saida})).prova;
  const par=[await prova('descarte'),await prova('arquivar_com_copia')];
  assert.deepEqual(par,[provaParaDescartar(i,agora),provaParaArquivarComCopia(i,agora)],rotulo);
  if(par[0]||par[1])saidas[rotulo]=par;else if(!terminal(i))semSaida.push(rotulo);
  // Nenhuma saída para o que já foi gravado, para o que outra aba está processando e para o que já está encerrado.
  if(i.recibo||i.leaseAte>agora||terminal(i))assert.deepEqual(par,[null,null],rotulo);
 }
 assert.deepEqual(f.fotografia(),aberta,'perguntar pela saída não grava nada');
 const grupo=(par,rotulos)=>Object.fromEntries(rotulos.map(r=>[r,par]));
 const ANTIGAS=['legado-rascunho','conflito-preparacao-meta','recusa-vinculo','corr-crm','dep-b','dep-c','dep-d','dep-evento'];
 const EM_REVISAO=['legado-tentativa-recusada','conflito-envio-ficha','conflito-envio-meta','conflito-envio-nucleo','recusa-evento','recusa-permissao','recusa-indisponivel',
   'recusa-nao-comprovada','recusa-nao-comprovada-consultada','versao-esgotada','repetida-500'];
 // PEND-09: as recusas comprovadas que a abertura rearmou pelo reenvio por versão ficam com resultado
 // desconhecido até a consulta do pedido da primeira passagem com rede, como recusa-crm (PEND-01).
 const REENVIO_VERSAO=['recusa-varios','recusa-notificacao'];
 const SEM_RESULTADO=['recusa-crm','tempo-limite',...REENVIO_VERSAO];
 // Na fotografia nenhum item tem os DIAS_ARQUIVAR_COM_COPIA dias (15, decisão F1-B do dono): só há descarte.
 assert.deepEqual(saidas,{
  // Nunca saíram do aparelho: descarte sem rede.
  // (dep-c é a que passou à frente pelo PEND-10; enquanto não for reservada, continua descartável.)
  ...grupo(['nunca_enviado',null],[...ANTIGAS,'preparacao-sem-rede','pendente-ficha','pendente-meta-nova','pendente-remessa','pendente-config','meta-comentario','legado-rascunho-b']),
  // Em revisão depois de sair do aparelho (recusa comprovada ou não, conflito no envio, tentativa do rascunho antigo): só com o null da consulta do pedido.
  ...grupo(['consulta_pedido',null],EM_REVISAO),
 });
 // Passado o prazo, o arquivamento com cópia aparece: sem rede para quem nunca saiu, e só com o null da consulta para quem saiu.
 // Resultado desconhecido não ganha descarte, só o arquivamento (recusa-crm chega aqui porque a abertura a rearmou: PEND-01).
 const noPrazo=agora+DIAS_ARQUIVAR_COM_COPIA*DIA,arquivar=r=>provaParaArquivarComCopia(abertos.find(i=>f.rotuloDe(i.id,i.conta)===r),noPrazo);
 for(const r of ANTIGAS)assert.equal(arquivar(r),'nunca_enviado',r);
 for(const r of [...EM_REVISAO,...SEM_RESULTADO])assert.equal(arquivar(r),'consulta_pedido',r);
 for(const r of SEM_RESULTADO)assert.equal(provaParaDescartar(abertos.find(i=>f.rotuloDe(i.id,i.conta)===r),noPrazo),null,r);
 // Pendências que a fila ainda não deixa encerrar, por motivo (a tela da frente 9 precisa tratar cada um).
 const motivo=r=>{const i=f.ler(r);return i.recibo?'gravado, aguardando leitura':i.leaseAte>agora?'em reserva':
  levaArquivo(i)?'leva arquivo':'resultado desconhecido recente';};
 const porMotivo={};for(const r of semSaida)(porMotivo[motivo(r)]||=[]).push(r);
 for(const lista of Object.values(porMotivo))lista.sort();
 assert.deepEqual(porMotivo,{
  'gravado, aguardando leitura':['foto-v1','legado-tentativa-com-recibo','leitura-divergente','leitura-divergente-notificacao','recibo-lote-vazio'],
  // PEND-12 (tela): o anexo de meta ainda não preparado guarda os bytes só neste aparelho; encerrado, a cópia
  // de recuperação deixaria de reuni-los. Fica fora das saídas como os outros pedidos com arquivo.
  'leva arquivo':['campo-parado-v7','campo-v3','comercial-v1','corr-anexo','foto-v2','meta-anexo','recusa-anexo'],
  'resultado desconhecido recente':['desconhecido-rede','falha-429','pausa-versao','recusa-crm','recusa-notificacao','recusa-varios','reserva-abandonada','resposta-perdida','sessao-401','tempo-limite'],
  'em reserva':['reserva-ativa'],
 });
 await f.fila.fechar();
});

test('(g) fila fictícia no código integrado: sete dias de passagens sem laço, sem reenvio e sem item sumir; descartada a raiz recusada, a cadeia anda na ordem',async()=>{
 const f=await carregarFilaFicticia(),{fila,relogio}=f;
 const R=item=>f.rotuloDe(item.id,item.conta),arquivo=f.dados.banco.intencoes;
 const aberta=await fila.listar(CONTA),emLeitura=new Set(aberta.filter(i=>i.estado==='confirmado_aguardando_leitura').map(i=>i.id));
 const semResultado=new Set(aberta.filter(i=>i.estado==='resultado_desconhecido'&&Array.isArray(i.payload)).map(R)),bloqueados=aberta.filter(i=>i.estado.startsWith('bloqueado'));
 // Servidor fictício: responde a consulta do pedido como o servidor que gerou a fila, aceita o que chegar e
 // nunca confere a leitura de quem já estava "gravado; conferindo".
 // PEND-09: as recusas comprovadas que a abertura rearmou (reenvio por versão) são recusadas de novo, pela mesma regra.
 const reenvioVersao=new Map(aberta.filter(i=>i.reenvioVersao).map(i=>[R(i),arquivo.find(x=>x.conta===i.conta&&x.id===i.id).erro]));
 assert.deepEqual([...reenvioVersao.keys()].sort(),['recusa-notificacao','recusa-varios']);
 const recibos=new Map(Object.entries(f.dados.recibosNoServidor)),chamadas=[];
 const opcoes={
  preparar:async item=>{chamadas.push(['preparar',R(item)]);return {operacoes:[{table:'t',key:{id:item.id},changes:{v:1}}],antes:{},depois:{}};},
  consultarRecibo:async item=>{chamadas.push(['consultar',R(item)]);return structuredClone(recibos.get(item.pedido)??null);},
  enviar:async item=>{chamadas.push(['enviar',R(item)]);const e=reenvioVersao.get(R(item));if(e)throw erroCom('recusado de novo',{code:e.codigo,status:e.status});
   const recibo={aliases:{}};recibos.set(item.pedido,recibo);return recibo;},
  reler:async item=>{if(emLeitura.has(item.id))throw divergiu();}};
 const de=tipo=>chamadas.filter(c=>c[0]===tipo).map(c=>c[1]);
 const abertaEm=relogio.agora;
 const semana=await simular({fila,relogio,opcoes,duracao:7*DIA});
 // Sem laço: em sete dias a fila passou algumas dezenas de vezes (as conferências de leitura), não a cada 3 s (201.600).
 assert.ok(semana.passagens<150,`${semana.passagens} passagens em sete dias`);
 // Sem reenvio: cada pedido saiu no máximo uma vez, e o que tinha saído sem resultado conhecido foi consultado antes.
 // (falha-429 recebeu resposta do servidor, que não gravou: volta ao envio sem consulta, como antes desta fase.)
 const enviados=de('enviar');
 assert.equal(new Set(enviados).size,enviados.length,'nenhum pedido enviado duas vezes');
 assert.ok(semResultado.size>=6);
 for(const r of enviados.filter(r=>semResultado.has(r))){
  const n=chamadas.findIndex(c=>c[0]==='enviar'&&c[1]===r);
  assert.ok(chamadas.slice(0,n).some(c=>c[0]==='consultar'&&c[1]===r),`${r}: consulta do pedido antes do reenvio`);
 }
 assert.ok(de('consultar').includes('resposta-perdida')&&!enviados.includes('resposta-perdida'),'o que o servidor já tinha gravado não é reenviado');
 assert.deepEqual([...enviados].sort(),['comercial-v1','conflito-preparacao-meta','corr-crm','dep-c','dep-d','desconhecido-rede','falha-429','foto-v2','meta-anexo','meta-comentario','pausa-versao',
  'pendente-config','pendente-ficha','pendente-meta-nova','pendente-remessa','preparacao-sem-rede','recusa-crm','recusa-notificacao','recusa-varios',
  'reserva-abandonada','reserva-ativa','sessao-401','tempo-limite']);
 // PEND-09: cada recusa rearmada saiu uma vez neste build, depois da consulta; recusada de novo, volta à revisão e
 // não sai mais na semana (o mesmo build nunca reenvia). O marcador guarda o build e a contagem.
 for(const r of reenvioVersao.keys())assert.deepEqual([f.ler(r).estado,f.ler(r).proximaTentativa,f.ler(r).reenvioVersao],['bloqueado_validacao',MAX,{versao:VERSAO_CLIENTE,reenvios:1,em:abertaEm}],r);
 // Quem estava em revisão ao abrir continua exatamente como estava: nada preparado, consultado ou enviado por conta própria.
 for(const b of bloqueados){
  assert.deepEqual(f.ler(b.id),b,R(b));
  assert.ok(!chamadas.some(c=>c[1]===R(b)),R(b));
 }
 // PEND-10 na cadeia recusa-varios <- dep-b <- dep-c <- dep-d: dep-c passa à frente de dep-b, dep-d vai atrás de dep-c, dep-b espera a raiz.
 assert.ok(enviados.indexOf('dep-c')<enviados.indexOf('dep-d'));
 assert.deepEqual([f.ler('dep-c').estado,f.ler('dep-c').ultrapassados,f.ler('dep-d').estado,f.ler('dep-d').ultrapassados],['confirmado',[f.id('dep-b')],'confirmado',undefined]);
 let itens=await fila.listar(CONTA);
 assert.deepEqual([f.ler('dep-b').estado,f.ler('dep-b').payload??null,motivoEspera(f.ler('dep-b'),itens,relogio.agora)?.itemId],['pendente_local',null,f.id('recusa-varios')]);
 // Os outros dependentes de recusa (mesmo registro, anexo, identidade que a raiz criaria, rascunho antigo) continuam esperando.
 assert.deepEqual(['corr-anexo','dep-evento','legado-rascunho'].map(r=>[f.ler(r).estado,f.rotuloDe(motivoEspera(f.ler(r),itens,relogio.agora)?.itemId)]),
  [['pendente_local','recusa-anexo'],['pendente_local','recusa-evento'],['pendente_local','legado-tentativa-recusada']]);
 // PEND-12: a raiz recusada é descartada pela saída nova (o servidor fictício responde null: nada foi gravado).
 const raiz=f.ler('recusa-varios'),{prova,visto}=await fila.provaSemGravacao(CONTA,raiz.id,{saida:'descarte'});
 assert.equal(prova,'consulta_pedido');
 const ausencia=await f.consultarRecibo(raiz);
 assert.equal(ausencia,null);
 await fila.encerrarSemGravacao(CONTA,raiz.id,{saida:'descarte',ausencia,visto});
 assert.deepEqual([f.ler('recusa-varios').estado,f.ler('recusa-varios').decisao.prova,f.ler('recusa-varios').original],['dispensado','consulta_pedido_ausente',raiz.original]);
 const antes=chamadas.length;
 await simular({fila,relogio,opcoes,duracao:HORA});
 assert.deepEqual(chamadas.slice(antes).filter(c=>c[0]!=='consultar'),[['preparar','dep-b'],['enviar','dep-b']],'só dep-b anda, uma vez');
 assert.equal(f.ler('dep-b').estado,'confirmado');
 assert.ok(!chamadas.slice(antes).some(c=>c[0]==='enviar'&&c[1]==='recusa-varios'),'o pedido descartado nunca é reenviado');
 assert.equal(de('enviar').filter(r=>r==='recusa-varios').length,1,'só o reenvio por versão, antes do descarte');
 // Nada sumiu: os mesmos itens do arquivo, em todas as contas, e o que já estava encerrado continua igual.
 const fim=f.fotografia().intencoes;
 assert.deepEqual(fim.map(i=>i.conta+'|'+i.id),arquivo.map(i=>i.conta+'|'+i.id));
 for(const [n,i] of fim.entries()){
  assert.deepEqual([i.original,i.checksum,i.pedido,i.ordem],[arquivo[n].original,arquivo[n].checksum,arquivo[n].pedido,arquivo[n].ordem],i.id);
  if(terminal(arquivo[n]))assert.deepEqual(i,arquivo[n],i.id);
 }
 await fila.fechar();
});

// (h) A mesma fila aberta por builds diferentes (VERSAO_CLIENTE). Servidor fictício que recusa sempre.
test('(h) PEND-09 com PEND-01 e PEND-07: cada item sai no máximo uma vez por build, por um caminho só',async()=>{
 const mem=criarIndexedDBMemoria(),relogio={agora:1_000_000},nome='fila-h-'+Math.random().toString(36).slice(2);
 const ler=id=>mem.ler(nome,CONTA,id),editar=(id,fn)=>mem.editar(nome,CONTA,id,fn);
 let fila=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:'B0'});
 const abrir=async build=>{await fila.fechar();fila=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:build});await fila.listar(CONTA);};
 const crm=await enfileirarMeta(fila,{metaId:uuid(81)}),versao=await enfileirarMeta(fila,{metaId:uuid(82)});
 const enviado={estado:'bloqueado_validacao',fase:'envio',preparado:{antes:{},depois:{}},tentativas:1,tentativasTotais:1,falhas:1,enviadoEm:900_000,proximaTentativa:MAX};
 // Ficha recusada pelo espelho do status do CRM (PEND-01) e pedido que esgotou a pausa por versão (PEND-07), ambos gravados pelo código de antes.
 editar(crm.id,i=>Object.assign(i,enviado,{original:{...i.original,modulo:'processos'},payload:[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(81)},
  expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:'Cliente Ativo'}}}}],
  erro:{status:400,codigo:'23514',categoria:'validacao',regra:'integracao_crm_cards_status_check',rejeicaoConfirmada:true,fase:'envio'}}));
 editar(versao.id,i=>Object.assign(i,enviado,{payload:[{table:'integracao_metas',key:{id:uuid(82)},changes:{titulo:'x'}}],
  erro:{status:400,codigo:'42703',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio',versaoCliente:'B0',versaoEsgotada:true}}));
 const envios=[];
 const opcoes={...sessao,preparar:semRede,reler:async()=>{},consultarRecibo:async()=>null,
  enviar:async i=>{envios.push([i.id===crm.id?'crm':'versao',build]);throw i.id===crm.id?erroCom('Registro inválido',{code:'P0001',status:400}):erroCom('column does not exist',{code:'42703',status:400});}};
 let build;
 for(build of ['B1','B1','B2','B2','B3']){
  await abrir(build);
  for(let n=0;n<5;n++){try{if(!await processarIntencao(fila,opcoes))break;}catch{}}
  relogio.agora+=4*DIA;
 }
 const porBuild=envios.reduce((m,[q,b])=>({...m,[q+'@'+b]:(m[q+'@'+b]||0)+1}),{});
 // A ficha sai pelo PEND-01 no B1 (recusada por outra regra, o rearme dele fica gasto) e pelo PEND-09 no B2 e no B3.
 // O pedido de versão só sai pelo PEND-07: no B1 a retomada e uma tentativa da pausa (que esgota os 3 dias e
 // volta à revisão com o build), depois uma retomada por build. Nunca pelo PEND-09.
 assert.deepEqual(porBuild,{'crm@B1':1,'crm@B2':1,'crm@B3':1,'versao@B1':2,'versao@B2':1,'versao@B3':1});
 assert.deepEqual([ler(crm.id).statusCrmRegrasVersao,ler(crm.id).reenvioVersao.reenvios,ler(crm.id).reenvioVersao.versao],[VERSAO_REGRAS_STATUS_CRM,2,'B3']);
 assert.equal(ler(versao.id).reenvioVersao,undefined,'o pedido de versão nunca é rearmado pelo PEND-09');
 await fila.fechar();
});

// Fase 1, onda 2 integrada: itens (i) a (l) do cabeçalho. Passagens até nada mais sair.
const executarAteParar=async(a,max=4)=>{for(let n=0;n<max;n++){const antes=a.chamadas.envios.length;await a.diario.executar();if(a.chamadas.envios.length===antes)break;}};
const compostoDe=async(a,item)=>{const todos=await a.itens();let d=todos.find(i=>i.id===item.id);while(d?.substituidaPor)d=todos.find(i=>i.id===d.substituidaPor);return d;};

test('(i) PEND-09 e 10: quem cita a identidade criada pela recusada continua esperando, passa a esperar o pedido composto e sai depois dele',async()=>{
 const a=ambienteMetas(),M3=uuid(3);
 try{
  const A=await a.criar({id:M3,status:'invalido',nome:'Cris',obs:''});
  await a.diario.executar();
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.rejeicaoConfirmada,!!a.ler(A.id).recibo],['bloqueado_validacao',true,false]);
  // X edita outro registro e cita a meta que A criaria: dependência direta da recusa, nunca liberada pelo PEND-10.
  const X=await a.alterar([M2,{obs:'ver meta',metaId:M3}]);
  assert.deepEqual(a.ler(X.id).dependencias,[A.id]);
  await a.diario.executar();
  assert.deepEqual([a.ler(X.id).estado,a.chamadas.envios],['pendente_local',[A.id]]);
  assert.equal(motivoEspera(a.ler(X.id),await a.itens(),a.relogio.agora)?.itemId,A.id);
  // A correção do registro criado é composta com a recusa (criação seguida de edição) e X passa a esperar o pedido novo.
  const D=await a.alterar([M3,{status:'ok'}]);
  await executarAteParar(a);
  const N=await compostoDe(a,D);
  assert.deepEqual([N.original.compoe,N.original.criadas,a.ler(A.id).substituidaPor,a.ler(D.id).substituidaPor],[[A.id,D.id],[M3],N.id,N.id]);
  assert.ok(N.ordem>a.ler(X.id).ordem,'o pedido novo vai para o fim da fila');
  assert.deepEqual(a.chamadas.consultas,[A.id],'uma consulta, do pedido recusado');
  assert.deepEqual(a.chamadas.envios,[A.id,N.id,X.id],'o pedido novo sai antes de quem cita a identidade, mesmo estando atrás na fila; a recusada não volta');
  assert.deepEqual([a.ler(N.id).estado,a.ler(X.id).estado],['confirmado','confirmado']);
  assert.deepEqual(porId(a.servidor.metas),porId([{id:M1,status:'ok',nome:'Ana',obs:''},{id:M2,status:'ok',nome:'Bia',obs:'ver meta',metaId:M3},{id:M3,status:'ok',nome:'Cris',obs:''}]));
 }finally{a.diario.fechar();}
});

test('(i) PEND-09 e 10: a gravação de vários registros atrás da recusa segura a composição; o liberado continua liberado e, descartada a recusa, tudo sai na ordem com a correção',async()=>{
 const a=ambienteMetas();
 try{
  const {A,B,C}=await cadeiaMetas(a);
  await a.diario.executar();
  assert.deepEqual([a.ler(C.id).estado,a.ler(C.id).ultrapassados,a.ler(B.id).estado],['confirmado',[B.id],'pendente_local']);
  // Correção do status de M1 feita na tela: B (M1 e M2) está entre ela e a recusa e não entra numa composição.
  const D=await a.alterar([M1,{status:'ativo'}]);
  const consultas=a.chamadas.consultas.length;
  await a.diario.executar();
  assert.deepEqual([a.ler(A.id).estado,a.ler(D.id).estado,a.ler(D.id).substituidaPor,a.chamadas.consultas.length],['bloqueado_validacao','pendente_local',undefined,consultas],'nem composição nem consulta');
  assert.deepEqual(a.chamadas.envios,[A.id,C.id]);
  const itens=await a.itens();
  assert.deepEqual([motivoEspera(a.ler(B.id),itens,a.relogio.agora)?.itemId,motivoEspera(a.ler(D.id),itens,a.relogio.agora)?.itemId],[A.id,A.id],'quem divide registro com a recusa espera por ela');
  // Descartada a recusa (null da consulta), B e D saem na ordem, cada um uma vez, sobre a base do pedido descartado.
  await a.diario.descartar(A.id);
  await executarAteParar(a);
  assert.deepEqual(a.chamadas.envios,[A.id,C.id,B.id,D.id]);
  assert.deepEqual([B,C,D].map(i=>a.ler(i.id).estado),['confirmado','confirmado','confirmado']);
  assert.deepEqual(a.servidor.metas,[{id:M1,status:'ativo',nome:'Ana Maria',obs:''},{id:M2,status:'ok',nome:'Bia Souza',obs:'ligar'}]);
 }finally{a.diario.fechar();}
});

// Decisão da integração: o pedido composto (PEND-09) não leva `original.substitui`
// (leva `compoe`) e nasce sem o marcador `conciliacaoAutomatica`. Não herda as
// tentativas de junção da recusada: ele traz uma edição nova do usuário e só outra
// edição do usuário produz outra composição, então não há laço. Com isso, o PT409
// que ele receber no envio é juntado sozinho pelo PEND-11, como qualquer pedido.
test('(j) PEND-09 e 11: o pedido composto que recebe PT409 no envio é juntado sozinho, sem perder a correção do usuário nem a mudança da outra pessoa',async()=>{
 const a=ambienteMetas();
 try{
  const A=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');
  const D=await a.alterar([M1,{status:'ativo',obs:'corrigido'}]);
  // Outra pessoa muda o nome de M1 no instante em que o pedido composto chega ao servidor.
  let outra=0;
  a.ganchos.aoEnviar=pedido=>{if(pedido!==A.id&&!outra++)a.atual(M1).nome='Ana Paula';};
  await a.diario.executar();
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.original.substitui,N.erro.codigo],[[A.id,D.id],undefined,'PT409']);
  assert.equal(N.estado,'substituido','a junção, no fim da mesma passagem, substituiu o pedido composto');
  const N2=a.ler(N.substituidaPor);
  assert.deepEqual([N2.original.substitui,N2.conciliacaoAutomatica.tentativas,N2.conciliacaoAutomatica.de],[N.id,1,N.id]);
  await executarAteParar(a);
  assert.deepEqual(a.atual(M1),{id:M1,status:'ativo',nome:'Ana Paula',obs:'corrigido'},'a correção do usuário e a mudança da outra pessoa ficam as duas');
  assert.deepEqual([a.ler(N2.id).estado,a.chamadas.envios,a.chamadas.consultas],['confirmado',[A.id,N.id,N2.id],[A.id,N.id]]);
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();}
});

test('(j) PEND-09 e 11: a recusa PT409 que gastou as três junções, corrigida pela tela, vira pedido composto com contagem nova; mesmo campo nos dois lados continua em revisão',async()=>{
 const a=ambienteMetas();
 try{
  // A recebe PT409 (outra pessoa mudou o nome) e a consulta do pedido fica sem resposta nas três tentativas de junção.
  const A=await a.alterar([M1,{status:'pausada'}]);
  a.ganchos.aoEnviar=pedido=>{if(pedido===A.id)a.atual(M1).nome='Ana Paula';};
  a.ganchos.semConsulta.add(A.id);
  await a.diario.executar();
  for(const espera of [MIN,5*MIN]){a.relogio.agora+=espera;await a.diario.executar();}
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.codigo,a.ler(A.id).conciliacaoAutomatica.tentativas],['bloqueado_conflito','PT409',3]);
  a.ganchos.semConsulta.delete(A.id);a.ganchos.aoEnviar=null;
  // O usuário corrige pela tela outro campo; a composição consulta A (null) e compõe.
  const D=await a.alterar([M1,{obs:'revisado'}]);
  let outra=0;
  a.ganchos.aoEnviar=pedido=>{if(pedido!==A.id&&!outra++)a.atual(M1).nome='Ana Clara';};
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.original.substitui],[[A.id,D.id],undefined]);
  assert.deepEqual([N.estado,a.ler(N.substituidaPor).estado,a.ler(N.substituidaPor).conciliacaoAutomatica.de],['substituido','confirmado',N.id]);
  assert.deepEqual(a.atual(M1),{id:M1,status:'pausada',nome:'Ana Clara',obs:'revisado'});
  // Mesmo campo mudado pelos dois lados: a junção não escolhe, o pedido composto fica em revisão.
  const E=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  const F=await a.alterar([M1,{status:'encerrada'}]);
  let terceira=0;
  a.ganchos.aoEnviar=pedido=>{if(pedido!==E.id&&!terceira++)a.atual(M1).status='suspensa';};
  await executarAteParar(a);
  const P=a.ler(a.ler(F.id).substituidaPor);
  assert.deepEqual([P.original.compoe,P.estado,P.erro.codigo,P.substituidaPor],[[E.id,F.id],'bloqueado_conflito','PT409',undefined]);
  assert.equal(a.atual(M1).status,'suspensa','nada foi gravado por cima');
  for(const espera of [MIN,5*MIN,HORA]){a.relogio.agora+=espera;await a.diario.executar();}
  assert.deepEqual([a.ler(P.id).estado,a.ler(P.id).conciliacaoAutomatica.tentativas,a.chamadas.envios.filter(p=>p===P.id).length],['bloqueado_conflito',3,1],'três tentativas, nenhum reenvio, e para');
 }finally{a.diario.fechar();}
});

// Abre a mesma fila guardada por outro build (VERSAO_CLIENTE do aparelho), como a
// primeira abertura do aplicativo depois de uma publicação.
async function trocarBuild(a,build){
 a.diario.fechar();await new Promise(r=>setTimeout(r,0));
 const fila=abrirFilaIntencoes({indexedDB:a.mem.indexedDB,nome:a.nome,agora:()=>a.relogio.agora,aleatorio:()=>1,versaoCliente:build});
 a.fila=fila;a.itens=()=>fila.listar(CONTA);a.diario=a.abrirDiario(fila);await a.diario.atualizar();
}

test('(k) PEND-09, reenvio por build e composição: com a correção guardada atrás da recusa, o build novo compõe e não reenvia o valor recusado',async()=>{
 const a=ambienteMetas();
 try{
  const A=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).reenvioVersao],['bloqueado_validacao',{versao:VERSAO_CLIENTE}]);
  // A correção foi salva, mas nenhuma passagem com internet rodou antes da publicação seguinte.
  const D=await a.alterar([M1,{status:'ativo'}]);
  await trocarBuild(a,'build-novo-1');
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).reenvioVersao],['bloqueado_validacao',{versao:VERSAO_CLIENTE}],'a composição tem preferência: a abertura não rearma A');
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.estado,a.ler(A.id).estado],[[A.id,D.id],'confirmado','substituido']);
  for(const build of ['build-novo-1','build-novo-2']){await trocarBuild(a,build);await executarAteParar(a);}
  assert.deepEqual([a.chamadas.envios,a.chamadas.consultas],[[A.id,N.id],[A.id]],'o valor recusado saiu uma vez só; nenhum build o reenvia');
  assert.equal(a.atual(M1).status,'ativo');
 }finally{a.diario.fechar();}
});

test('(k) PEND-09, reenvio por build e composição: sem composição possível, um reenvio por build, com a consulta antes; reabrir no mesmo build não reenvia',async()=>{
 const a=ambienteMetas();
 try{
  const A=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  // A correção é um item de vários registros já guardado no aparelho (não se divide): não compõe e espera a recusa.
  const D=await a.alterarInteira([M1,{status:'ativo'}],[M2,{obs:'x'}]);
  const envios=()=>a.chamadas.envios.filter(p=>p===A.id).length;
  const porBuild=[];
  for(const build of ['B1','B1','B2','B2','B3']){
   await trocarBuild(a,build);
   if(build==='B1'&&porBuild.length===0)assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).reenvioVersao.reenvios,a.ler(A.id).reenvioVersao.versao],['resultado_desconhecido',1,'B1']);
   const antes=envios();
   await executarAteParar(a);
   porBuild.push([build,envios()-antes]);
   assert.deepEqual([a.ler(A.id).estado,a.ler(D.id).estado],['bloqueado_validacao','pendente_local']);
  }
  assert.deepEqual(porBuild,[['B1',1],['B1',0],['B2',1],['B2',0],['B3',1]]);
  assert.deepEqual([a.ler(A.id).reenvioVersao.reenvios,a.ler(A.id).reenvioVersao.versao,a.ler(A.id).pedido],[3,'B3',A.id],'mesmo pedido, contado no item');
  // Antes de cada reenvio, uma consulta do pedido; a junção (PEND-11) e a composição nunca o tocam.
  assert.deepEqual(a.chamadas.consultas,[A.id,A.id,A.id]);
  assert.equal(a.ler(A.id).conciliacaoAutomatica,undefined);
  assert.equal(a.chamadas.envios.filter(p=>p!==A.id).length,0,'D nunca sai enquanto A não for resolvida');
 }finally{a.diario.fechar();}
});

test('(k) PEND-09, reenvio por build e versões de arquivo: a versão recusada que outra mais nova já substituiu não é rearmada no build novo; só a nova sai',async()=>{
 const {createHash}=await import('node:crypto'),{arquivosDaIntencao,chaveCopiaCampo}=await import('../src/arquivos-intencoes.js');
 const fid=CONTA+'|'+chaveCopiaCampo;
 const meta=valor=>{const bytes=new TextEncoder().encode(valor);return {chave:chaveCopiaCampo,path:CONTA+'/'+createHash('sha256').update(bytes).digest('hex'),hash:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};};
 const E0=meta('base'),mem=criarIndexedDBMemoria(),relogio={agora:1_000_000},nome='fila-k-arquivo-'+Math.random().toString(36).slice(2);
 const abrir=build=>abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio:()=>1,versaoCliente:build});
 const versao=(fila,n)=>fila.enfileirar({conta:CONTA,id:'versao-'+n,unidade:'arquivo:'+fid,recursos:['arquivo:'+fid],modulo:'arquivos',operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[],arquivos:{[fid]:{key:chaveCopiaCampo,value:'v'+n,version:'ver'+n,expected:E0}}}});
 // Servidor com compare-and-set do ponteiro; recusa (400 P0001) a versão 1 enquanto `recusaV1`.
 const s={dados:E0,envios:[],recusaV1:true,durante:null};
 const opcoes=fila=>({conta:CONTA,dono:'worker',sessaoAtual:()=>true,travas:null,consultarRecibo:async()=>null,reler:async()=>{},
  preparar:async item=>{const [id,a]=Object.entries(arquivosDaIntencao(item,await fila.listar(CONTA)))[0];
   return {operacoes:[{table:'integracao_arquivos',key:{colecao:'arquivos',registro_id:id},expected:{dados:a.expected},changes:{dados:meta(a.value)}}],sent:{[id]:a}};},
  enviar:async item=>{
   s.envios.push(item.id);
   if(s.durante){const d=s.durante;s.durante=null;await d();}
   if(item.id==='versao-1'&&s.recusaV1)throw erroCom('Arquivo recusado pela regra do banco',{code:'P0001',status:400});
   const op=item.payload[0];if(JSON.stringify(op.expected?.dados??null)!==JSON.stringify(s.dados))throw erroCom('conflito',{code:'PT409',status:409});
   s.dados=op.changes.dados;return {aliases:{}};
  }});
 // Build B0: v1 sai; durante o envio o usuário salva v2; v1 é recusada e o aplicativo fecha antes da reserva seguinte.
 const f0=abrir('B0');
 await versao(f0,1);s.durante=()=>versao(f0,2);
 await processarIntencao(f0,opcoes(f0)).catch(()=>{});
 assert.deepEqual([mem.ler(nome,CONTA,'versao-1').estado,mem.ler(nome,CONTA,'versao-2').estado],['bloqueado_validacao','pendente_local']);
 await f0.fechar();s.envios.length=0;s.recusaV1=false;
 // Build B1 (com o servidor corrigido): a abertura supera v1 antes de qualquer rearme.
 const f1=abrir('B1');await f1.listar(CONTA);
 assert.deepEqual([mem.ler(nome,CONTA,'versao-1').estado,mem.ler(nome,CONTA,'versao-1').decisao?.tipo,mem.ler(nome,CONTA,'versao-1').reenvioVersao?.reenvios??0],['substituido','versao_de_arquivo_superada',0]);
 for(let n=0;n<6;n++){let r;try{r=await processarIntencao(f1,opcoes(f1));}catch{r=true;}if(!r)break;}
 assert.deepEqual([s.envios,s.dados,mem.ler(nome,CONTA,'versao-2').estado],[['versao-2'],meta('v2'),'confirmado'],'os bytes substituídos (v1) nunca voltam ao servidor');
 await f1.fechar();
});

test('(l) PEND-12 e 09: descartado o pedido composto que o servidor recusou de novo, a edição seguinte parte do servidor e sai sozinha; os originais continuam exportáveis',async()=>{
 const a=ambienteMetas();
 try{
  const A=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  // A correção também é recusada: o pedido composto volta à revisão, uma pendência só.
  const D=await a.alterar([M1,{status:'invalido-2',obs:'tentei'}]);
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.estado,N.original.compoe,ativos(await a.itens()).map(i=>i.id)],['bloqueado_validacao',[A.id,D.id],[N.id]]);
  assert.match(textoDescartarRecusa(N),/junta 2 gravações deste registro.*todas serão descartadas/,'a confirmação diz que descarta as duas');
  await a.diario.descartar(N.id);
  assert.deepEqual([a.ler(N.id).estado,a.ler(N.id).decisao.prova,a.ler(A.id).estado,a.ler(D.id).estado],['dispensado','consulta_pedido_ausente','substituido','substituido']);
  assert.deepEqual((await a.tela()).find(m=>m.id===M1),{id:M1,status:'ok',nome:'Ana',obs:''},'nenhum dos valores descartados volta à tela');
  const E=await a.alterar([M1,{status:'ativo'}]);
  await executarAteParar(a);
  assert.deepEqual([a.ler(E.id).estado,a.ler(E.id).substituidaPor,a.atual(M1)],['confirmado',undefined,{id:M1,status:'ativo',nome:'Ana',obs:''}]);
  assert.deepEqual([a.chamadas.envios,a.chamadas.consultas],[[A.id,N.id,E.id],[A.id,N.id]],'nada recusado foi reenviado');
  const exportados=(await a.diario.exportar()).intencoes;
  for(const item of [A,D,N])assert.deepEqual(exportados.find(i=>i.id===item.id).original,a.ler(item.id).original);
 }finally{a.diario.fechar();}
});

test('(l) PEND-12 e 09: descartada a recusa com uma edição guardada atrás, a nova edição não compõe (não há recusa no caminho) e as duas saem na ordem, sem conflito',async()=>{
 const a=ambienteMetas();
 try{
  const A=await a.alterar([M1,{status:'invalido'}]);
  await a.diario.executar();
  const B=await a.alterar([M1,{nome:'Ana B'}]);
  await a.diario.descartar(A.id);
  const C=await a.alterar([M1,{status:'ativo'}]);
  await executarAteParar(a);
  assert.deepEqual([B,C].map(i=>[a.ler(i.id).estado,a.ler(i.id).substituidaPor]),[['confirmado',undefined],['confirmado',undefined]]);
  assert.deepEqual([a.chamadas.envios,a.atual(M1)],[[A.id,B.id,C.id],{id:M1,status:'ativo',nome:'Ana B',obs:''}],'a base de B tinha o valor descartado; nenhum conflito');
 }finally{a.diario.fechar();}
});

// ───────────────────────── Fase 1, onda 3 ─────────────────────────
test('(m) PEND-10 completo e PEND-09: a gravação de vários registros feita agora vira um pedido por registro; a recusa de M1 não segura M2 e a correção pela tela compõe com a parte recusada',async()=>{
 const a=ambienteMetas();
 try{
  const B=await a.alterar([M1,{status:'invalido',nome:'Ana Maria'}],[M2,{nome:'Bia Souza'}]);
  const itens=await a.itens(),parte=id=>itens.find(i=>i.original.unidade===JSON.stringify(['metas',id]));
  const [p1,p2]=[parte(M1),parte(M2)];
  assert.equal(itens.length,2,'um pedido por registro');
  assert.equal(B.id,p1.id,'a gravação responde pelo pedido do primeiro registro');
  assert.deepEqual([p1.original.divisao,p2.original.divisao],[{gravacao:p1.id,parte:1,partes:2},{gravacao:p1.id,parte:2,partes:2}]);
  assert.deepEqual([p1.dependencias,p2.dependencias],[[],[]],'registros diferentes não esperam um pelo outro');
  await a.diario.executar();
  assert.deepEqual([a.ler(p1.id).estado,a.ler(p1.id).erro.rejeicaoConfirmada,a.ler(p2.id).estado],['bloqueado_validacao',true,'confirmado']);
  assert.deepEqual(a.atual(M2),{id:M2,status:'ok',nome:'Bia Souza',obs:''},'M2 gravou mesmo com M1 recusada');
  assert.deepEqual(a.atual(M1),{id:M1,status:'ok',nome:'Ana',obs:''},'nada de M1 gravou');
  // "Corrigir e reenviar": a correção de M1 compõe com a parte recusada, que é de um registro só.
  const D=await a.alterar([M1,{status:'ativo'}]);
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.estado,a.ler(p1.id).estado],[[p1.id,D.id],'confirmado','substituido']);
  assert.deepEqual(a.atual(M1),{id:M1,status:'ativo',nome:'Ana Maria',obs:''},'o nome da gravação original vai junto com a correção');
  assert.deepEqual([a.chamadas.envios,a.chamadas.consultas],[[p1.id,p2.id,N.id],[p1.id]],'cada pedido sai uma vez; a parte recusada só é arquivada depois do null da consulta');
 }finally{a.diario.fechar();}
});

// ───────────────────── Fase 1, onda 3 integrada (frentes 8 e 9) ─────────────────────
// Itens (n) a (p) do cabeçalho. Servidor fictício com várias tabelas (como em
// pend10-um-pedido-por-registro.test.js): recusa o status "invalido" com a regra do
// banco (23514), responde "coluna ausente" (42703, pausa por versão) para os registros
// em `ganchos.versaoAntiga` e guarda o recibo por pedido. Fase 2, onda 2: `ganchos.preparar(depois)`
// pode recusar na preparação (SVINC) e `ganchos.recusar(payload)` devolve a recusa do envio. `salvar` é a tela (mutate):
// base materializada, linha de auditoria nova, devolve a linha e o item da gravação.
const AV=uuid(6),AV2=uuid(9),P1=uuid(11),NUC=uuid(12),REM=uuid(13);
function ambienteGeral(inicial={}){
 const f=novaFila(),servidor={metas:[],notificacoes:[],processos:[],nucleos:[],auditoria:[],...structuredClone(inicial)};
 const chamadas={envios:[],consultas:[],leituras:0},recibos=new Map(),ganchos={versaoAntiga:new Set()};
 const linhas=(db,c)=>Array.isArray(db?.[c])?db[c]:[];
 const abrirDiario=fila=>criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>{chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>{ganchos.preparar?.(depois);return {sent:{},identicos:{},operacoes:Object.keys(servidor).flatMap(c=>[
   ...linhas(depois,c).filter(r=>JSON.stringify(linhas(state.db,c).find(x=>x.id===r.id))!==JSON.stringify(r)).map(r=>({table:c,key:{id:r.id},changes:r})),
   ...linhas(state.db,c).filter(x=>!linhas(depois,c).some(r=>r.id===x.id)).map(x=>({table:c,key:{id:x.id},remove:true}))])};},
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);
   {const recusa=ganchos.recusar?.(payload);if(recusa)throw recusa;}
   if(payload.some(op=>ganchos.versaoAntiga.has(op.key.id)))throw erroCom('column "prioridade" does not exist',{status:400,code:'42703'});
   if(payload.some(op=>String(op.changes?.status).startsWith('invalido')))throw erroCom(`new row violates check constraint "${ganchos.restricao||'status_check'}"`,{status:400,code:'23514'});
   for(const op of payload){servidor[op.table]=linhas(servidor,op.table).filter(r=>r.id!==op.key.id);if(!op.remove)servidor[op.table].push(structuredClone(op.changes));}
   const recibo={aliases:{}};recibos.set(pedido,recibo);return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);return recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});
 const a={...f,servidor,chamadas,ganchos,abrirDiario,itens:()=>f.fila.listar(CONTA)};
 a.diario=abrirDiario(f.fila);
 let n=0;
 a.salvar=async mudar=>{
  await a.diario.atualizar();
  const antes=a.diario.materializar(servidor),depois=structuredClone(antes),auditoria='aud-'+(++n);
  mudar(depois);depois.auditoria=[{id:auditoria,acao:'Ação'},...linhas(depois,'auditoria')];
  return {auditoria,item:await a.diario.adicionar(antes,depois)};
 };
 a.atual=(c,id)=>linhas(servidor,c).find(r=>r.id===id);
 return a;
}
const registroDe=(db,c,id)=>db[c].find(r=>r.id===id);
const parteDe=(itens,c,id)=>itens.find(i=>i.original.intencao.edicoes.some(x=>x.colecao===c&&x.id===id));
const metasIniciais=()=>[{id:M1,status:'ok',nome:'Ana'},{id:M2,status:'ok',nome:'Bia'}];
// A tela real (PendenciasSincronizacao.jsx), renderizada no servidor como em pend12-tela.test.js.
async function renderizadorTela(){
 const {build}=await import('esbuild'),{mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {createRequire}=await import('node:module'),{fileURLToPath}=await import('node:url');
 const dir=await mkdtemp(join(tmpdir(),'integracao-onda3-tela-')),arquivo=join(dir,'ui.cjs');
 await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
   import Pendencias from './src/PendenciasSincronizacao.jsx';
   export const render=(sync,agora,abrirRegistro)=>renderToStaticMarkup(<Pendencias sync={sync} agora={agora} abrirRegistro={abrirRegistro}/>);`,
   resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
 return {render:createRequire(import.meta.url)(arquivo).render,limpar:()=>rm(dir,{recursive:true,force:true})};
}
const nadaFaz=async()=>true;
const syncTela=(pendencias,todas)=>({pendencias,todasIntencoes:()=>todas,abrirPendencia:nadaFaz,flush:nadaFaz,descartarPendencia:nadaFaz,arquivarPendencia:nadaFaz,dispensarAvisoLegado:nadaFaz,descartarEmLote:async()=>({descartadas:[],mantidas:[]}),reopen:nadaFaz,fecharPrevia:()=>{}});
const grupoDeAcoes=(html,titulo)=>html.match(new RegExp(`role="group" aria-label="Ações: ${titulo}[^"]*">(.*?)</div>`))?.[1]||'';
// (o) Recarga automática com edição aberta: o verificador real de versão, com uma
// versão publicada nova, nunca recarrega; a fila só libera o ponto seguro quando
// tudo está encerrado. Chamado em cada passo dos itens (n) e (p) e no item (o).
const PUBLICADA=identificadorBuild({VERCEL_GIT_COMMIT_SHA:'0123456789abcdef'},new Date('2026-12-01T10:00:00Z'));
async function semRecargaComEdicao(itens,rotulo=''){
 const memoria=new Map();let recargas=0;
 const verificador=criarVerificadorAtualizacao({versaoLocal:VERSAO_CLIENTE,lerVersao:async()=>PUBLICADA,pendencias:()=>ativos(itens).length,editando:()=>true,
  recarregar:async()=>{recargas++;return true;},memoria:{getItem:k=>memoria.get(k)??null,setItem:(k,v)=>memoria.set(k,v),removeItem:k=>memoria.delete(k)},
  online:()=>true,visivel:()=>true,onAviso:()=>{}});
 const passos=[await verificador.passo(),await verificador.passo()];
 assert.deepEqual([passos,recargas],[['nada','avisar'],0],rotulo+': com edição aberta só avisa');
 assert.equal(decidirAtualizacao({versaoLocal:VERSAO_CLIENTE,versaoPublicada:PUBLICADA,pendencias:ativos(itens).length,editando:true}),'avisar',rotulo);
 assert.equal(filaPermiteAtualizar(itens,false),ativos(itens).length===0,rotulo+': ponto seguro só com a fila encerrada');
}

test('(n) PEND-10 completo, 12 e 09: o aviso separado espera o cadastro recusado, aparece na tela sob ele sem "Enviar agora" e sai uma vez, depois do pedido composto da correção',async()=>{
 const a=ambienteGeral({metas:metasIniciais()}),{render,limpar}=await renderizadorTela();
 try{
  await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';registroDe(db,'metas',M2).nome='Bia 2';db.notificacoes.push({id:AV,texto:'Metas alteradas'});});
  const iniciais=await a.itens(),[pM,pN,pAv]=[parteDe(iniciais,'metas',M1),parteDe(iniciais,'metas',M2),parteDe(iniciais,'notificacoes',AV)];
  assert.equal(iniciais.length,3,'um pedido por cadastro e o aviso à parte');
  await semRecargaComEdicao(iniciais,'gravação dividida');
  await a.diario.executar();
  assert.deepEqual([pM,pN,pAv].map(i=>a.ler(i.id).estado),['bloqueado_validacao','confirmado','pendente_local']);
  assert.equal(a.atual('metas',M2).nome,'Bia 2','a recusa de M1 não segurou M2');
  let itens=await a.itens();
  await semRecargaComEdicao(itens,'recusa com aviso esperando');
  // Tela (frente 9) sobre a fila dividida (frente 8): o aviso é listado como dependente
  // do cadastro recusado; pode ser descartado, mas não "enviado agora".
  const pendentes=ativos(itens),aviso=a.ler(pAv.id);
  assert.equal(motivoEspera(aviso,itens,a.relogio.agora)?.itemId,pM.id);
  assert.deepEqual(acoesPendencia(aviso,{itens,agora:a.relogio.agora,raiz:a.ler(pM.id)}).map(x=>x.tipo),['descartar','baixar']);
  const html=render(syncTela(pendentes,itens),a.relogio.agora,()=>{});
  const doAviso=grupoDeAcoes(html,'notificacoes'),daRecusa=grupoDeAcoes(html,'metas “Ana”');
  assert.match(doAviso,/>Descartar esta alteração</);assert.match(doAviso,/>Baixar cópia</);
  assert.doesNotMatch(doAviso,/Enviar agora|Revisar/,'o aviso depende de fato do cadastro');
  assert.match(daRecusa,/>Corrigir e reenviar</,'a parte recusada é de um registro só: corrige pela tela');
  assert.match(html,/aguardando metas “Ana”/);
  // "Corrigir e reenviar": a correção compõe com a parte recusada; o aviso passa a esperar o pedido novo e sai depois dele.
  const {item:D}=await a.salvar(db=>{registroDe(db,'metas',M1).status='ativo';});
  await semRecargaComEdicao(await a.itens(),'correção guardada');
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.estado,a.ler(pM.id).estado,a.ler(pAv.id).estado],[[pM.id,D.id],'confirmado','substituido','confirmado']);
  assert.deepEqual(a.chamadas.envios,[pM.id,pN.id,N.id,pAv.id],'cada pedido uma vez; o aviso depois do cadastro gravado');
  assert.deepEqual(a.chamadas.consultas,[pM.id],'a parte recusada só é arquivada depois do null da consulta');
  assert.deepEqual([a.atual('metas',M1).status,a.servidor.notificacoes.map(x=>x.id)],['ativo',[AV]]);
  itens=await a.itens();
  assert.deepEqual(ativos(itens),[]);
  await semRecargaComEdicao(itens,'fila encerrada');
 }finally{a.diario.fechar();await limpar();}
});

test('(n) PEND-10 completo, 12 e 09: a correção que desfaz a parte recusada encerra a composição sem envio, o aviso dela junto, e o formulário ouve "nada a enviar"',async()=>{
 const a=ambienteGeral({metas:metasIniciais()});
 try{
  const g1=await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';db.notificacoes.push({id:AV,texto:'Meta alterada'});});
  const iniciais=await a.itens(),[pM,pAv]=[parteDe(iniciais,'metas',M1),parteDe(iniciais,'notificacoes',AV)];
  assert.deepEqual([pAv.original.divisao.origens,pAv.dependencias],[[pM.id],[pM.id]]);
  await a.diario.executar();
  assert.deepEqual([a.ler(pM.id).estado,a.ler(pAv.id).estado],['bloqueado_validacao','pendente_local']);
  // O formulário volta o status ao que o servidor tem: nada muda contra a base da recusa.
  const confirmacoes=criarConfirmacoesMutacoes({timeout:45000,setTimer:()=>1,clearTimer:()=>{}});
  const antes=a.diario.materializar(a.servidor);
  const g2=await a.salvar(db=>{registroDe(db,'metas',M1).status='ok';});
  const espera=confirmacoes.aguardar(g2.auditoria,antes,a.diario.materializar(a.servidor));
  await executarAteParar(a);
  const itens=await a.itens(),D=a.ler(g2.item.id);
  assert.deepEqual([D.estado,D.decisao.tipo,a.ler(pM.id).estado,a.ler(pM.id).substituidaPor],['dispensado','composicao_sem_mudanca','substituido',D.id]);
  // Frente 8: o aviso cuja origem foi encerrada sem gravar é encerrado sem envio, com o original guardado.
  const fechado=a.ler(pAv.id);
  assert.deepEqual([fechado.estado,fechado.decisao.tipo,fechado.decisao.origem,fechado.decisao.estadoAnterior],['dispensado','aviso_sem_cadastro_gravado',D.id,'pendente_local']);
  assert.deepEqual(fechado.original,pAv.original);
  // Frente 9: as duas gravações do formulário (a recusada e a que a desfez) terminam sem envio.
  assert.deepEqual(auditoriasSemEnvio(itens).sort(),[g1.auditoria,g2.auditoria].sort());
  assert.deepEqual(auditoriasSemEnvio(itens).filter(id=>confirmacoes.concluirSemEnvio(id)),[g2.auditoria]);
  assert.deepEqual(await espera,{confirmado:true,semAlteracoes:true,semEnvio:true,id:g2.auditoria});
  assert.deepEqual([a.chamadas.envios,a.servidor.notificacoes],[[pM.id],[]],'só a primeira tentativa saiu; o aviso nunca');
  assert.deepEqual(ativos(itens),[]);
  await semRecargaComEdicao(itens,'composição sem mudança');
  const exportados=(await a.diario.exportar()).intencoes;
  for(const i of [pM,pAv])assert.deepEqual(exportados.find(x=>x.id===i.id).original,a.ler(i.id).original,'o original continua exportável');
 }finally{a.diario.fechar();}
});

test('(n) PEND-10 completo, 12 e 09: a correção que desfaz só uma parte da gravação dividida não diz "nada a enviar" enquanto a outra parte grava',async()=>{
 const a=ambienteGeral({metas:metasIniciais()});
 try{
  await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';});
  await a.diario.executar();
  // O formulário volta M1 ao valor do servidor e, na mesma gravação, muda o nome de M2.
  const confirmacoes=criarConfirmacoesMutacoes({timeout:45000,setTimer:()=>1,clearTimer:()=>{}});
  await a.diario.atualizar();
  const antes=a.diario.materializar(a.servidor);
  const g=await a.salvar(db=>{registroDe(db,'metas',M1).status='ok';registroDe(db,'metas',M2).nome='Bia Souza';});
  confirmacoes.aguardar(g.auditoria,antes,a.diario.materializar(a.servidor));
  await executarAteParar(a);
  const itens=await a.itens(),[pM1,pM2]=[g.item,parteDe(itens.filter(i=>i.original.divisao?.gravacao===g.item.original.divisao.gravacao),'metas',M2)];
  assert.deepEqual([a.ler(pM1.id).decisao.tipo,a.ler(pM2.id).estado,a.atual('metas',M2).nome],['composicao_sem_mudanca','confirmado','Bia Souza']);
  // A outra parte da mesma gravação foi gravada: o formulário não ouve que nada foi enviado.
  assert.ok(!auditoriasSemEnvio(itens).includes(g.auditoria));
  // Com a outra parte encerrada sem gravar (descartada), aí sim a gravação inteira não enviou nada.
  const semGravar=itens.map(i=>i.id===pM2.id?{...i,estado:'dispensado',recibo:undefined,decisao:{tipo:'manter_remoto'}}:i);
  assert.ok(auditoriasSemEnvio(semGravar).includes(g.auditoria));
 }finally{a.diario.fechar();}
});

test('(n) PEND-10 completo e 12: grupo atômico (ficha e núcleo) recusado não grava nada; recusas iguais das partes descartadas em lote encerram o aviso, e a edição seguinte sai sobre o servidor',async()=>{
 const a=ambienteGeral({metas:metasIniciais(),processos:[{id:P1,nucleoId:'',status:'ok'}],nucleos:[{id:NUC,remessaId:null}]});
 try{
  // G4: a ficha que põe o núcleo na remessa do cliente vai num pedido só; o aviso, à parte.
  await a.salvar(db=>{const p=registroDe(db,'processos',P1);p.nucleoId=NUC;p.status='invalido';registroDe(db,'nucleos',NUC).remessaId=REM;db.notificacoes.push({id:AV2,texto:'Ficha na remessa'});});
  let itens=await a.itens();
  const grupo=parteDe(itens,'processos',P1),avisoGrupo=parteDe(itens,'notificacoes',AV2);
  assert.equal(grupo.id,parteDe(itens,'nucleos',NUC).id,'ficha e núcleo no mesmo pedido');
  assert.deepEqual([itens.length,avisoGrupo.original.divisao.origens],[2,[grupo.id]]);
  // Lista com duas metas recusadas pela mesma regra (restrição conhecida) e um aviso.
  a.ganchos.restricao='processos_kanban_prioridade_check';
  await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';registroDe(db,'metas',M2).status='invalido-2';db.notificacoes.push({id:AV,texto:'Metas'});});
  itens=await a.itens();
  const [pM1,pM2,pAv]=[parteDe(itens,'metas',M1),parteDe(itens,'metas',M2),parteDe(itens,'notificacoes',AV)];
  await executarAteParar(a);
  assert.deepEqual([grupo,pM1,pM2,avisoGrupo,pAv].map(i=>a.ler(i.id).estado),['bloqueado_validacao','bloqueado_validacao','bloqueado_validacao','pendente_local','pendente_local']);
  assert.deepEqual([a.atual('nucleos',NUC).remessaId,a.atual('processos',P1).nucleoId],[null,''],'nada do grupo gravou');
  itens=await a.itens();
  await semRecargaComEdicao(itens,'recusas das partes');
  // Tela: o grupo atômico não é de um registro só, então não há "Corrigir e reenviar"; as duas metas formam um lote.
  assert.equal(correcaoPelaTela(a.ler(grupo.id),a.relogio.agora),null);
  const lotes=gruposRecusasIguais(ativos(itens),{agora:a.relogio.agora,itens});
  assert.deepEqual(lotes.map(g=>[g.modulo,g.codigo,[...g.ids].sort()]),[['metas','23514',[pM1.id,pM2.id].sort()]]);
  // descartarEmLote do hook (saidas-lista-pendencias.js): a cópia antes, depois cada descarte com a sua prova.
  const copias=[];
  const r=await criarSaidasLista({diario:()=>a.diario,baixarCopia:async()=>{copias.push(ativos(await a.itens()).length);return true;}}).descartarEmLote(lotes[0].ids);
  assert.deepEqual([copias,r.descartadas.sort(),r.mantidas],[[ativos(itens).length],[pM1.id,pM2.id].sort(),[]],'uma cópia, antes de qualquer descarte');
  await a.diario.executar();
  assert.deepEqual([pM1,pM2,pAv].map(i=>[a.ler(i.id).estado,a.ler(i.id).decisao?.tipo]),[['dispensado','manter_remoto'],['dispensado','manter_remoto'],['dispensado','aviso_sem_cadastro_gravado']]);
  assert.equal(a.ler(avisoGrupo.id).estado,'pendente_local','o aviso do grupo ainda espera o grupo');
  // Descarte seguido de nova edição: parte do valor do servidor, grava, sem conflito nem composição.
  const {item:E}=await a.salvar(db=>{registroDe(db,'metas',M1).status='ativo';});
  await executarAteParar(a);
  assert.deepEqual([a.ler(E.id).estado,a.ler(E.id).substituidaPor,a.atual('metas',M1)],['confirmado',undefined,{id:M1,status:'ativo',nome:'Ana'}]);
  // O grupo é descartado pela tela: o aviso dele é encerrado junto; nada foi reenviado.
  await a.diario.descartar(grupo.id);
  await a.diario.executar();
  assert.deepEqual([a.ler(grupo.id).estado,a.ler(avisoGrupo.id).estado,a.ler(avisoGrupo.id).decisao.tipo],['dispensado','dispensado','aviso_sem_cadastro_gravado']);
  assert.deepEqual(a.chamadas.envios.filter(p=>[grupo.id,pM1.id,pM2.id].includes(p)).sort(),[grupo.id,pM1.id,pM2.id].sort(),'cada recusa saiu uma vez');
  assert.deepEqual(a.servidor.notificacoes,[]);
  itens=await a.itens();
  assert.deepEqual(ativos(itens),[]);
  await semRecargaComEdicao(itens,'depois dos descartes');
 }finally{a.diario.fechar();}
});

// (o) As interações das ondas 2 e 3 pelo diário real, com o verificador de versão
// consultado em cada passo enquanto há edição aberta: nenhuma recarrega sozinha.
test('(o) composição, junção, reenvio por build, descarte e divisão: nenhum passo provoca recarga automática com edição aberta',async()=>{
 const a=ambienteMetas();
 const passo=async rotulo=>semRecargaComEdicao(await a.itens(),rotulo);
 try{
  // Composição com liberação de dependentes ((i)).
  const {A,B,C}=await cadeiaMetas(a);await passo('cadeia');
  await a.diario.executar();await passo('liberado passou à frente');
  const D=await a.alterar([M1,{status:'ativo'}]);await passo('correção guardada');
  await a.diario.descartar(A.id);await passo('descarte da raiz');
  await executarAteParar(a);await passo('cadeia andou');
  assert.deepEqual([A,B,C,D].map(i=>a.ler(i.id).estado),['dispensado','confirmado','confirmado','confirmado']);
  // Junção automática depois de PT409 ((j)).
  const J=await a.alterar([M2,{obs:'juntar'}]);
  let outra=0;a.ganchos.aoEnviar=pedido=>{if(pedido===J.id&&!outra++)a.atual(M2).nome='Bia Lima';};
  await a.diario.executar();await passo('PT409 tentando sozinho');
  await executarAteParar(a);await passo('junção feita');
  a.ganchos.aoEnviar=null;
  assert.deepEqual([a.atual(M2).nome,a.atual(M2).obs],['Bia Lima','juntar']);
  // Recusa, reenvio por build e composição ((k)), e divisão ((m)).
  const R=await a.alterar([M1,{status:'invalido'}],[M2,{nome:'Bia R'}]);
  await a.diario.executar();await passo('parte recusada');
  for(const build of ['build-o-1','build-o-1','build-o-2']){await trocarBuild(a,build);await passo('aberto em '+build);await executarAteParar(a);await passo('passagem em '+build);}
  assert.equal(a.ler(R.id).estado,'bloqueado_validacao');
  const F=await a.alterar([M1,{status:'pausada'}]);await passo('correção da parte');
  await executarAteParar(a);await passo('composta');
  assert.equal(a.ler(a.ler(F.id).substituidaPor).estado,'confirmado');
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();}
 // Nenhum módulo da fila, do diário ou das frentes da Fase 1 chega à recarga.
 for(const arquivo of ['fila-intencoes','diario-compartilhado','composicao-intencoes','divisao-intencoes','saidas-pendencias','acoes-pendencias','liberacao-dependentes','correcao-pendencia']){
  const fonte=await readFile(new URL(`../src/${arquivo}.js`,import.meta.url),'utf8');
  assert.doesNotMatch(fonte,/location\.reload|atualizacao-aplicativo|atualizarSuporteComSeguranca/,arquivo);
 }
});

// (p) Gravação dividida com uma parte recusada (reenvio por build, PEND-09) e outra
// pausada por versão (PEND-07): cada parte por um caminho só, no máximo uma vez por
// build; o aviso espera as duas e sai uma vez quando as duas gravam.
test('(p) PEND-10 completo com reenvio por build e pausa por versão: cada parte sai no máximo uma vez por build, por um caminho só; o aviso espera as duas',async()=>{
 const a=ambienteGeral({metas:metasIniciais()});
 try{
  a.ganchos.versaoAntiga.add(M2);
  await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';registroDe(db,'metas',M2).nome='Bia 2';db.notificacoes.push({id:AV,texto:'Metas'});});
  const iniciais=await a.itens(),[pM,pN,pAv]=[parteDe(iniciais,'metas',M1),parteDe(iniciais,'metas',M2),parteDe(iniciais,'notificacoes',AV)];
  await executarAteParar(a);
  const estado=i=>[a.ler(i.id).estado,a.ler(i.id).erro?.categoria];
  assert.deepEqual([estado(pM),estado(pN),estado(pAv)],[['bloqueado_validacao','validacao'],['resultado_desconhecido','versao'],['pendente_local',undefined]]);
  assert.ok(pausaDeVersao(a.ler(pN.id)),'a parte com coluna ausente fica em pausa por versão');
  await semRecargaComEdicao(await a.itens(),'recusa e pausa');
  const porBuild=[];
  for(const build of ['P1','P1','P2']){
   if(build==='P2')a.ganchos.versaoAntiga.clear(); // o SQL chegou ao banco
   const antes=a.chamadas.envios.length;
   await trocarBuild(a,build);
   await executarAteParar(a);
   await semRecargaComEdicao(await a.itens(),'build '+build);
   const novos=a.chamadas.envios.slice(antes);
   porBuild.push([build,[pM,pN,pAv].map(i=>novos.filter(p=>p===i.id).length)]);
  }
  // P1: a recusa sai pelo reenvio por build e a pausada pela retomada da pausa, uma vez cada; reaberto no mesmo build, nada.
  // P2: de novo uma vez cada; a pausada grava; a recusa continua recusada; o aviso continua esperando.
  assert.deepEqual(porBuild,[['P1',[1,1,0]],['P1',[0,0,0]],['P2',[1,1,0]]]);
  assert.deepEqual([a.ler(pM.id).reenvioVersao.reenvios,a.ler(pN.id).reenvioVersao],[2,undefined],'a pausada nunca é rearmada pelo reenvio por build');
  assert.deepEqual([estado(pM)[0],estado(pN)[0],estado(pAv)[0]],['bloqueado_validacao','confirmado','pendente_local']);
  assert.equal(motivoEspera(a.ler(pAv.id),await a.itens(),a.relogio.agora)?.itemId,pM.id);
  // Corrigida pela tela, a recusa compõe; o aviso sai uma vez, por último.
  const {item:D}=await a.salvar(db=>{registroDe(db,'metas',M1).status='ativo';});
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.estado,a.ler(pAv.id).estado,a.chamadas.envios.at(-1),a.chamadas.envios.filter(p=>p===pAv.id).length],['confirmado','confirmado',pAv.id,1]);
  assert.deepEqual([a.atual('metas',M1).status,a.atual('metas',M2).nome,a.servidor.notificacoes.length],['ativo','Bia 2',1]);
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();}
});

// ───────────────────── Fase 2, onda 1 integrada (frentes 1, 2 e 3) ─────────────────────
const lerRaiz=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const fontesContrato=()=>{
 const pasta=new URL('../supabase/migrations/',import.meta.url);
 return {banco:restricoesDoCatalogo(JSON.parse(lerRaiz('tests/fixtures/catalogo-checks-banco.json')).restricoes),
  migrations:restricoesDasMigrations(readdirSync(pasta).filter(n=>n.endsWith('.sql')).map(nome=>({nome,texto:readFileSync(new URL(nome,pasta),'utf8')})))};
};
const ordenada=l=>[...l].sort();
// Exemplo de cada regra do validador, com a recusa que o servidor de hoje (texto/nome da CHECK) e o de
// depois do SQL do PEND-15 (DETAIL) mandariam para a mesma gravação.
const EVENTO_INICIO='2026-12-10T13:00:00-03:00';
const CASOS_IDENTIDADE=[
 {colecao:'metas',depois:{id:'m1',status:'Pendente'},antes:{id:'m1',status:'Em andamento'},
  servidor:erroCom('new row for relation "metas" violates check constraint "metas_status_check"',{code:'23514',status:400})},
 {colecao:'processos',depois:{id:'c1',requerente:{tipoPessoa:'fisica',cpf:'123'}},antes:{id:'c1',requerente:{tipoPessoa:'fisica',cpf:''}},
  servidor:erroCom('new row violates check constraint',{code:'23514',status:400,constraint:'fin_receb_clientes_cpf_cnpj_tamanho_check'})},
 {colecao:'processos',depois:{id:'c1',codigo:'ABC 01'},antes:{id:'c1',codigo:'ABC01'},
  servidor:erroCom('Use até 64 letras, números, hífens ou sublinhados no código',{code:'23514',status:400})},
 {colecao:'eventos',depois:{id:'e1',inicio:EVENTO_INICIO,recorrencia:'semanal',recorrenciaAte:'2029-01-01'},antes:null,
  servidor:erroCom('A recorrência deve terminar em até dois anos',{code:'P0001',status:400})},
 {colecao:'eventos',depois:{id:'e1',inicio:EVENTO_INICIO,recorrencia:'diaria',recorrenciaAte:'2027-12-31'},antes:null,
  servidor:erroCom('Limite de 366 ocorrências por série',{code:'P0001',status:400})},
 {colecao:'eventos',depois:{id:'e1',inicio:EVENTO_INICIO,recorrencia:'quinzenal',recorrenciaAte:'2027-01-01'},antes:null,
  servidor:erroCom('Recorrência inválida',{code:'P0001',status:400})},
];

test('(q) PEND-13 e 14: as listas do validador são as do banco (catálogo e migrations), e a tela não oferece o que o validador recusa',()=>{
 const fontes=fontesContrato();
 // erp_eventos é do banco do ERP: a CHECK está só no catálogo, não nas migrations deste repositório.
 for(const [tabela,coluna,lista,origens=['banco','migrations']] of [['metas','status',STATUS_META],['integracao_crm_cards','status',STATUS_CRM],['erp_eventos','recorrencia',RECORRENCIAS_EVENTO,['banco']]])
  for(const fonte of origens){
   const regras=regrasDaColuna(fontes[fonte],tabela,coluna);
   assert.ok(regras.length,`${fonte}: CHECK de ${tabela}.${coluna}`);
   // Igual, não só contida: o validador nem deixa passar o que o banco recusa nem bloqueia o que ele aceita.
   for(const r of regras)assert.deepEqual(ordenada(r.regra.valores),ordenada(lista),`${fonte}: ${r.restricao}`);
  }
 for(const status of STATUS_META)assert.deepEqual(validarRegistro('metas',{id:'m1',status},{id:'m1',status:'Em andamento'}),[],status);
 assert.deepEqual(validarRegistro('metas',{id:'m1',status:'Pendente'},{id:'m1',status:'Em andamento'}).map(p=>p.regra),['metas_status_check']);
 for(const status of STATUS_CRM)assert.deepEqual(validarRegistro('processos',{id:'c1',requerente:{statusCRM:status}},{id:'c1',requerente:{statusCRM:''}}),[],status);
 for(const status of ['Novo','Contato feito','Proposta enviada','Cliente Ativo'])
  assert.deepEqual(validarRegistro('processos',{id:'c1',requerente:{statusCRM:status}},{id:'c1',requerente:{statusCRM:''}}).map(p=>p.regra),['integracao_crm_cards_status_check'],status);
 // A tela (contrato do PEND-14) oferece só status que o validador aceita.
 const app=lerRaiz('src/App.jsx');
 for(const status of listaConstante(app,'STATUS_METAS'))assert.ok(STATUS_META.includes(status),status);
 // Formato do código: o mesmo padrão do gatilho proteger_codigo (regra que o catálogo de CHECK não cobre).
 const gatilho=lerRaiz('supabase/migrations/20261106170036_projetos_geometrias_codigos_oficios.sql').match(/codigo_normalizado !~ '([^']+)'/)[1];
 assert.equal(FORMATO_CODIGO_CLIENTE.source,gatilho);
 // Limites da série: os de erp_collab_private.mutate (cópia de produção).
 const mutate=lerRaiz('tests/fixtures/chat-mutate-producao.sql');
 assert.match(mutate,new RegExp(`n>=${LIMITE_OCORRENCIAS_SERIE}\\b`));
 assert.match(mutate,/\+interval '2 years'/);
 // Recorrência oferecida: só o que o banco aceita (PEND-19 tirou "quinzenal", divergência que o PEND-14 apontava).
 const recorrencia=regrasDaColuna(fontes.banco,'erp_eventos','recorrencia')[0].regra;
 assert.deepEqual(listaAposTrecho(app,'id="evr"').map(([v])=>v).filter(v=>!valorAceito(recorrencia,v)),[]);
 for(const [v] of listaAposTrecho(app,'id="evr"'))assert.deepEqual(validarRegistro('eventos',{id:'e1',inicio:EVENTO_INICIO,recorrencia:v}),[],v);
});

test('(r) PEND-13 e 15: a recusa do servidor (texto de hoje, chave do DETAIL depois) chega com a regra e o campo do validador',()=>{
 for(const c of CASOS_IDENTIDADE){
  const [p]=validarRegistro(c.colecao,c.depois,c.antes);
  assert.ok(p,`${p?.regra||c.colecao}: o validador recusa`);
  const hoje=regraDaFalha(c.servidor);
  assert.deepEqual([hoje?.regra,hoje?.campo],[p.regra,p.campo],`${p.regra}: recusa de hoje`);
  // SQL do PEND-15 (ou de quem acrescentar a chave): a mesma regra pelo DETAIL, com qualquer código.
  const comChave=regraDaFalha(erroCom(c.servidor.message,{code:'P0001',status:400,details:JSON.stringify({regra:p.regra,campo:p.campo})}));
  assert.deepEqual([comChave?.regra,comChave?.campo],[p.regra,p.campo],`${p.regra}: recusa com chave`);
 }
 // O status do cartão do CRM é a mesma regra; o campo da recusa é o do cartão (status), o do validador é o da ficha.
 const [crm]=validarRegistro('processos',{id:'c1',requerente:{statusCRM:'Novo'}},{id:'c1',requerente:{statusCRM:''}});
 assert.equal(regraDaFalha(erroCom('x',{code:'23514',constraint:'integracao_crm_cards_status_check'})).regra,crm.regra);
 // Toda regra do validador que vai pela fila tem nome conhecido pelo diagnóstico da recusa; as do lead do CRM
 // vão pela função própria do CRM, fora da fila, e a da ficha sem vínculo (PEND-16) é local: a recusa dela
 // nunca vem do banco, vem da preparação (SVINC). As de usuário (PEND-20) não têm recusa própria do banco:
 // Diretoria pelo tipo é a regra da projeção, e a do Administrador chega como sem_permissao_registro.
 assert.deepEqual([...REGRAS_VALIDADORES].filter(r=>!Object.hasOwn(REGRAS_VALIDACAO,r)),['crm_lead_nome','crm_lead_telefone','crm_lead_municipio','ficha_sem_vinculo','usuario_setor_diretoria_tipo','usuario_perfil_so_administrador']);
 // Texto parecido com outro código não vira regra (só a 23514 sem CHECK e a P0001 de mutate).
 assert.equal(regraDaFalha(erroCom('Use até 64 letras, números, hífens ou sublinhados no código',{code:'P0001'})),null);
});

test('(r) PEND-13, 15 e Fase 1: pendência recusada pelo banco tem a regra do validador; a gravação nova inválida é recusada sem tocar nela; a correção válida compõe e grava',async()=>{
 const a=ambienteGeral({metas:[{id:M1,status:'Em andamento',nome:'Ana'}]});
 a.ganchos.restricao='metas_status_check';
 try{
  // Gravada como nos aparelhos de hoje (sem a barreira da tela): o banco recusa pela CHECK.
  const {item:R}=await a.salvar(db=>{registroDe(db,'metas',M1).status='invalido';});
  await a.diario.executar();
  const recusa=a.ler(R.id),[problema]=validarRegistro('metas',{id:M1,status:'invalido'},{id:M1,status:'Em andamento'});
  assert.deepEqual([recusa.estado,recusa.erro.regra,detalhesValidacaoLocal(recusa).campo],['bloqueado_validacao',problema.regra,problema.campo]);
  assert.deepEqual(diagnosticoOperacao(recusa).validacao,[problema.regra],'a preparação anotou a mesma regra');
  // A tela tenta outro valor fora da lista: recusa na hora, sem item novo e sem mudar a pendência gravada.
  const guardada=structuredClone(a.ler(R.id)),quantos=(await a.itens()).length;
  await a.diario.atualizar();
  const antes=a.diario.materializar(a.servidor),depois=structuredClone(antes);
  registroDe(depois,'metas',M1).status='Pendente';
  assert.throws(()=>a.diario.adicionar(antes,depois,{}, {validar:true}),e=>e.code==='VALIDACAO_LOCAL'&&e.problemas[0].regra===problema.regra&&e.problemas[0].campo==='status');
  await a.diario.esperar();
  assert.equal((await a.itens()).length,quantos,'nenhum item novo');
  assert.deepEqual(a.ler(R.id),guardada,'a pendência gravada não muda');
  // A correção válida pela tela, com a barreira, compõe com a recusa (Fase 1) e grava uma vez.
  const corrigido=structuredClone(antes);registroDe(corrigido,'metas',M1).status='Concluído';
  const D=await a.diario.adicionar(antes,corrigido,{}, {validar:true});
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.estado,a.ler(R.id).estado,a.atual('metas',M1).status],[[R.id,D.id],'confirmado','substituido','Concluído']);
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();}
});

test('(s) fila fictícia aberta pelo diário com o registro de validadores: nada muda, a recusa da tela não cria item e o diagnóstico abre todos',async()=>{
 const f=await carregarFilaFicticia();
 for(const conta of CONTAS)await f.fila.listar(conta);
 const aberta=f.fotografia();
 const d=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:semRede,preparar:semRede,enviar:semRede,consultarRecibo:semRede,confirmar:semRede});
 try{
  await d.atualizar();
  assert.deepEqual(f.fotografia(),aberta,'abrir pelo diário não grava nada');
  const itens=d.itens();
  assert.ok(itens.length>20);
  for(const i of itens){
   // Nenhum item gravado antes desta fase tem anotação do validador; o diagnóstico abre todos.
   assert.deepEqual(diagnosticoOperacao(i,f.relogio.agora,itens).validacao,[],f.rotuloDe(i.id,i.conta)||i.id);
  }
  // A recusa da tela acontece antes de qualquer gravação: a fila continua idêntica.
  const antes={metas:[{id:uuid(901),titulo:'Meta',status:'Em andamento'}]},depois={metas:[{id:uuid(901),titulo:'Meta',status:'Pendente'}]};
  assert.throws(()=>d.adicionar(antes,depois,{}, {validar:true}),{code:'VALIDACAO_LOCAL'});
  await d.esperar();
  assert.deepEqual(f.fotografia(),aberta,'a recusa da tela não grava nada');
  assert.equal(d.itens().length,itens.length);
 }finally{d.fechar();}
});

// Fase 2, onda 2 integrada (02/12/2026; frentes 5, 4, 6, 7 e 8 juntas, sobre a onda 1):
// (t) os validadores novos (documento antigo, ficha sem vínculo, repetição, setor) recusam
//     a gravação nova na tela sem tocar na pendência já gravada, que segue e grava;
// (u) as recusas com regra nova (código repetido, repetição recusada), pelo texto de hoje ou
//     pela chave do DETAIL, são compostas pela Fase 1 ("Corrigir e reenviar" ou renumeração),
//     e o reenvio por build não envia o mesmo pedido por outro caminho;
// (v) rearme do SVINC depois da religação: uma vez, sem laço, e nenhum outro caminho
//     (reenvio por build, rearme de cadastro, rearme do status do CRM) prepara ou envia o mesmo item;
// (w) a fila fictícia aberta com as regras da onda 2: nada muda sem religação, e a religação
//     muda só o item preso daquela ficha.
const P2=uuid(21),P3=uuid(22),EV=uuid(23),US=uuid(24),CLI=uuid(25);
const svinc=()=>erroCom('O vínculo da ficha ainda não pôde ser confirmado no servidor.',{code:'CLIENTE_SEM_VINCULO_CANONICO',status:422});
const repetido=(detalhe=null)=>detalhe?erroCom('duplicate key',{status:409,code:'23505',details:JSON.stringify(detalhe)}):erroCom('Este código já pertence a outro morador. Revise o código informado.',{status:409,code:'23505'});
// Código único em toda a base, como o gatilho proteger_codigo.
const codigoRepetidoNo=(a,erro=repetido)=>payload=>payload.some(op=>op.table==='processos'&&!op.remove&&op.changes?.codigo&&
 a.servidor.processos.some(r=>r.id!==op.key.id&&String(r.codigo).toUpperCase()===String(op.changes.codigo).toUpperCase()))?erro():null;
// Estado lido do servidor com a ficha ligada (ou não) ao cliente do Financeiro, no formato da projeção.
const estadoVinculo=(ficha,ligada)=>({db:{processos:[{id:ficha}]},
 base:{integracao_complementos:[{colecao:'processos',registro_id:ficha,_tabela:'integracao_moradores',referencia_tabela:ligada?'fin_receb_clientes':'processos_kanban',referencia_id:ligada?CLI:uuid(70)}],fin_receb_clientes:[{id:CLI}]},
 bindings:ligada?[{collection:'processos',id:ficha,table:'fin_receb_clientes',row:{id:CLI}}]:[]});

test('(t) PEND-16, 17, 19 e 20 com a fila: o validador novo recusa a gravação nova na tela; a pendência já gravada não muda e grava',async()=>{
 // PEND-17 com a regra ligada (banco sem o SQL do gatilho, como antes de 02/12/2026).
 simularBancoConfereDocumentoEmTodaGravacao(true);
 const a=ambienteGeral({
  processos:[{id:P1,codigo:'ABC01_001',remessaId:REM,requerente:{nome:'Ana',tipoPessoa:'fisica',cpf:'123',telefone:''}}],
  eventos:[{id:EV,titulo:'Reunião',inicio:EVENTO_INICIO,recorrencia:'nenhuma'}],
  usuarios:[{id:US,nome:'Bia',erpRef:'erp-1',tipoERP:'Comercial',setor:'comercial'}]});
 try{
  // Gravada por um aparelho de antes desta onda (sem a barreira): muda o nome do cliente com CPF antigo fora da regra.
  const {item:A}=await a.salvar(db=>{registroDe(db,'processos',P1).requerente.nome='Ana Maria';});
  const guardada=structuredClone(a.ler(A.id)),quantos=(await a.itens()).length;
  await a.diario.atualizar();
  const base=a.diario.materializar(a.servidor);
  const tentar=(mudar,contexto)=>{const depois=structuredClone(base);mudar(depois);return ()=>a.diario.adicionar(base,depois,{}, {validar:true,contexto});};
  const casos=[
   ['PEND-17',tentar(db=>{registroDe(db,'processos',P1).codigo='ABC01_002';}),'fin_receb_clientes_cpf_cnpj_tamanho_check','requerente.cpf'],
   ['PEND-16',tentar(db=>{registroDe(db,'processos',P1).requerente.telefone='11999990000';},{fichaSemVinculo:f=>f?.id===P1}),'ficha_sem_vinculo','financeiroRef'],
   ['PEND-19',tentar(db=>{registroDe(db,'eventos',EV).recorrencia='quinzenal';}),'erp_eventos_recorrencia_check','recorrencia'],
   ['PEND-20',tentar(db=>{registroDe(db,'usuarios',US).setor='diretoria';}),'usuario_setor_diretoria_tipo','setor'],
  ];
  for(const [frente,gravar,regra,campo] of casos)
   assert.throws(gravar,e=>e.code==='VALIDACAO_LOCAL'&&e.naoEnviada===true&&e.problemas[0].regra===regra&&e.problemas[0].campo===campo&&!/^[A-Z0-9_]{5,}$/.test(e.message),frente);
  await a.diario.esperar();
  assert.equal((await a.itens()).length,quantos,'nenhuma recusa da tela cria item');
  assert.deepEqual(a.ler(A.id),guardada,'a pendência gravada não muda');
  // O que não grava na linha do cliente passa mesmo com o documento antigo (PEND-17), e sem contexto a ficha não é barrada (PEND-16).
  const ok=structuredClone(base);registroDe(ok,'processos',P1).requerente.telefone='11999990000';
  const T=await a.diario.adicionar(base,ok,{}, {validar:true});
  await executarAteParar(a);
  // A pendência gravada antes segue o caminho de sempre: a preparação só anota a regra, nunca bloqueia.
  assert.deepEqual([a.ler(A.id).estado,a.ler(T.id).estado],['confirmado','confirmado']);
  assert.deepEqual(a.chamadas.envios.filter(p=>p===A.id),[A.id]);
  assert.deepEqual(diagnosticoOperacao(a.ler(A.id)).validacao,['fin_receb_clientes_cpf_cnpj_tamanho_check'],'anotada para o diagnóstico, sem valores');
  assert.deepEqual([a.atual('processos',P1).requerente.nome,a.atual('processos',P1).requerente.telefone],['Ana Maria','11999990000']);
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();simularBancoConfereDocumentoEmTodaGravacao(false);}
});

test('(u) PEND-15, 18 e 19 com a Fase 1: recusa com regra nova, pelo texto ou pela chave, compõe com a correção pela tela e grava uma vez',async()=>{
 const casos=[
  {nome:'código repetido (texto do gatilho)',erro:()=>repetido(),regra:'codigo_cliente_repetido',campo:'codigo',
   inicial:{processos:[{id:P1,codigo:'ABC01_001',remessaId:REM},{id:P2,codigo:'ABC01_002',remessaId:REM}]},
   gravar:db=>{registroDe(db,'processos',P2).codigo='ABC01_001';},corrigir:db=>{registroDe(db,'processos',P2).codigo='ABC01_009';},
   invalida:db=>{registroDe(db,'processos',P2).codigo='ABC 01';},regraInvalida:'codigo_cliente_formato',confere:a=>a.atual('processos',P2).codigo==='ABC01_009'},
  {nome:'código repetido (chave do DETAIL)',erro:()=>repetido({regra:'codigo_cliente_repetido',campo:'codigo'}),regra:'codigo_cliente_repetido',campo:'codigo',
   inicial:{processos:[{id:P1,codigo:'ABC01_001',remessaId:REM},{id:P2,codigo:'ABC01_002',remessaId:REM}]},
   gravar:db=>{registroDe(db,'processos',P2).codigo='abc01_001';},corrigir:db=>{registroDe(db,'processos',P2).codigo='ABC01_010';},
   invalida:db=>{registroDe(db,'processos',P2).codigo='-X';},regraInvalida:'codigo_cliente_formato',confere:a=>a.atual('processos',P2).codigo==='ABC01_010'},
  {nome:'repetição recusada pelo mutate',erro:()=>erroCom('Recorrência inválida',{code:'P0001',status:400}),regra:'erp_eventos_recorrencia_check',campo:'recorrencia',
   inicial:{eventos:[{id:EV,titulo:'Reunião',inicio:EVENTO_INICIO,recorrencia:'nenhuma'}]},
   gravar:db=>{registroDe(db,'eventos',EV).recorrencia='quinzenal';},corrigir:db=>{registroDe(db,'eventos',EV).recorrencia='semanal';},
   invalida:db=>{registroDe(db,'eventos',EV).recorrencia='anual';},regraInvalida:'erp_eventos_recorrencia_check',confere:a=>a.atual('eventos',EV).recorrencia==='semanal'},
 ];
 for(const c of casos){
  const a=ambienteGeral(c.inicial);
  a.ganchos.recusar=c.erro===repetido||c.regra==='codigo_cliente_repetido'?codigoRepetidoNo(a,c.erro):payload=>payload.some(op=>op.changes?.recorrencia==='quinzenal')?c.erro():null;
  try{
   // Gravada por um aparelho sem a barreira desta fase.
   const {item:R}=await a.salvar(c.gravar);
   await a.diario.executar();
   const recusa=a.ler(R.id);
   assert.deepEqual([recusa.estado,recusa.erro.regra,detalhesValidacaoLocal(recusa).campo,recusa.erro.rejeicaoConfirmada],['bloqueado_validacao',c.regra,c.campo,true],c.nome);
   assert.ok(correcaoPelaTela(recusa,a.relogio.agora),`${c.nome}: "Corrigir e reenviar" disponível`);
   const {renumeracoesPendentes}=await import('../src/codigo-cliente-reserva.js');
   assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[],`${c.nome}: edição de registro existente não é renumerada sozinha`);
   // Outro valor inválido pela tela: recusado antes da fila, a pendência fica como estava.
   const guardada=structuredClone(recusa);
   await a.diario.atualizar();
   const antes=a.diario.materializar(a.servidor),errado=structuredClone(antes);c.invalida(errado);
   assert.throws(()=>a.diario.adicionar(antes,errado,{}, {validar:true}),e=>e.code==='VALIDACAO_LOCAL'&&e.problemas[0].regra===c.regraInvalida,c.nome);
   await a.diario.esperar();
   assert.deepEqual(a.ler(R.id),guardada,`${c.nome}: a recusa gravada não muda`);
   // A correção válida, com a barreira, compõe com a recusa e grava uma vez.
   const certo=structuredClone(antes);c.corrigir(certo);
   const D=await a.diario.adicionar(antes,certo,{}, {validar:true});
   await executarAteParar(a);
   const N=a.ler(a.ler(D.id).substituidaPor);
   assert.deepEqual([N.original.compoe,N.estado,a.ler(R.id).estado,c.confere(a)],[[R.id,D.id],'confirmado','substituido',true],c.nome);
   // Nenhum build novo reenvia o valor recusado.
   for(const build of ['B-u1','B-u2']){await trocarBuild(a,build);await executarAteParar(a);}
   assert.deepEqual(a.chamadas.envios,[R.id,N.id],`${c.nome}: o recusado saiu uma vez só`);
   assert.deepEqual(ativos(await a.itens()),[]);
  }finally{a.diario.fechar();}
 }
});

test('(u) PEND-18 com reenvio por build e composição: o cadastro novo recusado por código repetido é renumerado uma vez e nunca sai por dois caminhos',async()=>{
 const {renumerarRecusas}=await import('../src/renumeracao-codigo-cliente.js');
 const {renumeracoesPendentes}=await import('../src/codigo-cliente-reserva.js');
 const ita=n=>`ABC01_${String(n).padStart(3,'0')}`;
 const a=ambienteGeral({processos:[{id:P1,codigo:'ABC01_003',remessaId:REM,municipioId:'m'}]});
 a.ganchos.recusar=codigoRepetidoNo(a);
 try{
  // Cadastro novo com o número calculado no aparelho (sem internet na hora): outro aparelho já gravou ABC01_003.
  const {item:A}=await a.salvar(db=>{db.processos.push({id:P3,codigo:'ABC01_003',numeroCliente:3,remessaId:REM,municipioId:'m',requerente:{nome:'Cliente novo'}});});
  await a.diario.executar();
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.regra],['bloqueado_validacao','codigo_cliente_repetido']);
  // Publicação nova antes de qualquer renumeração: o reenvio por build tenta o mesmo pedido uma vez (consulta antes) e ele volta recusado.
  await trocarBuild(a,'B-u3');
  assert.equal(a.ler(A.id).estado,'resultado_desconhecido');
  assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[],'enquanto o reenvio por build está em curso, a renumeração não age');
  await executarAteParar(a);
  assert.deepEqual([a.ler(A.id).estado,a.chamadas.envios,a.chamadas.consultas],['bloqueado_validacao',[A.id,A.id],[A.id]]);
  // A renumeração da tela (uma por recusa e por abertura) grava a troca; a composição junta as duas.
  await a.diario.atualizar();
  const gravacoes=[],tentadas=new Set(),lerDb=()=>a.diario.materializar(a.servidor);
  const mutar=fn=>{gravacoes.push(a.salvar(d=>{fn(d);}));};
  const reservar=async c=>({remessa_id:c.p_remessa,numero:4,codigo:ita(4)});
  const feitos=await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,montarCodigo:(_db,_r,n)=>ita(n),chamar:reservar,tentadas,agora:a.relogio.agora});
  assert.equal(feitos.filter(Boolean).length,1);
  const [{item:D}]=await Promise.all(gravacoes);
  assert.deepEqual(await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,montarCodigo:(_db,_r,n)=>ita(n),chamar:reservar,tentadas:new Set(),agora:a.relogio.agora}),[],'correção guardada: não renumera de novo');
  // Outra publicação com a correção guardada: a composição tem preferência, a abertura não rearma o recusado.
  await trocarBuild(a,'B-u4');
  assert.equal(a.ler(A.id).estado,'bloqueado_validacao');
  await executarAteParar(a);
  const N=a.ler(a.ler(D.id).substituidaPor);
  assert.deepEqual([N.original.compoe,N.estado,a.ler(A.id).estado,a.atual('processos',P3).codigo],[[A.id,D.id],'confirmado','substituido','ABC01_004']);
  await trocarBuild(a,'B-u5');await executarAteParar(a);
  assert.deepEqual(a.chamadas.envios,[A.id,A.id,N.id],'o recusado saiu uma vez por build até ser composto; depois, nunca mais');
  assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[]);
  assert.deepEqual(ativos(await a.itens()),[]);
 }finally{a.diario.fechar();}
});

test('(v) PEND-16 com reenvio por build, rearme de cadastro e rearme do status do CRM: o SVINC é rearmado uma vez depois da religação, sem laço e por um caminho só',async()=>{
 const {fichasReligadas}=await import('../src/vinculo-ficha.js');
 const {podeReenviarPorVersao,podeRearmarStatusCrm,podeRearmarCadastro}=await import('../src/estado-sincronizacao.js');
 for(const religaNoServidor of [true,false]){
  const a=ambienteGeral({processos:[{id:P1,codigo:'ABC01_001',remessaId:REM,requerente:{nome:'Ana'}}]});
  let ligada=false,preparos=0;
  a.ganchos.preparar=depois=>{if(depois.processos?.some(p=>p.id===P1)){preparos++;if(!ligada)throw svinc();}};
  try{
   // Aparelho sem a barreira desta onda: a edição nasce e a preparação recusa (SVINC); nada sai do aparelho.
   const {item:S,auditoria}=await a.salvar(db=>{registroDe(db,'processos',P1).requerente.nome='Ana Maria';});
   await a.diario.executar();
   const presa=a.ler(S.id);
   assert.deepEqual([presa.estado,presa.erro.codigo,presa.payload,presa.enviadoEm,a.chamadas.envios],['bloqueado_validacao','CLIENTE_SEM_VINCULO_CANONICO',undefined,undefined,[]]);
   // Nenhum dos outros caminhos pega este item.
   assert.equal(podeReenviarPorVersao(presa,'B-v9',a.relogio.agora),false);
   assert.equal(podeRearmarStatusCrm(presa,a.relogio.agora),false);
   assert.equal(podeRearmarCadastro(presa,auditoria,a.relogio.agora),false);
   assert.equal(await a.diario.rearmarCadastro(auditoria),false);
   // Antes da religação: aberturas e passagens não preparam de novo, e a tela avisa em vez de enfileirar outra.
   const antesDeReligar=preparos;
   for(const build of ['B-v1','B-v2']){
    await trocarBuild(a,build);
    assert.deepEqual(fichasReligadas(a.diario.itens(),estadoVinculo(P1,false),a.relogio.agora),[]);
    await a.diario.rearmarVinculo(fichasReligadas(a.diario.itens(),estadoVinculo(P1,false),a.relogio.agora));
    await executarAteParar(a);
    a.relogio.agora+=DIA;
   }
   assert.deepEqual([preparos,a.chamadas.envios,a.ler(S.id).estado],[antesDeReligar,[],'bloqueado_validacao']);
   await a.diario.atualizar();
   const base=a.diario.materializar(a.servidor),outra=structuredClone(base);registroDe(outra,'processos',P1).codigo='ABC01_005';
   assert.throws(()=>a.diario.adicionar(base,outra,{}, {validar:true,contexto:{fichaSemVinculo:()=>true}}),{code:'VALIDACAO_LOCAL'});
   // Religada pela Diretoria: o estado lido mostra o vínculo; a passagem rearma uma vez (como flushDiario).
   ligada=religaNoServidor;
   const passagem=async()=>{await a.diario.atualizar();const r=await a.diario.rearmarVinculo(fichasReligadas(a.diario.itens(),estadoVinculo(P1,true),a.relogio.agora));await executarAteParar(a);return r;};
   assert.equal(await passagem(),1);
   const depois=a.ler(S.id);
   assert.equal(depois.vinculoReligadoRearmado,true);
   assert.equal(preparos,antesDeReligar+1,'uma preparação nova');
   if(religaNoServidor){
    assert.deepEqual([depois.estado,a.chamadas.envios,a.atual('processos',P1).requerente.nome],['confirmado',[S.id],'Ana Maria']);
   }else{
    // O servidor ainda recusa: parado de novo, sem envio, e não volta a ser candidato.
    assert.deepEqual([depois.estado,depois.erro.codigo,depois.payload,a.chamadas.envios],['bloqueado_validacao','CLIENTE_SEM_VINCULO_CANONICO',undefined,[]]);
    assert.equal(podeReenviarPorVersao(depois,'B-v9',a.relogio.agora),false);
   }
   // Sem laço: novas passagens e novos builds não rearmam nem preparam de novo.
   for(const build of ['B-v3','B-v4']){assert.equal(await passagem(),0);await trocarBuild(a,build);await executarAteParar(a);a.relogio.agora+=DIA;}
   assert.equal(preparos,antesDeReligar+1);
   assert.deepEqual(a.chamadas.envios,religaNoServidor?[S.id]:[]);
   assert.equal((await a.itens()).length,1,'nenhum item novo');
  }finally{a.diario.fechar();}
 }
});

test('(w) fila fictícia com as regras da onda 2: sem religação nada muda; a religação muda só o item preso daquela ficha',async()=>{
 const {fichasReligadas}=await import('../src/vinculo-ficha.js');
 const {renumeracoesPendentes}=await import('../src/codigo-cliente-reserva.js');
 const {id:idFixture}=await import('./fixture.js');
 const FICHA=idFixture(211);
 const f=await carregarFilaFicticia();
 for(const conta of CONTAS)await f.fila.listar(conta);
 const aberta=f.fotografia();
 const d=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:semRede,preparar:semRede,enviar:semRede,consultarRecibo:semRede,confirmar:semRede});
 try{
  await d.atualizar();
  const itens=d.itens();
  // Nenhum item gravado antes desta onda é renumerado (a regra do código repetido é nova) nem rearmado sem vínculo confirmado.
  assert.deepEqual(renumeracoesPendentes(itens,f.relogio.agora),[]);
  assert.deepEqual(fichasReligadas(itens,null,f.relogio.agora),[]);
  assert.deepEqual(fichasReligadas(itens,estadoVinculo(FICHA,false),f.relogio.agora),[]);
  assert.equal(await d.rearmarVinculo([]),0);
  assert.deepEqual(f.fotografia(),aberta,'abrir com as regras da onda 2 não grava nada');
  // Religada a ficha do item preso por SVINC: só ele muda, e só nos campos do rearme.
  const religadas=fichasReligadas(itens,estadoVinculo(FICHA,true),f.relogio.agora);
  assert.deepEqual(religadas,[FICHA]);
  assert.equal(await d.rearmarVinculo(religadas),1);
  const depois=f.fotografia(),alvo=f.id('recusa-vinculo');
  const fora=foto=>foto.intencoes.filter(i=>!(i.conta===CONTA&&i.id===alvo));
  assert.deepEqual(fora(depois),fora(aberta),'os outros itens não mudam');
  assert.deepEqual(depois.originais,aberta.originais,'nenhum original muda');
  const [antesItem,depoisItem]=[aberta,depois].map(foto=>foto.intencoes.find(i=>i.conta===CONTA&&i.id===alvo));
  const mudados=Object.keys({...antesItem,...depoisItem}).filter(k=>JSON.stringify(antesItem[k])!==JSON.stringify(depoisItem[k])).sort();
  assert.deepEqual(mudados,['atualizadoEm','estado','proximaTentativa','vinculoReligadoRearmado']);
  assert.equal(await d.rearmarVinculo(religadas),0,'uma vez só');
 }finally{d.fechar();}
});
