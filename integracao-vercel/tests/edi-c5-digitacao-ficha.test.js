import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {errosDigitacaoFicha,telefoneValido,emailValido,nascimentoValido} from '../src/ficha-validacao.js';
import {avisoErrosCadastro} from '../src/interface-regras.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
const cadastro=readFileSync(new URL('../src/AbaCadastro.jsx',import.meta.url),'utf8');
const bloco=cadastro.slice(cadastro.indexOf('function BlocoPessoa('),cadastro.indexOf('function BlocoEndereco('));
const HOJE='2026-11-29';
const pessoa=(x={})=>({nome:'',telefone:'',email:'',nascimento:'',...x});
const fichaBase=()=>({requerente:pessoa({nome:'Maria'}),conjuge:pessoa(),corequerentes:[{id:'cr1',pessoa:pessoa({nome:'João'}),conjuge:pessoa()}],ocupantes:[{id:'oc1',pessoa:pessoa({nome:'Lia'})}]});

test('EDI-C5: regras de telefone, e-mail e nascimento',()=>{
 for(const v of ['','(47) 99999-0000','+55 47 3333-4444','47 3333.4444','47 99999-0000 / 47 98888-1111'])assert.equal(telefoneValido(v),true,v);
 for(const v of ['não tem','47 9999-OOOO','99999','tel: 4733334444'])assert.equal(telefoneValido(v),false,v);
 for(const v of ['','maria@exemplo.com.br',' joao.silva@x.co '])assert.equal(emailValido(v),true,v);
 for(const v of ['maria','maria@','maria@exemplo','maria @exemplo.com','@exemplo.com'])assert.equal(emailValido(v),false,v);
 assert.equal(nascimentoValido('2026-11-29',HOJE),true);assert.equal(nascimentoValido('2026-11-30',HOJE),false);assert.equal(nascimentoValido('',HOJE),true);
});

test('EDI-C5: erros digitados nesta edição entram na lista que impede salvar, para cada pessoa da ficha',()=>{
 const salvo=fichaBase(),r=fichaBase();
 r.requerente.nascimento='2027-01-10';r.requerente.telefone='não tem';r.requerente.email='maria@';
 r.conjuge.email='conjuge';r.corequerentes[0].pessoa.telefone='12';r.corequerentes[0].conjuge.nascimento='2030-01-01';r.ocupantes[0].pessoa.email='lia@';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,HOJE),[
  'Data de nascimento do requerente, que está no futuro','Telefone do requerente','E-mail do requerente',
  'E-mail do cônjuge','Telefone de João','Data de nascimento do cônjuge de João, que está no futuro','E-mail de Lia']);
 assert.match(avisoErrosCadastro(errosDigitacaoFicha(r,salvo,HOJE)).mensagem,/^Corrija antes de salvar: Data de nascimento do requerente, que está no futuro, Telefone do requerente/);
 assert.deepEqual(errosDigitacaoFicha(salvo,salvo,HOJE),[]);
});

test('EDI-C5: valor antigo já gravado assim não impede salvar outra alteração',()=>{
 const salvo=fichaBase();salvo.requerente.telefone='recado com a vizinha';salvo.requerente.email='maria@';
 const r=structuredClone(salvo);r.requerente.nome='Maria da Silva';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,HOJE),[]);
 r.requerente.telefone='recado com a filha';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,HOJE),['Telefone do requerente'],'mexeu no campo: precisa corrigir');
 const novo=fichaBase();novo.corequerentes.push({id:'cr2',pessoa:pessoa({nome:'Rui',email:'rui'}),conjuge:pessoa()});
 assert.deepEqual(errosDigitacaoFicha(novo,fichaBase(),HOJE),['E-mail de Rui'],'pessoa nova é conferida inteira');
 assert.deepEqual(errosDigitacaoFicha({requerente:pessoa({telefone:'abc'})},undefined,HOJE),['Telefone do requerente']);
});

test('EDI-C5: a ficha usa a regra no Salvar e mostra o erro nos campos',()=>{
 assert.match(ficha,/invalidos\.push\(\.\.\.errosDigitacaoFicha\(rascunho, baseFormulario\.current, new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\)\);/);
 assert.ok(ficha.indexOf('errosDigitacaoFicha(')<ficha.indexOf('if (invalidos.length) {'));
 assert.equal((bloco.match(/erro=\{telefoneValido\(x\.telefone\) \? "" : MENSAGEM_TELEFONE\}/g)||[]).length,2);
 assert.equal((bloco.match(/erro=\{emailValido\(x\.email\) \? "" : MENSAGEM_EMAIL\}/g)||[]).length,2);
});
