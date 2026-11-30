import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { criarCacheAnaliseDevolutiva, chaveAnaliseDevolutiva, AVISO_ANALISE_REAPROVEITADA } from '../src/devolutivas-ia-cache.js';

// A IA é sempre simulada: nenhum teste chama a IA nem a rede.
const arq = (texto, type = 'application/pdf') => new File([texto], 'devolutiva-ficticia.pdf', { type });
const fonte = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('IA-M9: conferir de novo com o mesmo material reaproveita o resultado sem chamar a IA', async () => {
  const cache = criarCacheAnaliseDevolutiva();
  let chamadas = 0;
  const analisar = async () => { chamadas++; return { resumo: `análise ${chamadas}`, itens: [] }; };
  const base = { usuarioId: 'u1', etapa: 'conferencia', arquivos: [arq('original'), arq('corrigido')], grupos: [1, 1], texto: 'Texto fictício', itens: [{ id: 'iv1', categoria: 'areas', descricao: 'Exigência fictícia', statusEsperado: '' }] };
  const a = await cache.executar(base, analisar);
  assert.equal(a.reaproveitado, false); assert.equal(chamadas, 1);
  const b = await cache.executar({ ...base, arquivos: [arq('original'), arq('corrigido')] }, analisar);
  assert.equal(b.reaproveitado, true); assert.equal(chamadas, 1); assert.equal(b.resultado.resumo, 'análise 1');
  b.resultado.resumo = 'alterado na tela';
  assert.equal((await cache.executar(base, analisar)).resultado.resumo, 'análise 1');
  // Qualquer mudança no material, nas exigências, na etapa ou no usuário faz nova análise.
  for (const outra of [
    { ...base, arquivos: [arq('original'), arq('corrigido v2')] },
    { ...base, grupos: [2, 0] },
    { ...base, texto: 'Outro texto' },
    { ...base, itens: [{ ...base.itens[0], descricao: 'Exigência corrigida pela equipe' }] },
    { ...base, usuarioId: 'u2' },
    { ...base, etapa: 'teor' },
  ]) await cache.executar(outra, analisar);
  assert.equal(chamadas, 7);
});

test('IA-M9: falha não fica guardada, validade expira e sem usuário não há cache', async () => {
  let t = 0; const cache = criarCacheAnaliseDevolutiva({ ttlMs: 1000, agora: () => t });
  let chamadas = 0;
  const entrada = { usuarioId: 'u1', etapa: 'teor', arquivos: [arq('x')], texto: '' };
  await assert.rejects(cache.executar(entrada, async () => { chamadas++; throw new Error('o serviço respondeu com código 503'); }), /503/);
  const ok = async () => { chamadas++; return { resumo: 'ok' }; };
  assert.equal((await cache.executar(entrada, ok)).reaproveitado, false);
  assert.equal((await cache.executar(entrada, ok)).reaproveitado, true);
  t = 1000; assert.equal((await cache.executar(entrada, ok)).reaproveitado, false);
  assert.equal(chamadas, 3);
  assert.equal(await chaveAnaliseDevolutiva({ etapa: 'teor', arquivos: [] }), null);
  assert.equal(await chaveAnaliseDevolutiva({ usuarioId: 'u1', etapa: 'desconhecida' }), null);
  const semUsuario = criarCacheAnaliseDevolutiva();
  await semUsuario.executar({ etapa: 'teor' }, ok); assert.equal((await semUsuario.executar({ etapa: 'teor' }, ok)).reaproveitado, false);
});

test('IA-M9: o modal usa o cache nas duas etapas e avisa quando reaproveita', () => {
  assert.match(AVISO_ANALISE_REAPROVEITADA, /sem nova cobrança/);
  assert.equal(fonte.match(/cacheAnaliseDevolutiva\.executar\(/g).length, 2);
  assert.equal(fonte.match(/if \(reaproveitado\) setToast\(AVISO_ANALISE_REAPROVEITADA\);/g).length, 2);
});
