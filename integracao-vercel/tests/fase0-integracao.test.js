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
import {provaParaDescartar,provaParaArquivarComCopia,DIAS_ARQUIVAR_COM_COPIA} from '../src/saidas-pendencias.js';
import {carregarFilaFicticia,CONTAS} from './apoio-fila-ficticia.js';
import {VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';
import {reciboSemGravacao} from '../src/recibo-operacoes.js';
import {decidirAtualizacao,criarVerificadorAtualizacao} from '../src/atualizacao-aplicativo.js';
import {filaPermiteAtualizar} from '../src/suporte-remoto-local.js';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
import {identificadorBuild} from '../scripts/versao-build.mjs';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';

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
// consulta do pedido fica sem resposta.
function ambienteMetas(){
 const f=novaFila(),servidor={metas:[{id:M1,status:'ok',nome:'Ana',obs:''},{id:M2,status:'ok',nome:'Bia',obs:''}]};
 const chamadas={leituras:0,envios:[],consultas:[]},ganchos={semResposta:new Set(),respostaPerdida:new Set(),semConsulta:new Set(),recibos:new Map()};
 const atual=id=>servidor.metas.find(r=>r.id===id),semRedeAgora=()=>new TypeError('Failed to fetch');
 const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{chamadas.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:(depois.metas||[]).flatMap(r=>{
   const antes=(state.db.metas||[]).find(x=>x.id===r.id);
   return antes&&JSON.stringify(antes)!==JSON.stringify(r)?[{table:'metas',key:{id:r.id},expected:antes,changes:r}]:[];
  })}),
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);
   if(ganchos.semResposta.has(pedido))throw semRedeAgora();
   for(const op of payload){
    if(String(op.changes.status).startsWith('invalido'))throw erroCom('new row violates check constraint "metas_status_check"',{status:400,code:'23514'});
    if(JSON.stringify(atual(op.key.id))!==JSON.stringify(op.expected))throw erroCom('Registro alterado por outra pessoa.',{status:409,code:'PT409'});
   }
   for(const op of payload)Object.assign(atual(op.key.id),op.changes);
   const recibo={aliases:{}};ganchos.recibos.set(pedido,recibo);
   if(ganchos.respostaPerdida.delete(pedido))throw semRedeAgora();
   return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);if(ganchos.semConsulta.has(item.pedido))throw semRedeAgora();return ganchos.recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});
 // Como a tela: a base da edição é o que está materializado (servidor + pendências). Uma gravação pode tocar vários registros.
 const alterar=async(...mudancas)=>{
  await diario.atualizar();
  const antes=diario.materializar(servidor),depois=structuredClone(antes);
  for(const [id,mudanca] of mudancas)Object.assign(depois.metas.find(m=>m.id===id),mudanca);
  return diario.adicionar(antes,depois);
 };
 const tela=async()=>{await diario.atualizar();return diario.materializar(servidor).metas;};
 return {...f,diario,servidor,chamadas,ganchos,atual,alterar,tela,itens:()=>f.fila.listar(CONTA)};
}
// A cadeia do PEND-10 pela tela: A muda o status de M1 (o servidor decide); B, numa
// gravação só, muda o nome de M1 e o de M2; C muda só a observação de M2.
async function cadeiaMetas(a,statusDeA='invalido'){
 const A=await a.alterar([M1,{status:statusDeA}]);
 await a.diario.executar();
 const B=await a.alterar([M1,{nome:'Ana Maria'}],[M2,{nome:'Bia Souza'}]),C=await a.alterar([M2,{obs:'ligar'}]);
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
  const B=await a.alterar([M1,{nome:'Ana Maria'}],[M2,{nome:'Bia Souza'}]),C=await a.alterar([M2,{obs:'ligar'}]);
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
 const EM_REVISAO=['legado-tentativa-recusada','conflito-envio-ficha','conflito-envio-meta','conflito-envio-nucleo','recusa-evento',
   'recusa-nao-comprovada','recusa-nao-comprovada-consultada','versao-esgotada','repetida-500'];
 // PEND-09: as recusas comprovadas que a abertura rearmou pelo reenvio por versão ficam com resultado
 // desconhecido até a consulta do pedido da primeira passagem com rede, como recusa-crm (PEND-01).
 const REENVIO_VERSAO=['recusa-varios','recusa-notificacao','recusa-permissao','recusa-indisponivel'];
 const SEM_RESULTADO=['recusa-crm','tempo-limite',...REENVIO_VERSAO];
 // Na fotografia nenhum item tem os DIAS_ARQUIVAR_COM_COPIA dias (15, decisão F1-B do dono): só há descarte.
 assert.deepEqual(saidas,{
  // Nunca saíram do aparelho: descarte sem rede.
  // (dep-c é a que passou à frente pelo PEND-10; enquanto não for reservada, continua descartável.)
  ...grupo(['nunca_enviado',null],[...ANTIGAS,'preparacao-sem-rede','pendente-ficha','pendente-meta-nova','pendente-remessa','pendente-config','meta-comentario','meta-anexo','legado-rascunho-b']),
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
  Object.keys(i.original.intencao.arquivos||{}).length||Object.keys(i.preparado?.sent||{}).length?'leva arquivo':'resultado desconhecido recente';};
 const porMotivo={};for(const r of semSaida)(porMotivo[motivo(r)]||=[]).push(r);
 for(const lista of Object.values(porMotivo))lista.sort();
 assert.deepEqual(porMotivo,{
  'gravado, aguardando leitura':['foto-v1','legado-tentativa-com-recibo','leitura-divergente','leitura-divergente-notificacao','recibo-lote-vazio'],
  'leva arquivo':['campo-parado-v7','campo-v3','comercial-v1','corr-anexo','foto-v2','recusa-anexo'],
  'resultado desconhecido recente':['desconhecido-rede','falha-429','pausa-versao','recusa-crm','recusa-indisponivel','recusa-notificacao','recusa-permissao','recusa-varios','reserva-abandonada','resposta-perdida','sessao-401','tempo-limite'],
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
 assert.deepEqual([...reenvioVersao.keys()].sort(),['recusa-indisponivel','recusa-notificacao','recusa-permissao','recusa-varios']);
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
  'pendente-config','pendente-ficha','pendente-meta-nova','pendente-remessa','preparacao-sem-rede','recusa-crm','recusa-indisponivel','recusa-notificacao','recusa-permissao','recusa-varios',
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
