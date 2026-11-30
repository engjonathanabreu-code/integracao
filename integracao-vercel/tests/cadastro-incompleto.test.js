import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {pendencias,requisitosEtapa,ETAPAS,contexto,acharDuplicado,documentoValido,faltantesPessoa,temConjuge,ehPJ,cpfValido,cnpjValido,parseNum,COM_CONJUGE} from '../src/requisitos-moradores.js';
import {conferirNovoMorador} from '../src/novo-morador.js';

// COD-C10: cadastro antigo sem o bloco do requerente ou do cônjuge (ou com null) não derruba as telas.
const antigo=(extra={})=>({id:'p-antigo',codigo:'TST01_001',remessaId:'r1',municipioId:'m1',nucleoId:'',situacao:'Ativo',etapa:0,...extra});
const bom={id:'p-bom',codigo:'TST01_002',remessaId:'r1',municipioId:'m1',nucleoId:'',situacao:'Ativo',etapa:0,requerente:{nome:'Pessoa Fictícia',cpf:'529.982.247-25',estadoCivil:'Casado(a)'},conjuge:{nome:''}};
const banco=(...processos)=>({processos,nucleos:[],remessas:[],municipios:[]});

test('regras do morador aceitam requerente e cônjuge ausentes ou nulos',()=>{
 for(const p of [antigo(),antigo({requerente:null,conjuge:null}),antigo({requerente:{estadoCivil:'Casado(a)'},conjuge:null})]){
  const db=banco(p,bom);
  for(const e of ETAPAS)assert.doesNotThrow(()=>requisitosEtapa(e.id,p,contexto(db,p)),e.id);
  assert.doesNotThrow(()=>pendencias(db,p));
  assert.doesNotThrow(()=>acharDuplicado(db,bom));
 }
 assert.equal(documentoValido(undefined),false);
 assert.ok(faltantesPessoa(null,false).length>0);
});

test('Novo morador confere a remessa mesmo com um cadastro antigo incompleto',()=>{
 const r=conferirNovoMorador({remessaId:'r1',prefixoMunicipio:'TST',codigoGerado:'TST01_003',nome:'Outra Pessoa',cpf:'529.982.247-25',confirmaDup:false},[antigo(),antigo({id:'x',requerente:null}),bom]);
 assert.equal(r.cpfDup.id,'p-bom');
});

const fonte=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=ini=>fonte.slice(fonte.indexOf(ini),fonte.indexOf('\n}',fonte.indexOf(ini))+2);
test('alertas da lista, ficha e resumo da condição tratam os blocos ausentes',()=>{
 const tela={ehPJ,cpfValido,cnpjValido,parseNum,COM_CONJUGE,temConjuge,idade:()=>null,clone:structuredClone,enderecoVazio:()=>({}),reais:v=>String(v),ENTRADA_PARCELADA:'Entrada parcelada'};
 vm.createContext(tela);
 vm.runInContext(fonte.slice(fonte.indexOf('const SECOES = ['),fonte.indexOf('const extrair = (p)'))+fonte.slice(fonte.indexOf('const extrair = (p)'),fonte.indexOf('\n',fonte.indexOf('const extrair = (p)')))+trecho('function alertasDados(')+trecho('function resumoCondicoes(')+';this.extrair=extrair;this.alertasDados=alertasDados;this.resumoCondicoes=resumoCondicoes;',tela);
 assert.deepEqual([...tela.alertasDados(antigo({requerente:{estadoCivil:'Casado(a)'}}),{})].filter(a=>/cônjuge/.test(a)),['Estado civil "Casado(a)" sem cônjuge cadastrado']);
 assert.doesNotThrow(()=>tela.alertasDados(antigo({requerente:null,conjuge:null,social:null}),{}));
 const ficha=tela.extrair(antigo({conjuge:null}));
 assert.equal(JSON.stringify([ficha.requerente,ficha.conjuge]),'[{},{}]');
 assert.equal(tela.resumoCondicoes({}),'Sem condição definida');
});

test('lista de moradores e cabeçalho da ficha leem os blocos com cuidado',()=>{
 const lista=fonte.slice(fonte.indexOf('function TabProcessos('),fonte.indexOf('function TabQuadro('));
 assert.match(lista,/so\(p\.requerente\?\.cpf\)\.includes\(bd\) \|\| so\(p\.conjuge\?\.cpf\)/);assert.match(lista,/\{p\.conjuge\?\.nome && /);
 assert.match(lista,/p\.conjuge\?\.nome \|\| ""/);
 const ficha=fs.readFileSync(new URL('../src/PaginaProcesso.jsx',import.meta.url),'utf8');
 const ini=ficha.indexOf('<h1>{p.codigo} {p.requerente'),cabeca=ficha.slice(ini,ficha.indexOf('<BotaoArquivar colecao="processos" registro={p} />',ini));assert.ok(ini>0);
 assert.match(cabeca,/p\.requerente\?\.nome/);assert.match(cabeca,/p\.conjuge\?\.nome/);
});
