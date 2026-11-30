// Fase 0 das pendências de 30/11/2026: o que só aparece com as frentes juntas.
// (a) PEND-02 (recibo não segura) com PEND-04 (leitura divergente segue sendo
//     conferida) e PEND-03 (recibo local de lote vazio);
// (b) PEND-06 (passagem no vencimento real) com a espera longa do PEND-04, a
//     pausa do PEND-07 e o rearme do PEND-01;
// (c) PEND-07 (retomada quando a versão muda) com o identificador real do PEND-05;
// (d) a recarga automática do PEND-05 diante dos estados novos das outras frentes.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {processarIntencao} from '../src/fila-intencoes.js';
import {atrasoProximaPassagem,PISO_PASSAGEM_MS} from '../src/agenda-passagem.js';
import {classificarFalha,requerRevisaoFila,leituraDivergenteComRecibo,reciboLiberaSeguintes,motivoEspera,terminal,pausaDeVersao,
 podeRetomarFalhaVersao,ESPERA_RELEITURA_LONGA_MS,VERSAO_REGRAS_STATUS_CRM} from '../src/estado-sincronizacao.js';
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
