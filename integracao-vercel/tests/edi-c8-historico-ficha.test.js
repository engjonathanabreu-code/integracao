import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {alteracoesFicha,caminhoPlano,textoAlteracao,LIMITE_ALTERACOES_HISTORICO,ROTULO_CODIGO_HISTORICO} from '../src/ficha-historico.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
const lista=fonte.slice(fonte.indexOf('function ListaHistorico('),fonte.indexOf('function caminho('));
const rotulos={'requerente.nome':'Nome (Requerente)','requerente.cpf':'CPF (Requerente)','conjuge.cpf':'CPF (Cônjuge)','requerente.telefone':'Telefone (Requerente)','endereco.cep':'CEP (Endereço)','social.rendaFamiliar':'Renda familiar (Social)'};
const rotular=k=>rotulos[k]||k;

test('EDI-C8: cada campo alterado guarda o valor anterior e o novo; CPF só aparece como alterado',()=>{
 const antes={'requerente.nome':'Maria','requerente.cpf':'529.982.247-25','conjuge.cpf':'','requerente.telefone':'47 3333-4444','endereco.cep':'','social.rendaFamiliar':'1500'};
 const depois={...antes,'requerente.nome':'Maria Souza','requerente.cpf':'111.444.777-35','conjuge.cpf':'390.533.447-05','requerente.telefone':'','endereco.cep':'88000-000'};
 const alts=alteracoesFicha(antes,depois,['requerente.nome','requerente.cpf','conjuge.cpf','requerente.telefone','endereco.cep'],rotular);
 assert.deepEqual(alts,[
  {campo:'Nome (Requerente)',de:'Maria',para:'Maria Souza'},
  {campo:'CPF (Requerente)',oculto:true},
  {campo:'CPF (Cônjuge)',oculto:true},
  {campo:'Telefone (Requerente)',de:'47 3333-4444',para:''},
  {campo:'CEP (Endereço)',de:'',para:'88000-000'},
 ]);
 assert.ok(!JSON.stringify(alts).includes('529')&&!JSON.stringify(alts).includes('111.444')&&!JSON.stringify(alts).includes('390.533'),'nenhum dígito de CPF vai para o histórico');
 assert.deepEqual(alts.map(textoAlteracao),[
  'Nome (Requerente): de "Maria" para "Maria Souza"',
  'CPF (Requerente): alterado (o valor não é guardado no histórico)',
  'CPF (Cônjuge): alterado (o valor não é guardado no histórico)',
  'Telefone (Requerente): de "47 3333-4444" para em branco',
  'CEP (Endereço): de em branco para "88000-000"',
 ]);
});

test('EDI-C8: valor longo é resumido, lista grande é cortada e conflito resolvido com o valor atual fica fora',()=>{
 const [a]=alteracoesFicha({'x':''},{'x':'m'.repeat(500)},['x']);
 assert.ok(a.para.length<=120);assert.match(a.para,/…$/);
 const chaves=Array.from({length:LIMITE_ALTERACOES_HISTORICO+5},(_,i)=>`extras.c${i}`);
 const muitas=alteracoesFicha({},Object.fromEntries(chaves.map(k=>[k,'1'])),chaves);
 assert.equal(muitas.length,LIMITE_ALTERACOES_HISTORICO+1);
 assert.equal(textoAlteracao(muitas.at(-1)),'e mais 5 campos');
 assert.deepEqual(alteracoesFicha({'requerente.nome':'A'},{'requerente.nome':'B'},['requerente.nome'],rotular,['requerente.nome']),[]);
 assert.deepEqual(alteracoesFicha({'n':1},{'n':'1'},['n']),[],'mesmo valor em tipo diferente não é alteração');
});

test('EDI-C8: caminho da conciliação (itens pelo id) vira o caminho plano da ficha',()=>{
 const r={requerente:{nome:'A'},corequerentes:[{id:'cr1',pessoa:{nome:'B'}},{id:'cr2',pessoa:{nome:'C'}}]};
 assert.equal(caminhoPlano(r,['requerente','nome']),'requerente.nome');
 assert.equal(caminhoPlano(r,['corequerentes','cr2','pessoa','nome']),'corequerentes.1.pessoa.nome');
 assert.equal(caminhoPlano(r,['corequerentes','sumiu','pessoa']),null);
});

test('EDI-C8: a ficha grava as alterações na auditoria e o histórico mostra de X para Y',()=>{
 assert.match(ficha,/const alteracoes = alteracoesFicha\(planoSalvo, planoAtual, alterados,/);
 // Integração onda 2: a mesma entrada também leva camposIA (IA-C4) quando a IA sugeriu campos.
 assert.match(ficha,/"Cadastro alterado", \{[^\n]*, alteracoes(, \.\.\.\(camposIA\.length \? \{ camposIA \} : \{\}\))? \}, \{ permitirOffline: true, retomarTransporteCadastro: true \}\)\);/);
 assert.match(lista,/a\.alteracoes\.map\(\(x, i\) => <li key=\{i\}>\{textoAlteracao\(x\)\}<\/li>\)/);
 assert.match(ficha,/Valores de CPF não são gravados no histórico\./);
});

test('UI-C7: o rótulo do código gravado na auditoria continua "Código do morador"',()=>{
 assert.equal(ROTULO_CODIGO_HISTORICO,'Código do morador');
 // Os dois rótulos gravados ("Cadastro alterado": detalhe e alteracoes[].campo) usam a constante.
 assert.equal(ficha.match(/k === "codigo" \? ROTULO_CODIGO_HISTORICO : rotuloCaminho\(/g)?.length,2);
 assert.doesNotMatch(ficha,/"Código do cliente"/);
});
