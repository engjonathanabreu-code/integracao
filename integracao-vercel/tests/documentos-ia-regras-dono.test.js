// Regras do dono para a IA de documentos (03/12/2026), conferidas no gabarito das pastas
// ILH04: renda líquida do holerite (sem holerite, a declarada, mesmo a da família), datas do registro, estado civil declarado prevalece,
// comprovante de residência mais recente e que não seja só a conta do imóvel a regularizar,
// e contrato com autarquia de saneamento como comprovante de posse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const docs = readFileSync(new URL('../src/AbaDocumentos.jsx', import.meta.url), 'utf8');
const inicio = app.indexOf('async function analisarDocumentoIA(');
const instrucao = app.slice(inicio, app.indexOf('const prompt = processamento', inicio));

test('renda: líquido do holerite, sem bases de cálculo; sem holerite, a renda declarada (até a da família)', () => {
  assert.match(instrucao, /holerite ou contracheque, use o valor líquido do mês mais recente/);
  assert.match(instrucao, /nunca bases de cálculo \(base IRRF, base INSS, base FGTS\)/);
  assert.match(instrucao, /Sem holerite nem extrato, use a renda declarada, inclusive a declarada para o grupo familiar/);
  assert.doesNotMatch(instrucao, /não é renda da pessoa/);
});

test('datas de união e separação são as do registro', () => {
  assert.match(instrucao, /dataUniao é a data do registro do casamento no cartório \(não a do pacto antenupcial/);
  assert.match(instrucao, /dataSeparacao é a data da averbação/);
  assert.match(instrucao, /declaração sem registro em cartório usa a data que consta na própria declaração \(o início da união informado nela\), mesmo sem firma reconhecida/);
  assert.doesNotMatch(instrucao, /data do reconhecimento de firma/);
});

test('o estado civil declarado prevalece sobre certidão de casamento sem averbação', () => {
  assert.match(instrucao, /estado civil declarado do requerente: \$\{pessoas\.estadoCivil\}/);
  assert.match(instrucao, /Estado civil declarado prevalece: .*não preencha estadoCivil, regimeBens, dataUniao nem nomeConjuge/);
  assert.match(instrucao, /cônjuge ou companheiro citado só em formulário ou declaração, sem certidão nem escritura, não vai em "outrasPessoas"/);
  assert.match(docs, /estadoCivil: rascunho\.requerente\.estadoCivil \|\| ""/);
});

test('residência e imóvel a regularizar vão separados; a conta do imóvel não comprova residência', () => {
  assert.match(instrucao, /endereço de residência "\$\{pessoas\.endereco\}"/);
  assert.match(instrucao, /endereço do imóvel a regularizar "\$\{pessoas\.enderecoImovel\}"/);
  assert.doesNotMatch(instrucao, /endereço do imóvel "\$\{pessoas\.endereco\}"/, 'a residência não vai mais como endereço do imóvel');
  assert.match(instrucao, /Conta do imóvel a regularizar, quando a pessoa mora em outro lugar, não comprova residência/);
  assert.match(instrucao, /entre comprovantes, vale o mais recente/);
  assert.match(docs, /endereco: enderecoCurto\(rascunho\.endereco\),\n\s+enderecoImovel: enderecoCurto\(rascunho\.enderecoImovel\),/);
});

test('contrato com autarquia de saneamento é comprovante de posse', () => {
  assert.match(instrucao, /autarquia ou serviço municipal de água e esgoto \(saneamento\) também é "comp_posse"/);
});
