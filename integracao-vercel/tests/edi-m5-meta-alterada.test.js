// EDI-M5: ao abrir Editar, a pessoa é avisada do que outra pessoa mudou na meta
// desde que a janela foi aberta, com os nomes usados na tela.
import test from 'node:test';
import assert from 'node:assert/strict';
import {camposMetaAlterados,listaEmPortugues} from '../src/atualizacoes-adiadas.js';

const meta={id:'m1',titulo:'Levantamento',prazo:'2026-12-01',status:'Em andamento',responsaveis:['u1'],checklist:[{id:'c1',titulo:'A',concluido:false}],historico:[{id:'h1'}],observacoes:''};
test('lista os campos alterados sem nomes técnicos e ignora só o histórico',()=>{
 assert.deepEqual(camposMetaAlterados(meta,structuredClone(meta)),[]);
 assert.deepEqual(camposMetaAlterados(meta,{...meta,historico:[{id:'h1'},{id:'h2'}]}),[]);
 const depois={...meta,prazo:'2026-12-10',responsaveis:['u1','u2'],checklist:[{id:'c1',titulo:'A',concluido:true}],historico:[]};
 assert.deepEqual(camposMetaAlterados(meta,depois),['prazo','responsáveis','checklist']);
 assert.deepEqual(camposMetaAlterados(meta,{...meta,associacao_tipo:'nucleo',associacao_id:'n1'}),['vínculo']);
 assert.deepEqual(camposMetaAlterados(meta,{...meta,solicitacaoConclusao:{por:'u2'}}),['outros dados']);
 // Vazio e ausente são a mesma coisa (observações sem texto).
 assert.deepEqual(camposMetaAlterados({...meta,observacoes:undefined},{...meta,observacoes:null}),[]);
 assert.deepEqual(camposMetaAlterados(meta,null),['a meta foi arquivada ou ficou indisponível']);
});
test('listaEmPortugues',()=>{
 assert.equal(listaEmPortugues(['prazo']),'prazo');
 assert.equal(listaEmPortugues(['prazo','status','checklist']),'prazo, status e checklist');
});
