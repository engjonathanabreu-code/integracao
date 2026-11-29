import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,blank,id} from './fixture.js';import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {criarIdeiaPlanejamento,converterIdeiaPlanejamento,moverPlanejamento,ideiaPlanejamento,gerenciaPlanejamento} from '../src/planejamento-metas.js';
const setup=()=>{const base=fixture(),state=projetar(base,blank()),actor=state.db.usuarios[0];return {base,state,actor};};
function apply(base,ops){const b=copy(base);for(const op of ops){const rows=b[op.table]||=[];const matches=r=>Object.entries(op.key).every(([k,v])=>r[k]===v);if(op.insert)rows.push({...op.key,...op.changes});else{const row=rows.find(matches);assert.ok(row,op.table);if(op.remove)b[op.table]=rows.filter(r=>!matches(r));else Object.assign(row,op.changes);}}return b;}
test('ideia persiste apenas em complemento; conversão mantém ID, cria meta uma vez e usa referência canônica',()=>{const {base,state,actor}=setup(),d=copy(state.db);criarIdeiaPlanejamento(d,{id:id(500),titulo:'Conferir levantamento',semana:'2026-10-12',setor:'Topografia'},actor);const ops=prepararEdicao(state.db,d,state,actor);assert.ok(ops.some(o=>o.table==='integracao_metas'));assert.ok(!ops.some(o=>o.table==='metas'));const after=apply(base,ops),reload=projetar(after,blank());assert.ok(ideiaPlanejamento(reload.db.metas.find(m=>m.id===id(500))));const converted=copy(reload.db);converterIdeiaPlanejamento(converted,id(500),actor);const convOps=prepararEdicao(reload.db,converted,reload,actor);assert.equal(convOps.filter(o=>o.table==='metas'&&o.insert).length,1);assert.ok(convOps.some(o=>o.table==='integracao_metas'&&o.changes.referencia_tabela==='metas'&&o.changes.referencia_id===id(500)));const final=projetar(apply(after,convOps),blank());assert.equal(final.db.metas.filter(m=>m.id===id(500)).length,1);assert.equal(final.db.metas.find(m=>m.id===id(500)).status,'Em andamento');assert.equal(final.db.metas.length,state.db.metas.length+1);const repeated=copy(final.db);converterIdeiaPlanejamento(repeated,id(500),actor);assert.deepEqual(prepararEdicao(final.db,repeated,final,actor),[]);});
test('arrastar/reordenar persiste semana e ordem sem alterar prazo, responsáveis, status ou dados de metas existentes',()=>{const {base,state,actor}=setup(),d=copy(state.db),m=d.metas[0],original=copy(m);moverPlanejamento(d,m.id,'2026-10-19',null,actor);assert.equal(m.prazo,original.prazo);assert.deepEqual(m.responsaveis,original.responsaveis);assert.equal(m.status,original.status);const ops=prepararEdicao(state.db,d,state,actor);assert.ok(!ops.some(o=>o.remove));const updated=projetar(apply(base,ops),blank()).db.metas[0];assert.equal(updated.semana_inicio,'2026-10-19');assert.equal(updated.planejamento.ordem,0);assert.equal(updated.prazo,original.prazo);assert.equal(updated.id,original.id);});
test('membros não obtêm gestão; metas sem semana não são atribuídas automaticamente ao mover outro cartão',()=>{const {state,actor}=setup(),d=copy(state.db);assert.equal(gerenciaPlanejamento({setor:'topografia'}),false);assert.throws(()=>moverPlanejamento(d,d.metas[0].id,'2026-10-12',null,{setor:'topografia'}));const noWeek={...copy(d.metas[0]),id:id(501),semana_inicio:''};d.metas.push(noWeek);const before=copy(noWeek);moverPlanejamento(d,d.metas[0].id,'2026-10-12',null,actor);assert.deepEqual(noWeek,before);});

test('VIZ-M8: planejamento esconde encerradas por padrão e destaca prazo vencido', async () => {
  const {mostrarNoPlanejamento, prazoVencidoPlanejamento, encerradaPlanejamento} = await import('../src/planejamento-metas.js');
  const hoje = '2026-11-25';
  const aberta = {id: 'a', status: 'Em andamento', prazo: '2026-11-24'};
  const concluida = {id: 'c', status: 'Concluído', prazo: '2026-11-01'};
  const cancelada = {id: 'x', status: 'Cancelado', prazo: '2026-11-01'};
  const plano = {id: 'p', status: 'Plano', prazo: '2026-11-01', planejamento: {tipo: 'plano'}};
  assert.deepEqual([aberta, concluida, cancelada, plano].filter(m => mostrarNoPlanejamento(m)).map(m => m.id), ['a', 'p']);
  assert.equal([aberta, concluida, cancelada, plano].filter(m => mostrarNoPlanejamento(m, {mostrarEncerradas: true})).length, 4);
  assert.ok(mostrarNoPlanejamento(concluida, {status: 'Concluído'}));
  assert.ok(mostrarNoPlanejamento(cancelada, {status: 'Cancelado'}));
  assert.equal(encerradaPlanejamento(plano), false);
  assert.equal(prazoVencidoPlanejamento(aberta, hoje), true);
  assert.equal(prazoVencidoPlanejamento({...aberta, prazo: hoje}, hoje), false);
  assert.equal(prazoVencidoPlanejamento({...aberta, prazo: ''}, hoje), false);
  assert.equal(prazoVencidoPlanejamento(concluida, hoje), false);
  assert.equal(prazoVencidoPlanejamento(plano, hoje), false);
  assert.equal(prazoVencidoPlanejamento({status: 'Aguardando aprovação', prazo: '2026-11-24T10:00:00'}, hoje), true);
  const {readFileSync} = await import('node:fs');
  const tela = readFileSync(new URL('../src/PlanejamentoMetas.jsx', import.meta.url), 'utf8');
  assert.match(tela, /mostrarNoPlanejamento\(m,\{mostrarEncerradas,status\}\)/);
  assert.match(tela, /Mostrar concluídas e canceladas/);
  assert.match(tela, /<strong className="pm-prazo-vencido">Prazo vencido: /);
});
