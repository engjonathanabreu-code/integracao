// CRM (02/12/2026): escolha da RPC de conversão e leitura da recusa "cliente já cadastrado".
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidatosDoErro,normalizarCandidatos,pedidoConversao,rotuloCandidato,situacaoCandidato,TEXTO_CRIAR_NOVO,TEXTO_LIGAR,REGRA_CLIENTE_JA_CADASTRADO} from '../src/crm-conversao.js';

const fonte=n=>readFileSync(new URL('../src/'+n,import.meta.url),'utf8');

test('lê os candidatos do DETAIL da recusa e ignora outras recusas',()=>{
 const detalhe={regra:'cliente_ja_cadastrado',candidatos:[{id:'c1',codigo:'ILH04_0082',nome:'Alex Pereira',motivo:'código citado no nome do lead'},{id:'c1',codigo:'repetido'},{id:'',codigo:'sem id'}]};
 const erro=Object.assign(new Error('Este cliente já parece estar cadastrado em Ilhota'),{details:JSON.stringify(detalhe)});
 assert.deepEqual(candidatosDoErro(erro),[{id:'c1',codigo:'ILH04_0082',nome:'Alex Pereira',motivo:'código citado no nome do lead',comercial:'',status:''}]);
 assert.deepEqual(candidatosDoErro({details:detalhe}).map(c=>c.id),['c1'],'objeto já lido também vale');
 assert.equal(candidatosDoErro({details:'texto qualquer'}),null);
 assert.equal(candidatosDoErro({details:JSON.stringify({regra:'outra',candidatos:[{id:'x'}]})}),null);
 assert.equal(candidatosDoErro({details:JSON.stringify({regra:REGRA_CLIENTE_JA_CADASTRADO,candidatos:[]})}),null);
 assert.equal(candidatosDoErro(new Error('Sem permissão')),null);
 assert.equal(candidatosDoErro(null),null);
});

test('normaliza as linhas da consulta de candidatos e monta os textos do painel',()=>{
 const [c]=normalizarCandidatos([{cliente_id:'c2',codigo:' ILH04_0097 ',nome:'Maria',motivo:'mesmo telefone, mesmo nome',motivos:['mesmo telefone','mesmo nome'],comercial:'Bia',status_crm:'Cliente ativo'}]);
 assert.deepEqual(c,{id:'c2',codigo:'ILH04_0097',nome:'Maria',motivo:'mesmo telefone, mesmo nome',comercial:'Bia',status:'Cliente ativo'});
 assert.equal(rotuloCandidato(c),'ILH04_0097 · Maria');
 assert.equal(rotuloCandidato({nome:'Sem código ainda'}),'Sem código · Sem código ainda');
 assert.equal(situacaoCandidato(c),'No CRM com Bia (Cliente ativo)');
 assert.equal(situacaoCandidato({comercial:'',status:''}),'');
 assert.deepEqual(normalizarCandidatos(null),[]);
 assert.match(TEXTO_CRIAR_NOVO,/outro cliente ou uma nova unidade \(outro lote\)/);
 assert.equal(TEXTO_LIGAR,'É este cliente — ligar a venda');
});

test('escolhe a RPC: ligar ao existente ou criar cadastro novo confirmado (nunca a RPC antiga)',()=>{
 const base={card:'k',municipio:'m',remessa:'r',dados:{status:'Contrato'},anterior:{status:'Negociação'}};
 assert.deepEqual(pedidoConversao({...base,escolha:{cliente:'c1'}}),{rpc:'integracao_crm_converter_lead_existente',corpo:{p_card:'k',p_cliente:'c1',p_dados:{status:'Contrato'},p_anterior:{status:'Negociação'}}});
 assert.deepEqual(pedidoConversao({...base,escolha:{novo:true}}),{rpc:'integracao_crm_converter_lead_novo',corpo:{p_card:'k',p_municipio:'m',p_remessa:'r',p_dados:{status:'Contrato'},p_anterior:{status:'Negociação'}}});
 assert.equal(pedidoConversao(base).rpc,'integracao_crm_converter_lead_novo');
 assert.doesNotMatch(fonte('LeadCRM.jsx'),/'integracao_crm_converter_lead'/);
});

test('a tela consulta os candidatos antes de converter e reaproveita o painel na recusa do servidor',()=>{
 const neg=fonte('NegociacaoCRM.jsx'),lead=fonte('LeadCRM.jsx');
 assert.match(lead,/rpcCRM\('integracao_crm_candidatos_conversao',\{p_card:card\.id,p_municipio:municipio\}\)/);
 assert.match(lead,/editarConciliado\(/,'conversão continua conciliando a negociação');
 assert.match(neg,/buscarCandidatosConversao\(card,municipio\)/);
 assert.match(neg,/candidatosDoErro\(e\)/);
 assert.match(neg,/Este cliente já está cadastrado\?/);
 assert.match(neg,/converterComo\(\{cliente:c\.id\}\)/);
 assert.match(neg,/converterComo\(\{novo:true\}\)/);
 assert.match(fonte('dados-compartilhados.js'),/RPC_LEITURA=new Set\([^)]*'integracao_crm_candidatos_conversao'/);
});
