// Nova unidade do mesmo cliente (decisão do dono de 02/12/2026, Fase 3): cópia
// do cadastro para outra remessa, com código novo; sem vínculo entre as cópias.
// Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {aplicarNovaUnidade,remessasParaNovaUnidade,ehOrigemDaNovaUnidade,mesmoCadastro,SECOES_COPIADAS,textoNovaUnidade} from '../src/nova-unidade.js';
import {TEXTO_NOVA_UNIDADE,pedidoConversao} from '../src/crm-conversao.js';
import {readFileSync} from 'node:fs';

const categorias={identidade:'pessoal',estado_civil:'pessoal',comp_posse:'posse',matricula_origem:'posse'};
const origem=()=>({id:'p-orig',financeiroRef:'f-orig',codigo:'ILH01_0007',municipioId:'m1',remessaId:'r1',nucleoId:'n1',etapa:4,
 requerente:{nome:'Ana Teste',cpf:'11122233344',telefone:'47999990000',estadoCivil:'Casado(a)',profissao:'Agricultora',statusCRM:'Cliente ativo',statusFinanceiro:'Em dia'},
 conjuge:{nome:'Beto Teste',cpf:'55566677788'},corequerentes:[{nome:'Caio'}],endereco:{logradouro:'Rua A',numero:'10',municipio:'Ilhota',uf:'SC'},
 enderecoImovel:{logradouro:'Lote antigo'},imovel:{area:'300',comprovantePosse:'Contrato'},social:{rendaFamiliar:'3000',ocupantes:'3'},
 unidades:[{id:'u1',memorial:'memorial antigo',loteQuadra:'Q1 L2'}],campo:{respostas:{a:1},fotos:['f1']},checks:{x:true},campos:{y:1},
 docs:[{id:'d1',tipo:'identidade'},{id:'d2',tipo:'comp_posse'},{id:'d3',tipo:'estado_civil'},{id:'d4',tipo:'tipo_desconhecido'}],
 qualificacao:'texto',compromisso:{valor:1},comercial:{valorTotal:'10000'}});
const novo=()=>({id:'p-novo',codigo:'ILH03_0001',municipioId:'m1',remessaId:'r3',nucleoId:'',etapa:0,
 requerente:{nome:'Ana Teste',cpf:'11122233344',telefone:'',statusCRM:'Cliente novo',statusFinanceiro:''},conjuge:{nome:''},corequerentes:[],
 endereco:{municipio:'Ilhota',uf:'SC'},enderecoImovel:{municipio:'Ilhota'},imovel:{area:''},social:{},unidades:[{id:'u9',memorial:'',loteQuadra:''}],
 campo:{respostas:{},fotos:[]},checks:{},campos:{},docs:[],numeroCliente:1});

test('copia o que é da pessoa e da família; o que é do lote, do andamento e do contrato fica em branco',()=>{
 const o=origem(),r=aplicarNovaUnidade(novo(),o,{categorias,em:'2026-12-03T12:00:00.000Z'});
 assert.deepEqual(SECOES_COPIADAS,['requerente','conjuge','corequerentes','endereco','social']);
 // Identidade do cadastro novo.
 assert.deepEqual([r.id,r.codigo,r.remessaId,r.nucleoId,r.etapa,r.numeroCliente],['p-novo','ILH03_0001','r3','',0,1]);
 // Pessoa e família.
 assert.equal(r.requerente.profissao,'Agricultora');
 assert.equal(r.requerente.estadoCivil,'Casado(a)');
 assert.deepEqual(r.conjuge,o.conjuge);
 assert.deepEqual(r.corequerentes,o.corequerentes);
 assert.deepEqual(r.endereco,o.endereco);
 assert.deepEqual(r.social,o.social);
 // Status do Financeiro não vai; CRM começa como cliente novo.
 assert.equal(r.requerente.statusCRM,'Cliente novo');
 assert.equal(r.requerente.statusFinanceiro,'');
 // Lote, andamento e contrato: os do cadastro novo.
 for(const k of ['enderecoImovel','imovel','unidades','campo','checks','campos'])assert.deepEqual(r[k],novo()[k],k);
 assert.equal(r.qualificacao,undefined);assert.equal(r.compromisso,undefined);assert.equal(r.comercial,undefined);
 // Só documentos pessoais, marcados com a origem.
 assert.deepEqual(r.docs.map(d=>[d.id,d.copiadoDe]),[['d1','ILH01_0007'],['d3','ILH01_0007']]);
 assert.deepEqual(r.novaUnidadeDe,{id:'p-orig',codigo:'ILH01_0007',remessaId:'r1',em:'2026-12-03T12:00:00.000Z'});
});

test('é cópia, não vínculo: mudar uma não muda a outra; a origem não é alterada',()=>{
 const o=origem(),antes=structuredClone(o),r=aplicarNovaUnidade(novo(),o,{categorias});
 assert.deepEqual(o,antes);
 r.requerente.profissao='Professora';r.conjuge.nome='Outro';r.docs[0].tipo='x';r.social.rendaFamiliar='1';
 assert.deepEqual(o,antes);
});

test('manterDoNovo: nome, documento, telefone e status já preenchidos no cadastro novo ficam (conversão do CRM, formulário)',()=>{
 const n=novo();n.requerente={nome:'Ana T. (lead)',cpf:'11122233344',telefone:'47988887777',statusCRM:'Contrato'};
 const r=aplicarNovaUnidade(n,origem(),{categorias,manterDoNovo:true});
 assert.deepEqual([r.requerente.nome,r.requerente.telefone,r.requerente.statusCRM,r.requerente.profissao],['Ana T. (lead)','47988887777','Contrato','Agricultora']);
 // Vazio no novo: vale o da origem.
 const v=novo();v.requerente.telefone='';
 assert.equal(aplicarNovaUnidade(v,origem(),{categorias,manterDoNovo:true}).requerente.telefone,'47999990000');
 // Documentos que o cadastro novo já tem ficam, sem repetir.
 const d=novo();d.docs=[{id:'d1',tipo:'identidade',nova:true}];
 assert.deepEqual(aplicarNovaUnidade(d,origem(),{categorias}).docs.map(x=>x.id),['d1','d3']);
});

test('remessas da nova unidade: as outras do mesmo município',()=>{
 const rs=[{id:'r1',municipioId:'m1'},{id:'r2',municipioId:'m1'},{id:'r3',municipioId:'m1'},{id:'rx',municipioId:'m2'}];
 assert.deepEqual(remessasParaNovaUnidade(rs,origem()).map(r=>r.id),['r2','r3']);
 assert.deepEqual(remessasParaNovaUnidade([{id:'r1',municipioId:'m1'}],origem()),[]);
 assert.deepEqual(remessasParaNovaUnidade(null,origem()),[]);
});

test('a origem não conta como CPF repetido, venha do aparelho ou do servidor',()=>{
 const o=origem();
 assert.ok(ehOrigemDaNovaUnidade({id:'p-orig'},o));
 assert.ok(ehOrigemDaNovaUnidade({id:'f-orig'},o),'linha do servidor (id do Financeiro)');
 assert.ok(ehOrigemDaNovaUnidade({id:'outro',financeiroRef:'f-orig'},o));
 assert.ok(!ehOrigemDaNovaUnidade({id:'p-outro',financeiroRef:'f-outro'},o));
 assert.ok(!ehOrigemDaNovaUnidade({id:'p-orig'},null));
 assert.ok(!mesmoCadastro({},o));
 assert.match(textoNovaUnidade(o),/ILH01_0007.*copiados.*lote começam em branco/s);
});

test('CRM: a nova unidade converte criando cadastro novo, na remessa escolhida',()=>{
 assert.match(TEXTO_NOVA_UNIDADE,/nova unidade/i);
 const p=pedidoConversao({card:'c1',municipio:'m1',remessa:'r3',dados:{status:'Contrato'},anterior:{},escolha:{novo:true,copiarDe:'f-orig'}});
 assert.equal(p.rpc,'integracao_crm_converter_lead_novo');
 assert.equal(p.corpo.p_remessa,'r3');
 assert.ok(!('p_cliente' in p.corpo));
});

test('telas: ficha com "Nova unidade em outra remessa", Novo cliente com a cópia e CRM com a opção por candidato',()=>{
 const ficha=readFileSync(new URL('../src/PaginaProcesso.jsx',import.meta.url),'utf8');
 assert.match(ficha,/Nova unidade em outra remessa/);
 assert.match(ficha,/copiarDe: p/);
 const modal=readFileSync(new URL('../src/ModalMorador.jsx',import.meta.url),'utf8');
 assert.match(modal,/copiarDe = null/);
 assert.match(modal,/aplicarNovaUnidade\(np, origem/);
 const neg=readFileSync(new URL('../src/NegociacaoCRM.jsx',import.meta.url),'utf8');
 assert.match(neg,/novaUnidade=\{onNovaUnidade\?c=>converterComo\(\{novo:true,copiarDe:c\.id\}\)/);
});
