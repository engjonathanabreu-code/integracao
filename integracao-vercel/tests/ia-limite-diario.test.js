import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import handler from '../api/ia.js';
import { consumirCotaIA, limiteDiarioIA, LIMITE_DIARIO_IA_PADRAO } from '../server/ia-auth.js';
import { configuracaoDocumentosIA } from '../server/openai.js';
import { podeAnalisarDocumentosClienteIA } from '../src/ia-permissoes.js';
import { permissoes, SETOR_POR_TIPO_PERFIL, setorDoPerfilERP } from '../src/permissoes.js';

const sql = (p) => readFile(new URL('../supabase/operacoes/pente-fino-onda2/' + p, import.meta.url), 'utf8');
const concluida = () => ({ status: 'completed', model: 'gpt-6-astra', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }, output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }] });

async function rota({ perfil = { ativo: true, tipo: 'Comercial' }, cota = () => Response.json({ permitido: true, usadas: 1, limite: 300 }) } = {}, run) {
  const original = global.fetch, chave = process.env.OPENAI_API_KEY, aviso = console.warn; const ia = [], cotas = [], avisos = [];
  process.env.OPENAI_API_KEY = 'ficticia'; console.warn = (...a) => avisos.push(a.join(' '));
  global.fetch = async (url, options) => {
    url = String(url);
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'usuario-ficticio' });
    if (url.includes('/rest/v1/profiles?')) return Response.json([perfil]);
    if (url.includes('/rest/v1/rpc/integracao_ia_consumir_cota')) { cotas.push(JSON.parse(options.body)); return cota(); }
    if (url === 'https://api.openai.com/v1/responses') { ia.push(1); return Response.json(concluida()); }
    throw Error('Rede inesperada: ' + url);
  };
  const invoke = async (body) => { const res = { status(n) { this.code = n; return this; }, json(d) { this.data = d; return this; }, setHeader() {} }; await handler({ method: 'POST', headers: { authorization: 'Bearer teste' }, body }, res); return res; };
  try { await run({ invoke, ia, cotas, avisos }); }
  finally { global.fetch = original; console.warn = aviso; if (chave === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = chave; }
}
const generico = { messages: [{ role: 'user', content: 'Texto fictício' }] };
const documental = extra => ({ purpose: 'documentos_cliente', stage: 'analise', document_config: configuracaoDocumentosIA(), messages: [{ role: 'user', content: 'Documento fictício' }], ...extra });

test('IA-M6: permissão documental no servidor espelha quem altera clientes na tela', () => {
  for (const tipo of [...Object.keys(SETOR_POR_TIPO_PERFIL), 'Marketing', 'Consulta', undefined]) {
    const perfil = { ativo: true, tipo }, setor = setorDoPerfilERP(perfil, SETOR_POR_TIPO_PERFIL);
    assert.equal(podeAnalisarDocumentosClienteIA(perfil), permissoes({ setor, ativo: true }).editarClientes, String(tipo));
  }
  assert.equal(podeAnalisarDocumentosClienteIA({ ativo: false, tipo: 'Comercial' }), false);
});
test('IA-M6: Consulta não analisa documento de cliente nem lê a configuração; outros fluxos seguem só com conta ativa', async () => {
  await rota({ perfil: { ativo: true, tipo: 'Marketing' } }, async ({ invoke, ia, cotas }) => {
    const r = await invoke(documental()); assert.equal(r.code, 403); assert.match(r.data.erro, /permissão/);
    assert.equal((await invoke({ purpose: 'documentos_cliente', action: 'documentos_config' })).code, 403);
    assert.equal(ia.length, 0); assert.equal(cotas.length, 0);
    assert.equal((await invoke(generico)).code, 200); assert.equal(ia.length, 1);
  });
  await rota({}, async ({ invoke, ia, cotas }) => {
    assert.equal((await invoke({ purpose: 'documentos_cliente', action: 'documentos_config' })).code, 200);
    assert.equal(cotas.length, 0, 'ler a configuração não gasta cota');
    assert.equal((await invoke(documental())).code, 200); assert.equal(ia.length, 1);
    assert.deepEqual(cotas, [{ p_limite: LIMITE_DIARIO_IA_PADRAO }]);
  });
});
test('IA-M6: limite diário atingido recusa com 429 sem chamar a OpenAI; sem a função instalada a análise segue', async () => {
  await rota({ cota: () => Response.json({ permitido: false, usadas: 300, limite: 300 }) }, async ({ invoke, ia }) => {
    const r = await invoke(generico); assert.equal(r.code, 429); assert.match(r.data.erro, /limite de 300 análises de IA por dia/); assert.equal(ia.length, 0);
  });
  await rota({ cota: () => Response.json({ code: 'PGRST202', message: 'função ausente' }, { status: 404 }) }, async ({ invoke, ia, avisos }) => {
    assert.equal((await invoke(generico)).code, 200); assert.equal(ia.length, 1); assert.match(avisos.join(), /limite diário não conferido/);
  });
  await rota({ cota: () => { throw Error('rede'); } }, async ({ invoke, ia }) => { assert.equal((await invoke(generico)).code, 200); assert.equal(ia.length, 1); });
});
test('IA-M6: IA_LIMITE_DIARIO ajusta o limite; valores inválidos voltam ao padrão', async () => {
  assert.equal(limiteDiarioIA({ IA_LIMITE_DIARIO: '50' }), 50);
  for (const v of [undefined, '', '0', '-3', 'muito', '2.5', '100001']) assert.equal(limiteDiarioIA({ IA_LIMITE_DIARIO: v }), LIMITE_DIARIO_IA_PADRAO, String(v));
  let corpo; const r = await consumirCotaIA({ url: 'https://erp.example', headers: { Authorization: 'Bearer x' } }, { limite: 7, fetcher: async (u, o) => { corpo = { u, b: JSON.parse(o.body), h: o.headers }; return Response.json({ permitido: true, usadas: 3, limite: 7 }); } });
  assert.deepEqual(r, { aplicado: true, usadas: 3, limite: 7 });
  assert.equal(corpo.u, 'https://erp.example/rest/v1/rpc/integracao_ia_consumir_cota'); assert.deepEqual(corpo.b, { p_limite: 7 }); assert.equal(corpo.h.Authorization, 'Bearer x');
});
test('IA-M6: função do banco conta por usuário e por dia, para no limite e a reversão remove tudo', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated, anon;
      create table public.profiles(id uuid primary key, tipo text, setor text, ativo bool);
      insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
      insert into public.profiles values ('00000000-0000-0000-0000-000000000001','Comercial',null,true),('00000000-0000-0000-0000-000000000002','Projetos',null,true),('00000000-0000-0000-0000-000000000003','Comercial',null,false);
    `);
    await pg.exec(await sql('../../migrations/20261130011318_ia_limite_diario.sql'));
    const como = async (n) => pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000${n}';`);
    const consumir = async (limite) => (await pg.query('select public.integracao_ia_consumir_cota($1) as r', [limite])).rows[0].r;
    await como(1);
    assert.deepEqual(await consumir(2), { permitido: true, usadas: 1, limite: 2 });
    assert.deepEqual(await consumir(2), { permitido: true, usadas: 2, limite: 2 });
    assert.deepEqual(await consumir(2), { permitido: false, usadas: 2, limite: 2 });
    await assert.rejects(pg.query('select * from public.integracao_ia_uso_diario'), e => e.code === '42501');
    await assert.rejects(consumir(0), /Limite inválido/);
    await como(2); assert.deepEqual(await consumir(2), { permitido: true, usadas: 1, limite: 2 });
    await como(3); assert.deepEqual(await consumir(2), { permitido: false, usadas: 0, limite: 2 });
    await pg.exec("reset role; set request.jwt.claim.sub = '';");
    await pg.exec('set role anon');
    await assert.rejects(consumir(2), e => e.code === '42501');
    await pg.exec('reset role');
    // Um dia anterior não conta no limite de hoje.
    await pg.exec("update public.integracao_ia_uso_diario set dia = dia - 1 where usuario_id = '00000000-0000-0000-0000-000000000001'");
    await como(1); assert.deepEqual(await consumir(2), { permitido: true, usadas: 1, limite: 2 });
    await pg.exec('reset role');
    await pg.exec(await sql('ia_limite_diario-reversao.sql'));
    assert.equal((await pg.query("select to_regclass('public.integracao_ia_uso_diario') as t, to_regproc('public.integracao_ia_consumir_cota') as f")).rows[0].t, null);
  } finally { await pg.close(); }
});
