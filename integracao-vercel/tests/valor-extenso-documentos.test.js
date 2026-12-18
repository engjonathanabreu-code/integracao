import {montar,dadosExemplo} from './documentos-comerciais.fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {moedaExtenso,reaisPorExtenso,dadosContrato,textoPagamentoCondicoes} from '../src/contrato-dados.js';
import {parseNum} from '../src/requisitos-moradores.js';
import {numeroDinheiro} from '../src/leitor-dinheiro.js';
import {textoAcertoDistrato} from '../src/distrato.js';
import {ENTRADA_PARCELADA,descreverEntradaParcelada} from '../src/condicoes-venda.js';

// Trecho real do App.jsx: o extenso usado no contrato à vista e no distrato.
import {declaracoes,lerApp} from './helpers/fonte-src.mjs';
const fonte=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ctx={parseNum,numeroDinheiro,reaisPorExtenso,textoPagamentoCondicoes,ENTRADA_PARCELADA,descreverEntradaParcelada,textoAcertoDistrato,dataBR:v=>v.split('-').reverse().join('/')};
vm.createContext(ctx);
const trecho=ini=>fonte.slice(fonte.indexOf(ini),fonte.indexOf('\n}',fonte.indexOf(ini))+2);
vm.runInContext(fonte.slice(fonte.indexOf('const reais = (v'),fonte.indexOf('function resumoCondicoes('))+declaracoes('AbaComercialCliente.jsx','porExtensoReais')+'\n'+trecho('function textoPagamento(')+declaracoes('AbaComercialCliente.jsx','textoDevolucao')
 +';this.extenso=porExtensoReais;this.pagamento=textoPagamento;this.devolucao=textoDevolucao;',ctx);

const casos=[
 ['6.000,00','seis mil reais'],['6000','seis mil reais'],['1,00','um real'],['1','um real'],['2,00','dois reais'],
 ['0,01','um centavo'],['0,50','cinquenta centavos'],['1,01','um real e um centavo'],['1.234,56','um mil duzentos e trinta e quatro reais e cinquenta e seis centavos'.replace('um mil','mil')],
 ['1.000,00','mil reais'],['1.500,00','mil e quinhentos reais'],['2.400,00','dois mil e quatrocentos reais'],['12.345,67','doze mil trezentos e quarenta e cinco reais e sessenta e sete centavos'],
 ['100,00','cem reais'],['101,10','cento e um reais e dez centavos'],['1.000.000,00','um milhão de reais'],['2.000.000,00','dois milhões de reais'],
 ['1.000.001,00','um milhão e um reais'],['1.500.000,00','um milhão e quinhentos mil reais'],
];
test('extenso em reais: inteiros, centavos, milhares, 1 real e 1 milhão',()=>{
 for(const [valor,esperado] of casos) assert.equal(reaisPorExtenso(valor),esperado,valor);
 assert.equal(reaisPorExtenso(''),'');assert.equal(reaisPorExtenso(null),'');assert.equal(reaisPorExtenso('abc'),'');
});
test('contrato à vista e distrato usam o mesmo extenso das outras modalidades',()=>{
 for(const [valor,esperado] of casos){
  assert.equal(ctx.extenso(valor),esperado,valor);
  // moedaExtenso é a função das modalidades parceladas: "R$ x (extenso)".
  assert.ok(moedaExtenso(valor).endsWith('('+esperado+')'),valor);
  assert.ok(ctx.pagamento({modalidade:'À vista',valorTotal:valor}).includes(moedaExtenso(valor)),valor);
  assert.ok(ctx.devolucao({tipo:'devolucao',valorDevolucao:valor,parcelas:'1'}).includes(moedaExtenso(valor)),valor);
  assert.ok(ctx.devolucao({tipo:'multa',valorMulta:valor,vencimentoMulta:'2026-12-10',formaMulta:'PIX'}).includes(moedaExtenso(valor)),valor);
 }
});
test('não sobra o formato numérico antigo no contrato à vista nem no distrato',()=>{
 const vista=ctx.pagamento({modalidade:'À vista',valorTotal:'6.000,00',primeiroVencimento:'2026-12-10'});
 assert.match(vista,/R\$\s6\.000,00 \(seis mil reais\) será pago à vista, até 10\/12\/2026\./);assert.doesNotMatch(vista,/6000,00 reais/);
 const d=dadosContrato({condicoes:{modalidade:'À vista',valorTotal:'6.000,00'},pagamento:vista,dataExtenso:'x',nome:'A',cpf:'1'});
 assert.match(d.pagamentoContrato,/seis mil reais/);assert.match(d.precoContrato,/seis mil reais/);
 const dist=ctx.devolucao({tipo:'devolucao',valorDevolucao:'1.250,50',parcelas:'1',formaDevolucao:'carne'});
 assert.match(dist,/\(mil duzentos e cinquenta reais e cinquenta centavos\) em parcela única/);assert.doesNotMatch(dist,/1250,50 reais/);
});
test('valor acima do alcance do extenso mantém o número, sem parênteses vazios',()=>{
 assert.equal(reaisPorExtenso('1.000.000.000,00'),'');
 assert.equal(ctx.extenso('1.000.000.000,00'),'1000000000,00 reais');
 assert.doesNotMatch(moedaExtenso('1.000.000.000,00'),/\(\)/);
});

test('COD-C5: prévia da forma de pagamento e cláusula do contrato saem do mesmo gerador',()=>{
 const formas=[
  {modalidade:'À vista',valorTotal:'6.000,00',primeiroVencimento:'2026-12-10'},
  {modalidade:'Entrada e parcelas',valorTotal:'3.500,00',entrada:'500,00',parcelas:'20',valorParcela:'150,00',diaVencimento:'15',primeiroVencimento:'2027-01-15',reajuste:'Sem reajuste'},
  {modalidade:'Parcelado sem entrada',valorTotal:'6.000,00',parcelas:'12',valorParcela:'500,00',diaVencimento:'10',reajuste:'Sem reajuste'},
  {modalidade:'Isento (REURB-S)'},{modalidade:'Custeado pela prefeitura'},
 ];
 for(const c of formas){
  const tela=ctx.pagamento(c),contrato=dadosContrato({condicoes:c,pagamento:tela,dataExtenso:'x',nome:'A',cpf:'1'});
  assert.equal(tela,textoPagamentoCondicoes(c),c.modalidade);
  // Integração onda 2: no contrato gratuito cada cláusula tem texto próprio (DOC-C6);
  // nas modalidades pagas a cláusula repete a prévia.
  if(!/^(Isento|Custeado)/.test(c.modalidade))assert.equal(contrato.pagamentoContrato,tela,c.modalidade);
 }
 const parcelas=ctx.pagamento(formas[1]);
 assert.match(parcelas,/^Em um pagamento inicial no valor de R\$\s500,00 \(quinhentos reais\) e mais 20 \(vinte\) parcelas de R\$\s150,00 \(cento e cinquenta reais\) com vencimento no dia 15 \(quinze\) de cada mês, com primeiro vencimento em 15\/01\/2027\.$/);
 assert.doesNotMatch(parcelas,/ato da assinatura/i);
 const acordado=montar('contrato',{...dadosExemplo,condicoes:{...formas[1],observacoes:'Entrada paga no ato da assinatura, por acordo expresso.'}},{},{});
 assert.match(acordado,/Entrada paga no ato da assinatura, por acordo expresso/);
 // O aviso de reajuste continua só na tela e no campo {{pagamento}}; no contrato ele tem cláusula própria.
 const comReajuste={...formas[2],reajuste:'IPCA anual'};
 assert.equal(ctx.pagamento(comReajuste),textoPagamentoCondicoes(comReajuste)+' As parcelas são corrigidas pelo IPCA, uma vez por ano.');
 assert.equal(dadosContrato({condicoes:comReajuste}).pagamentoContrato,textoPagamentoCondicoes(comReajuste));
 const isento=dadosContrato({condicoes:formas[3]});assert.match(isento.precoContrato,/sem custo para a CONTRATANTE, enquadrada na modalidade REURB-S/);assert.equal(isento.pagamentoContrato,'Nenhum pagamento é devido pela CONTRATANTE em razão deste contrato.');
});
