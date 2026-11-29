import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIMITE_PEDIDO_IA, LIMITE_ARQUIVOS_PEDIDO_IA, tamanhoBase64, faixaArquivosIA, avisoTamanhoArquivosIA, conferirTamanhoPedidoIA } from '../src/ia-tamanho-pedido.js';

const fonte = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const rota = fs.readFileSync(new URL('../api/ia.js', import.meta.url), 'utf8');
const MB = 1048576, MAX_ENVIO = 3.4 * MB, nativos = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const pdf = mb => ({ size: Math.round(mb * MB), type: 'application/pdf' });

test('IA-M5: o limite do navegador é o mesmo da rota e cabe a folga do texto', () => {
  assert.match(rota, /Buffer\.byteLength\(JSON\.stringify\(corpo\)\|\|''\)>4250000/);
  assert.equal(LIMITE_PEDIDO_IA, 4250000);
  assert.ok(tamanhoBase64(LIMITE_ARQUIVOS_PEDIDO_IA) < LIMITE_PEDIDO_IA);
  assert.equal(tamanhoBase64(3), 4); assert.equal(tamanhoBase64(4), 8); assert.equal(tamanhoBase64(0), 0);
});
test('IA-M5: 6 PDFs de 3,4 MB, aceitos um a um, são recusados na hora da escolha', () => {
  const seis = Array.from({ length: 6 }, () => pdf(3.4));
  const aviso = avisoTamanhoArquivosIA(seis, { nativos, maxEnvio: MAX_ENVIO });
  assert.equal(aviso.bloqueia, true); assert.match(aviso.mensagem, /somam 20,4 MB e cada análise aceita até 3,0 MB/);
  assert.equal(avisoTamanhoArquivosIA([pdf(1), pdf(1.5)], { nativos, maxEnvio: MAX_ENVIO }), null);
  // Somado à devolutiva original guardada (tamanho/tipo), a etapa 2 também passa do limite.
  assert.equal(avisoTamanhoArquivosIA([pdf(2)], { nativos, maxEnvio: MAX_ENVIO }), null);
  assert.equal(avisoTamanhoArquivosIA([pdf(2), { tamanho: 2 * MB, tipo: 'application/pdf' }], { nativos, maxEnvio: MAX_ENVIO }).bloqueia, true);
});
test('IA-M5: imagens que serão reduzidas só geram aviso, sem bloquear', () => {
  const fotos = [{ size: 8 * MB, type: 'image/jpeg' }, { size: 5 * MB, type: 'image/heic' }];
  assert.deepEqual(faixaArquivosIA(fotos, { nativos, maxEnvio: MAX_ENVIO }), { minimo: 0, maximo: 2 * MAX_ENVIO });
  const aviso = avisoTamanhoArquivosIA(fotos, { nativos, maxEnvio: MAX_ENVIO });
  assert.equal(aviso.bloqueia, false); assert.match(aviso.mensagem, /podem passar de 3,0 MB/);
  assert.deepEqual(faixaArquivosIA([{ size: MB, type: 'image/png' }], { nativos, maxEnvio: MAX_ENVIO }), { minimo: MB, maximo: MB });
});
test('IA-M5: o pedido montado acima do limite não é enviado e diz o tamanho', () => {
  assert.equal(conferirTamanhoPedidoIA('{"a":1}'), 7);
  assert.throws(() => conferirTamanhoPedidoIA('x'.repeat(LIMITE_PEDIDO_IA + 1)), /somam cerca de 3,0 MB depois de preparados e cada análise aceita até 3,0 MB\. Nada foi enviado à IA/);
  const chamar = fonte.slice(fonte.indexOf('async function chamarIA('), fonte.indexOf('// Etapa 1: lê a devolutiva'));
  assert.ok(chamar.indexOf('conferirTamanhoPedidoIA(body)') > 0 && chamar.indexOf('conferirTamanhoPedidoIA(body)') < chamar.indexOf('await fetch(URL_IA'));
  assert.match(fonte, /const aviso = avisoTamanhoArquivosIA\(\[\.\.\.arr, \.\.\.juntos\], \{ nativos: TIPOS_NATIVOS_IA, maxEnvio: MAX_ENVIO_IA \}\);/);
  assert.match(fonte, /validarArquivos\(e\.target\.files, arquivosEtapa1\.length \? arquivosEtapa1 : anexosOriginais\(\)\)/);
});
