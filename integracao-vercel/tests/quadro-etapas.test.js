import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOTE_QUADRO_ETAPAS, cartoesDaColuna, proximoLoteQuadro } from '../src/quadro-etapas.js';

test('VIZ-C5: cada coluna do quadro de etapas desenha 30 cartões por vez, sem perder ninguém', () => {
  const itens = Array.from({ length: 75 }, (_, i) => ({ id: `p${i}` }));
  assert.equal(LOTE_QUADRO_ETAPAS, 30);
  const primeira = cartoesDaColuna(itens);
  assert.equal(primeira.visiveis.length, 30);
  assert.equal(primeira.total, 75);
  assert.equal(primeira.restantes, 45);
  assert.deepEqual(primeira.visiveis.map(p => p.id), itens.slice(0, 30).map(p => p.id));
  assert.equal(proximoLoteQuadro(), 60);
  assert.equal(proximoLoteQuadro(60), 90);
  assert.equal(cartoesDaColuna(itens, 60).restantes, 15);
  assert.equal(cartoesDaColuna(itens, 90).restantes, 0);
  assert.equal(cartoesDaColuna(itens, 90).visiveis.length, 75);
  assert.equal(cartoesDaColuna(itens, 0).visiveis.length, 30);
  assert.equal(cartoesDaColuna(itens.slice(0, 5)).restantes, 0);
  assert.deepEqual(cartoesDaColuna().visiveis, []);
});

test('VIZ-C5: TabQuadro conta todos no topo e só calcula pendências dos cartões desenhados', () => {
  const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const quadro = fonte.slice(fonte.indexOf('function TabQuadro('), fonte.indexOf('/* ---------------- metas do ERP'));
  assert.match(quadro, /const \{ visiveis, restantes \} = cartoesDaColuna\(itens, mostrados\[c\.i\]\);/);
  assert.match(quadro, /\{itens\.length\}<\/span>/);
  assert.match(quadro, /\{visiveis\.map\(\(p\) => \{\n\s+const pend = pendencias\(db, p\)\.length;/);
  assert.match(quadro, /Ver mais \{Math\.min\(restantes, LOTE_QUADRO_ETAPAS\)\} \(faltam \{restantes\}\)/);
});
