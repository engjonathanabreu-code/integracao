import { numeroDinheiro } from '../src/leitor-dinheiro.js';
import { opcoesDeclaracao } from '../src/declarantes-comerciais.js';
import { ehPJ, preenchido } from '../src/requisitos-moradores.js';
import { flexionarGenero } from '../src/genero.js';
import { enderecoResidencialDe as enderecoDaPessoa } from '../src/endereco-requerente.js';
import vm from 'node:vm';
import { declaracoes } from './helpers/fonte-src.mjs';
import { montar, dadosExemplo } from './documentos-comerciais.fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { enderecoResidencialDe } from '../src/endereco-requerente.js';
import { prepararEdicao, projetar } from "../src/dados-compartilhados.js";
import { alteracoesConfirmadas } from "../src/confirmacao-mutacoes.js";
import { fixture, blank } from "./fixture.js";
import { conciliarEdicoes } from '../src/concorrencia.js';
import { camposAlteradosFicha } from '../src/ficha-alteracoes.js';
import { pendenciasQualificacao } from '../src/documentos-bloqueio.js';
import { casado, pessoa, CPFS, qualificar } from './documentos-bloqueio.fixture.js';

const ficha = () => {
 const p = casado();
 p.endereco = {...p.endereco, logradouro:'Rua Comum'};
 p.enderecoImovel = {...p.endereco, logradouro:'Rua do Lote'};
 p.corequerentes = [
  {id:'a', tipo:'normal', pessoa:pessoa('Ana Exemplo', CPFS[2], {estadoCivil:'União estável'}), conjuge:pessoa('Caio Exemplo',CPFS[3])},
  {id:'b', tipo:'normal', pessoa:pessoa('Beto Exemplo', CPFS[4] || CPFS[2]), conjuge:{}},
 ];
 return p;
};

test('ficha antiga herda endereço compartilhado sem criar valores nos registros', () => {
 const p = ficha(), original = structuredClone(p);
 for (const x of [p.requerente,p.conjuge,p.corequerentes[0].pessoa,p.corequerentes[0].conjuge,{}])
  assert.equal(enderecoResidencialDe(p,x), p.endereco);
 assert.equal(enderecoResidencialDe(p,{enderecoResidencial:null}), p.endereco);
 assert.equal(enderecoResidencialDe(p,{enderecoResidencial:{logradouro:'   '}}), p.endereco);
 const {texto} = qualificar(p);
 assert.match(texto, /residentes e domiciliados na Rua Comum/);
 assert.doesNotMatch(texto, /Rua do Lote|cada qual em seu endereço/);
 assert.deepEqual(p,original);
});

test('a qualificação distingue titular, cônjuge, demais requerentes e seus cônjuges', () => {
 const p = ficha();
 for (const [x,logradouro] of [[p.requerente,'Rua Titular'],[p.conjuge,'Rua Cônjuge'],[p.corequerentes[0].pessoa,'Rua Ana'],[p.corequerentes[0].conjuge,'Rua Caio']])
  x.enderecoResidencial = {...p.endereco,logradouro};
 const {texto,faltas} = qualificar(p);
 for (const rua of ['Titular','Cônjuge','Ana','Caio','Comum']) assert.ok(texto.includes('Rua '+rua),rua);
 assert.match(texto,/cada qual em seu endereço: Ana Exemplo \(.*?Rua Ana.*?\) e Caio Exemplo \(.*?Rua Caio/);
 assert.doesNotMatch(texto,/Rua do Lote/);
 assert.deepEqual(faltas,[]);
 p.corequerentes[0].conjuge.enderecoResidencial={logradouro:'Rua incompleta'};
 assert.match(pendenciasQualificacao(p).find(t=>t.includes('cônjuge do 2º')),/número.*município.*CEP/);
 assert.equal(enderecoResidencialDe(p,p.corequerentes[0].conjuge).municipio,undefined);
});

test('edições simultâneas conciliam por ID, preservam o imóvel e não criam falsos conflitos', () => {
 const base=ficha(), local=structuredClone(base), remoto=structuredClone(base);
 local.corequerentes[0].pessoa.enderecoResidencial={logradouro:'Rua Ana'};
 remoto.corequerentes.reverse();
 remoto.corequerentes[0].pessoa.enderecoResidencial={logradouro:'Rua Beto'};
 remoto.corequerentes[1].pessoa.telefone='47 9999';
 const {dados,conflitos}=conciliarEdicoes(base,local,remoto,{}, {colecao:'processos'});
 assert.deepEqual(conflitos,[]);
 assert.deepEqual(dados.corequerentes.map(x=>[x.id,x.pessoa.enderecoResidencial.logradouro]),[['b','Rua Beto'],['a','Rua Ana']]);
 assert.equal(dados.corequerentes[1].pessoa.telefone,'47 9999');
 assert.deepEqual(dados.enderecoImovel,base.enderecoImovel);
 assert.deepEqual(camposAlteradosFicha(dados,JSON.parse(JSON.stringify(dados))),[]);
});

test('disputa real na mesma pessoa e no mesmo campo não é silenciada; voltar ao comum não toca no imóvel', () => {
 const base=ficha(), local=structuredClone(base), remoto=structuredClone(base);
 local.corequerentes[0].pessoa.enderecoResidencial={logradouro:'Rua do Primeiro',cep:'89140000'};
 remoto.corequerentes[0].pessoa.enderecoResidencial={logradouro:'Rua do Segundo',municipio:'Ibirama'};
 const resultado=conciliarEdicoes(base,local,remoto);
 assert.deepEqual(resultado.conflitos.map(c=>c.caminho),[['corequerentes','a','pessoa','enderecoResidencial','logradouro']]);
 assert.equal(resultado.dados.corequerentes[0].pessoa.enderecoResidencial.municipio,'Ibirama');
 const reset=structuredClone(local);reset.corequerentes[0].pessoa.enderecoResidencial=null;
 assert.ok(camposAlteradosFicha(reset,local).includes('corequerentes.0.pessoa.enderecoResidencial.logradouro'));
 assert.equal(enderecoResidencialDe(JSON.parse(JSON.stringify(reset)),reset.corequerentes[0].pessoa).logradouro,'Rua Comum');
 assert.deepEqual(reset.enderecoImovel,base.enderecoImovel);
});

test('a escrita usa apenas o complemento do morador e a confirmação exige releitura do endereço', () => {
 const base=fixture(), p=ficha(), idFicha=base.fin_receb_clientes[0].id;
 base.integracao_moradores=[{colecao:'processos',registro_id:idFicha,referencia_id:idFicha,referencia_tabela:'fin_receb_clientes',
  dados:{endereco:p.endereco,enderecoImovel:p.enderecoImovel,corequerentes:p.corequerentes,conjuge:p.conjuge}}];
 const estado=projetar(base,blank()), depois=structuredClone(estado.db);
 const find=d=>d.processos.find(x=>x.id===idFicha);
 find(depois).requerente.enderecoResidencial={logradouro:'Rua Nova'};
 find(depois).corequerentes[0].pessoa.enderecoResidencial={logradouro:'Rua da Outra Pessoa'};
 const ops=prepararEdicao(estado.db,depois,estado,estado.db.usuarios[0]);
 assert.deepEqual(ops.map(o=>o.table),['integracao_moradores']);
 assert.equal(alteracoesConfirmadas(estado.db,depois,estado.db,{},ops),false);
 const payload=JSON.parse(JSON.stringify(ops[0].changes));
 assert.equal(payload.dados.requerente.enderecoResidencial.logradouro,'Rua Nova');
 assert.deepEqual(payload.dados.endereco,p.endereco);
 assert.deepEqual(payload.dados.enderecoImovel,p.enderecoImovel);
 Object.assign(base.integracao_moradores[0],payload);
 const relido=projetar(base,blank()).db;
 assert.equal(alteracoesConfirmadas(estado.db,depois,relido,{},ops),true);
 assert.equal(find(relido).corequerentes[0].pessoa.enderecoResidencial.logradouro,'Rua da Outra Pessoa');
 assert.deepEqual(prepararEdicao(relido,structuredClone(relido),projetar(base,blank()),estado.db.usuarios[0]),[]);
});

test('cada declaração usa só a pessoa escolhida, seu endereço e sua assinatura', () => {
 const p=ficha();
 Object.assign(p.endereco,{municipio:'Cidade Comum',uf:'SC'});
 p.requerente.enderecoResidencial={...p.endereco,logradouro:'Rua Titular',municipio:'Cidade Residencial',uf:'PR'};
 p.corequerentes[0].pessoa.enderecoResidencial={...p.endereco,logradouro:'Rua Outra Pessoa',municipio:'Cidade Outra',uf:'RS'};
 const dados={...dadosExemplo,nome:p.requerente.nome,cpf:p.requerente.cpf,municipio:'Município do Projeto/SC',endereco:'Rua Titular',
  municipioResidencia:'Cidade Residencial/PR',cep:'89140000',qualificacaoCompleta:qualificar(p).texto,renda:'R$ 2.400,00'};
 p.requerente.renda='1.275,10'; p.corequerentes[0].pessoa.renda='854,63'; p.conjuge.renda=0;
 const ctx=vm.createContext({ehPJ,preenchido,flexionarGenero,enderecoResidencialDe:enderecoDaPessoa,fmtCPF:x=>x,fmtCNPJ:x=>x, reais:x=>numeroDinheiro(x)?.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})});
 vm.runInContext(declaracoes('AbaComercialCliente.jsx','enderecoLinha','dadosDeclaranteComercial')+';this.individualizar=dadosDeclaranteComercial;',ctx);
 for(const tipo of ['dec_endereco','dec_renda']){
  const opcoes=opcoesDeclaracao(p,tipo);
  assert.ok(opcoes.some(x=>x.id==='corequerentes:a'));
  for(const [id,nome,rua,cidade,outro,renda] of [
   ['requerente','Titular Teste','Rua Titular','Cidade Residencial/PR','Ana Exemplo','1.275,10'],
   ['corequerentes:a','Ana Exemplo','Rua Outra Pessoa','Cidade Outra/RS','Titular Teste','854,63'],
   ['conjuge','Conjuge Teste','Rua Comum','Cidade Comum/SC','Titular Teste','0,00'],
  ]){
   const d=ctx.individualizar(dados,opcoes.find(x=>x.id===id),p,tipo);
   assert.equal(d.firmaDeclarante.nome,nome);
   if (tipo==='dec_renda') {assert.ok(d.renda.endsWith(renda));assert.notEqual(d.renda,dados.renda);}
   else assert.equal(d.renda,dados.renda);
   for(const db of [{},{modelosDoc:{[tipo]:'{{p:{{qualificacao}} declara residência na {{endereco}}, {{municipio}}.}}\n{{assinatura_todos}}'}}]){
    const html=montar(tipo,d,db,{});
    for(const t of [nome,rua,cidade])assert.ok(html.includes(t),t);
    assert.ok(!html.includes(outro));
    if (tipo==='dec_renda'&&!db.modelosDoc) {assert.match(html,/renda mensal individual/);assert.ok(html.includes(renda));assert.ok(!html.includes('2.400,00'));}
    assert.doesNotMatch(html,/Município do Projeto|\{\{/);
   }
  }
 }
 assert.match(dados.qualificacaoCompleta,/Ana Exemplo/,'qualificação coletiva continua disponível para os demais documentos');
 assert.equal(dados.municipio,'Município do Projeto/SC');
});
