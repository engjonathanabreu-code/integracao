// Leitura de documentos pela IA (pedido do dono de 03/12/2026): cada tipo de documento
// só sugere o que comprova; pessoas extras do mesmo arquivo vão para a pessoa certa
// ou ficam de fora. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { montarLinhasDocumento, camposPermitidos, outrasPessoasLidas, CAMPOS_POR_TIPO } from '../src/documentos-ia-linhas.js';
import { chamarOpenAI, esforcoAnaliseDocumental } from '../server/openai.js';

const MAPA = {
  nome: { rot: 'Nome', campo: 'nome' }, cpf: { rot: 'CPF', campo: 'cpf' }, rg: { rot: 'RG', campo: 'rg' }, nascimento: { rot: 'Nascimento', campo: 'nascimento' },
  mae: { rot: 'Mãe', campo: 'mae' }, pai: { rot: 'Pai', campo: 'pai' }, naturalidade: { rot: 'Naturalidade', campo: 'naturalidade' },
  estadoCivil: { rot: 'Estado civil', campo: 'estadoCivil' }, dataUniao: { rot: 'Data da união', campo: 'dataUniao' }, profissao: { rot: 'Profissão', campo: 'profissao' },
  renda: { rot: 'Renda', campo: 'renda' }, nomeConjuge: { rot: 'Nome do cônjuge', path: 'conjuge.nome' },
  logradouro: { rot: 'Logradouro', path: 'endereco.logradouro' }, municipio: { rot: 'Município', path: 'endereco.municipio' },
  area: { rot: 'Área', path: 'imovel.area' }, historicoPosse: { rot: 'Histórico', path: 'imovel.historicoPosse' },
};
const CATEGORIAS = { identidade: 'pessoal', estado_civil: 'pessoal', comp_posse: 'posse', declaracao_extra: 'pessoal', planta_extra: 'posse' };
const cadastro = (conjuge = { nome: 'Bruna Teste' }) => ({ requerente: { nome: 'Ana Teste', cpf: '' }, conjuge, endereco: {}, enderecoImovel: {}, imovel: {}, corequerentes: [], ocupantes: [], docs: [] });
const linhas = (res, c = cadastro(), escolhida = '') => montarLinhasDocumento(res, c, escolhida, { mapa: MAPA, categorias: CATEGORIAS, hoje: '2026-12-03' });
const por = ls => Object.fromEntries(ls.map(l => [l.path, l]));

test('comprovante de posse não sugere naturalidade nem outro dado de pessoa; o endereço vai para o imóvel', () => {
  const ls = linhas({ tipo: 'comp_posse', pessoa: 'requerente', campos: { nome: 'Ana Teste', naturalidade: 'Cidade Errada/SC', mae: 'Mãe do Vendedor', profissao: 'Vendedora', area: '360', historicoPosse: 'Comprou de terceiro.', logradouro: 'Rua do Lote', municipio: 'Ilhota' } });
  const p = por(ls);
  assert.deepEqual(Object.keys(p).sort(), ['enderecoImovel.logradouro', 'enderecoImovel.municipio', 'imovel.area', 'imovel.historicoPosse']);
  assert.match(p['enderecoImovel.logradouro'].rot, /endereço do imóvel/);
  assert.ok(!ls.some(l => /naturalidade|mae|profissao/.test(l.path)));
});

test('identidade sugere os dados de identificação da própria pessoa, não renda nem endereço', () => {
  const p = por(linhas({ tipo: 'identidade', pessoa: 'requerente', campos: { nome: 'Ana Teste', naturalidade: 'Itajaí/SC', mae: 'Maria Teste', rg: '1234567', renda: '9000', logradouro: 'Rua X' } }));
  assert.deepEqual(Object.keys(p).sort(), ['requerente.mae', 'requerente.naturalidade', 'requerente.rg']);
  assert.equal(p['requerente.naturalidade'].pessoaId, 'requerente');
});

test('arquivo com vários documentos: o cônjuge vai para o cônjuge; filhos e testemunhas ficam de fora', () => {
  const res = { tipo: 'estado_civil', pessoa: 'requerente', campos: { nome: 'Ana Teste', estadoCivil: 'União estável', dataUniao: '2009-01-01', naturalidade: 'Luiz Alves/SC' },
    outrasPessoas: [
      { papel: 'conjuge', nome: 'Bruna Teste', cpf: '', campos: { naturalidade: 'Blumenau/SC', mae: 'Carla Teste', renda: '5000' } },
      { papel: 'outro_familiar', nome: 'Filha Teste', campos: { naturalidade: 'Itajaí/SC', nascimento: '2011-07-21' } },
      { papel: 'terceiro', nome: 'Testemunha Teste', campos: { cpf: '111.444.777-35' } },
    ] };
  const p = por(linhas(res));
  assert.deepEqual(Object.keys(p).sort(), ['conjuge.mae', 'conjuge.naturalidade', 'requerente.dataUniao', 'requerente.estadoCivil', 'requerente.naturalidade']);
  assert.equal(p['requerente.naturalidade'].sugerido, 'Luiz Alves/SC');
  assert.equal(p['conjuge.naturalidade'].sugerido, 'Blumenau/SC');
  assert.equal(p['conjuge.naturalidade'].pessoaId, 'conjuge');
  assert.ok(!Object.values(p).some(l => l.sugerido === 'Itajaí/SC' || l.sugerido === '2011-07-21'), 'dados da filha não entram');
});

test('cônjuge ainda sem nome no cadastro: a certidão do requerente preenche o cônjuge (sem id de pessoa)', () => {
  const p = por(linhas({ tipo: 'estado_civil', pessoa: 'requerente', campos: { nome: 'Ana Teste', nomeConjuge: 'Bruna Teste' },
    outrasPessoas: [{ papel: 'conjuge', nome: 'Bruna Teste', campos: { nascimento: '1980-05-02' } }] }, cadastro({ nome: '' })));
  assert.equal(p['conjuge.nome'].sugerido, 'Bruna Teste');
  assert.equal(p['conjuge.nascimento'].sugerido, '1980-05-02');
  assert.equal(p['conjuge.nascimento'].pessoaId, undefined);
  assert.match(p['conjuge.nascimento'].rot, /a preencher/);
});

test('no documento do cônjuge, o "nome do cônjuge" é o requerente: não sugere nada', () => {
  const ls = linhas({ tipo: 'estado_civil', pessoa: 'conjuge', campos: { nome: 'Bruna Teste', nomeConjuge: 'Ana Teste Errada' } });
  assert.deepEqual(ls, []);
});

test('outro tipo não sugere; tipo das regras segue a categoria; sem tipo, sem filtro (chamadas antigas)', () => {
  assert.deepEqual(linhas({ tipo: 'outro', pessoa: 'requerente', campos: { nome: 'Ana Teste', naturalidade: 'X/SC' } }), []);
  assert.deepEqual(Object.keys(por(linhas({ tipo: 'declaracao_extra', pessoa: 'requerente', campos: { nome: 'Ana Teste', naturalidade: 'X/SC', renda: '1500' } }))), ['requerente.renda']);
  assert.deepEqual(camposPermitidos('planta_extra', CATEGORIAS), CAMPOS_POR_TIPO.comp_posse);
  assert.equal(camposPermitidos(undefined), null);
  assert.equal(linhas({ pessoa: 'requerente', campos: { nome: 'Ana Teste', naturalidade: 'X/SC' } }).length, 1);
});

test('outras pessoas malformadas são descartadas sem derrubar a análise', () => {
  assert.deepEqual(outrasPessoasLidas({ outrasPessoas: [null, 'x', [], { papel: 'chefe' }, { papel: 'conjuge', nome: 'B', campos: { mae: 'M', rg: { x: 1 } } }] }), [{ papel: 'conjuge', campos: { mae: 'M', nome: 'B' } }]);
  assert.deepEqual(outrasPessoasLidas({ outrasPessoas: 'x' }), []);
});

test('prompt: fonte certa de cada campo, pessoas separadas, arquivos combinados, escrita à mão e formatos', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const ini = app.indexOf('async function analisarDocumentoIA('), trecho = app.slice(ini, app.indexOf('const CATEGORIAS_ANALISE_DEVOLUTIVA', ini));
  assert.match(trecho, /"outrasPessoas":\[\{"papel":"conjuge\|corequerente\|ocupante\|outro_familiar\|terceiro"/);
  assert.match(trecho, /Nunca tire esses dados de contrato, escritura, declaração de posse, declaração escolar/);
  assert.match(trecho, /Em documentos de posse \(comp_posse, matricula_origem\), não preencha dados de pessoa/);
  assert.match(trecho, /Um arquivo pode juntar vários documentos/);
  assert.match(trecho, /Texto escrito à mão/);
  assert.match(trecho, /naturalidade como "Cidade\/UF"/);
  assert.match(trecho, /"rgUf":"","sexo":"Feminino\|Masculino"/);
  // A tela usa as regras do módulo e já mapeia os campos novos.
  assert.match(app, /montarLinhasDocumento\(res, rascunho, pessoaEscolhida, \{ mapa: MAPA_IA, categorias: DOC_CATEGORIA \}\)/);
  for (const k of ['rgUf', 'sexo', 'nacionalidade', 'empregador', 'dataSeparacao']) assert.match(app, new RegExp(`\\b${k}: \\{ rot:`), k);
  assert.match(app, /rgOrgao: \{ rot: "Órgão emissor", campo: "rgOrgao", fmt: orgaoSemUF \}/);
});

test('raciocínio médio na leitura do documento; a transcrição segue leve; troca pela Vercel', async t => {
  const antes = { k: process.env.OPENAI_API_KEY, e: process.env.OPENAI_DOCUMENT_EFFORT, f: global.fetch };
  t.after(() => { global.fetch = antes.f; for (const [k, v] of [['OPENAI_API_KEY', antes.k], ['OPENAI_DOCUMENT_EFFORT', antes.e]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  process.env.OPENAI_API_KEY = 'secret-test-only'; delete process.env.OPENAI_DOCUMENT_EFFORT;
  const pedidos = [];
  global.fetch = async (url, o) => { pedidos.push(JSON.parse(o.body)); return Response.json({ status: 'completed', model: 'gpt-6-astra', usage: {}, output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }] }); };
  const entrada = { messages: [{ role: 'user', content: 'documento fictício' }] };
  await chamarOpenAI(entrada, { purpose: 'documentos_cliente', stage: 'analise', onUsage: () => {} });
  await chamarOpenAI(entrada, { purpose: 'documentos_cliente', stage: 'ocr', onUsage: () => {} });
  await chamarOpenAI(entrada, { purpose: 'geral', onUsage: () => {} });
  assert.deepEqual(pedidos.map(p => p.reasoning.effort), ['medium', 'low', 'low']);
  process.env.OPENAI_DOCUMENT_EFFORT = 'high'; assert.equal(esforcoAnaliseDocumental(), 'high');
  process.env.OPENAI_DOCUMENT_EFFORT = 'máximo'; assert.equal(esforcoAnaliseDocumental(), 'medium');
});
