// SYNC-M10: criar meta sem internet segue o mesmo caminho da edição: entra na
// fila (pedido único por idOperacao) e é confirmada quando a conexão voltar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lerApp} from './helpers/fonte-src.mjs';
const app=lerApp();
test('criação e edição de meta aceitam salvar sem conexão, com o mesmo id de operação',()=>{
 assert.match(app,/"Meta criada", \{ id: idOperacaoMeta\.current, detalhe: [^\n]*\}, \{ permitirOffline: true \}\)\);/);
 assert.match(app,/"Meta editada", \{ id: idOperacaoMeta\.current, detalhe: [^\n]*\}, \{ permitirOffline: true \}\)\);/);
 // Em segundo plano o formulário fecha sem criar outra meta.
 assert.match(app,/if \(emSegundoPlano\(e\)\) \{ setToast\(MENSAGEM_SEGUNDO_PLANO\); onFechar\(\); return; \}/);
});
