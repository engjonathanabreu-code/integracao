import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {SEM_SETOR_META,metaNoSetor,colunaMetasAtivas,colunasMetasAtivas,gravarOrdemColuna} from '../src/metas-kanban.js';
const ana={id:'a',erpRef:'ea'},bia={id:'b'},caio={id:'c'};
const metas=[
 {id:1,setor:'Projetos',status:'Em andamento',responsaveis:['ea'],ordemColuna:1},
 {id:2,setor:'Topografia',status:'Em andamento',responsaveis:['a'],ordemColuna:0},
 {id:3,setor:'Projetos',status:'Concluído',responsaveis:['b']},
 {id:4,setor:'',status:'Aguardando aprovação',responsaveis:['b'],prazo:'2026-10-01'},
 {id:5,setor:'Projetos',status:'Em andamento',responsaveis:['b','a'],prazo:'2026-09-01'},
];
test('filtro de setor mantém as metas do setor e aceita metas sem setor',()=>{
 assert.deepEqual(metas.filter(m=>metaNoSetor(m,'Projetos')).map(m=>m.id),[1,3,5]);
 assert.deepEqual(metas.filter(m=>metaNoSetor(m,SEM_SETOR_META)).map(m=>m.id),[4]);
 assert.equal(metas.filter(m=>metaNoSetor(m,'')).length,5);
});
test('quadro mostra só quem tem metas ativas no filtro, na ordem da coluna',()=>{
 const projetos=metas.filter(m=>metaNoSetor(m,'Projetos'));
 assert.deepEqual(colunasMetasAtivas([ana,bia,caio],projetos).map(c=>[c.usuario.id,c.metas.map(m=>m.id)]),[['a',[1,5]],['b',[5]]]);
 assert.deepEqual(colunaMetasAtivas(metas,ana).map(m=>m.id),[2,1,5]);
 assert.equal(colunasMetasAtivas([ana,bia,caio],projetos,true).length,3);
 assert.deepEqual(colunasMetasAtivas([caio],projetos),[]);
});

test('COD-M5: reordenar a coluna de uma pessoa não muda a ordem da outra na mesma meta',()=>{
 const lista=[
  {id:'x',status:'Em andamento',responsaveis:['a','b'],ordemColuna:0},
  {id:'y',status:'Em andamento',responsaveis:['a','b'],ordemColuna:1},
  {id:'z',status:'Em andamento',responsaveis:['b'],ordemColuna:2},
 ];
 assert.deepEqual(colunaMetasAtivas(lista,ana).map(m=>m.id),['x','y'],'sem ordem própria vale a posição antiga');
 gravarOrdemColuna(lista,ana,['y','x']);
 assert.deepEqual(colunaMetasAtivas(lista,ana).map(m=>m.id),['y','x']);
 assert.deepEqual(colunaMetasAtivas(lista,bia).map(m=>m.id),['x','y','z'],'a coluna da Bia continua igual');
 gravarOrdemColuna(lista,bia,['z','x','y']);
 assert.deepEqual(colunaMetasAtivas(lista,bia).map(m=>m.id),['z','x','y']);
 assert.deepEqual(colunaMetasAtivas(lista,ana).map(m=>m.id),['y','x'],'e a da Ana não volta');
 assert.deepEqual(lista.map(m=>m.ordemColuna),[0,1,2],'a posição antiga não é regravada');
});
test('COD-M5: a tela grava a ordem só para a pessoa da coluna',()=>{
 const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 const mover=fonte.slice(fonte.indexOf('const moverNaColuna = '),fonte.indexOf('const salvarSetor = '));
 assert.match(mover,/gravarOrdemColuna\(d\.metas, u, ordem\)/);assert.doesNotMatch(mover,/q\.ordemColuna = k/);
});
