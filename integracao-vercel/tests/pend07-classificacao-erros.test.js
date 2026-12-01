// PEND-07 (auditoria de 30/11/2026, A-fila seção 4 e B-validacao L10, L11 e L13):
// tabela de classificação de erros, um caso por linha, e o efeito de cada
// categoria nova na fila. Somente dados fictícios; nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {processarIntencao} from '../src/fila-intencoes.js';
import {classificarFalha,requerRevisaoFila,revisaoDeRecusa,orientacaoPendencia,atrasoFalhaVersao,legadoRecusadoSemErro,pausaDeVersao,LIMITE_PAUSA_VERSAO_MS} from '../src/estado-sincronizacao.js';
import {resumoDiagnostico,diagnosticoOperacao,VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const MAX=Number.MAX_SAFE_INTEGER;
const semRede=()=>{throw new Error('callback de rede não esperado neste teste');};
const opcoes=extra=>({conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,consultarRecibo:semRede,enviar:semRede,reler:semRede,...extra});
const passar=async(fila,extra)=>{try{return await processarIntencao(fila,opcoes(extra));}catch(e){return e;}};
const operacao=metaId=>({table:'metas',key:{id:metaId},changes:{titulo:'Depois'}});
const preparar=metaId=>async()=>({operacoes:[operacao(metaId)],antes:{},depois:{}});
// A lista de Pendências como a tela a desenha (mesmo componente, sem navegador).
async function desenharPendencias(pendencias){
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend07-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import Pendencias from './src/PendenciasSincronizacao.jsx';
    export const render=sync=>renderToStaticMarkup(<Pendencias sync={sync}/>);`,
   resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  return createRequire(import.meta.url)(arquivo).render({pendencias,erroGlobal:''});
 }finally{await rm(dir,{recursive:true,force:true});}
}

// Uma linha = um erro como o transporte o entrega = uma categoria.
const CLASSIFICACAO=[
 ['rede: TypeError de fetch',()=>new TypeError('fetch failed'),'transitoria'],
 ['tempo-limite do cliente (TimeoutError)',()=>new DOMException('tempo esgotado','TimeoutError'),'transitoria'],
 ['requisição interrompida (AbortError)',()=>new DOMException('interrompido','AbortError'),'transitoria'],
 ['tempo-limite do banco: 500 / 57014',()=>erroCom('canceling statement due to statement timeout',{status:500,code:'57014'}),'transitoria'],
 ['trava do banco: 500 / 55P03',()=>erroCom('lock not available',{status:500,code:'55P03'}),'transitoria'],
 ['erro interno: 500 / XX000',()=>erroCom('internal',{status:500,code:'XX000'}),'transitoria'],
 ['serialização: 500 / 40001',()=>erroCom('could not serialize',{status:500,code:'40001'}),'transitoria'],
 ['servidor indisponível: 503',()=>erroCom('Indisponível',{status:503}),'transitoria'],
 ['limite de requisições: 429',()=>erroCom('Muitas requisições',{status:429}),'transitoria'],
 ['sessão: 401',()=>erroCom('não autenticado',{status:401}),'sessao'],
 ['sessão: SESSAO_EXPIRADA',()=>erroCom('expirou',{code:'SESSAO_EXPIRADA'}),'sessao'],
 ['sessão: SESSAO_AUSENTE',()=>erroCom('ausente',{code:'SESSAO_AUSENTE'}),'sessao'],
 ['sessão: PGRST301',()=>erroCom('JWT',{code:'PGRST301'}),'sessao'],
 ['sessão: mensagem JWT expired',()=>erroCom('JWT expired',{status:400}),'sessao'],
 ['permissão: 403 / 42501',()=>erroCom('negado',{status:403,code:'42501'}),'permissao'],
 ['conflito de edição: 409 / PT409',()=>erroCom('Conflito',{status:409,code:'PT409'}),'conflito'],
 ['conflito de edição: 409 sem código',()=>erroCom('Conflito',{status:409}),'conflito'],
 ['chave estrangeira: 409 / 23503',()=>erroCom('violates foreign key constraint',{status:409,code:'23503'}),'validacao'],
 ['valor único repetido: 409 / 23505',()=>erroCom('duplicate key value violates unique constraint',{status:409,code:'23505'}),'validacao'],
 ['restrição de exclusão: 409 / 23001',()=>erroCom('restrict violation',{status:409,code:'23001'}),'validacao'],
 ['regra de campo: 400 / 23514',()=>erroCom('violates check constraint',{status:400,code:'23514'}),'validacao'],
 ['campo obrigatório: 400 / 23502',()=>erroCom('null value',{status:400,code:'23502'}),'validacao'],
 ['sobreposição: 400 / 23P01',()=>erroCom('conflicting key value violates exclusion constraint',{status:400,code:'23P01'}),'validacao'],
 ['regra de gatilho: 400 / P0001',()=>erroCom('Regra violada',{status:400,code:'P0001'}),'validacao'],
 ['valor malformado: 400 / 22P02',()=>erroCom('invalid input syntax',{status:400,code:'22P02'}),'validacao'],
 ['registro indisponível: 400 / P0001',()=>erroCom('Registro indisponível ou sem permissão: metas',{status:400,code:'P0001'}),'registro_indisponivel'],
 ['coluna ausente: 400 / 42703',()=>erroCom('column "nova" does not exist',{status:400,code:'42703'}),'versao'],
 ['função ausente: 404 / PGRST202',()=>erroCom('Could not find the function',{status:404,code:'PGRST202'}),'versao'],
 ['função ausente no banco: 404 / 42883',()=>erroCom('function public.integracao_gravar(jsonb, uuid) does not exist',{status:404,code:'42883'}),'versao'],
 // O mesmo SQLSTATE quando depende do dado enviado, não da versão: recusa do pedido.
 ['operador ausente para o dado: 404 / 42883',()=>erroCom('operator does not exist: json = json',{status:404,code:'42883'}),'validacao'],
 ['operador de igualdade não identificado: 404 / 42883',()=>erroCom('could not identify an equality operator for type json',{status:404,code:'42883'}),'validacao'],
 ['42883 sem texto: 404',()=>erroCom('',{status:404,code:'42883'}),'validacao'],
 ['tabela ausente no banco: 404 / 42P01',()=>erroCom('relation does not exist',{status:404,code:'42P01'}),'versao'],
 ['coluna ausente no cache: 400 / PGRST204',()=>erroCom('Could not find the column',{status:400,code:'PGRST204'}),'versao'],
 ['tabela ausente no cache: 404 / PGRST205',()=>erroCom('Could not find the table',{status:404,code:'PGRST205'}),'versao'],
 ['leitura divergente após recibo: 409',()=>erroCom('diverge',{status:409,code:'LEITURA_DIVERGENTE'}),'leitura'],
 ['preparação sem operações (local)',()=>erroCom('sem operações',{code:'INTENCAO_SEM_OPERACOES'}),'validacao'],
 ['cadastro local sem vínculo (local, 422)',()=>erroCom('sem vínculo',{status:422,code:'CADASTRO_LOCAL_SEM_VINCULO'}),'validacao'],
 ['armazenamento: QuotaExceededError',()=>new DOMException('cota','QuotaExceededError'),'armazenamento'],
 ['armazenamento: PERSISTENCIA_ABORTADA',()=>erroCom('abortada',{code:'PERSISTENCIA_ABORTADA'}),'armazenamento'],
];
for(const [nome,criar,categoria] of CLASSIFICACAO)test(`classificação — ${nome} → ${categoria}`,()=>{
 const direto=classificarFalha(criar());
 assert.equal(direto.categoria,categoria,JSON.stringify(direto));
 // O transporte pode embrulhar o erro original em `cause`.
 assert.equal(classificarFalha(new Error('embrulhado',{cause:criar()})).categoria,categoria);
});

// Efeito na fila de uma falha no ENVIO: estado, próxima tentativa e revisão.
const EFEITO_NO_ENVIO=[
 ['409 / PT409',{status:409,code:'PT409'},'bloqueado_conflito','nunca',true],
 ['409 / 23505',{status:409,code:'23505'},'bloqueado_validacao','nunca',true],
 ['409 / 23503',{status:409,code:'23503'},'bloqueado_validacao','nunca',true],
 ['400 / 23514',{status:400,code:'23514'},'bloqueado_validacao','nunca',true],
 ['400 / P0001',{status:400,code:'P0001'},'bloqueado_validacao','nunca',true],
 ['403 / 42501',{status:403,code:'42501'},'bloqueado_validacao','nunca',true],
 ['400 / 42703',{status:400,code:'42703'},'resultado_desconhecido','pausa_versao',false],
 ['404 / PGRST202',{status:404,code:'PGRST202'},'resultado_desconhecido','pausa_versao',false],
 ['500 / 57014',{status:500,code:'57014'},'resultado_desconhecido','recuo',false],
 ['503',{status:503},'resultado_desconhecido','recuo',false],
 ['429',{status:429},'falha_transitoria','recuo',false],
];
for(const [nome,props,estado,proxima,revisao] of EFEITO_NO_ENVIO)test(`efeito no envio — ${nome} → ${estado}, próxima tentativa: ${proxima}`,async()=>{
 const {fila,relogio,ler}=novaFila({aleatorio:()=>1});
 const item=await enfileirarMeta(fila),falha=erroCom('recusa fictícia',props);
 assert.equal(await passar(fila,{preparar:preparar(uuid(1)),enviar:async()=>{throw falha;}}),falha);
 const atual=ler(item.id),espera=atual.proximaTentativa-relogio.agora;
 assert.equal(atual.estado,estado);
 assert.equal(requerRevisaoFila(atual),revisao);
 // "Nunca": o pedido fica em revisão e não é reservado de novo, nem um dia depois.
 if(proxima==='nunca'){relogio.agora+=86400000;assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null);if(estado==='bloqueado_validacao')assert.equal(atual.proximaTentativa,MAX);}
 if(proxima==='recuo')assert.ok(espera>0&&espera<=300000,`recuo fora do intervalo: ${espera}`);
 if(proxima==='pausa_versao'){
  assert.equal(espera,60000,'primeira pausa por versão: 1 minuto');
  assert.deepEqual({categoria:atual.erro.categoria,rejeicaoConfirmada:atual.erro.rejeicaoConfirmada,versaoCliente:atual.erro.versaoCliente},{categoria:'versao',rejeicaoConfirmada:false,versaoCliente:VERSAO_CLIENTE});
 }
 assert.deepEqual(atual.payload,[operacao(uuid(1))],'o pedido enviado continua guardado');
 assert.equal(atual.pedido,item.id,'mesma identidade de pedido');
 await fila.fechar();
});

test('23505 e 23503 deixam de abrir a tela de conflito: texto próprio, inclusive para item gravado como conflito pelo cliente antigo',()=>{
 const novo=codigo=>({estado:'bloqueado_validacao',enviadoEm:1,erro:{status:409,codigo,categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}});
 const antigo=codigo=>({estado:'bloqueado_conflito',enviadoEm:1,erro:{status:409,codigo,categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}});
 for(const item of [novo('23505'),antigo('23505')]){assert.match(orientacaoPendencia(item),/mesmo valor único/);assert.doesNotMatch(orientacaoPendencia(item),/Compare a base original/);}
 for(const item of [novo('23503'),antigo('23503')])assert.match(orientacaoPendencia(item),/registro que não existe mais/);
 // O conflito de edição de verdade continua com a comparação de três versões.
 assert.match(orientacaoPendencia({estado:'bloqueado_conflito',enviadoEm:1,erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}}),/Compare a base original/);
 assert.equal(revisaoDeRecusa(novo('23505')),true,'recusa comprovada continua em revisão');
});

test('falha de versão: pausa crescente de 1 a 30 minutos, nunca bloqueio nem revisão, e o mesmo pedido volta pela consulta do recibo',async()=>{
 const {fila,relogio,ler}=novaFila();
 const item=await enfileirarMeta(fila),falha=()=>erroCom('column "nova" does not exist',{status:400,code:'42703'});
 const esperas=[];let envios=0,consultas=0;
 for(let n=0;n<8;n++){
  await passar(fila,{preparar:preparar(uuid(1)),consultarRecibo:async()=>{consultas++;return null;},enviar:async()=>{envios++;throw falha();}});
  const atual=ler(item.id);
  assert.equal(atual.estado,'resultado_desconhecido');assert.notEqual(atual.proximaTentativa,MAX);assert.equal(requerRevisaoFila(atual),false);
  esperas.push((atual.proximaTentativa-relogio.agora)/60000);
  // Foco, reconexão e o relógio de 120 s não encurtam a pausa por versão.
  assert.equal(await fila.retomarTransitorias(CONTA),0);
  assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null,'pedido em pausa não é reservado antes do prazo');
  relogio.agora=atual.proximaTentativa;
 }
 assert.deepEqual(esperas,[1,2,4,8,16,30,30,30]);
 assert.deepEqual([1,2,3,6,7,50].map(atrasoFalhaVersao),[60000,120000,240000,1800000,1800000,1800000]);
 assert.equal(envios,8);assert.equal(consultas,7,'todo reenvio é precedido pela consulta do recibo do mesmo pedido');
 // A versão do sistema foi corrigida no servidor: a tentativa seguinte conclui sem ação do usuário.
 const recibo={protocoloRecibo:1,pedido:item.id,confirmadoEm:'2026-11-30T00:00:00Z',aliases:{},resultados:[{indice:0,tipo:'registro',tabela:'metas',chave:{id:uuid(1)},removido:false,disponivel:true,versao:'1'.repeat(32),canonico:{id:uuid(1),titulo:'Depois'}}]};
 let aceito=null;
 const fim=await passar(fila,{consultarRecibo:async()=>null,enviar:async i=>{aceito=i.pedido;return recibo;},reler:async()=>{}});
 assert.equal(aceito,item.id);
 assert.equal(fim?.estado,'confirmado',fim instanceof Error?fim.message:JSON.stringify(fim));
 await fila.fechar();
});

test('falha de versão antes do envio (leitura da preparação): o pedido continua pendente, sem payload e sem bloqueio',async()=>{
 const {fila,relogio,ler}=novaFila();
 const item=await enfileirarMeta(fila);
 await passar(fila,{preparar:async()=>{throw erroCom('Could not find the function',{status:404,code:'PGRST202'});}});
 const atual=ler(item.id);
 assert.equal(atual.estado,'pendente_local');assert.equal(atual.payload,undefined);assert.equal(atual.enviadoEm,undefined);
 assert.equal(atual.proximaTentativa-relogio.agora,60000);assert.equal(atual.erro.categoria,'versao');assert.equal(requerRevisaoFila(atual),false);
 await fila.fechar();
});

test('42883 que depende do dado é recusa: vai para revisão, pode ser descartado e libera o seguinte; o que o cliente antigo deixou em revisão não é reaberto',async()=>{
 const operador=()=>erroCom('could not identify an equality operator for type json',{status:404,code:'42883'});
 const {fila,abrir,relogio,ler,editar}=novaFila();
 const item=await enfileirarMeta(fila,{para:'Um'}),seguinte=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 let envios=0;
 await passar(fila,{preparar:preparar(uuid(1)),enviar:async()=>{envios++;throw operador();}});
 let atual=ler(item.id);
 assert.deepEqual([atual.estado,atual.proximaTentativa,atual.erro.categoria,revisaoDeRecusa(atual),requerRevisaoFila(atual),pausaDeVersao(atual)],['bloqueado_validacao',MAX,'validacao',true,true,false]);
 relogio.agora+=86400000;assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null,'sem reenvio a cada 30 minutos');
 await fila.fechar();
 // O mesmo item gravado por um cliente anterior (sem o texto do servidor): continua em revisão ao abrir.
 editar(item.id,i=>{i.erro={status:404,codigo:'42883',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'};});
 const antes=ler(item.id),nova=abrir();await nova.listar(CONTA);
 assert.deepEqual(ler(item.id),antes);assert.equal(revisaoDeRecusa(ler(item.id)),true);
 await nova.aceitarRemoto(CONTA,item.id);
 assert.equal((await nova.reservar(CONTA,{dono:'outro'}))?.id,seguinte.id,'descartado o recusado, o seguinte do mesmo registro anda');
 assert.equal(envios,1);
 await nova.fechar();
});

test('pausa por versão tem saída: a mesma falha por 3 dias devolve o pedido à revisão, descartável; outro build tenta mais uma vez',async()=>{
 const {fila,abrir,relogio,ler,editar}=novaFila();
 const item=await enfileirarMeta(fila,{para:'Um'}),seguinte=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 const coluna=()=>erroCom('column "nova" does not exist',{status:400,code:'42703'});
 let envios=0,consultas=0;const inicio=relogio.agora;
 const servidor={preparar:preparar(uuid(1)),consultarRecibo:async()=>{if(++consultas%7===3)throw new TypeError('fetch failed');return null;},enviar:async()=>{envios++;throw coluna();}};
 let atual;
 for(let n=0;n<1000;n++){
  await passar(fila,servidor);atual=ler(item.id);
  if(atual.proximaTentativa===MAX)break;
  assert.equal(requerRevisaoFila(atual),false);assert.ok(relogio.agora-inicio<LIMITE_PAUSA_VERSAO_MS,'a pausa passou do limite sem sair');
  relogio.agora=atual.proximaTentativa;
 }
 // Falhas de rede no meio (consulta do recibo) não recomeçam a contagem.
 assert.ok(relogio.agora-inicio>=LIMITE_PAUSA_VERSAO_MS&&relogio.agora-inicio<LIMITE_PAUSA_VERSAO_MS+3600000,'saiu '+(relogio.agora-inicio)/3600000+' h depois');
 assert.deepEqual([atual.estado,atual.erro.codigo,atual.erro.categoria,atual.erro.versaoEsgotada,atual.erro.rejeicaoConfirmada,atual.erro.versaoCliente],['bloqueado_validacao','42703','validacao',true,true,VERSAO_CLIENTE]);
 assert.deepEqual([pausaDeVersao(atual),requerRevisaoFila(atual),revisaoDeRecusa(atual),atual.pedido],[false,true,true,item.id]);
 assert.deepEqual(atual.payload,[operacao(uuid(1))],'o pedido continua guardado');
 assert.match(orientacaoPendencia(atual),/versões diferentes do sistema por vários dias/);assert.match(orientacaoPendencia(atual),/refazer ou descartar/);
 assert.ok(envios>100);
 // Mesmo build: abrir a fila não devolve o item à pausa.
 await fila.fechar();let nova=abrir();await nova.listar(CONTA);
 assert.deepEqual(ler(item.id),atual);assert.equal(await nova.reservar(CONTA,{dono:'outro'}),null);
 await nova.fechar();
 // Outro build do aplicativo: uma tentativa, pela consulta do recibo; a mesma falha volta direto à revisão.
 editar(item.id,i=>{i.erro.versaoCliente='build-anterior';});
 nova=abrir();const enviosAntes=envios;
 await passar(nova,servidor);
 assert.equal(envios,enviosAntes+1);
 assert.deepEqual([ler(item.id).estado,ler(item.id).proximaTentativa,ler(item.id).erro.versaoEsgotada,ler(item.id).erro.versaoCliente],['bloqueado_validacao',MAX,true,VERSAO_CLIENTE]);
 assert.equal(await passar(nova,servidor),null);
 // A saída: descartar a alteração libera o seguinte do mesmo registro.
 await nova.aceitarRemoto(CONTA,item.id);
 assert.equal((await nova.reservar(CONTA,{dono:'outro'}))?.id,seguinte.id);
 await nova.fechar();
});

test('pausa por versão: a contagem do limite recomeça com outro código e não vale para gravação que já tem recibo',async()=>{
 const {fila,relogio,ler,editar}=novaFila();
 const item=await enfileirarMeta(fila);
 const falhar=codigo=>passar(fila,{preparar:preparar(uuid(1)),consultarRecibo:async()=>null,enviar:async()=>{throw erroCom('column does not exist',{status:400,code:codigo});}});
 await falhar('42703');assert.equal(ler(item.id).versaoDesde,relogio.agora);
 relogio.agora+=LIMITE_PAUSA_VERSAO_MS-1000;
 await falhar('PGRST204');
 assert.deepEqual([ler(item.id).estado,ler(item.id).versaoCodigo,ler(item.id).versaoDesde],['resultado_desconhecido','PGRST204',relogio.agora]);
 relogio.agora+=LIMITE_PAUSA_VERSAO_MS;
 // Com recibo só a leitura falha: nada a refazer nem a descartar, a pausa continua.
 editar(item.id,i=>{i.estado='confirmado_aguardando_leitura';i.recibo={aliases:{}};i.proximaTentativa=0;});
 await passar(fila,{consultarRecibo:async()=>({aliases:{}}),reler:async()=>{throw erroCom('Could not find the column',{status:400,code:'PGRST204'});}});
 assert.deepEqual([ler(item.id).estado,ler(item.id).erro.categoria,ler(item.id).proximaTentativa<MAX,requerRevisaoFila(ler(item.id))],['confirmado_aguardando_leitura','versao',true,false]);
 await fila.fechar();
});

test('pausa por versão: falhas de rede anteriores não fazem a primeira pausa começar em 30 minutos',async()=>{
 const {fila,relogio,ler}=novaFila();
 const item=await enfileirarMeta(fila);
 for(let n=0;n<8;n++){await passar(fila,{preparar:async()=>{throw new TypeError('fetch failed');}});relogio.agora=ler(item.id).proximaTentativa;}
 assert.equal(ler(item.id).falhas,8);
 const esperas=[];
 for(let n=0;n<3;n++){
  await passar(fila,{preparar:preparar(uuid(1)),consultarRecibo:async()=>null,enviar:async()=>{throw erroCom('column "nova" does not exist',{status:400,code:'42703'});}});
  esperas.push((ler(item.id).proximaTentativa-relogio.agora)/60000);relogio.agora=ler(item.id).proximaTentativa;
 }
 assert.deepEqual(esperas,[1,2,4]);assert.deepEqual([ler(item.id).falhas,ler(item.id).falhasVersao],[11,3]);
 await fila.fechar();
});

test('falha de versão: o pedido seguinte do mesmo registro continua esperando o anterior (ordem preservada)',async()=>{
 const {fila,relogio,ler}=novaFila();
 const primeiro=await enfileirarMeta(fila,{para:'Um'}),segundo=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 await passar(fila,{preparar:preparar(uuid(1)),enviar:async()=>{throw erroCom('column does not exist',{status:400,code:'42703'});}});
 assert.equal(ler(primeiro.id).erro.categoria,'versao');
 assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null,'o sucessor não passa na frente do pedido em pausa');
 assert.equal(ler(segundo.id).estado,'pendente_local');
 relogio.agora=ler(primeiro.id).proximaTentativa;
 assert.equal((await fila.reservar(CONTA,{dono:'outro'})).id,primeiro.id,'no fim da pausa o primeiro volta antes do sucessor');
 await fila.fechar();
});

test('falha de versão: retoma sozinha ao abrir a fila em outra versão do sistema; na mesma versão continua em pausa',async()=>{
 const {fila,abrir,relogio,ler,editar}=novaFila();
 const item=await enfileirarMeta(fila);
 await passar(fila,{preparar:preparar(uuid(1)),enviar:async()=>{throw erroCom('column does not exist',{status:400,code:'42703'});}});
 const pausado=ler(item.id);
 await fila.fechar();
 const mesma=abrir();
 assert.equal(await mesma.reservar(CONTA,{dono:'consumidor-teste'}),null,'mesma versão: a pausa continua');
 assert.deepEqual(ler(item.id),pausado,'abrir a fila na mesma versão não muda o item');
 await mesma.fechar();
 // O aparelho foi atualizado: a falha foi registrada por outra versão do sistema.
 editar(item.id,i=>{i.erro.versaoCliente='versao-anterior';});
 const nova=abrir();
 const reservado=await nova.reservar(CONTA,{dono:'consumidor-teste'});
 assert.equal(reservado?.id,item.id,'versão diferente: o pedido volta a ser elegível sem ação do usuário');
 assert.equal(reservado.pedido,item.id);assert.deepEqual(reservado.payload,pausado.payload);assert.deepEqual(reservado.original,pausado.original);
 assert.equal(reservado.fase,'recibo','pedido já enviado consulta o recibo antes de reenviar');
 assert.equal(reservado.erro.versaoCliente,VERSAO_CLIENTE);
 assert.ok(relogio.agora<pausado.proximaTentativa,'retomou antes do fim da pausa');
 await nova.fechar();
});

test('falha de versão gravada como bloqueio pelo cliente antigo é rearmada uma única vez; recusa de regra não é tocada',async()=>{
 const {fila,abrir,relogio,ler,editar}=novaFila();
 const antigo=await enfileirarMeta(fila,{metaId:uuid(20)}),semEnvio=await enfileirarMeta(fila,{metaId:uuid(21)}),regra=await enfileirarMeta(fila,{metaId:uuid(22)});
 const payload=[operacao(uuid(20))];
 editar(antigo.id,i=>{Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',payload,preparado:{antes:{},depois:{}},enviadoEm:relogio.agora-1000,tentativas:1,tentativasTotais:1,falhas:1,proximaTentativa:MAX,
  erro:{status:400,codigo:'42703',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}});});
 editar(semEnvio.id,i=>{Object.assign(i,{estado:'bloqueado_validacao',fase:'preparacao',falhas:1,proximaTentativa:MAX,erro:{status:404,codigo:'PGRST202',categoria:'validacao',rejeicaoConfirmada:true,fase:'preparacao'}});});
 editar(regra.id,i=>{Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',payload:[operacao(uuid(22))],preparado:{antes:{},depois:{}},enviadoEm:relogio.agora-1000,tentativas:1,tentativasTotais:1,falhas:1,proximaTentativa:MAX,
  // PEND-09: recusa vista por este build; o reenvio por versão só vem com outro build.
  erro:{status:400,codigo:'P0001',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'},reenvioVersao:{versao:VERSAO_CLIENTE}});});
 const regraAntes=ler(regra.id),originalAntes=ler(antigo.id).original;
 await fila.fechar();
 const reaberta=abrir();await reaberta.listar(CONTA);
 const a=ler(antigo.id),s=ler(semEnvio.id);
 assert.deepEqual([a.estado,a.proximaTentativa,a.erro.categoria,a.erro.rejeicaoConfirmada],['resultado_desconhecido',relogio.agora,'versao',false]);
 assert.deepEqual([a.pedido,a.payload,a.original,a.tentativas],[antigo.id,payload,originalAntes,1],'identidade, payload, original e contadores preservados');
 assert.deepEqual([s.estado,s.proximaTentativa,s.erro.categoria],['pendente_local',relogio.agora,'versao']);
 assert.deepEqual(ler(regra.id),regraAntes,'recusa de regra (P0001) continua em revisão');
 await reaberta.fechar();
 // Idempotente: abrir de novo não muda nada.
 const outra=abrir();await outra.listar(CONTA);
 assert.deepEqual(ler(antigo.id),a);assert.deepEqual(ler(semEnvio.id),s);
 const reservado=await outra.reservar(CONTA,{dono:'consumidor-teste'});
 assert.equal(reservado.id,antigo.id);assert.equal(reservado.fase,'recibo','o pedido já enviado passa pela consulta do recibo');
 await outra.fechar();
});

test('falha de versão: um aviso único, texto próprio e nenhum pedido de revisão',()=>{
 const pausado=n=>({id:'v'+n,estado:'resultado_desconhecido',proximaTentativa:Date.now()+60000,falhas:1,erro:{status:400,codigo:'42703',categoria:'versao',rejeicaoConfirmada:false,fase:'envio'},original:{modulo:'metas',intencao:{edicoes:[]}}});
 const aviso=avisoAguardandoEnvio([pausado(1),pausado(2),pausado(3)]);
 assert.match(aviso,/^3 alterações guardadas neste aparelho/);
 assert.equal(aviso.match(/versões diferentes/g)?.length,1,'um aviso para a fila inteira');
 assert.match(aviso,/recomeça sozinho depois dela\. Se aparecer um aviso de nova versão, atualize o aplicativo/);
 assert.doesNotMatch(avisoAguardandoEnvio([{...pausado(1),erro:{status:503,codigo:'TRANSPORTE',categoria:'transitoria'}}]),/versões diferentes/);
 assert.match(avisoAguardandoEnvio([pausado(1)],{online:false}),/Sem internet/);
 assert.match(orientacaoPendencia(pausado(1)),/versões diferentes/);
 assert.match(orientacaoPendencia(pausado(1)),/será enviada sozinha depois da atualização\. Se aparecer um aviso de nova versão, atualize o aplicativo/);
 assert.equal(requerRevisaoFila(pausado(1)),false);
});

test('falha de versão na lista de Pendências: rótulo próprio, sem botões de revisão da fila',async()=>{
 const pausado={id:uuid(1),estado:'resultado_desconhecido',tentativas:1,falhas:1,proximaTentativa:Date.now()+60000,erro:{status:400,codigo:'42703',categoria:'versao',rejeicaoConfirmada:false,fase:'envio'},original:{modulo:'metas',intencao:{edicoes:[]}}};
 const html=await desenharPendencias([pausado]);
 assert.match(html,/Aguardando atualização do sistema/);assert.match(html,/será enviada sozinha depois da atualização/);
 // O aviso único do topo é o de avisoAguardandoEnvio (teste acima); sem sessão, como aqui, vale o aviso de sessão.
 assert.equal(html.match(/alteração guardada neste aparelho ainda não foi confirmada/g)?.length,1);
 assert.doesNotMatch(html,/Resultado desconhecido|Retomar tentativas automáticas|Campos ou vínculos/);
});

test('tempo-limite do banco repetido no envio: teto de reenvios, relato próprio e nenhuma revisão do usuário',async()=>{
 const {fila,relogio,ler}=novaFila({aleatorio:()=>1});
 const item=await enfileirarMeta(fila),inicio=relogio.agora;
 let envios=0;
 const ciclo=()=>passar(fila,{preparar:preparar(uuid(1)),consultarRecibo:async()=>null,enviar:async()=>{envios++;throw erroCom('canceling statement due to statement timeout',{status:500,code:'57014'});}});
 // Até o teto: recuo normal (2 s dobrando até 5 min).
 for(let n=0;n<40&&!ler(item.id)?.erro?.tempoLimiteRepetido;n++){
  if(n)relogio.agora=ler(item.id).proximaTentativa;
  await ciclo();
  const atual=ler(item.id);
  assert.equal(atual.estado,'resultado_desconhecido');assert.equal(requerRevisaoFila(atual),false);assert.notEqual(atual.proximaTentativa,MAX);
 }
 const noTeto=ler(item.id);
 assert.equal(noTeto.erro.tempoLimiteRepetido,true,'o teto não foi atingido em 40 envios');
 assert.ok(envios>=5&&envios<=12,`envios até o teto: ${envios}`);
 assert.ok(relogio.agora-inicio>=600000,'o teto exige pelo menos 10 minutos de repetição');
 assert.equal(noTeto.proximaTentativa-relogio.agora,3600000,'depois do teto: uma tentativa por hora');
 assert.deepEqual([noTeto.erro.categoria,noTeto.erro.codigo,noTeto.erro.rejeicaoConfirmada],['transitoria','57014',false]);
 // Foco, reconexão e o relógio de 120 s não encurtam a espera depois do teto.
 relogio.agora+=120000;
 assert.equal(await fila.retomarTransitorias(CONTA),0);
 assert.equal(ler(item.id).proximaTentativa,noTeto.proximaTentativa);
 assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null);
 // Seis horas depois do teto: seis envios (antes, um a cada 5 minutos ou menos, sem fim).
 const antes=envios;
 for(let n=0;n<6;n++){relogio.agora=ler(item.id).proximaTentativa;await ciclo();}
 assert.equal(envios-antes,6);
 const depois=ler(item.id);
 assert.equal(depois.estado,'resultado_desconhecido');assert.equal(requerRevisaoFila(depois),false);assert.equal(depois.proximaTentativa-relogio.agora,3600000);
 // Relato ao diagnóstico com código próprio; texto sem pedir revisão.
 assert.deepEqual(resumoDiagnostico([depois]),[{estado:'resultado_desconhecido',modulo:'metas',codigo:'TLREP',quantidade:1}]);
 assert.equal(diagnosticoOperacao(depois,relogio.agora,[depois]).codigo,'TLREP');
 assert.match(orientacaoPendencia(depois),/demorou além do limite/);assert.match(orientacaoPendencia(depois),/Nenhuma revisão é necessária/);
 // A retomada explícita do usuário continua disponível e zera o teto.
 const retomado=await fila.retomar(CONTA,item.id);
 assert.deepEqual([retomado.proximaTentativa,retomado.repeticoesEnvio,retomado.estado],[0,0,'resultado_desconhecido']);
 await fila.fechar();
});

test('tempo-limite do banco isolado (menos de 5 repetições ou menos de 10 minutos) segue o recuo normal, e outro erro zera a contagem',async()=>{
 const {fila,relogio,ler}=novaFila({aleatorio:()=>1});
 const item=await enfileirarMeta(fila);
 const ciclo=props=>passar(fila,{preparar:preparar(uuid(1)),consultarRecibo:async()=>null,enviar:async()=>{throw erroCom('falha',props);}});
 for(let n=0;n<4;n++){await ciclo({status:500,code:'57014'});relogio.agora=ler(item.id).proximaTentativa;}
 assert.equal(ler(item.id).repeticoesEnvio,4);assert.equal(ler(item.id).erro.tempoLimiteRepetido,undefined);
 await ciclo({status:503});
 assert.equal(ler(item.id).repeticoesEnvio,0,'um erro diferente interrompe a sequência');
 // Trava do banco (55P03) entra na mesma regra de teto.
 for(let n=0;n<40&&!ler(item.id).erro.tempoLimiteRepetido;n++){relogio.agora=ler(item.id).proximaTentativa;await ciclo({status:500,code:'55P03'});}
 assert.equal(ler(item.id).erro.tempoLimiteRepetido,true);assert.equal(requerRevisaoFila(ler(item.id)),false);
 await fila.fechar();
});

test('tempo-limite repetido na lista de Pendências: não é mostrado como conexão instável e mantém a retomada manual',async()=>{
 const noTeto={id:uuid(1),estado:'resultado_desconhecido',tentativas:10,falhas:10,proximaTentativa:Date.now()+3600000,payload:[operacao(uuid(1))],enviadoEm:1,erro:{status:500,codigo:'57014',categoria:'transitoria',rejeicaoConfirmada:false,fase:'envio',tempoLimiteRepetido:true},original:{modulo:'metas',intencao:{edicoes:[]}}};
 const html=await desenharPendencias([noTeto]);
 assert.match(html,/Banco demorando — nova tentativa em cerca de 1 hora/);assert.match(html,/demorou além do limite/);assert.match(html,/Revisar esta alteração/);
 assert.doesNotMatch(html,/conexão com o servidor está instável|Retomar tentativas automáticas/);
 // Falha transitória comum com muitas tentativas continua como "atrasado".
 const atrasado={...noTeto,erro:{status:503,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'envio'},proximaTentativa:Date.now()+60000};
 assert.match(await desenharPendencias([atrasado]),/atrasado \(tentando novamente automaticamente\)/);
});

// Um apelido por linha: código local guardado no item → código de 5 caracteres
// aceito pelo validador do servidor (^[0-9A-Z]{5}$). Antes, todos viravam OUTRO.
const APELIDOS=[
 ['CLIENTE_SEM_VINCULO_CANONICO','SVINC'],
 ['INTENCAO_SEM_OPERACOES','SEMOP'],
 ['CADASTRO_LOCAL_SEM_VINCULO','LOCSV'],
 ['MUNICIPIO_NAO_ENCONTRADO','MUNNE'],
 ['EDICAO_LOCAL_INVALIDA','EDINV'],
 ['RECIBO_INCONCLUSIVO','RECIN'],
 ['RECIBO_INVALIDO','RECIV'],
 ['CAMPO_COPIA_LEITURA_INCONCLUSIVA','CAMLI'],
 ['CAMPO_COPIA_COM_DEPENDENTES','CAMDP'],
 ['REVISAO_NECESSARIA','REVNE'],
 ['CLIENTE_INDISPONIVEL','CLIND'],
 ['CARGA_ALTERADA','CARAL'],
 ['STORAGE_READ','STORD'],
 ['STORAGE_UPLOAD','STOUP'],
 ['PGRST202','PG202'],
 ['PGRST204','PG204'],
 ['PGRST116','PG116'],
];
for(const [bruto,apelido] of APELIDOS)test(`diagnóstico — ${bruto} é relatado como ${apelido}, não como OUTRO`,()=>{
 assert.match(apelido,/^[0-9A-Z]{5}$/);
 const item={id:uuid(1),pedido:uuid(1),estado:'bloqueado_validacao',original:{modulo:'processos'},erro:{codigo:bruto,categoria:'validacao',status:422}};
 assert.deepEqual(resumoDiagnostico([item]),[{estado:'bloqueado_validacao',modulo:'processos',codigo:apelido,quantidade:1}]);
 assert.equal(diagnosticoOperacao(item,0,[item]).codigo,apelido);
});
test('diagnóstico — apelidos são únicos e não repetem classe de SQLSTATE; código desconhecido continua OUTRO',()=>{
 const apelidos=APELIDOS.map(a=>a[1]);
 assert.equal(new Set(apelidos).size,apelidos.length);
 for(const a of apelidos)assert.doesNotMatch(a,/^(\d|0[A-Z]|2[BDF]|3[BDF]|F0|HV|P0|PT|XX)/,`${a} parece um SQLSTATE`);
 const relato=bruto=>resumoDiagnostico([{estado:'bloqueado_validacao',original:{modulo:'processos'},erro:{codigo:bruto}}])[0].codigo;
 for(const bruto of ['Um código privado','constructor','toString','InvalidJWT','PGRST20X'])assert.equal(relato(bruto),'OUTRO');
 for(const bruto of ['23514','P0001','PT409','42703','TRANSPORTE','LEITURA_DIVERGENTE'])assert.equal(relato(bruto),bruto,'códigos já aceitos não mudam');
});

test('rascunho antigo recusado sem erro guardado: código próprio (LEGAD) e texto que não promete nova tentativa',()=>{
 // Único caminho: importação do protocolo 1 marcada como rejeitada (fila-intencoes, `legado.rejeitada`).
 const legado={id:uuid(1),pedido:uuid(1),estado:'bloqueado_validacao',tentativas:0,proximaTentativa:0,payload:[operacao(uuid(1))],preparado:{antes:{},depois:{}},original:{modulo:'metas',intencao:{edicoes:[]}}};
 assert.equal(legadoRecusadoSemErro(legado),true);
 assert.deepEqual(resumoDiagnostico([legado]),[{estado:'bloqueado_validacao',modulo:'metas',codigo:'LEGAD',quantidade:1}]);
 assert.equal(diagnosticoOperacao(legado,0,[legado]).codigo,'LEGAD');
 const texto=orientacaoPendencia(legado);
 assert.match(texto,/rascunho antigo/i);assert.match(texto,/não será reenviado/);assert.match(texto,/descarte/);
 assert.doesNotMatch(texto,/tentadas novamente/,'o texto antigo prometia nova tentativa, o que é falso para este item');
 // Item comum sem erro continua SEM_ERRO e com o texto de espera.
 const pendente={...legado,estado:'pendente_local',payload:undefined};
 assert.equal(legadoRecusadoSemErro(pendente),false);
 assert.equal(resumoDiagnostico([pendente])[0].codigo,'SEM_ERRO');
 assert.match(orientacaoPendencia(pendente),/tentadas novamente/);
 assert.equal(legadoRecusadoSemErro({...legado,erro:{codigo:'P0001'}}),false);
});

test('a migração do protocolo 1 marcada como rejeitada é relatada como LEGAD desde a criação',async()=>{
 const {fila,ler}=novaFila();
 const id=crypto.randomUUID(),metaId=uuid(40);
 await fila.enfileirar({conta:CONTA,id,unidade:JSON.stringify(['metas',metaId]),modulo:'metas',operacoes:[operacao(metaId)],base:{},intencao:{edicoes:[],arquivos:{}},legado:{before:{},after:{},rejeitada:true}});
 const item=ler(id);
 assert.equal(item.estado,'bloqueado_validacao');assert.equal(item.erro,undefined,'o formato gravado não muda');
 assert.equal(resumoDiagnostico([item])[0].codigo,'LEGAD');
 assert.equal(await fila.reservar(CONTA,{dono:'consumidor-teste'}),null,'continua fora de qualquer tentativa automática');
 await fila.fechar();
});

test('módulo notificacoes continua relatado como "outros" até o SQL preparado ser aplicado',()=>{
 // supabase/migrations/20261130232806_diagnostico_modulo_notificacoes.sql
 // O validador em produção recusa o relato inteiro se receber um módulo fora da lista.
 const item={estado:'pendente_local',original:{modulo:'notificacoes'}};
 assert.deepEqual(resumoDiagnostico([item]),[{estado:'pendente_local',modulo:'outros',codigo:'SEM_ERRO',quantidade:1}]);
});
