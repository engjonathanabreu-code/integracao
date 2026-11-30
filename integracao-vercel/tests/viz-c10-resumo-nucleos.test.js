import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

// VIZ-C10: a tabela de núcleos calcula o resumo de cada núcleo uma vez e usa o mesmo para ordenar e mostrar.
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const fonte = app.slice(app.indexOf('function TabelaNucleos('), app.indexOf('\nfunction TabProcessos('));
const codigo = transformSync(fonte, {loader: 'jsx', jsx: 'transform'}).code;
const nomes = ['React', 'useOrdenacao', 'resumoMoradores', 'criterioNucleo', 'EtapaNucleoTag', 'Tag', 'moeda', 'qtdSalarios', 'BarraEtapas', 'OrigemTags', 'Link2', 'Pencil', 'BotaoArquivar'];

function montar(contador) {
  const nada = () => null;
  const resumoMoradores = (db, ps) => {
    contador.chamadas++;
    const ativos = ps.filter(p => p.ativo !== false);
    return {total: ps.length, ativos: ativos.length, comPend: ativos.filter(p => p.pend).length, cont: [ativos.length]};
  };
  // Ordena pela coluna Moradores para exercitar o seletor que lê os resumos.
  const useOrdenacao = () => ({cabecalho: (c, t) => React.createElement('th', {key: c}, t), ordenar: (lista, s) => [...lista].sort((a, b) => s.moradores(a) - s.moradores(b))});
  const Tag = ({children}) => React.createElement('span', {className: 'tag'}, children);
  const deps = [React, useOrdenacao, resumoMoradores, () => ({teto: 0}), nada, Tag, String, String, nada, nada, nada, nada, nada];
  return new Function(...nomes, `${codigo};return TabelaNucleos;`)(...deps);
}

test('VIZ-C10: resumo de cada núcleo é calculado uma vez por desenho da tabela', () => {
  const contador = {chamadas: 0};
  const TabelaNucleos = montar(contador);
  const nucleos = [{id: 'n1', codigo: 'N1'}, {id: 'n2', codigo: 'N2'}, {id: 'n3', codigo: 'N3'}];
  const db = {processos: [
    {id: 'p1', nucleoId: 'n1', pend: true}, {id: 'p2', nucleoId: 'n1'},
    {id: 'p3', nucleoId: 'n2'},
    {id: 'p4', nucleoId: 'n3', ativo: false},
  ]};
  const html = renderToStaticMarkup(React.createElement(TabelaNucleos, {db, nucleos, ir: () => {}, perm: {}, onEditar: () => {}}));
  // Antes: 2 chamadas por núcleo (uma para ordenar, outra para mostrar). Depois: 1.
  assert.equal(contador.chamadas, nucleos.length);
  // A tela continua igual: ordem por moradores e contagens vindas do mesmo resumo.
  const linhas = html.split('<tr class="clic"').slice(1);
  assert.deepEqual(linhas.map(l => l.match(/<strong[^>]*>(N\d)<\/strong>/)[1]), ['N3', 'N2', 'N1']);
  assert.match(linhas[2], /<strong style="font-weight:650">2<\/strong>/);
  assert.match(linhas[2], /<span class="tag">1<\/span>/);
  assert.match(linhas[0], /<td>—<\/td>/);
});

test('VIZ-C10: a linha da tabela reaproveita o resumo usado na ordenação', () => {
  assert.match(fonte, /const rs = resumos\.get\(n\.id\);/);
  assert.equal(fonte.match(/resumoMoradores\(/g).length, 1);
});
