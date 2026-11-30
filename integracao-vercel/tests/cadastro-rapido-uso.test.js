import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { codigoMoradorAoGravar } from '../src/codigo-morador.js';

// USO-C9: uma pessoa fez 83% dos cadastros novos, em rajadas. "Concluir e cadastrar
// outro" grava pelo mesmo caminho do Concluir e reabre o Novo morador na mesma remessa.
const fonte = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const inicio = fonte.indexOf('  const salvarMorador = (municipio) =>');
const trecho = fonte.slice(inicio, fonte.indexOf('  const adicionarUnidade', inicio));
const modal = fonte.slice(fonte.indexOf('  const concluir = (proximo) =>'), fonte.indexOf('  const pendentesFila ='));

function cenario() {
  const estado = { processos: [{ id: 'a', codigo: 'ITA01_001', remessaId: 'r1', requerente: { nome: 'José', cpf: '' } }], nucleos: [] };
  const registros = [], avisos = [], rotas = [], modais = [];
  let fechou = 0, n = 0;
  const ctx = vm.createContext({
    db: estado, codigoMoradorAoGravar, codigoCliente: (_d, _r, k) => `ITA01_${String(k).padStart(3, '0')}`,
    nucleoDe: () => null, remessaDe: () => ({ id: 'r1' }), nomeRemessa: () => 'Remessa 01',
    mutar: (fn, acao, log) => { fn(estado); registros.push({ acao, log }); },
    fechar: () => { fechou++; }, ir: r => rotas.push(r), setToast: t => avisos.push(t), setModal: m => modais.push(m), uid: p => `${p}_${++n}`,
  });
  vm.runInContext(`${trecho};this.salvar=salvarMorador({id:'m',nome:'Itá'});`, ctx);
  return { salvar: ctx.salvar, estado, registros, avisos, rotas, modais, fechou: () => fechou };
}
const novo = id => ({ id, codigo: 'ITA01_002', numeroCliente: 2, remessaId: 'r1', nucleoId: '', requerente: { nome: 'Pessoa ' + id, cpf: '' } });

test('USO-C9: Concluir e cadastrar outro grava uma vez e reabre o Novo morador na mesma remessa, sem abrir a ficha', () => {
  const c = cenario();
  c.salvar(novo('p1'), { idOperacao: 'op1', proximo: true });
  assert.equal(c.estado.processos.length, 2);
  assert.equal(c.registros[0].acao, 'Morador cadastrado');
  assert.deepEqual(c.rotas, [], 'continua na tela de digitação');
  assert.equal(c.fechou(), 0);
  assert.equal(c.modais.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(c.modais[0])), { tipo: 'morador', municipio: { id: 'm', nome: 'Itá' }, remessaId: 'r1', nucleoId: '', chave: 'cad_1' });
  // Integração onda 2: o aviso segue a regra do SYNC-C5 (guardado no aparelho até o servidor confirmar).
  assert.match(c.avisos[0], /^ITA01_002 guardado neste aparelho; enviando ao servidor\. Digite o próximo cliente\.$/);
  c.salvar(novo('p2'), { proximo: true });
  assert.equal(c.estado.processos.at(-1).codigo, 'ITA01_003', 'o próximo recebe o código seguinte');
  assert.notEqual(c.modais[1].chave, c.modais[0].chave, 'cada cadastro abre um formulário novo, sem reaproveitar o anterior');
});

test('USO-C9: o botão usa o mesmo concluir (uma operação por abertura) e o formulário é refeito a cada cliente', () => {
  assert.match(modal, /onSalvar\(rascunhoRef\.current, \{[^}]*proximo: proximo === true \}\)/);
  assert.match(fonte, /onClick=\{\(\) => concluir\(true\)\}[^>]*>Concluir e cadastrar outro<\/button>/);
  assert.match(fonte, /modal\.tipo === "morador" \? <ModalMorador key=\{modal\.chave \|\| "morador"\}/);
  const c = cenario();
  c.salvar(novo('p1'), {});
  assert.deepEqual(JSON.parse(JSON.stringify(c.rotas)), [{ pag: 'processo', id: 'p1', continuar: true }], 'o Concluir de sempre segue para a ficha');
  assert.equal(c.modais.length, 0);
});
