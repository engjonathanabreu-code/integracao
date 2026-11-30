import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solicitarConclusaoMeta, recusarConclusaoMeta, totalRecusasUsuario, recusasPorUsuario} from '../src/recusas-metas.js';

const ana = {id: 'ana', nome: 'Ana', setor: 'topografia'}, bia = {id: 'bia', nome: 'Bia', setor: 'projeto'}, diretor = {id: 'diretor', nome: 'Diretor', setor: 'diretoria'};
const dia = n => `2026-09-${String(n).padStart(2, '0')}T12:00:00Z`;
const usuarios = [ana, bia, diretor, {id: 'caio', nome: 'Caio'}];

function base() {
  const metas = [];
  for (let i = 0; i < 6; i++) {
    const m = {id: `m${i}`, status: 'Em andamento', responsaveis: ['ana', 'bia'], historico: []};
    const quem = i % 2 ? ana : bia;
    solicitarConclusaoMeta(m, quem, `s${i}`, dia(1)); recusarConclusaoMeta(m, diretor, 'Ajustar', `r${i}`, dia(2), usuarios);
    if (i % 3 === 0) { solicitarConclusaoMeta(m, quem, `s${i}b`, dia(3)); recusarConclusaoMeta(m, diretor, 'De novo', `r${i}b`, dia(4), usuarios); }
    metas.push(m);
  }
  // Recusa legada só no histórico, com autor identificado pelo nome.
  metas.push({id: 'legada', status: 'Em andamento', historico: [{id: 'lr', acao: 'Conclusão recusada', data: dia(2)}, {id: 'ls', acao: 'Conclusão solicitada', autor: 'Ana', data: dia(1)}]});
  return metas;
}

// Conta quantas vezes o histórico das metas é percorrido.
function contarLeituras(metas) {
  const contador = {leituras: 0};
  for (const m of metas) {
    const historico = m.historico;
    Object.defineProperty(m, 'historico', {get() { contador.leituras++; return historico; }, configurable: true});
  }
  return contador;
}

test('VIZ-M10: contagem por pessoa igual à de totalRecusasUsuario', () => {
  const metas = base();
  const mapa = recusasPorUsuario(metas, usuarios);
  for (const u of usuarios) assert.equal(mapa.get(u.id) || 0, totalRecusasUsuario(metas, u.id, usuarios), u.id);
  assert.equal(mapa.get('ana'), 5);
  assert.equal(mapa.get('bia'), 4);
  assert.equal(recusasPorUsuario(undefined).size, 0);
});

test('VIZ-M10: as recusas são calculadas uma vez por carga, não a cada tecla', () => {
  const metas = base();
  const contador = contarLeituras(metas);
  // Antes: a tela chamava totalRecusasUsuario para cada pessoa a cada desenho.
  for (let tecla = 0; tecla < 5; tecla++) for (const u of usuarios) totalRecusasUsuario(metas, u.id, usuarios);
  const antes = contador.leituras;
  assert.equal(antes, 5 * usuarios.length * metas.length);
  contador.leituras = 0;
  for (let tecla = 0; tecla < 5; tecla++) for (const u of usuarios) recusasPorUsuario(metas, usuarios).get(u.id);
  assert.equal(contador.leituras, metas.length, 'uma leitura de cada meta para a tela inteira');
});

test('VIZ-M10: nova lista de metas ou de usuários refaz a conta', () => {
  const metas = base();
  const primeira = recusasPorUsuario(metas, usuarios);
  assert.equal(recusasPorUsuario(metas, usuarios), primeira);
  const gravada = structuredClone(metas);
  solicitarConclusaoMeta(gravada[1], ana, 'nova', dia(5)); recusarConclusaoMeta(gravada[1], diretor, 'Mais uma', 'nova-r', dia(6), usuarios);
  assert.equal(recusasPorUsuario(gravada, usuarios).get('ana'), 6);
  // A recusa legada depende do cadastro de usuários para achar quem pediu.
  assert.equal(recusasPorUsuario(metas, [ana, {...bia, nome: 'Ana'}]).get('ana'), 4);
  assert.equal(recusasPorUsuario(metas, usuarios).get('ana'), 5);
});

test('VIZ-M10: tela de Metas usa a contagem guardada nas colunas e nos cartões de colaborador', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const pagina = app.slice(app.indexOf('function PaginaMetas('));
  assert.match(pagina, /const recusasDe = \(id\) => recusasPorUsuario\(db\.metas, db\.usuarios\)\.get\(id\) \|\| 0;/);
  assert.match(pagina, /<Tag tipo="pend">\{recusasDe\(u\.id\)\} recusa\(s\) de aprovação<\/Tag>/);
  assert.match(pagina, /\{recusasDe\(u\.id\)\} recusa\(s\)<\/span>/);
  assert.doesNotMatch(pagina.slice(0, pagina.indexOf('\nfunction ', 10)), /totalRecusasUsuario\(/);
});
