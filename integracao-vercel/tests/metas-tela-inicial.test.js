import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { atrasadasForaDaSemana } from '../src/metas-tela-inicial.js';

const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const pagina = fonte.slice(fonte.indexOf('function PaginaMetas('), fonte.indexOf('function AbaMetasNucleo('));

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
  assert.match(pagina, /<MetasAgrupadas metas=\{atrasadasAnteriores\}/);
});
