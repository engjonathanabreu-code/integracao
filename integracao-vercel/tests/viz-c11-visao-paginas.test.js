import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {visaoDasPaginas} from '../src/visao-paginas.js';
import {dadosVisiveis} from '../src/arquivamento.js';
import {metasAtivas} from '../src/metas-arquivo.js';
import {metaOperacional} from '../src/planejamento-metas.js';

function base() {
  const metas = [
    {id: 'm1', titulo: 'Ativa'},
    {id: 'm2', titulo: 'Arquivada', arquivamento: {ativo: true}},
    {id: 'm3', titulo: 'Ideia', planejamento: {tipo: 'ideia'}},
  ];
  const contador = {filtragens: 0};
  const filtrar = metas.filter;
  Object.defineProperty(metas, 'filter', {value(...a) { contador.filtragens++; return filtrar.apply(this, a); }});
  return {contador, db: {
    municipios: [{id: 'mu'}], remessas: [], nucleos: [{id: 'n1'}, {id: 'n2', extras: {arquivamento: {ativo: true}}}],
    processos: [{id: 'p1', nucleoId: 'n1'}, {id: 'p2', nucleoId: 'n2'}],
    metas, usuarios: [{id: 'u'}],
  }};
}

test('VIZ-C11: a visão das páginas é a mesma de antes', () => {
  const {db} = base();
  const visao = visaoDasPaginas(db);
  const antes = dadosVisiveis({...db, metas: metasAtivas(db.metas.filter(metaOperacional))});
  assert.deepEqual(visao, antes);
  assert.deepEqual(visao.metas.map(m => m.id), ['m1']);
  assert.deepEqual(visao.processos.map(p => p.id), ['p1']);
  assert.equal(visao._baseArquivo.metas.length, 1);
  assert.equal(visaoDasPaginas(null), null);
});

test('VIZ-C11: redesenhos do App sem mudança nos dados não refiltram a base', () => {
  const {db, contador} = base();
  const primeira = visaoDasPaginas(db);
  // Antes: cada redesenho do App (toast, menu, rota) filtrava tudo de novo.
  for (let i = 0; i < 20; i++) assert.equal(visaoDasPaginas(db), primeira);
  assert.equal(contador.filtragens, 1, 'uma filtragem para 21 redesenhos');
  // Uma gravação ou carga entrega um db novo, e a visão acompanha.
  const gravado = {...db, metas: [...db.metas, {id: 'm4', titulo: 'Nova'}]};
  const nova = visaoDasPaginas(gravado);
  assert.notEqual(nova, primeira);
  assert.deepEqual(nova.metas.map(m => m.id), ['m1', 'm4']);
  assert.equal(visaoDasPaginas(gravado), nova);
});

test('VIZ-C11: o App entrega às páginas a visão guardada', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /import \{ visaoDasPaginas \} from "\.\/visao-paginas\.js";/);
  assert.match(app, /const propsBase = \{[^\n]*db: visaoDasPaginas\(db\), usuario,/);
});
