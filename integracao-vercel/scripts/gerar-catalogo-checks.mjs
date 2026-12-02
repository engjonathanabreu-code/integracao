// PEND-14: regenera tests/fixtures/catalogo-checks-banco.json, a referência das CHECK do banco de produção
// usada pelo teste de contrato app × banco (tests/pend14-contrato-app-banco.test.js).
//
// Como regenerar (só leitura no banco, sem dados pessoais: lê apenas o catálogo pg_constraint):
//   1. node scripts/gerar-catalogo-checks.mjs --sql
//      Imprime a consulta. Rode-a no editor SQL do Supabase (projeto ycdsyilyvaxslkwbkxyo) ou por uma
//      ferramenta só de leitura, e salve o resultado como um array JSON de linhas
//      [{"tabela":…,"restricao":…,"validada":…,"definicao":…}, …] num arquivo fora do repositório.
//   2. node scripts/gerar-catalogo-checks.mjs /caminho/resultado.json
//      Grava o JSON de referência, ordenado, só com as CHECK que o teste sabe ler; lista as descartadas.
//   3. node --test tests/pend14-contrato-app-banco.test.js e revise o diff do JSON antes do commit.
//
// Quando regenerar: depois de aplicar no banco qualquer SQL que crie, troque ou remova CHECK
// (inclusive os preparados em supabase/operacoes/), para o teste comparar com o que vale em produção.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONSULTA_CATALOGO, montarCatalogo } from './contrato-app-banco.mjs';

const DESTINO = fileURLToPath(new URL('../tests/fixtures/catalogo-checks-banco.json', import.meta.url));
const PROJETO = 'ycdsyilyvaxslkwbkxyo';
// Dia de Brasília, não o dia UTC.
const hojeBrasilia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const arg = process.argv[2];
if (!arg || arg === '--help') {
  console.log('Uso: node scripts/gerar-catalogo-checks.mjs --sql | <resultado.json>');
  process.exit(arg ? 0 : 1);
}
if (arg === '--sql') {
  console.log(CONSULTA_CATALOGO);
  process.exit(0);
}
const bruto = JSON.parse(readFileSync(arg, 'utf8'));
const linhas = Array.isArray(bruto) ? bruto : bruto.rows || bruto.result;
const { catalogo, descartadas } = montarCatalogo(linhas, { projeto: PROJETO, geradoEm: hojeBrasilia() });
writeFileSync(DESTINO, JSON.stringify(catalogo, null, 1) + '\n');
console.log(`${catalogo.total} CHECK gravadas em tests/fixtures/catalogo-checks-banco.json.`);
for (const d of descartadas) console.log(`Descartada (o teste não lê esta forma): ${d.tabela}.${d.restricao}`);
