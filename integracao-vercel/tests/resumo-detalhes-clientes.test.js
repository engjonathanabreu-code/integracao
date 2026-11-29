import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ativosPorChave, recorteCarregado } from '../src/resumo-detalhes-clientes.js';

test('VIZ-C7: conta moradores ativos já carregados por município e por remessa', () => {
  const processos = [
    { municipioId: 'm1', remessaId: 'r1', situacao: 'Ativo' },
    { municipioId: 'm1', remessaId: 'r1', situacao: 'Ativo' },
    { municipioId: 'm1', remessaId: 'r2', situacao: 'Inativo' },
    { municipioId: 'm2', remessaId: 'r3', situacao: 'Ativo' },
  ];
  assert.deepEqual([...ativosPorChave(processos)], [['m1', 2], ['m2', 1]]);
  assert.deepEqual([...ativosPorChave(processos, p => p.remessaId)], [['r1', 2], ['r3', 1]]);
  assert.equal(ativosPorChave().size, 0);
});

test('VIZ-C7: só resume sozinho quando a contagem local bate com a do servidor', () => {
  assert.equal(recorteCarregado(2, 2), true);
  assert.equal(recorteCarregado(1, 2), false);
  assert.equal(recorteCarregado(3, 2), false);
  assert.equal(recorteCarregado(undefined, 2), false);
  assert.equal(recorteCarregado(0, 0), false);
  assert.equal(recorteCarregado(undefined, 0), false);
});

test('VIZ-C7: colunas Detalhes usam o resumo local sem disparar carga de município', () => {
  const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const pend = fonte.slice(fonte.indexOf('function PendenciasMunicipio('), fonte.indexOf('function PaginaMunicipios('));
  assert.match(pend, /useEffect\(\(\)=>\{if\(carregado&&db&&!resumo&&!carregando\)setResumo\(resumoMoradores\(db,db\.processos\.filter\(p=>p\.municipioId===municipio\.id\)\)\);\},\[carregado\]\);/);
  assert.doesNotMatch(pend.slice(pend.indexOf('useEffect'), pend.indexOf('\n', pend.indexOf('useEffect'))), /carregarMunicipio/);
  const municipio = fonte.slice(fonte.indexOf('function PaginaMunicipio('), fonte.indexOf('function PaginaRemessa('));
  assert.match(municipio, /recorteCarregado\(ativosRemessa\.get\(r\.id\), x\.ativos\) \?/);
  assert.match(municipio, /"Abra Núcleos para ver pendências e etapas"/);
});
