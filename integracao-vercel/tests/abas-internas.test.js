// Abas internas (pedido do dono de 03/12/2026): cada tela numa aba só, Voltar por aba,
// limite de abas e títulos curtos. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_ABAS, chaveDaRota, estadoInicial, abaAtiva, abaComRota, ativarAba, abrirAba, fecharAba, navegarNaAba, descartarUltimoVoltar, destinoDaNavegacao, tituloDaRota } from '../src/abas-internas.js';

const ficha = id => ({ pag: 'processo', id, aba: 'cadastro' });

test('a mesma ficha é a mesma tela, qualquer que seja a sub-aba; telas diferentes têm chaves diferentes', () => {
  assert.equal(chaveDaRota(ficha('p1')), chaveDaRota({ pag: 'processo', id: 'p1', aba: 'documentos' }));
  assert.notEqual(chaveDaRota(ficha('p1')), chaveDaRota(ficha('p2')));
  assert.equal(chaveDaRota({ pag: 'campo', nucleoId: 'n1', processoId: 'p1' }), chaveDaRota({ pag: 'campo', nucleoId: 'n1' }));
  assert.notEqual(chaveDaRota({ pag: 'prf', nucleoId: 'n1' }), chaveDaRota({ pag: 'nucleo', id: 'n1' }));
  assert.equal(chaveDaRota({ pag: 'nucleo', semNucleo: 'r1' }), 'nucleo:sem_r1');
  assert.equal(chaveDaRota(undefined), 'home:');
});

test('abrir, trocar e fechar abas: a nova entra à direita da ativa; fechar a ativa passa para a vizinha', () => {
  let e = estadoInicial();
  e = navegarNaAba(e, 'aba1', ficha('p1'));
  e = abrirAba(e, { pag: 'crm' });
  assert.deepEqual(e.abas.map(a => a.rota.pag), ['processo', 'crm']);
  assert.equal(abaAtiva(e).rota.pag, 'crm');
  e = ativarAba(e, 'aba1');
  e = abrirAba(e, { pag: 'metas' });
  assert.deepEqual(e.abas.map(a => a.rota.pag), ['processo', 'metas', 'crm'], 'logo à direita da ativa');
  const ativa = e.ativa;
  e = fecharAba(e, ativa);
  assert.equal(abaAtiva(e).rota.pag, 'crm', 'vai para a da direita');
  e = fecharAba(e, e.ativa);
  assert.equal(abaAtiva(e).rota.pag, 'processo', 'sem direita, vai para a da esquerda');
  assert.equal(fecharAba(e, e.ativa), e, 'a última aba não fecha');
  assert.equal(ativarAba(e, 'nao-existe'), e);
});

test('no máximo MAX_ABAS abas', () => {
  let e = estadoInicial();
  for (let i = 1; i < MAX_ABAS; i++) e = abrirAba(e, ficha(`p${i}`));
  assert.equal(e.abas.length, MAX_ABAS);
  assert.equal(abrirAba(e, ficha('px')), null);
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, ficha('px'), { novaAba: true }), { tipo: 'limite' });
});

test('cada aba tem o próprio Voltar', () => {
  let e = estadoInicial();
  e = navegarNaAba(e, 'aba1', { pag: 'municipios' });
  e = navegarNaAba(e, 'aba1', ficha('p1'));
  e = abrirAba(e);
  e = navegarNaAba(e, e.ativa, { pag: 'crm' });
  assert.deepEqual(abaAtiva(e).historico, [{ pag: 'home' }]);
  assert.deepEqual(e.abas[0].historico, [{ pag: 'home' }, { pag: 'municipios' }]);
  e = navegarNaAba(e, 'aba1', { pag: 'municipios' }, { voltando: true });
  assert.deepEqual(e.abas[0].historico, [{ pag: 'home' }]);
  assert.equal(navegarNaAba(e, 'aba1', { pag: 'municipios' }).abas[0], e.abas[0], 'mesma rota não mexe no histórico');
  assert.deepEqual(descartarUltimoVoltar(e, 'aba1').abas[0].historico, []);
});

test('uma ficha aberta em uma aba não abre de novo: o pedido leva para a aba dela', () => {
  let e = estadoInicial(ficha('p1'));
  e = abrirAba(e, { pag: 'municipios' });
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, { pag: 'processo', id: 'p1', aba: 'documentos' }), { tipo: 'outra', abaId: 'aba1' });
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, { pag: 'processo', id: 'p1' }, { novaAba: true }), { tipo: 'outra', abaId: 'aba1' }, 'nem com Ctrl+clique');
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, ficha('p2')), { tipo: 'mesma', abaId: e.ativa });
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, ficha('p2'), { novaAba: true }), { tipo: 'nova' });
  assert.deepEqual(destinoDaNavegacao(e, 'aba1', { pag: 'processo', id: 'p1', aba: 'documentos' }, { novaAba: true }), { tipo: 'mesma', abaId: 'aba1' }, 'trocar a sub-aba fica na própria aba');
  assert.equal(abaComRota(e, ficha('p1'), 'aba1'), null, 'a própria aba não conta');
});

test('o Início pode estar em várias abas ("Nova aba" sempre abre)', () => {
  let e = estadoInicial();
  assert.deepEqual(destinoDaNavegacao(e, 'aba1', { pag: 'home' }, { novaAba: true }), { tipo: 'nova' });
  e = abrirAba(e);
  assert.equal(abaComRota(e, { pag: 'home' }, e.ativa), null);
  assert.deepEqual(destinoDaNavegacao(e, e.ativa, { pag: 'home' }), { tipo: 'mesma', abaId: e.ativa });
});

test('títulos curtos: ficha com código e primeiro nome; núcleo, remessa e páginas pelo nome', () => {
  const db = {
    processos: [{ id: 'p1', codigo: 'ILH04_0001', requerente: { nome: 'Ana Teste Silva' } }, { id: 'p2', codigo: 'ILH04_0002', requerente: { nome: '' } }],
    municipios: [{ id: 'm1', nome: 'Ilhota' }], remessas: [{ id: 'r1', municipioId: 'm1', numero: 4 }], nucleos: [{ id: 'n1', codigo: 'N01', nome: 'Centro' }],
  };
  assert.equal(tituloDaRota(ficha('p1'), db), 'ILH04_0001 Ana');
  assert.equal(tituloDaRota(ficha('p2'), db), 'ILH04_0002');
  assert.equal(tituloDaRota(ficha('px'), db), 'Ficha');
  assert.equal(tituloDaRota({ pag: 'remessa', id: 'r1' }, db), 'Ilhota 04');
  assert.equal(tituloDaRota({ pag: 'municipio', id: 'm1' }, db), 'Ilhota');
  assert.equal(tituloDaRota({ pag: 'nucleo', id: 'n1' }, db), 'N01 Centro');
  assert.equal(tituloDaRota({ pag: 'prf', nucleoId: 'n1' }, db), 'PRF · N01 Centro');
  assert.equal(tituloDaRota({ pag: 'crm' }, db), 'CRM');
  assert.equal(tituloDaRota({ pag: 'desconhecida' }, db), 'Clientes');
});

test('o App usa as abas: conferências por aba, todas as abas ao sair e na inatividade, leitura da IA marcada', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /function estadoEdicaoAtual\(\) \{\n\s+return estadoEdicaoEm\(todasAsRaizes\(\)\);/);
  assert.match(app, /podeDeixarTela\(raizesDaAba\(abaId\), confirmarSaidaEdicao\)/);
  assert.match(app, /rascunho = existeEm\(todasAsRaizes\(\), '\[data-estado-edicao="rascunho"\]'\)/);
  assert.match(app, /<AreaAbas estado=\{abas\} render=\{paginaDaAba\}/);
  assert.doesNotMatch(app, /setRota\(|rotaAtual\.current|setHistoricoNavegacao/, 'sem a rota única antiga');
  const docs = readFileSync(new URL('../src/AbaDocumentos.jsx', import.meta.url), 'utf8');
  assert.match(docs, /data-ia-analisando=\{estado === "analisando" \? "true" : undefined\}/);
});
