// PEND-23: "Cliente Ativo" (grafia antiga) e "Cliente ativo" (atual) são o mesmo
// status. Caso real de 03/12 (varredura): 10 fichas paradas em PT409 porque a
// fila tinha "Cliente Ativo" e o servidor, depois da junção dos duplicados,
// "Cliente ativo". Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {grafiaAtualStatusCrm,ajustarComparacaoStatusCrm} from '../src/status-crm-equivalente.js';
import {aplicarIntencao,extrairIntencao} from '../src/intencoes-edicao.js';
import {conciliacaoAutomaticaPendente,proximaConciliacao,marcadorConciliacao,LIMITE_CONCILIACOES_AUTOMATICAS,VERSAO_REGRAS_CONFIRMACAO} from '../src/estado-sincronizacao.js';

const ficha=(status,extra={})=>({id:'f1',codigo:'XYZ01_0001',requerente:{nome:'Fulano',statusCRM:status,...extra}});
const edicao=(de,para)=>({colecao:'processos',id:'f1',antes:{existe:true,valor:ficha(de)},depois:{existe:true,valor:ficha(para)}});

test('só a diferença de maiúsculas, acentos ou espaços vira a grafia atual',()=>{
 assert.equal(grafiaAtualStatusCrm('Cliente Ativo'),'Cliente ativo');
 assert.equal(grafiaAtualStatusCrm(' cliente  ATIVO '),'Cliente ativo');
 assert.equal(grafiaAtualStatusCrm('negociacao'),'Negociação');
 for(const v of ['Cliente ativo','Contato feito','Proposta enviada','',null,undefined,'Outro'])assert.equal(grafiaAtualStatusCrm(v),null,String(v));
});

test('servidor já com a grafia atual: sem conflito e nada a enviar',()=>{
 const remoto={processos:[ficha('Cliente ativo')]},edicoes=[edicao('Cliente novo','Cliente Ativo')];
 assert.equal(aplicarIntencao(remoto,edicoes).conflitos.length,1,'sem o ajuste, é o conflito de hoje');
 const r=aplicarIntencao(remoto,ajustarComparacaoStatusCrm(edicoes));
 assert.deepEqual(r.conflitos,[]);assert.deepEqual(extrairIntencao(remoto,r.dados),[]);
});

test('servidor com o valor de antes: segue a grafia aceita pelo CRM',()=>{
 const remoto={processos:[ficha('Cliente novo')]};
 const r=aplicarIntencao(remoto,ajustarComparacaoStatusCrm([edicao('Cliente novo','Cliente Ativo')]));
 assert.deepEqual(r.conflitos,[]);assert.equal(r.dados.processos[0].requerente.statusCRM,'Cliente ativo');
});

test('valor realmente diferente continua conflito, e a intenção guardada não muda',()=>{
 const edicoes=[edicao('Cliente novo','Cliente Ativo')],copia=structuredClone(edicoes);
 const r=aplicarIntencao({processos:[ficha('Perdido')]},ajustarComparacaoStatusCrm(edicoes));
 assert.equal(r.conflitos.length,1);assert.deepEqual(edicoes,copia);
 const outra={colecao:'metas',id:'m',antes:{existe:true,valor:{id:'m'}},depois:{existe:true,valor:{id:'m',x:1}}};
 assert.equal(ajustarComparacaoStatusCrm([outra])[0],outra);
});

test('recusa que gastou as tentativas com regras antigas ganha uma tentativa, uma vez',()=>{
 const agora=10_000_000,base={estado:'bloqueado_conflito',erro:{codigo:'PT409',fase:'envio',rejeicaoConfirmada:true,categoria:'conflito'},
  payload:[{table:'processos'}],original:{preparar:true,intencao:{edicoes:[edicao('Cliente novo','Cliente Ativo')],arquivos:{}}}};
 const gasta={...base,conciliacaoAutomatica:{em:1,tentativas:LIMITE_CONCILIACOES_AUTOMATICAS}};
 assert.equal(conciliacaoAutomaticaPendente(gasta,agora),true);assert.equal(proximaConciliacao(gasta),0);
 const marcada={...gasta,conciliacaoAutomatica:marcadorConciliacao(gasta,agora)};
 assert.deepEqual(marcada.conciliacaoAutomatica,{em:agora,tentativas:LIMITE_CONCILIACOES_AUTOMATICAS+1,regras:VERSAO_REGRAS_CONFIRMACAO,extras:1});
 assert.equal(conciliacaoAutomaticaPendente(marcada,agora+86400000),false,'nenhuma além desta');
 const atual={...base,conciliacaoAutomatica:{em:1,tentativas:LIMITE_CONCILIACOES_AUTOMATICAS,regras:VERSAO_REGRAS_CONFIRMACAO}};
 assert.equal(conciliacaoAutomaticaPendente(atual,agora),false,'gasta com as regras atuais: fica em revisão');
});

test('preparação e junção automática da fila usam o ajuste',()=>{
 const src=readFileSync(new URL('../src/diario-compartilhado.js',import.meta.url),'utf8');
 assert.equal(src.split('aplicarIntencao(remoto.db,ajustarComparacaoFinanceira(ajustarComparacaoStatusCrm(edicoes),remoto))').length-1,2);
});

// C-confirmacao #14: criar com "Pendente" gravava ativo=true e a releitura
// voltava "Ativo"; a edição já gravava ativo=false. Um codificador para os dois.
import {fixture,blank,id} from './fixture.js';
import {projetar,prepararEdicao,situacaoAtiva} from '../src/dados-compartilhados.js';
test('ficha criada com situação diferente de Ativo relê a mesma situação',()=>{
 assert.equal(situacaoAtiva('Ativo'),true);for(const v of ['Inativo','Pendente','Cancelado'])assert.equal(situacaoAtiva(v),false,v);
 for(const situacao of ['Ativo','Pendente','Inativo',undefined]){
  const base=fixture(),registro=id(66),state=projetar(base,blank());
  const dados={id:registro,municipioId:id(2),remessaId:id(3),codigo:'TST01_066',nucleoId:'',...(situacao?{situacao}:{}),requerente:{nome:'Requerente fictício'}};
  const depois=structuredClone(state.db);depois.processos.push(dados);
  const ops=prepararEdicao(state.db,depois,state,state.db.usuarios[0]);
  const can=ops.find(o=>o.table==='fin_receb_clientes'&&o.insert),comp=ops.find(o=>o.table==='integracao_moradores'&&o.insert);
  assert.equal(can.changes.ativo,(situacao||'Ativo')==='Ativo',String(situacao));
  base.fin_receb_clientes.push({id:registro,municipio_id:dados.municipioId,remessa_id:dados.remessaId,codigo:dados.codigo,nome:dados.requerente.nome,ativo:can.changes.ativo});
  base.integracao_moradores=[...(base.integracao_moradores||[]),{colecao:'processos',registro_id:registro,criado_por:id(1),referencia_tabela:'fin_receb_clientes',referencia_id:registro,dados:comp.changes.dados}];
  const relido=projetar(base,blank()).db.processos.find(p=>p.id===registro);
  assert.equal(relido.situacao,situacao||'Ativo',String(situacao));
 }
});
