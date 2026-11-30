import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ativosPorChave, recorteCarregado, agruparResumoMoradores, resumoDoRecorte } from '../src/resumo-detalhes-clientes.js';
import { TOTAL } from '../src/requisitos-moradores.js';
import { lerResumoGuardado, resumoGuardado, esquecerResumoGuardado, VALIDADE_RESUMO_SERVIDOR_MS } from '../src/use-resumo-servidor.js';
import handler from '../api/resumo-moradores.js';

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
  assert.match(municipio, /resumoServidor\(\{ municipioId: m\.id, remessaId: r\.id \}\); return rs \? <div role="status">/);
  assert.match(municipio, /"Abra Núcleos para ver pendências e etapas"/);
});

const morador = (municipioId, remessaId, nucleoId, etapa, pend, extra = {}) => ({ municipioId, remessaId, nucleoId, etapa, situacao: 'Ativo', _pendencias: pend, ...extra });

test('VIZ-C7 onda 4: servidor agrupa só contagens por município, remessa e núcleo', () => {
  const grupos = agruparResumoMoradores([
    morador('m1', 'r1', 'n1', 0, 2), morador('m1', 'r1', 'n1', 2, 0), morador('m1', 'r1', 'n2', TOTAL, 1),
    morador('m1', null, '', 1, 0), morador('m2', 'r3', 'n3', 3, 0),
    morador('m1', 'r1', 'n1', 0, 5, { situacao: 'Inativo' }),
    morador('m1', 'r1', 'n1', 0, 5, { extras: { arquivamento: { ativo: true } } }),
  ]);
  const cont = (...pares) => { const c = Array(TOTAL + 1).fill(0); for (const [i, n] of pares) c[i] = n; return c; };
  assert.deepEqual(grupos, [
    ['m1', 'r1', 'n1', 2, 1, cont([0, 1], [2, 1])],
    ['m1', 'r1', 'n2', 1, 1, cont([TOTAL, 1])],
    ['m1', null, '', 1, 0, cont([1, 1])],
    ['m2', 'r3', 'n3', 1, 0, cont([3, 1])],
  ], 'inativos e arquivados diretamente ficam fora; nada pessoal sai do servidor');
  assert.deepEqual(agruparResumoMoradores(), []);
});

test('VIZ-C7 onda 4: resumo do recorte soma os grupos e respeita arquivamento de remessa e núcleo', () => {
  const grupos = agruparResumoMoradores([
    morador('m1', 'r1', 'n1', 0, 2), morador('m1', 'r1', 'n1', 2, 0), morador('m1', 'r1', 'n2', 1, 1),
    morador('m1', 'r2', 'n4', 4, 1), morador('m1', null, '', 1, 0), morador('m2', 'r3', 'n3', 3, 0),
  ]);
  const m1 = resumoDoRecorte(grupos, { municipioId: 'm1' });
  assert.equal(m1.ativos, 5); assert.equal(m1.comPend, 3);
  assert.deepEqual(m1.cont.slice(0, 5), [1, 2, 1, 0, 1]);
  assert.equal(m1.cont.length, TOTAL + 1, 'mesmo formato da barra de etapas local');
  assert.deepEqual(resumoDoRecorte(grupos, { municipioId: 'm1', remessaId: 'r1' }), { ativos: 3, comPend: 2, cont: [1, 1, 1, 0, 0, 0, 0].slice(0, TOTAL + 1) });
  assert.equal(resumoDoRecorte(grupos, { municipioId: 'm1', remessaId: null }).ativos, 1, 'moradores sem remessa formam o próprio recorte');
  const arquivados = { municipios: new Set(), remessas: new Set(['r2']), nucleos: new Set(['n1']) };
  assert.deepEqual(resumoDoRecorte(grupos, { municipioId: 'm1' }, arquivados), { ativos: 2, comPend: 1, cont: [0, 2, 0, 0, 0, 0, 0].slice(0, TOTAL + 1) });
  assert.equal(resumoDoRecorte(grupos, { municipioId: 'm9' }), null, 'sem ninguém ativo, a coluna segue com o aviso de antes');
  assert.equal(resumoDoRecorte(null, { municipioId: 'm1' }), null);
});

test('VIZ-C7 onda 4: a API devolve o resumo agrupado quando pedido e mantém o formato antigo', async () => {
  const old = global.fetch;
  const clientes = [
    { id: 'c1', municipio_id: 'm1', remessa_id: 'r1', codigo: 'A1', nome: 'Pessoa fictícia 1', ativo: true },
    { id: 'c2', municipio_id: 'm1', remessa_id: 'r1', codigo: 'A2', nome: 'Pessoa fictícia 2', ativo: true },
    { id: 'c3', municipio_id: 'm1', remessa_id: 'r1', codigo: 'A3', nome: 'Pessoa fictícia 3', ativo: false },
  ];
  const complementos = [{ colecao: 'processos', registro_id: 'p1', referencia_id: 'c1', dados: { nucleoId: 'n1', etapa: 2 } }];
  global.fetch = async () => Response.json({ revisao: 'rev', clientes, complementos, total: 1, total_clientes: 3 });
  const resposta = () => ({ headers: {}, code: 0, body: null, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.code = n; return this; }, json(v) { this.body = v; return this; } });
  try {
    const agrupado = resposta();
    await handler({ method: 'POST', headers: { authorization: 'Bearer fixture' }, body: { contexto: { nucleos: [] }, agrupado: true } }, agrupado);
    assert.equal(agrupado.code, 200);
    assert.deepEqual(Object.keys(agrupado.body), ['grupos']);
    const total = agrupado.body.grupos.reduce((n, g) => n + g[3], 0);
    assert.equal(total, 2, 'conta só os ativos');
    assert.ok(!JSON.stringify(agrupado.body).includes('Pessoa fictícia'), 'nenhum nome sai no resumo agrupado');
    const antigo = resposta();
    await handler({ method: 'POST', headers: { authorization: 'Bearer fixture' }, body: { contexto: { nucleos: [] } } }, antigo);
    assert.equal(antigo.code, 200);
    assert.ok(Array.isArray(antigo.body.resumo));
  } finally { global.fetch = old; }
});

test('VIZ-C7 onda 4: uma leitura por conta a cada poucos minutos; falha libera nova tentativa', async () => {
  esquecerResumoGuardado();
  let leituras = 0;
  const ler = async () => { leituras++; return [['m1', 'r1', 'n1', 1, 0, []]]; };
  const [a, b] = await Promise.all([lerResumoGuardado('u1', ler, 1000), lerResumoGuardado('u1', ler, 1000)]);
  assert.equal(a, b); assert.equal(leituras, 1, 'pedidos simultâneos dividem a mesma leitura');
  assert.deepEqual(resumoGuardado('u1'), a);
  assert.equal(resumoGuardado('u2'), null, 'outra conta não vê o resumo guardado');
  await lerResumoGuardado('u1', ler, Date.now() + 1000); assert.equal(leituras, 1, 'dentro da validade usa o guardado');
  await lerResumoGuardado('u1', ler, Date.now() + VALIDADE_RESUMO_SERVIDOR_MS + 1); assert.equal(leituras, 2, 'vencido, lê de novo');
  await lerResumoGuardado('u2', ler); assert.equal(leituras, 3, 'outra conta lê o próprio resumo');
  esquecerResumoGuardado();
  await assert.rejects(lerResumoGuardado('u1', async () => { throw new Error('sem rede'); }));
  assert.equal(resumoGuardado('u1'), null);
  await lerResumoGuardado('u1', ler); assert.equal(leituras, 4, 'depois da falha, tenta de novo');
  esquecerResumoGuardado();
});

test('VIZ-C7 onda 4: telas pedem o resumo leve só quando falta município no aparelho, com conexão e fora da demonstração', () => {
  const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const gancho = fonte.slice(fonte.indexOf('function useResumoDetalhes('), fonte.indexOf('function PendenciasMunicipio('));
  assert.match(gancho, /ativo: !AMBIENTE\.DEMO && faltaNoAparelho && temConexao\(\) && temSessao\(\)/);
  assert.match(gancho, /lerResumoMoradores\(base, \{ agrupado: true \}\)/);
  assert.match(gancho, /mapaArquivamento\(base\)/);
  const lista = fonte.slice(fonte.indexOf('function PaginaMunicipios('), fonte.indexOf('function PaginaMunicipio('));
  assert.match(lista, /useResumoDetalhes\(db, usuario, linhas\.some\(\(x\) => x\.ativos > 0 && !recorteCarregado\(ativosLocais\.get\(x\.m\.id\), x\.ativos\)\)\)/);
  assert.match(lista, /servidor=\{resumoServidor\(\{ municipioId: m\.id \}\)\}/);
  const dados = readFileSync(new URL('../src/dados-compartilhados.js', import.meta.url), 'utf8');
  assert.match(dados, /body:JSON\.stringify\(agrupado\?\{contexto,agrupado:true\}:\{contexto\}\)/);
});
