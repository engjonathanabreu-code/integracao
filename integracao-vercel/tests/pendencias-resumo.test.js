import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resumoTiposPendencia, filtrarPendenciasPorTipo, TIPO_ALERTA_DADOS, CABECALHO_CSV_PENDENCIAS, alertaParaCsv } from '../src/pendencias-resumo.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const grupos = [
  { p: { id: 'a' }, pend: [{ id: 'rg', label: 'RG do requerente' }, { id: 'rg2', label: 'RG do requerente' }, { id: 'cr', label: 'Certidão' }], alertas: [] },
  { p: { id: 'b' }, pend: [{ id: 'rg', label: 'RG do requerente' }], alertas: ['CPF inválido'] },
  { p: { id: 'c' }, pend: [], alertas: ['Nome vazio', 'Sem endereço'] },
  { p: { id: 'd' }, pend: [{ id: 'x', label: '' }], alertas: [] },
];

test('VIZ-C6: resumo conta moradores por tipo de pendência, do mais frequente ao menos', () => {
  const antes = structuredClone(grupos);
  assert.deepEqual(resumoTiposPendencia(grupos).map(t => [t.rotulo, t.qtd]), [
    ['Alertas de dados', 2], ['RG do requerente', 2], ['Certidão', 1], ['Pendência sem nome', 1],
  ]);
  assert.deepEqual(grupos, antes);
  assert.deepEqual(resumoTiposPendencia(), []);
});

test('VIZ-C6: tocar num tipo filtra os moradores; vazio mostra todos', () => {
  assert.deepEqual(filtrarPendenciasPorTipo(grupos, 'RG do requerente').map(g => g.p.id), ['a', 'b']);
  assert.deepEqual(filtrarPendenciasPorTipo(grupos, TIPO_ALERTA_DADOS).map(g => g.p.id), ['b', 'c']);
  assert.deepEqual(filtrarPendenciasPorTipo(grupos, 'Pendência sem nome').map(g => g.p.id), ['d']);
  assert.equal(filtrarPendenciasPorTipo(grupos, ''), grupos);
  assert.deepEqual(filtrarPendenciasPorTipo(grupos, 'Inexistente'), []);
});

test('VIZ-C6: aba Pendências mostra o resumo clicável e mantém a exportação completa', () => {
  const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const aba = declaracoes('App.jsx', 'TabPendencias');
  assert.match(aba, /role="group" aria-label="Resumo das pendências por tipo"/);
  assert.match(aba, /const tipoAtivo = tipos\.some\(\(t\) => t\.chave === tipoPend\) \? tipoPend : "";/);
  assert.match(aba, /\{listados\.map\(\(\{ p, pend, alertas \}\) =>/);
  assert.match(aba, /grupos\.forEach\(\(\{ p, pend, alertas \}\) => \{/);
});

test('UI-C7: a planilha de pendências mantém a coluna "Morador" e o texto antigo do alerta', () => {
  assert.deepEqual(CABECALHO_CSV_PENDENCIAS, ['Código', 'Morador', 'Núcleo', 'Etapa', 'Tipo', 'Pendência', 'Detalhe']);
  // O alerta que a tela gera hoje vai para o CSV com o texto de antes; os demais não mudam.
  const alerta = declaracoes('App.jsx', 'alertasDados').match(/if \(!p\.nucleoId\) a\.push\("([^"]+)"\)/)[1];
  assert.equal(alertaParaCsv(alerta), 'Morador sem núcleo definido');
  assert.equal(alertaParaCsv('Renda individual maior que a renda familiar'), 'Renda individual maior que a renda familiar');
  const aba = declaracoes('App.jsx', 'TabPendencias');
  assert.match(aba, /const linhas = \[CABECALHO_CSV_PENDENCIAS\];/);
  assert.match(aba, /"Alerta de dados", alertaParaCsv\(x\), ""\]/);
});
