import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {fixture,blank,id} from './fixture.js';import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {criarPlanoPlanejamento,converterPlanoPlanejamento,errosConversaoPlano} from '../src/planejamento-metas.js';

// USO-M11: 9 metas (5%) estavam sem responsável. O formulário de meta já exigia
// alguém; o plano do planejamento virava meta sem ninguém. A conversão passa a exigir.
test('plano sem responsável não pode ser convertido em meta',()=>{
  assert.deepEqual(errosConversaoPlano({responsaveis:[]}),['Escolha ao menos um responsável antes de converter em meta.']);
  assert.deepEqual(errosConversaoPlano({}),['Escolha ao menos um responsável antes de converter em meta.']);
  assert.deepEqual(errosConversaoPlano({responsaveis:['u1']}),[]);
});

test('plano convertido com responsável grava a meta e o responsável juntos',()=>{
  const base=fixture(),state=projetar(base,blank()),ator=state.db.usuarios[0],d=copy(state.db);
  criarPlanoPlanejamento(d,{id:id(810),titulo:'Plano fictício com responsável',semana:'2026-12-07',setor:'Topografia'},ator);
  const plano=d.metas.find(m=>m.id===id(810));plano.responsaveis=[ator.id];
  assert.deepEqual(errosConversaoPlano(plano),[]);
  converterPlanoPlanejamento(d,plano.id,ator);
  const ops=prepararEdicao(state.db,d,state,ator);
  assert.equal(ops.filter(o=>o.table==='metas'&&o.insert).length,1);
  assert.ok(ops.some(o=>o.table==='meta_responsaveis'&&o.insert&&o.key.meta_id===id(810)),'o responsável vai junto com a meta');
});

test('janela do plano exige responsável antes de Converter em meta e só grava ao converter',()=>{
  const fonte=readFileSync(new URL('../src/PlanejamentoMetas.jsx',import.meta.url),'utf8');
  assert.match(fonte,/if\(converter\)\{const \[erro\]=errosConversaoPlano\(ideia,setoresUnicos\(db\.setoresMeta\)\);if\(erro\)\{setToast\(erro\);return;\}\}/);
  assert.match(fonte,/if\(converter\)m\.responsaveis=\[\.\.\.ideia\.responsaveis\]/);
  assert.match(fonte,/Responsáveis da meta \(obrigatório para converter\)/);
});
