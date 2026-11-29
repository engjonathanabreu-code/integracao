import test from 'node:test';
import assert from 'node:assert/strict';
import lerMatricula from '../api/ler-matricula.js';
import { podeLerMatriculaIA, setorDoPerfilIA } from '../src/ia-permissoes.js';
import { permissoes, setorDoPerfilERP, SETOR_POR_TIPO_PERFIL } from '../src/permissoes.js';

const resposta = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.code = n; return this; }, json(d) { this.data = d; return this; } });
async function comFetch(perfil, run) {
  const original = global.fetch, chamadas = [];
  global.fetch = async (url, options = {}) => {
    chamadas.push(String(url));
    if (String(url).includes('/auth/v1/user')) return perfil === 'sem-sessao' ? new Response('{}', { status: 401 }) : Response.json({ id: 'usuario-ficticio' });
    if (String(url).includes('/rest/v1/profiles?')) { assert.match(String(url), /select=ativo,tipo,setor/); return Response.json(perfil ? [perfil] : []); }
    if (String(url).startsWith('https://leitor-de-matriculas.vercel.app/')) { assert.equal(options.headers.Authorization, 'Bearer teste'); return Response.json({ arquivo: 'matricula-ficticia.pdf', dados: {} }); }
    throw Error('Rede inesperada neste teste: ' + url);
  };
  try { await run(chamadas); } finally { global.fetch = original; }
}
const pedir = async () => { const res = resposta(); await lerMatricula({ method: 'POST', headers: { authorization: 'Bearer teste' }, body: { arquivo: 'm.pdf', mime: 'application/pdf', base64: 'JVBERi0=' } }, res); return res; };

test('IA-C7: o mapa de setores do servidor é o mesmo do modo compartilhado e espelha perm.prf', () => {
  for (const [tipo, setor] of Object.entries(SETOR_POR_TIPO_PERFIL)) {
    const perfil = { ativo: true, tipo };
    assert.equal(setorDoPerfilIA(perfil), setorDoPerfilERP(perfil, SETOR_POR_TIPO_PERFIL));
    assert.equal(podeLerMatriculaIA(perfil), permissoes({ setor: setorDoPerfilIA(perfil) }).prf, tipo);
    assert.equal(setor === 'diretoria' || setor === 'projeto', podeLerMatriculaIA(perfil), tipo);
  }
  assert.equal(podeLerMatriculaIA({ ativo: false, tipo: 'Projetos' }), false);
  assert.equal(podeLerMatriculaIA({ ativo: true, tipo: 'Marketing' }), false);
  assert.equal(podeLerMatriculaIA({ ativo: true, tipo: 'Projetos', setor: 'Financeiro' }), false);
  assert.equal(podeLerMatriculaIA(null), false);
});
test('IA-C7: a rota da matrícula confere sessão e permissão antes de repassar o arquivo', async () => {
  await comFetch({ ativo: true, tipo: 'Projetos' }, async (chamadas) => {
    const r = await pedir(); assert.equal(r.code, 200); assert.equal(r.data.arquivo, 'matricula-ficticia.pdf');
    assert.ok(chamadas.some(u => u.startsWith('https://leitor-de-matriculas.vercel.app/')));
  });
  for (const [perfil, codigo] of [['sem-sessao', 401], [null, 403], [{ ativo: false, tipo: 'Projetos' }, 403], [{ ativo: true, tipo: 'Comercial' }, 403], [{ ativo: true, tipo: 'Consulta' }, 403]]) {
    await comFetch(perfil, async (chamadas) => {
      const r = await pedir(); assert.equal(r.code, codigo, JSON.stringify(perfil));
      assert.ok(r.data.message);
      assert.equal(chamadas.some(u => u.startsWith('https://leitor-de-matriculas.vercel.app/')), false);
    });
  }
  await comFetch({ ativo: true, tipo: 'Comercial' }, async () => { assert.match((await pedir()).data.message, /Projetos e administradores/); });
});
