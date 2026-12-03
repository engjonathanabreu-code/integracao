// PEND-29: rascunho da unidade do levantamento de campo. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rascunhoCampoValido} from '../src/rascunho-campo.js';

const valido={versao:1,em:'2026-12-03T10:00:00Z',base:'',respostas:{i1:'sim'},confrontantes:{frente:'Rua fictícia'},fotos:[{id:'f1',chave:'integracao-foto-v4-f1',tipo:'fachada'}],geo:{lat:-27,lng:-48}};
test('só o formato gravado pelo formulário é recuperado',()=>{
 assert.deepEqual(rascunhoCampoValido(JSON.stringify(valido)),{em:valido.em,base:'',respostas:valido.respostas,confrontantes:valido.confrontantes,fotos:valido.fotos,geo:valido.geo});
 assert.equal(rascunhoCampoValido(JSON.stringify({...valido,geo:null})).geo,null);
 for(const ruim of [null,'','{',JSON.stringify([]),JSON.stringify({...valido,versao:2}),JSON.stringify({...valido,em:'ontem'}),JSON.stringify({...valido,respostas:[]}),
  JSON.stringify({...valido,fotos:[{chave:'x'}]}),JSON.stringify({...valido,fotos:[{id:'f1',dataUrl:'data:'}]})])
  assert.equal(rascunhoCampoValido(ruim),null,String(ruim));
});
