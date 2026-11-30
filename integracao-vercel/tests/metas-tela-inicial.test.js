import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { atrasadasForaDaSemana } from '../src/metas-tela-inicial.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const pagina = declaracoes('PaginaMetas.jsx','PaginaMetas');

test('VIZ-M6: meta vencida da semana selecionada não se repete na seção de atrasadas', () => {
  const daSemana = [{ id: 'semana-vencida', prazo: '2026-11-24' }, { id: 'semana-no-prazo', prazo: '2026-11-30' }];
  const atrasadas = [{ id: 'antiga', prazo: '2026-10-01' }, daSemana[0], { id: 'outra', prazo: '2026-11-10' }];
  const antes = structuredClone(atrasadas);
  assert.deepEqual(atrasadasForaDaSemana(atrasadas, daSemana).map(m => m.id), ['antiga', 'outra']);
  assert.deepEqual(atrasadas, antes);
  assert.deepEqual(atrasadasForaDaSemana(atrasadas, []).map(m => m.id), ['antiga', 'semana-vencida', 'outra']);
  assert.deepEqual(atrasadasForaDaSemana(), []);
});

test('VIZ-M6: o indicador Em atraso continua contando todas as atrasadas; a seção usa a lista sem repetição', () => {
  assert.match(pagina, /const atrasadasAnteriores = atrasadasForaDaSemana\(atrasadas, daSemana\);/);
  assert.match(pagina, /<Indicador titulo="Em atraso" valor=\{atrasadas\.length\}/);
  assert.match(pagina, /<MetasAgrupadas metas=\{atrasadasAnteriores[.}]/);
});

test('VIZ-M5: indicadores filtram por ativas, atrasadas e aguardando aprovação', async () => {
  const { metaNoIndicador, ROTULOS_INDICADOR_META } = await import('../src/metas-tela-inicial.js');
  const hoje = '2026-11-25';
  const metas = [
    { id: 'andamento', status: 'Em andamento', prazo: '2026-12-01' },
    { id: 'vencida', status: 'Em andamento', prazo: '2026-11-24' },
    { id: 'aprovacao-vencida', status: 'Aguardando aprovação', prazo: '2026-11-01' },
    { id: 'aprovacao', status: 'Aguardando aprovação', prazo: '' },
    { id: 'concluida-vencida', status: 'Concluído', prazo: '2026-10-01' },
    { id: 'cancelada', status: 'Cancelado', prazo: '2026-10-01' },
    { id: 'vence-hoje', status: 'Em andamento', prazo: hoje },
  ];
  const ids = f => metas.filter(m => metaNoIndicador(m, f, hoje)).map(m => m.id);
  assert.equal(ids('').length, metas.length);
  assert.equal(ids('desconhecido').length, metas.length);
  assert.deepEqual(ids('ativas'), ['andamento', 'vencida', 'aprovacao-vencida', 'aprovacao', 'vence-hoje']);
  assert.deepEqual(ids('atrasadas'), ['vencida', 'aprovacao-vencida']);
  assert.deepEqual(ids('aprovacao'), ['aprovacao-vencida', 'aprovacao']);
  assert.equal(ROTULOS_INDICADOR_META.aprovacao, 'Aguardando aprovação');
});

test('VIZ-M5: os quatro indicadores do topo são botões e filtram as duas seções', () => {
  for (const titulo of ['Metas da semana', 'Metas ativas', 'Em atraso', 'Aguardando aprovação']) assert.match(pagina, new RegExp(`<Indicador titulo="${titulo}"[^\\n]*onClick=`));
  assert.match(pagina, /<MetasAgrupadas metas=\{daSemana\.filter\(noIndicador\)\}/);
  assert.match(pagina, /<MetasAgrupadas metas=\{atrasadasAnteriores\.filter\(noIndicador\)\}/);
  const indicador = fonte.slice(fonte.indexOf('function Indicador('), fonte.indexOf('function GraficoSemanas('));
  assert.match(indicador, /"aria-pressed": !!ativo/);
  assert.match(indicador, /const Caixa = onClick \? "button" : "div";/);
});

test('VIZ-M9: selo descreve título, setor e indicador ativos', async () => {
  const { filtrosAtivosMetas } = await import('../src/metas-tela-inicial.js');
  assert.deepEqual(filtrosAtivosMetas(), []);
  assert.deepEqual(filtrosAtivosMetas({ titulo: '   ' }), []);
  assert.deepEqual(filtrosAtivosMetas({ titulo: ' ofício ', setor: 'Projetos', indicador: 'atrasadas' }), ['Título: “ofício”', 'Setor: Projetos', 'Em atraso']);
  assert.deepEqual(filtrosAtivosMetas({ setor: '__sem__', semSetor: '__sem__' }), ['Sem setor']);
  assert.deepEqual(filtrosAtivosMetas({ indicador: 'inexistente' }), []);
});

test('VIZ-M9: a barra mostra o selo com Limpar filtros nas visões que usam o filtro', () => {
  assert.match(pagina, /\["home", "ativas", "os"\]\.includes\(tela\) \? filtrosAtivosMetas\(/);
  assert.match(pagina, /\{filtrosAtivos\.length > 0 && <span className="metas-filtro-ativo">/);
  assert.match(pagina, /onClick=\{\(\) => \{ setBuscaTitulo\(""\); setFiltroSetor\(""\); setFiltroIndicador\(""\); \}\}>Limpar filtros</);
  assert.ok(pagina.indexOf('const filtrosAtivos =') < pagina.indexOf('const barra ='));
});
