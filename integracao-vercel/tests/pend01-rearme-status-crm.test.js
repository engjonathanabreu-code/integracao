// PEND-01 (fila): rearme, por versão da regra, do pedido de ficha recusado pelo
// espelho do status do CRM (23514 integracao_crm_cards_status_check, 23502, P0001).
// Somente dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {classificarFalha,podeRearmarStatusCrm,marcarStatusCrmRearmado,VERSAO_REGRAS_STATUS_CRM,JANELA_REARME_P0001_MS} from '../src/estado-sincronizacao.js';
import {VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';

const MAX=Number.MAX_SAFE_INTEGER,REGRA='integracao_crm_cards_status_check';
const sessao={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null};
const recusa=()=>erroCom('new row for relation "integracao_crm_cards" violates check constraint "'+REGRA+'"',{code:'23514',status:400});
const ficha=(n,status='Cliente Ativo')=>[
 {table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(n)},expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:status}},updated_at:'2026-11-30T12:00:00.000Z'}},
 {table:'integracao_auditoria',key:{colecao:'auditoria',registro_id:uuid(n+100)},insert:true,changes:{dados:{id:uuid(n+100),acao:'Cadastro alterado'}}}];
const enfileirarFicha=(fila,n=1,operacoes=ficha(n))=>fila.enfileirar({conta:CONTA,unidade:JSON.stringify(['processos',uuid(n)]),recursos:[JSON.stringify(['processos',uuid(n)])],
 modulo:'processos',operacoes,base:{},intencao:{edicoes:[],arquivos:{}}});
// Estado deixado por registrarFalha depois da recusa comprovada no envio.
// (PEND-09: com o build que viu a recusa, que por isso não ganha o reenvio por versão.)
const recusado=(i,extra={})=>Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',reenvioVersao:{versao:VERSAO_CLIENTE},payload:structuredClone(i.original.operacoes),preparado:{antes:{},depois:{},sent:{}},
 tentativas:1,tentativasTotais:1,falhas:1,falhouEm:900_000,enviadoEm:900_000,proximaTentativa:MAX,erro:{...classificarFalha(recusa()),rejeicaoConfirmada:true,fase:'envio'}},extra);

test('a recusa do espelho é classificada com a regra usada pelo rearme',()=>{
 assert.deepEqual(classificarFalha(recusa()),{status:400,codigo:'23514',categoria:'validacao',regra:REGRA});
});

test('SQL ainda não aplicado: a recusa do próprio espelho devolve o rearme; uma tentativa por abertura, sem laço, e passa depois do SQL',async()=>{
 const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0),seguinte=await enfileirarFicha(f0);
 await editar(it.id,i=>recusado(i));await f0.fechar();
 let fila=abrir();await fila.listar(CONTA);
 let d=await ler(it.id);
 assert.deepEqual([d.estado,d.statusCrmRegrasVersao,d.id,d.pedido,d.proximaTentativa<MAX,d.tentativas],['resultado_desconhecido',VERSAO_REGRAS_STATUS_CRM,it.id,it.id,true,1]);
 assert.deepEqual(d.payload,it.original.operacoes,'o payload fixado não muda');
 assert.equal(d.checksum,it.checksum);assert.deepEqual(d.original,it.original);
 const passos=[];let sqlAplicado=false;
 const opcoes={...sessao,preparar:async()=>assert.fail('não prepara de novo'),
  consultarRecibo:async i=>{passos.push('recibo:'+i.pedido);return null;},enviar:async i=>{passos.push('envio:'+i.pedido);if(!sqlAplicado)throw recusa();return {aliases:{}};},reler:async()=>{}};
 // Aplicativo publicado antes do SQL do espelho: o servidor recusa de novo.
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'23514'});
 assert.deepEqual(passos,['recibo:'+it.id,'envio:'+it.id]);
 d=await ler(it.id);
 assert.deepEqual([d.estado,d.proximaTentativa,d.erro.regra,d.tentativas],['bloqueado_validacao',MAX,REGRA,2]);
 assert.equal(d.statusCrmRegrasVersao,undefined,'a recusa do próprio espelho prova que o SQL não entrou: a tentativa não foi gasta');
 // Na mesma abertura não há outra tentativa: sem laço de reenvio.
 assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,'o pedido seguinte da mesma ficha continua aguardando');
 await fila.listar(CONTA);await fila.retomarTransitorias(CONTA);
 assert.equal((await ler(it.id)).estado,'bloqueado_validacao');
 assert.equal(await processarIntencao(fila,opcoes),null);assert.equal(passos.length,2);
 // Outra abertura, SQL ainda não aplicado: uma tentativa, e só uma.
 await fila.fechar();fila=abrir();await fila.listar(CONTA);
 assert.equal((await ler(it.id)).estado,'resultado_desconhecido');
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'23514'});
 assert.equal(await processarIntencao(fila,opcoes),null);
 assert.deepEqual(passos.slice(2),['recibo:'+it.id,'envio:'+it.id]);
 assert.equal((await ler(seguinte.id)).estado,'pendente_local');
 // O SQL é aplicado à noite; na abertura seguinte o mesmo pedido passa e libera o seguinte.
 sqlAplicado=true;
 await fila.fechar();fila=abrir();
 assert.deepEqual([(await processarIntencao(fila,opcoes)).id,(await processarIntencao(fila,opcoes)).id],[it.id,seguinte.id]);
 assert.deepEqual([(await ler(it.id)).estado,(await ler(it.id)).tentativas,(await ler(seguinte.id)).estado],['confirmado',4,'confirmado']);
 await fila.fechar();
});

test('rearme único: recusa que não é a do espelho gasta a tentativa e o pedido fica em revisão',async()=>{
 const outras=[
  ['regra com outro nome',()=>erroCom('new row for relation "fin_receb_clientes" violates check constraint "fin_receb_clientes_cpf_cnpj_tamanho_check"',{code:'23514',status:400})],
  ['23514 sem nome de regra',()=>erroCom('violates check constraint',{code:'23514',status:400})],
  ['outra validação',()=>erroCom('Registro inválido',{code:'P0001',status:400})],
 ];
 for(const [nome,outra] of outras){
  const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
  await editar(it.id,i=>recusado(i));await f0.fechar();
  let fila=abrir(),envios=0;
  await assert.rejects(()=>processarIntencao(fila,{...sessao,consultarRecibo:async()=>null,enviar:async()=>{envios++;throw outra();},reler:async()=>{}}));
  let d=await ler(it.id);
  assert.deepEqual([d.estado,d.proximaTentativa,d.statusCrmRegrasVersao],['bloqueado_validacao',MAX,VERSAO_REGRAS_STATUS_CRM],nome);
  await fila.fechar();fila=abrir();await fila.listar(CONTA);
  assert.equal((await ler(it.id)).estado,'bloqueado_validacao',nome+': nova abertura não rearma de novo');
  assert.equal(await fila.reservar(CONTA,{dono:'d'}),null);assert.equal(envios,1);
  await fila.fechar();
 }
});

test('depois do SQL aplicado, o mesmo pedido é aceito e libera o seguinte da mesma ficha',async()=>{
 const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0),seguinte=await enfileirarFicha(f0,1,ficha(1,'Negociação'));
 await editar(it.id,i=>recusado(i));await f0.fechar();
 const fila=abrir(),pedidos=[],consultas=[];
 const opcoes={...sessao,preparar:async()=>assert.fail('não prepara'),consultarRecibo:async i=>{consultas.push(i.pedido);return null;},
  enviar:async i=>{pedidos.push([i.pedido,i.payload[0].changes.dados.requerente.statusCRM]);return {aliases:{}};},reler:async()=>{}};
 assert.equal((await processarIntencao(fila,opcoes)).estado,'confirmado');
 assert.equal((await processarIntencao(fila,opcoes)).id,seguinte.id);
 assert.deepEqual(pedidos,[[it.id,'Cliente Ativo'],[seguinte.id,'Negociação']]);
 assert.deepEqual(consultas,[it.id],'só o pedido já enviado consulta o recibo');
 assert.deepEqual([(await ler(it.id)).estado,(await ler(seguinte.id)).estado],['confirmado','confirmado']);
 await fila.fechar();
});

test('recibo já existente no servidor encerra o pedido rearmado sem reenviar',async()=>{
 const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
 await editar(it.id,i=>recusado(i));await f0.fechar();
 const fila=abrir();let leituras=0;
 const r=await processarIntencao(fila,{...sessao,consultarRecibo:async()=>({aliases:{}}),enviar:async()=>assert.fail('não reenvia'),reler:async()=>{leituras++;}});
 assert.deepEqual([r.estado,r.id,leituras],['confirmado',it.id,1]);
 assert.deepEqual((await ler(it.id)).recibo,{aliases:{}});
 await fila.fechar();
});

test('consulta de recibo inconclusiva não autoriza o reenvio',async()=>{
 const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
 await editar(it.id,i=>recusado(i));await f0.fechar();
 const fila=abrir();
 await assert.rejects(()=>processarIntencao(fila,{...sessao,consultarRecibo:async()=>undefined,enviar:async()=>assert.fail('não envia sem a ausência comprovada'),reler:async()=>{}}),{code:'RECIBO_INCONCLUSIVO'});
 const d=await ler(it.id);
 assert.deepEqual([d.estado,d.tentativas,d.proximaTentativa<MAX],['resultado_desconhecido',1,true]);
 await fila.fechar();
});

test('versão nova da regra rearma mais uma vez; a mesma versão, nunca',async()=>{
 for(const [marcador,esperado] of [[undefined,'resultado_desconhecido'],[VERSAO_REGRAS_STATUS_CRM-1,'resultado_desconhecido'],[VERSAO_REGRAS_STATUS_CRM,'bloqueado_validacao'],[VERSAO_REGRAS_STATUS_CRM+1,'bloqueado_validacao']]){
  const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
  await editar(it.id,i=>recusado(i,marcador===undefined?{}:{statusCrmRegrasVersao:marcador}));await f0.fechar();
  const fila=abrir();await fila.listar(CONTA);
  assert.equal((await ler(it.id)).estado,esperado,String(marcador));
  await fila.fechar();
 }
});

test('recusa anterior ao nome local da regra é reconhecida pelo payload que muda o status da ficha',async()=>{
 const semRegra={status:400,codigo:'23514',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'};
 const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0),outro=await enfileirarFicha(f0,2,[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(2)},expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:'Cliente novo'},endereco:{bairro:'Centro'}}}}]);
 // Ficha nova: o espelho só roda em alteração, então a recusa não veio dele.
 const nova=await enfileirarFicha(f0,3,[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(3)},insert:true,changes:{dados:{requerente:{statusCRM:'Cliente Ativo'}}}}]);
 for(const x of [it,outro,nova])await editar(x.id,i=>recusado(i,{erro:semRegra}));
 await f0.fechar();
 const fila=abrir();await fila.listar(CONTA);
 assert.equal((await ler(it.id)).estado,'resultado_desconhecido');
 assert.equal((await ler(outro.id)).estado,'bloqueado_validacao','23514 sem mudança de status continua em revisão');
 assert.equal((await ler(nova.id)).estado,'bloqueado_validacao','inclusão de ficha não passa pelo espelho');
 await fila.fechar();
});

// As outras duas formas de o mesmo espelho desfazer a gravação da ficha: status
// vazio (23502, NOT NULL do cartão) e usuário sem acesso ao CRM (P0001).
const DIA=86400000;
const statusVazio=()=>erroCom('null value in column "status" of relation "integracao_crm_cards" violates not-null constraint',{code:'23502',status:400});
const semCrm=()=>erroCom('Status comercial exige permissão no CRM e para editar este cadastro',{code:'P0001',status:400});
const guardado=recusa=>({...classificarFalha(recusa()),rejeicaoConfirmada:true,fase:'envio'});

test('23502 e P0001 do espelho, sem regra local, são rearmados pelo payload que muda o status da ficha',async()=>{
 assert.deepEqual([classificarFalha(statusVazio()),classificarFalha(semCrm())],[{status:400,codigo:'23502',categoria:'validacao'},{status:400,codigo:'P0001',categoria:'validacao'}]);
 for(const recusaAntiga of [statusVazio,semCrm]){
  const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0),seguinte=await enfileirarFicha(f0,1,ficha(1,'Negociação'));
  // Mesma recusa em pedido que não muda o status da ficha: não veio do espelho.
  const outro=await enfileirarFicha(f0,2,[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(2)},expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:'Cliente novo'},endereco:{bairro:'Centro'}}}}]);
  for(const x of [it,outro])await editar(x.id,i=>recusado(i,{erro:guardado(recusaAntiga)}));
  await f0.fechar();
  const fila=abrir(),passos=[];
  const opcoes={...sessao,preparar:async()=>assert.fail('não prepara'),consultarRecibo:async i=>{passos.push('recibo:'+i.pedido);return null;},enviar:async i=>{passos.push('envio:'+i.pedido);return {aliases:{}};},reler:async()=>{}};
  assert.deepEqual([(await processarIntencao(fila,opcoes)).id,(await processarIntencao(fila,opcoes)).id],[it.id,seguinte.id]);
  assert.equal(await processarIntencao(fila,opcoes),null);
  assert.deepEqual(passos,['recibo:'+it.id,'envio:'+it.id,'envio:'+seguinte.id],'mesmo pedido, com a consulta do recibo antes');
  assert.deepEqual([(await ler(it.id)).estado,(await ler(seguinte.id)).estado,(await ler(outro.id)).estado],['confirmado','confirmado','bloqueado_validacao']);
  await fila.fechar();
 }
});

test('23502 e P0001 recusados de novo pelo próprio espelho devolvem o rearme; outra recusa com o mesmo código gasta',async()=>{
 const casos=[
  [statusVazio,statusVazio,true],[semCrm,semCrm,true],
  [statusVazio,()=>erroCom('null value in column "nome" of relation "fin_receb_clientes" violates not-null constraint',{code:'23502',status:400}),false],
  [semCrm,()=>erroCom('Outra regra do cadastro',{code:'P0001',status:400}),false],
 ];
 for(const [antiga,nova,devolve] of casos){
  const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
  await editar(it.id,i=>recusado(i,{erro:guardado(antiga)}));await f0.fechar();
  let fila=abrir(),envios=0;
  const opcoes={...sessao,consultarRecibo:async()=>null,enviar:async()=>{envios++;throw nova();},reler:async()=>{}};
  await assert.rejects(()=>processarIntencao(fila,opcoes));
  const d=await ler(it.id);
  assert.deepEqual([d.estado,d.proximaTentativa,d.statusCrmRegrasVersao,d.statusCrmRearmadoEm],['bloqueado_validacao',MAX,devolve?undefined:VERSAO_REGRAS_STATUS_CRM,1_000_000]);
  assert.equal(await processarIntencao(fila,opcoes),null,'na mesma abertura não há outra tentativa');
  await fila.fechar();fila=abrir();await fila.listar(CONTA);
  assert.equal((await ler(it.id)).estado,devolve?'resultado_desconhecido':'bloqueado_validacao');
  await fila.fechar();assert.equal(envios,1);
 }
});

test('P0001 do espelho só devolve o rearme durante a janela: depois dela a recusa é definitiva',async()=>{
 const {fila:f0,abrir,editar,ler,relogio}=novaFila(),it=await enfileirarFicha(f0);
 await editar(it.id,i=>recusado(i,{erro:guardado(semCrm)}));await f0.fechar();
 const opcoes={...sessao,consultarRecibo:async()=>null,enviar:async()=>{throw semCrm();},reler:async()=>{}};
 let fila=abrir();await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'P0001'});
 assert.equal((await ler(it.id)).statusCrmRegrasVersao,undefined);
 // Quem tem CRM mas não pode editar o cartão continua recusado depois do SQL.
 relogio.agora+=JANELA_REARME_P0001_MS-DIA;await fila.fechar();fila=abrir();
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'P0001'});
 assert.deepEqual([(await ler(it.id)).statusCrmRegrasVersao,(await ler(it.id)).statusCrmRearmadoEm],[undefined,1_000_000],'a janela conta do primeiro rearme');
 relogio.agora+=DIA;await fila.fechar();fila=abrir();
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'P0001'});
 assert.equal((await ler(it.id)).statusCrmRegrasVersao,VERSAO_REGRAS_STATUS_CRM);
 await fila.fechar();fila=abrir();await fila.listar(CONTA);
 assert.equal((await ler(it.id)).estado,'bloqueado_validacao');assert.equal(await processarIntencao(fila,opcoes),null);
 await fila.fechar();
});

test('outras recusas, recibo, reserva ativa e pedido nunca enviado não são rearmados',async()=>{
 const outra=regra=>({status:400,codigo:'23514',categoria:'validacao',regra,rejeicaoConfirmada:true,fase:'envio'});
 const casos=[
  {erro:outra('fin_receb_clientes_cpf_cnpj_tamanho_check')},
  {erro:{status:400,codigo:'23514',categoria:'validacao',restricao:'fin_receb_clientes_dia_vencimento_check',rejeicaoConfirmada:true,fase:'envio'}},
  {erro:{status:400,codigo:'P0001',categoria:'validacao',regra:'identidade_imutavel',rejeicaoConfirmada:true,fase:'envio'}},
  {erro:{status:400,codigo:'23503',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}},
  {erro:{...outra(REGRA),rejeicaoConfirmada:false}},
  {estado:'bloqueado_conflito'},
  {recibo:{aliases:{}}},
  {leaseAte:9e15},
  {payload:undefined},
  {payload:[]},
 ];
 for(const extra of casos){
  const {fila:f0,abrir,editar,ler}=novaFila(),it=await enfileirarFicha(f0);
  await editar(it.id,i=>recusado(i,extra));await f0.fechar();
  const antes=await ler(it.id),fila=abrir();await fila.listar(CONTA);
  assert.deepEqual(await ler(it.id),antes,JSON.stringify(extra));
  await fila.fechar();
 }
});

test('regra pura: marca a versão e devolve o item ao estado que consulta o recibo',()=>{
 const base={estado:'bloqueado_validacao',payload:[{table:'integracao_moradores'}],erro:{codigo:'23514',regra:REGRA,rejeicaoConfirmada:true}};
 assert.equal(podeRearmarStatusCrm(base,1),true);
 assert.equal(podeRearmarStatusCrm(null,1),false);
 assert.equal(podeRearmarStatusCrm({...base,estado:'confirmado'},1),false);
 assert.equal(podeRearmarStatusCrm({...base,leaseAte:2},1),false);
 assert.equal(podeRearmarStatusCrm({...base,leaseAte:1},2),true,'reserva vencida não impede');
 const i=marcarStatusCrmRearmado(structuredClone(base));
 assert.deepEqual([i.estado,i.statusCrmRegrasVersao,i.payload,i.erro],['resultado_desconhecido',VERSAO_REGRAS_STATUS_CRM,base.payload,base.erro]);
 assert.equal(podeRearmarStatusCrm({...i,estado:'bloqueado_validacao'},1),false);
});
