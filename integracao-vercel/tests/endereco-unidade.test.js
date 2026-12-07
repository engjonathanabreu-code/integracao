import test from 'node:test';
import assert from 'node:assert/strict';
import {conciliarEdicoes} from '../src/concorrencia.js';
import {enderecoDaUnidade,temEnderecoDaUnidade,conciliarEnderecoDaUnidade,editarEnderecoDaUnidade} from '../src/endereco-unidade.js';
import {prepararEdicao,projetar} from '../src/dados-compartilhados.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {fixture,blank} from './fixture.js';

const lotes=()=>({
 endereco:{logradouro:'Rua Residencial'},
 enderecoImovel:{logradouro:'Rua Comum',numero:'42',municipio:'Cidade Comum',uf:'SC'},
 unidades:[
   {id:'a',area:'100',memorial:'',loteQuadra:'Lote 1, Quadra 2'},
   {id:'b',area:'80',memorial:'',loteQuadra:'Lote 2, Quadra 2'},
 ],
});

test('endereço próprio não contamina A, o endereço comum, nem a residência do requerente',()=>{
 const p=lotes(), [a,b]=p.unidades;
 assert.strictEqual(enderecoDaUnidade(p,b),p.enderecoImovel);
 b.enderecoImovel={logradouro:'Rua do Lote B',numero:'3'};
 assert.equal(enderecoDaUnidade(p,b).logradouro,'Rua do Lote B');
 assert.equal(enderecoDaUnidade(p,b).municipio,undefined,'não herda outros campos do endereço comum');
 assert.strictEqual(enderecoDaUnidade(p,a),p.enderecoImovel);
 assert.equal(temEnderecoDaUnidade({enderecoImovel:{logradouro:'  '}}),false);
 assert.deepEqual(enderecoDaUnidade({endereco:p.endereco},a),{});
});

test('o campo usa a conciliação de edição e preserva conflitos reais por unidade',()=>{
 assert.deepEqual(conciliarEnderecoDaUnidade(undefined,{logradouro:'B'},{numero:'8'}),{numero:'8',logradouro:'B'});
 assert.deepEqual(conciliarEnderecoDaUnidade({logradouro:'Antes'},{logradouro:'Novo'},{logradouro:'Novo'}),{logradouro:'Novo'});
 assert.throws(()=>conciliarEnderecoDaUnidade(undefined,{logradouro:'Um'},{logradouro:'Dois'}),/outra sessão/);
 assert.throws(()=>conciliarEnderecoDaUnidade({logradouro:'Antes'},null,{logradouro:'Antes',numero:'8'}),/outra sessão/);
 assert.equal(conciliarEnderecoDaUnidade({logradouro:'Antes'},null,null),null);
 const p=lotes(),local=structuredClone(p),remoto=structuredClone(p);
 local.unidades[1].enderecoImovel={logradouro:'B'};
 remoto.unidades[0].enderecoImovel={logradouro:'A'};
 remoto.unidades.reverse();
 const r=conciliarEdicoes(p,local,remoto,{}, {colecao:'processos'});
 assert.deepEqual(r.conflitos,[]);
 assert.deepEqual(r.dados.unidades.map(u=>[u.id,u.enderecoImovel.logradouro]),[['b','B'],['a','A']]);
});

test('salva e relê pelo mesmo registro; limpar o endereço próprio não apaga o comum',()=>{
 const b=fixture(), id=b.fin_receb_clientes[0].id,p=lotes();
 b.integracao_moradores=[{colecao:'processos',registro_id:id,referencia_tabela:'fin_receb_clientes',referencia_id:id,dados:p}];
 const atual=()=>projetar(b,blank()), ficha=d=>d.processos.find(x=>x.id===id), inicial=atual();
 function salvar(v){
  const antes=atual(),depois=structuredClone(antes.db);
  ficha(depois).unidades[1].enderecoImovel=v;
  const ops=prepararEdicao(antes.db,depois,antes,antes.db.usuarios[0]);
  assert.deepEqual(ops.map(o=>o.table),['integracao_moradores']);
  assert.equal(alteracoesConfirmadas(antes.db,depois,antes.db,{},ops),false);
  Object.assign(b.integracao_moradores[0],JSON.parse(JSON.stringify(ops[0].changes)));
  const relido=atual().db;
  assert.equal(alteracoesConfirmadas(antes.db,depois,relido,{},ops),true);
  return ficha(relido);
 }
 const proprio=salvar({logradouro:'B'});
 assert.equal(enderecoDaUnidade(proprio,proprio.unidades[1]).logradouro,'B');
 assert.deepEqual(proprio.unidades[0],ficha(inicial.db).unidades[0]);
 const comum=salvar(null);
 assert.equal(comum.unidades[1].enderecoImovel,null);
 assert.deepEqual(enderecoDaUnidade(comum,comum.unidades[1]),p.enderecoImovel);
 assert.deepEqual(comum.endereco,p.endereco);
});

test('desistir de preencher campo novo não suja a ficha; retirar exceção salva usa null',()=>{
 const b=lotes().unidades[1];
 const editada=editarEnderecoDaUnidade(b,b,'logradouro','Rua B');
 assert.deepEqual(editarEnderecoDaUnidade(editada,b,'logradouro',''),b);
 assert.deepEqual(editarEnderecoDaUnidade(editada,b,null,null),b);
 assert.equal(editarEnderecoDaUnidade(editada,editada,null,null).enderecoImovel,null);
});
