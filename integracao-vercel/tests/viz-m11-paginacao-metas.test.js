import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import React from 'react';
import {parseHTML} from 'linkedom';
import {corSetor, ordenarMetasContinuas, secoesPorSetor} from '../src/metas-organizacao.js';

// VIZ-M11: a grade de metas só volta para a página 1 quando o filtro muda.
const fonte = readFileSync(new URL('../src/MetasAgrupadas.jsx', import.meta.url), 'utf8');
const codigo = transformSync(fonte.replace(/^import .*;\n/gm, '').replace('export default ', ''), {loader: 'jsx', jsx: 'transform'}).code;
const Seta = () => null;
const MetasAgrupadas = new Function('React', 'useEffect', 'useMemo', 'useRef', 'useState', 'ChevronLeft', 'ChevronRight', 'corSetor', 'ordenarMetasContinuas', 'secoesPorSetor', `${codigo};return MetasAgrupadas;`)(React, React.useEffect, React.useMemo, React.useRef, React.useState, Seta, Seta, corSetor, ordenarMetasContinuas, secoesPorSetor);

const metas = (n, extra = {}) => Array.from({length: n}, (_, i) => ({id: `m${String(i).padStart(2, '0')}`, titulo: `Meta ${String(i).padStart(2, '0')}`, setor: 'Projetos', ...extra}));

test('VIZ-M11: conteúdo novo mantém a página; filtro novo volta para a primeira', async () => {
  const {window} = parseHTML('<html><body><div id="root"></div></body></html>');
  const anteriores = {window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT, ResizeObserver: globalThis.ResizeObserver, getComputedStyle: globalThis.getComputedStyle};
  // Uma coluna: 4 metas por página.
  Object.assign(globalThis, {window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({gridTemplateColumns: '1fr'})});
  const {createRoot} = await import('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  const desenhar = (lista, reinicio = 'a') => React.act(async () => root.render(React.createElement(MetasAgrupadas, {metas: lista, reinicio, db: {setoresMeta: []}, renderMeta: m => React.createElement('div', {key: m.id, className: 'meta'}, m.titulo)})));
  const pagina = () => document.querySelector('[aria-live="polite"]').textContent;
  const visiveis = () => [...document.querySelectorAll('.meta')].map(e => e.textContent);
  const proxima = () => React.act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Próxima').dispatchEvent(new window.Event('click', {bubbles: true})));
  try {
    await desenhar(metas(10));
    assert.match(pagina(), /Página 1 de 3/);
    await proxima();
    assert.match(pagina(), /5–8 de 10 metas · Página 2 de 3/);
    // Outra pessoa altera o título de uma meta: mesma lista, conteúdo novo.
    const editada = metas(10); editada[5] = {...editada[5], titulo: 'Meta 05 revisada'};
    await desenhar(editada);
    assert.match(pagina(), /Página 2 de 3/);
    assert.deepEqual(visiveis(), ['Meta 04', 'Meta 05 revisada', 'Meta 06', 'Meta 07']);
    // Chega uma meta nova pela sincronização e a ordem muda: antes isso levava à página 1.
    await desenhar([{id: 'nova', titulo: 'Meta 00a', setor: 'Projetos'}, ...editada]);
    assert.match(pagina(), /5–8 de 11 metas · Página 2 de 3/);
    // Uma meta sai da lista (concluída por outra pessoa): continua na página 2.
    await desenhar(editada.slice(1));
    assert.match(pagina(), /Página 2 de 3/);
    // A pessoa muda o filtro: volta para a primeira página.
    await desenhar(editada.slice(1), 'b');
    assert.match(pagina(), /Página 1 de 3/);
    // A lista encolhe abaixo da página atual: mostra a última que existe.
    await proxima(); await proxima();
    assert.match(pagina(), /Página 3 de 3/);
    await desenhar(metas(6), 'b');
    assert.match(pagina(), /5–6 de 6 metas · Página 2 de 2/);
  } finally {
    await React.act(async () => root.unmount());
    Object.assign(globalThis, anteriores);
  }
});

test('VIZ-M11: as listas de Metas passam o filtro como chave de reinício da paginação', () => {
  assert.doesNotMatch(fonte, /identidade/);
  assert.match(fonte, /useEffect\(\(\) => \{ setPagina\(0\); \}, \[reinicio, colunas\]\);/);
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /const reinicioPaginas = \[buscaTitulo\.trim\(\), filtroSetor, filtroIndicador, semanaOffset\]\.join\("\|"\);/);
  const usos = app.match(/<MetasAgrupadas [^\n]*?db=\{db\}/g);
  assert.equal(usos.length, 4);
  for (const uso of usos) assert.match(uso, /reinicio=\{reinicioPaginas\}/);
});
