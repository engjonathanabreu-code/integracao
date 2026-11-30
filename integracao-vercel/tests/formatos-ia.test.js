import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import handler from '../api/ia.js';
import { FORMATOS_IA, formatoRespostaIA } from '../server/formatos-ia.js';
import { chamarOpenAI, configuracaoDocumentosIA } from '../server/openai.js';
import { CATEGORIAS_DEVOLUTIVA_IA, STATUS_CONFERENCIA_DEVOLUTIVA, validarAnaliseTeorDevolutiva, validarConferenciaDevolutiva } from '../src/devolutivas-ia-validacao.js';

const fonte = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
// Conferência mínima do modo estrito: todo objeto fecha as propriedades e exige todas.
function estrito(s, onde = '') {
  if (s.type === 'object') {
    assert.equal(s.additionalProperties, false, onde); assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort(), onde);
    for (const [k, v] of Object.entries(s.properties)) estrito(v, `${onde}.${k}`);
  } else if (s.type === 'array') estrito(s.items, `${onde}[]`);
  else assert.ok(['string', 'boolean', 'number', 'integer'].includes(s.type), onde);
}
function confere(s, v, onde = '') {
  if (s.type === 'object') { assert.ok(v && typeof v === 'object' && !Array.isArray(v), onde); assert.deepEqual(Object.keys(v).sort(), Object.keys(s.properties).sort(), onde); for (const k of Object.keys(s.properties)) confere(s.properties[k], v[k], `${onde}.${k}`); }
  else if (s.type === 'array') { assert.ok(Array.isArray(v), onde); v.forEach((x, i) => confere(s.items, x, `${onde}[${i}]`)); }
  else { assert.equal(typeof v, s.type, onde); if (s.enum) assert.ok(s.enum.includes(v), onde); }
}
const exemplo = (inicio) => { const i = fonte.indexOf(inicio), k = fonte.indexOf('Exemplo de resposta válida', i), a = fonte.indexOf('{', k); return JSON.parse(fonte.slice(a, fonte.indexOf('\n', a))); };

test('IA-M7: esquemas no modo estrito, com as mesmas categorias e situações dos validadores', () => {
  for (const [nome, s] of Object.entries(FORMATOS_IA)) estrito(s, nome);
  assert.deepEqual(FORMATOS_IA.devolutiva_teor.properties.itens.items.properties.categoria.enum, CATEGORIAS_DEVOLUTIVA_IA);
  assert.deepEqual(FORMATOS_IA.devolutiva_conferencia.properties.itens.items.properties.status.enum, STATUS_CONFERENCIA_DEVOLUTIVA);
  assert.deepEqual(formatoRespostaIA('devolutiva_teor'), { type: 'json_schema', name: 'devolutiva_teor', strict: true, schema: FORMATOS_IA.devolutiva_teor });
  for (const vazio of [undefined, null, '']) assert.equal(formatoRespostaIA(vazio), null);
  for (const ruim of ['outro', 'toString', '__proto__', 1, {}]) assert.throws(() => formatoRespostaIA(ruim), e => e.status === 400);
});
test('IA-M7: o exemplo do pedido segue o esquema e passa pelo validador da meta', () => {
  const teor = exemplo('async function analisarTeorDevolutivaIA(');
  confere(FORMATOS_IA.devolutiva_teor, teor); assert.equal(validarAnaliseTeorDevolutiva(teor).itens.length, 1);
  const conf = exemplo('async function analisarRespostaDevolutivaIA(');
  confere(FORMATOS_IA.devolutiva_conferencia, conf);
  assert.equal(validarConferenciaDevolutiva(conf, [{ id: 'iv_exemplo1' }, { id: 'iv_exemplo2' }]).pronto, false);
  assert.match(fonte, /chamarIA\(\[\.\.\.blocos, \{ type: "text", text: instrucao \}\], 4000, "devolutiva_teor", meta\)/);
  assert.match(fonte, /chamarIA\(\[\.\.\.blocosOriginais, \.\.\.blocosResposta, \{ type: "text", text: instrucao \}\], 6000, "devolutiva_conferencia", meta\)/);
  assert.match(fonte, /\.\.\.\(formato \? \{ formato \} : \{\}\)/);
});
const concluida = () => ({ status: 'completed', model: 'gpt-6-astra', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"resumo":"","itens":[],"naoIdentificado":[]}' }] }] });
async function rota(responder, run) {
  const original = global.fetch, chave = process.env.OPENAI_API_KEY, pedidos = [];
  process.env.OPENAI_API_KEY = 'ficticia';
  global.fetch = async (url, options) => {
    url = String(url);
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'usuario-ficticio' });
    if (url.includes('/rest/v1/profiles?')) return Response.json([{ ativo: true, tipo: 'Comercial' }]);
    if (url.includes('/rest/v1/rpc/')) return Response.json({ permitido: true, usadas: 1, limite: 300 });
    pedidos.push(JSON.parse(options.body)); return responder(pedidos.length);
  };
  const invoke = async (body) => { const res = { status(n) { this.code = n; return this; }, json(d) { this.data = d; return this; }, setHeader() {} }; await handler({ method: 'POST', headers: { authorization: 'Bearer teste' }, body }, res); return res; };
  try { await run({ invoke, pedidos }); } finally { global.fetch = original; if (chave === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = chave; }
}
const msg = [{ role: 'user', content: 'Devolutiva fictícia' }];
test('IA-M7: a rota envia o formato na chamada; formato desconhecido é recusado sem gastar; documental não muda', async () => {
  await rota(() => Response.json(concluida()), async ({ invoke, pedidos }) => {
    assert.equal((await invoke({ messages: msg, formato: 'devolutiva_teor' })).code, 200);
    assert.deepEqual(pedidos[0].text, { format: formatoRespostaIA('devolutiva_teor') });
    assert.equal((await invoke({ messages: msg })).code, 200); assert.equal(pedidos[1].text, undefined);
    assert.equal((await invoke({ messages: msg, formato: 'inventado' })).code, 400); assert.equal(pedidos.length, 2);
    assert.equal((await invoke({ purpose: 'documentos_cliente', stage: 'analise', document_config: configuracaoDocumentosIA(), messages: msg, formato: 'devolutiva_teor' })).code, 200);
    assert.equal(pedidos[2].text, undefined);
  });
});
test('IA-M7: modelo sem suporte ao formato recebe o mesmo pedido sem ele, uma vez', async () => {
  const original = global.fetch, chave = process.env.OPENAI_API_KEY, pedidos = [];
  process.env.OPENAI_API_KEY = 'ficticia';
  global.fetch = async (url, o) => { pedidos.push(JSON.parse(o.body)); return pedidos.length === 1 ? Response.json({ error: { param: 'text.format', message: 'não suportado' } }, { status: 400 }) : Response.json(concluida()); };
  try {
    const r = await chamarOpenAI({ messages: msg, formato: formatoRespostaIA('devolutiva_teor') });
    assert.equal(r.provider, 'openai'); assert.equal(pedidos.length, 2); assert.ok(pedidos[0].text); assert.equal(pedidos[1].text, undefined);
    pedidos.length = 0;
    global.fetch = async (url, o) => { pedidos.push(JSON.parse(o.body)); return Response.json({ error: { param: 'input', message: 'ruim' } }, { status: 400 }); };
    await assert.rejects(chamarOpenAI({ messages: msg, formato: formatoRespostaIA('devolutiva_teor') }), e => e.status === 422);
    assert.equal(pedidos.length, 1);
  } finally { global.fetch = original; if (chave === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = chave; }
});
