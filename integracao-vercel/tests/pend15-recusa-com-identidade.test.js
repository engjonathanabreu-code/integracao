// PEND-15 (aplicativo): a recusa é identificada pela chave estável do DETAIL quando
// ela vem (SQL 20261202030000_recusa_com_identidade.sql aplicado) e pelo texto antigo
// enquanto o SQL não estiver aplicado. "Pedido já utilizado" é resultado
// desconhecido, nunca recusa. Somente dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,CONTA,uuid,erroCom,enfileirarMeta} from './apoio-sync-fila.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {regraDaFalha,regraDoDetalhe,pedidoJaUtilizado,detalhesValidacaoLocal,REGRAS_VALIDACAO} from '../src/diagnostico-validacao.js';
import {classificarFalha,orientacaoPendencia,requerRevisaoFila,revisaoDeRecusa,podeRearmarStatusCrm,recusaEspelhoStatusCrm,JANELA_REARME_P0001_MS} from '../src/estado-sincronizacao.js';
import {rejeicaoDefinitiva} from '../src/atualizacao-rascunho.js';

const MAX=Number.MAX_SAFE_INTEGER;
// Como transporte-rest.js entrega a recusa: message, status, code e details (texto do DETAIL).
const detalhe=(regra,campo=null,extra={})=>JSON.stringify({regra,campo,...extra});
const nova=(code,status,message,regra,campo,extra)=>erroCom(message,{code,status,details:detalhe(regra,campo,extra)});
const antiga=(code,status,message)=>erroCom(message,{code,status});

// [descrição, recusa nova (SQL aplicado), recusa antiga (SQL não aplicado), regra e categoria esperadas]
const PARES=[
 ['UPDATE negado pela RLS',
  nova('42501',403,'Esta conta não tem permissão para alterar o registro em metas.','sem_permissao_registro',null,{tabela:'metas'}),
  antiga('P0001',400,'Registro indisponível ou sem permissão: metas'),
  {nova:{categoria:'permissao',regra:'sem_permissao_registro'},antiga:{categoria:'registro_indisponivel',regra:'registro_indisponivel'}}],
 ['registro inexistente',
  nova('P0001',400,'Registro indisponível ou sem permissão: metas','registro_indisponivel',null,{tabela:'metas'}),
  antiga('P0001',400,'Registro indisponível ou sem permissão: metas'),
  {nova:{categoria:'registro_indisponivel',regra:'registro_indisponivel'},antiga:{categoria:'registro_indisponivel',regra:'registro_indisponivel'}}],
 ['participante inválido',
  nova('P0001',400,'Participante inválido','evento_participante_invalido','participantes'),
  antiga('P0001',400,'Participante inválido'),
  {nova:{categoria:'validacao',regra:'evento_participante_invalido'},antiga:{categoria:'validacao',regra:'evento_participante_invalido'}}],
 ['status comercial sem CRM',
  nova('P0001',400,'Status comercial exige permissão no CRM e para editar este cadastro','status_crm_sem_permissao','requerente.statusCRM'),
  antiga('P0001',400,'Status comercial exige permissão no CRM e para editar este cadastro'),
  {nova:{categoria:'validacao',regra:'status_crm_sem_permissao'},antiga:{categoria:'validacao'}}],
 ['arquivamento fora da Diretoria',
  nova('42501',403,'Somente a Diretoria pode arquivar ou restaurar cadastros.','arquivamento_so_diretoria','extras.arquivamento'),
  antiga('42501',403,'Somente a Diretoria pode arquivar ou restaurar cadastros.'),
  {nova:{categoria:'permissao',regra:'arquivamento_so_diretoria'},antiga:{categoria:'permissao'}}],
 ['lote mal formado',
  nova('22023',400,'Tabela não permitida','tabela_nao_permitida',null,{tabela:'segredos'}),
  antiga('P0001',400,'Tabela não permitida'),
  {nova:{categoria:'validacao',regra:'tabela_nao_permitida'},antiga:{categoria:'validacao'}}],
 ['aprovação de meta',
  nova('42501',403,'Aprovação de meta não autorizada','meta_aprovacao_nao_autorizada','status'),
  antiga('42501',403,'Aprovação de meta não autorizada'),
  {nova:{categoria:'permissao',regra:'meta_aprovacao_nao_autorizada'},antiga:{categoria:'permissao'}}],
];

test('recusa nova: a chave do DETAIL dá a regra, o campo e a orientação; recusa antiga: o texto continua valendo',()=>{
 for(const [nome,n,a,esperado] of PARES){
  const cn=classificarFalha(n),ca=classificarFalha(a);
  assert.equal(cn.categoria,esperado.nova.categoria,nome+' (nova)');assert.equal(cn.regra,esperado.nova.regra,nome+' (nova)');
  assert.equal(ca.categoria,esperado.antiga.categoria,nome+' (antiga)');assert.equal(ca.regra,esperado.antiga.regra,nome+' (antiga)');
  const r=regraDaFalha(n);
  assert.equal(r.regra,esperado.nova.regra,nome);assert.equal(r.campo,REGRAS_VALIDACAO[r.regra].campo,nome);
  assert.equal(r.codigo,n.code,nome);assert.ok(r.orientacao.length>20,nome);
  // Só a chave fica guardada: nem DETAIL nem o texto do servidor.
  assert.ok(!JSON.stringify(cn).includes(n.message)&&!('details' in cn),nome);
 }
 // A chave vale mesmo quando vem na causa (o transporte encadeia a falha original).
 assert.equal(classificarFalha(erroCom('falhou',{cause:PARES[0][1]})).regra,'sem_permissao_registro');
});

test('chave desconhecida, DETAIL sem chave ou fora do formato: nada é inventado e o texto antigo decide',()=>{
 for(const details of [detalhe('regra_que_este_aplicativo_nao_conhece'),'{"tabela":"metas","campo":"titulo"}','não é JSON','{"regra":"Com Espaço"}','{"regra":"x"']){
  const e=erroCom('Registro indisponível ou sem permissão: metas',{code:'P0001',status:400,details});
  assert.equal(regraDoDetalhe(e),null,details);
  assert.deepEqual(classificarFalha(e),{status:400,codigo:'P0001',categoria:'registro_indisponivel',regra:'registro_indisponivel'},details);
 }
 // O PT409 de campo já tinha DETAIL; com a chave nova continua sendo conflito, sem regra de recusa.
 const conflito=erroCom('Alterações diferentes em metas. Revise o campo titulo para continuar.',{code:'PT409',status:409,
  details:JSON.stringify({regra:'alteracoes_diferentes',tabela:'metas',chave:{id:uuid(1)},campo:'titulo'})});
 assert.deepEqual(classificarFalha(conflito),{status:409,codigo:'PT409',categoria:'conflito'});
});

test('a orientação da pendência vem da chave e aponta o campo; a recusa antiga sem chave mantém o texto de antes',()=>{
 const item=(e,modulo='metas')=>({id:'i',estado:'bloqueado_validacao',fase:'envio',enviadoEm:1,original:{modulo},payload:[{table:'metas',key:{id:uuid(1)},changes:{status:'Concluído'}}],
  erro:{...classificarFalha(e),rejeicaoConfirmada:true,fase:'envio'}});
 const n=item(PARES[6][1]);
 assert.match(orientacaoPendencia(n),/^Esta conta não pode aprovar a conclusão da meta\./);
 assert.deepEqual(detalhesValidacaoLocal(n),{regra:'meta_aprovacao_nao_autorizada',campo:'status',tabela:null,referencias:[]});
 assert.match(orientacaoPendencia(item(PARES[6][2])),/^Esta conta não tem permissão\./);
 // Permissão negada pela RLS deixa de ser apresentada como registro apagado.
 assert.match(orientacaoPendencia(item(PARES[0][1])),/pode ver o registro, mas não tem permissão para alterá-lo/);
 assert.match(orientacaoPendencia(item(PARES[0][2])),/apagado ou não está disponível/);
 // Antes, P0001 de gatilho sem mensagem conhecida: "não identifica a regra".
 assert.match(orientacaoPendencia(item(PARES[5][2])),/não identifica a regra/);
 assert.match(orientacaoPendencia(item(PARES[5][1])),/versão antiga do aplicativo/);
});

test('pedido já utilizado: novo (PEDUS), antigo (P0001) e na consulta (PT409) são resultado desconhecido, nunca recusa',async()=>{
 const casos=[
  ['novo',nova('PEDUS',400,'Pedido já utilizado para outra alteração','pedido_ja_utilizado'),'envio'],
  ['antigo',antiga('P0001',400,'Pedido já utilizado para outra alteração'),'envio'],
  ['consulta nova',nova('PT409',409,'Pedido já utilizado para outra alteração','pedido_ja_utilizado'),'recibo'],
  ['consulta antiga',antiga('PT409',409,'Pedido já utilizado para outra alteração'),'recibo'],
 ];
 for(const [nome,e] of casos){assert.equal(pedidoJaUtilizado(e),true,nome);assert.equal(classificarFalha(e).categoria,'pedido_utilizado',nome);}
 assert.equal(pedidoJaUtilizado(antiga('P0001',400,'Participante inválido')),false);
 const OPS=[{table:'metas',key:{id:uuid(1)},changes:{titulo:'Depois'},expected:{titulo:'Antes'}}];
 for(const [nome,e,fase] of casos){
  const {fila,ler,editar}=novaFila(),it=await enfileirarMeta(fila),passos=[];
  // Na consulta: o pedido já tinha saído e a resposta se perdeu.
  if(fase==='recibo')await editar(it.id,i=>Object.assign(i,{estado:'resultado_desconhecido',fase:'recibo',payload:structuredClone(OPS),
   preparado:{antes:{},depois:{},sent:{}},enviadoEm:900_000,tentativas:1,tentativasTotais:1,proximaTentativa:0}));
  const opcoes={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null,
   preparar:async()=>({operacoes:structuredClone(OPS),antes:{},depois:{},sent:{}}),
   consultarRecibo:async()=>{passos.push('recibo');throw e;},
   enviar:async()=>{passos.push('envio');throw e;},reler:async()=>assert.fail('não relê')};
  await assert.rejects(()=>processarIntencao(fila,opcoes),{code:e.code});
  assert.deepEqual(passos,[fase],nome);
  const d=await ler(it.id);
  assert.equal(d.estado,'resultado_desconhecido',nome);
  assert.equal(d.erro.categoria,'pedido_utilizado',nome);
  assert.equal(d.erro.rejeicaoConfirmada,false,nome);
  assert.equal(d.proximaTentativa,MAX,nome+': não é reenviado sozinho');
  assert.ok(requerRevisaoFila(d)&&!revisaoDeRecusa(d),nome);
  assert.match(orientacaoPendencia(d),/Isto não é uma recusa/,nome);
  assert.deepEqual(d.payload,OPS,nome+': payload intacto');
  assert.equal(d.pedido,it.pedido,nome);
  // Nenhuma passagem seguinte toca o pedido sozinha.
  assert.equal(await processarIntencao(fila,opcoes),null,nome);assert.equal(passos.length,1,nome);
  await fila.fechar();
 }
});

test('status comercial sem CRM com a chave nova continua com o rearme e a janela do PEND-01',()=>{
 const ops=[{table:'integracao_moradores',key:{colecao:'processos',registro_id:uuid(1)},expected:{dados:{requerente:{statusCRM:'Cliente novo'}}},changes:{dados:{requerente:{statusCRM:'Contrato'}}}}];
 const [,n,a]=PARES[3];
 for(const e of [n,a]){
  const i={estado:'bloqueado_validacao',original:{modulo:'processos'},payload:ops,erro:{...classificarFalha(e),rejeicaoConfirmada:true,fase:'envio'}};
  assert.equal(podeRearmarStatusCrm(i,0),true,e.details?'nova':'antiga');
  assert.equal(recusaEspelhoStatusCrm(e,i,0),true);
  assert.equal(recusaEspelhoStatusCrm(e,{...i,statusCrmRearmadoEm:0},JANELA_REARME_P0001_MS),false,'fora da janela');
 }
});

test('caminho antigo do rascunho: 22023 e PEDUS seguem a mesma conciliação que a P0001 tinha',()=>{
 for(const code of ['22023','PEDUS','P0001','42501'])assert.equal(rejeicaoDefinitiva({code,status:400}),true,code);
 assert.equal(rejeicaoDefinitiva({code:'57014',status:500}),false);
});
