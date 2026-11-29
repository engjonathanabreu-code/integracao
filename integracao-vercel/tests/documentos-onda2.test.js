import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {dadosContrato,numeroExtensoFeminino,quantidadeParcelas} from '../src/contrato-dados.js';
import {parseNum} from '../src/requisitos-moradores.js';
import {numeroDinheiro} from '../src/leitor-dinheiro.js';
import {reaisPorExtenso} from '../src/contrato-dados.js';
import {textoAcertoDistrato} from '../src/distrato.js';
import {ENTRADA_PARCELADA,descreverEntradaParcelada} from '../src/condicoes-venda.js';

const fonte=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=ini=>fonte.slice(fonte.indexOf(ini),fonte.indexOf('\n}',fonte.indexOf(ini))+2);
const tela={parseNum,numeroDinheiro,reaisPorExtenso,ENTRADA_PARCELADA,descreverEntradaParcelada,textoAcertoDistrato,dataBR:v=>v.split('-').reverse().join('/')};
vm.createContext(tela);
vm.runInContext(fonte.slice(fonte.indexOf('const reais = (v'),fonte.indexOf('function resumoCondicoes('))+trecho('function textoPagamento(')+';this.pagamento=textoPagamento;',tela);

test('DOC-C5: quantidade de parcelas no feminino e no singular',()=>{
 for(const [n,e] of [[1,'uma'],[2,'duas'],[12,'doze'],[21,'vinte e uma'],[22,'vinte e duas'],[200,'duzentas'],[232,'duzentas e trinta e duas'],[999,'novecentas e noventa e nove']])assert.equal(numeroExtensoFeminino(n),e,String(n));
 assert.equal(quantidadeParcelas('1'),'1 (uma) parcela');
 assert.equal(quantidadeParcelas('2'),'2 (duas) parcelas');
 assert.equal(quantidadeParcelas(''),'___ parcelas');
 const base={modalidade:'Parcelado sem entrada',valorTotal:'1.000,00',valorParcela:'1.000,00',diaVencimento:'1'};
 const um=dadosContrato({condicoes:{...base,parcelas:'1'},dataExtenso:'x'}).pagamentoContrato;
 assert.match(um,/^1 \(uma\) parcela de R\$/);assert.doesNotMatch(um,/\(um\) parcela|parcelas/);
 const dois=dadosContrato({condicoes:{...base,parcelas:'2',valorParcela:'500,00',modalidade:'Entrada e parcelas',entrada:'0,01'},dataExtenso:'x'}).pagamentoContrato;
 assert.match(dois,/mais 2 \(duas\) parcelas de R\$/);
 // O dia de vencimento continua no masculino ("dia 1 (um)").
 assert.match(um,/dia 1 \(um\) de cada mês/);
 assert.match(tela.pagamento({...base,parcelas:'1'}),/em 1 parcela mensal de/);
 assert.match(tela.pagamento({...base,parcelas:'3'}),/em 3 parcelas mensais de/);
});
