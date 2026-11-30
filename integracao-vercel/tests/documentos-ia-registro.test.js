import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { anotarSugestoesIA, resumoSugestoesIA, contagemSugestoesIA, mascararDocumento } from '../src/documentos-ia-registro.js';

const fonte = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
// Valores fictícios, só para teste.
test('IA-C4: cada campo sugerido guarda anterior, sugerido e aceito, com o resultado', () => {
  let r = anotarSugestoesIA({}, [
    { path: 'requerente.nome', rot: 'Nome (requerente: Pessoa Fictícia)', atual: '', sugerido: 'Pessoa Fictícia da Silva' },
    { path: 'requerente.mae', rot: 'Mãe', atual: 'Mae Antiga', sugerido: 'Mãe Fictícia' },
    { path: 'endereco.numero', rot: 'Número', atual: '10', sugerido: '100' },
  ]);
  // Segunda sugestão para o mesmo campo mantém o valor anterior original.
  r = anotarSugestoesIA(r, [{ path: 'endereco.numero', rot: 'Número', atual: '100', sugerido: '120' }]);
  const salvo = { 'requerente.nome': 'Pessoa Fictícia da Silva', 'requerente.mae': 'Mãe Fictícia Corrigida', 'endereco.numero': '10' };
  const lista = resumoSugestoesIA(r, (p) => salvo[p]);
  assert.deepEqual(lista, [
    { campo: 'Nome (requerente: Pessoa Fictícia)', path: 'requerente.nome', anterior: '', sugerido: 'Pessoa Fictícia da Silva', aceito: 'Pessoa Fictícia da Silva', resultado: 'aceito' },
    { campo: 'Mãe', path: 'requerente.mae', anterior: 'Mae Antiga', sugerido: 'Mãe Fictícia', aceito: 'Mãe Fictícia Corrigida', resultado: 'editado' },
    { campo: 'Número', path: 'endereco.numero', anterior: '10', sugerido: '120', aceito: '10', resultado: 'recusado' },
  ]);
  assert.equal(contagemSugestoesIA(lista), 'Sugestões da IA: 1 aceita(s), 1 editada(s), 1 recusada(s)');
  assert.equal(contagemSugestoesIA([]), '');
  assert.deepEqual(resumoSugestoesIA(null, () => ''), []);
  assert.deepEqual(anotarSugestoesIA(undefined, [null, {}]), {});
});
test('IA-C4: CPF e CNPJ vão ao histórico mascarados, sem perder o resultado', () => {
  assert.equal(mascararDocumento('529.982.247-25'), '***.***.***-25');
  assert.equal(mascararDocumento('11222333000181'), '************81');
  assert.equal(mascararDocumento(''), '');
  const r = anotarSugestoesIA({}, [{ path: 'conjuge.cpf', rot: 'CPF', atual: '', sugerido: '529.982.247-25' }, { path: 'corequerentes.0.pessoa.cnpj', rot: 'CNPJ', atual: '11.222.333/0001-81', sugerido: '11.222.333/0001-99' }]);
  const lista = resumoSugestoesIA(r, (p) => ({ 'conjuge.cpf': '529.982.247-25', 'corequerentes.0.pessoa.cnpj': '11.222.333/0001-81' })[p]);
  assert.deepEqual(lista.map(x => [x.sugerido, x.aceito, x.resultado]), [['***.***.***-25', '***.***.***-25', 'aceito'], ['**.***.***/****-99', '**.***.***/****-81', 'recusado']]);
  assert.ok(!JSON.stringify(lista).includes('529.982'));
});
test('IA-C4: a ficha anota as sugestões ao preencher e grava a lista no histórico ao salvar', () => {
  assert.match(fonte, /iaSugestoes\.current = anotarSugestoesIA\(iaSugestoes\.current, linhas\.map\(\(l\) => linhaDocumentalAtual\(l, rascunho\)\)\.filter\(Boolean\)\);/);
  assert.match(fonte, /const camposIA = resumoSugestoesIA\(iaSugestoes\.current, \(path\) => getPath\(rascunho, path\)\);/);
  assert.match(fonte, /\.\.\.\(camposIA\.length \? \{ camposIA \} : \{\}\) \}, \{ permitirOffline: true, retomarTransporteCadastro: true \}/);
  assert.match(fonte, /setIaPaths\(\[\]\); iaSugestoes\.current = \{\};/);
  assert.match(fonte, /Campos sugeridos pela IA \(\{a\.camposIA\.length\}\)/);
});
test('IA-C4: Descartar a ficha esquece as sugestões da IA, que não vão ao próximo salvamento', async () => {
  const { default: vm } = await import('node:vm');
  const ini = fonte.indexOf('onConfirmar: () => { setModal(null); baseFormulario.current = { ...extrair(p), codigo: p.codigo };');
  assert.ok(ini > 0);
  const corpo = fonte.slice(ini + 'onConfirmar: '.length, fonte.indexOf('} })}>Descartar', ini) + 1);
  const ctx = vm.createContext({ setModal() {}, baseFormulario: { current: null }, extrair: (x) => ({ ...x }), p: { codigo: 'C1' }, setRascunho() {}, setIaPaths() {}, setErroCadastro() {}, escolhasCadastro: { current: { a: 1 } }, setConflitosCadastro() {},
    iaSugestoes: { current: anotarSugestoesIA({}, [{ path: 'requerente.nascimento', rot: 'Nascimento', atual: '', sugerido: '1980-01-01' }]) } });
  vm.runInContext(`(${corpo})()`, ctx);
  assert.deepEqual(resumoSugestoesIA(ctx.iaSugestoes.current, () => ''), [], 'nenhuma sugestão descartada entra no histórico');
});
