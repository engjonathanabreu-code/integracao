// PEND-14: contrato entre as listas que o aplicativo oferece e as CHECK do banco.
// Funções puras, sem rede e sem banco. Quem usa: tests/pend14-contrato-app-banco.test.js (rodado por
// scripts/verificar.mjs) e scripts/gerar-catalogo-checks.mjs (regenera o catálogo de referência).
//
// Só entende CHECK "simples" de uma coluna: lista de valores (IN / = ANY(ARRAY[...]) / = 'x'),
// formato (~ 'regex') e "coluna IS NULL OR ...". O resto (várias colunas, AND, funções) fica de fora.

// ---------- leitura de SQL ----------

// Índice da aspa que fecha o literal SQL aberto em i ('' é aspa escapada).
function fimLiteralSql(s, i) {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] !== "'") continue;
    if (s[j + 1] === "'") { j++; continue; }
    return j;
  }
  return s.length - 1;
}

// Cópia do texto com o conteúdo dos literais trocado por espaços (mesmo tamanho): as buscas por palavra-chave
// e a contagem de parênteses não tropeçam em texto entre aspas.
function mascararLiterais(s) {
  let r = '';
  for (let j = 0; j < s.length; j++) {
    if (s[j] !== "'") { r += s[j]; continue; }
    const f = fimLiteralSql(s, j);
    r += "'" + ' '.repeat(Math.max(0, f - j - 1)) + (f > j ? "'" : '');
    j = f;
  }
  return r;
}

function fechamento(s, i) {
  const m = mascararLiterais(s);
  let d = 0;
  for (let j = i; j < m.length; j++) {
    if (m[j] === '(') d++;
    else if (m[j] === ')' && --d === 0) return j;
  }
  return -1;
}

function semParentesesExternos(s) {
  let t = s.trim();
  while (t.startsWith('(') && fechamento(t, 0) === t.length - 1) t = t.slice(1, -1).trim();
  return t;
}

// Divide no OR de nível zero (fora de parênteses e de literais).
function termosOr(s) {
  const m = mascararLiterais(s), partes = [];
  let d = 0, inicio = 0;
  for (let j = 0; j < m.length; j++) {
    if (m[j] === '(') d++;
    else if (m[j] === ')') d--;
    else if (d === 0) {
      const ou = /^\s+or\s+/i.exec(m.slice(j));
      if (ou && /\s/.test(m[j])) { partes.push(s.slice(inicio, j)); j += ou[0].length - 1; inicio = j + 1; }
    }
  }
  partes.push(s.slice(inicio));
  return partes.map(p => semParentesesExternos(p));
}

const LITERAL = /'((?:[^']|'')*)'(?:::[a-z ]+)?/gi;
const lerLiteral = t => t.slice(1, t.lastIndexOf("'")).replace(/''/g, "'");

// Lista de literais separados por vírgula; null se houver qualquer outra coisa (número, função, coluna).
function listaDeLiterais(conteudo) {
  if (conteudo.replace(LITERAL, '').replace(/[\s,]/g, '') !== '') return null;
  return [...conteudo.matchAll(LITERAL)].map(m => lerLiteral(m[0]));
}

const COL = '"?([a-z_][a-z0-9_]*)"?';
const LIT = "('(?:[^']|'')*')(?:::[a-z ]+)?";
const TERMOS = [
  [new RegExp(`^${COL}\\s+is\\s+null$`, 'is'), m => ({ coluna: m[1], nulo: true })],
  [new RegExp(`^${COL}\\s+in\\s*\\((.*)\\)$`, 'is'), m => ({ coluna: m[1], valores: listaDeLiterais(m[2]) })],
  [new RegExp(`^${COL}\\s*=\\s*any\\s*\\(\\s*array\\s*\\[(.*)\\]\\s*\\)$`, 'is'), m => ({ coluna: m[1], valores: listaDeLiterais(m[2]) })],
  [new RegExp(`^${COL}\\s*=\\s*${LIT}$`, 'is'), m => ({ coluna: m[1], valores: [lerLiteral(m[2])] })],
  [new RegExp(`^${COL}\\s*(~\\*?)\\s*${LIT}$`, 'is'), m => ({ coluna: m[1], padroes: [{ padrao: lerLiteral(m[3]), ignorarCaixa: m[2] === '~*' }] })],
];

// Expressão de uma CHECK (sem o "CHECK") → { coluna, valores, padroes, aceitaNulo } ou null se não for simples.
export function analisarExpressaoCheck(expressao) {
  const termos = termosOr(semParentesesExternos(String(expressao || '')));
  const regra = { coluna: null, valores: null, padroes: null, aceitaNulo: false };
  for (const termo of termos) {
    const achado = TERMOS.map(([re, f]) => { const m = re.exec(termo); return m && f(m); }).find(Boolean);
    if (!achado || (achado.valores === null) || (regra.coluna && regra.coluna !== achado.coluna.toLowerCase())) return null;
    regra.coluna = achado.coluna.toLowerCase();
    if (achado.nulo) regra.aceitaNulo = true;
    if (achado.valores) regra.valores = [...(regra.valores || []), ...achado.valores];
    if (achado.padroes) regra.padroes = [...(regra.padroes || []), ...achado.padroes];
  }
  return regra.valores || regra.padroes ? regra : null;
}

// Texto de pg_get_constraintdef ("CHECK ((...)) NOT VALID") → mesma saída de analisarExpressaoCheck.
export function analisarDefinicaoCheck(definicao) {
  const m = /^\s*check\s*(\(.*\))\s*(?:no\s+inherit\s*)?(?:not\s+valid)?\s*$/is.exec(String(definicao || ''));
  return m ? analisarExpressaoCheck(m[1]) : null;
}

// Regex do Postgres usada nas CHECK → RegExp do JavaScript. Recusa o que as duas não leem igual.
export function regexDoBanco({ padrao, ignorarCaixa }) {
  if (/\[\[:|\\[mMyYAZ]/.test(padrao)) throw new Error(`Regex do banco sem equivalente direto no JavaScript: ${padrao}`);
  return new RegExp(padrao, ignorarCaixa ? 'i' : '');
}

export function valorAceito(regra, valor) {
  if (valor === null || valor === undefined) return regra.aceitaNulo;
  const texto = String(valor);
  return !!(regra.valores?.includes(texto) || regra.padroes?.some(p => regexDoBanco(p).test(texto)));
}

// ---------- migrations ----------

// Instruções SQL sem comentários e sem corpos $$...$$ (funções não declaram CHECK de tabela).
export function instrucoesSql(texto) {
  const s = String(texto), instrucoes = [];
  let atual = '';
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (c === '-' && s[j + 1] === '-') { const f = s.indexOf('\n', j); j = f < 0 ? s.length : f - 1; continue; }
    if (c === '/' && s[j + 1] === '*') { const f = s.indexOf('*/', j + 2); j = f < 0 ? s.length : f + 1; continue; }
    if (c === "'") { const f = fimLiteralSql(s, j); atual += s.slice(j, f + 1); j = f; continue; }
    if (c === '$') {
      const tag = /^\$[a-z_0-9]*\$/i.exec(s.slice(j));
      if (tag) { const f = s.indexOf(tag[0], j + tag[0].length); atual += ' '; j = f < 0 ? s.length : f + tag[0].length - 1; continue; }
    }
    if (c === ';') { if (atual.trim()) instrucoes.push(atual.trim()); atual = ''; continue; }
    atual += c;
  }
  if (atual.trim()) instrucoes.push(atual.trim());
  return instrucoes;
}

const nomeTabela = t => t.replace(/"/g, '').replace(/^public\./i, '').toLowerCase();

// Início do trecho (coluna ou cláusula) em que está a posição idx: depois da última vírgula ou "(" do mesmo nível.
function inicioDoTrecho(mascarado, idx) {
  let d = 0;
  const inicios = [0];
  for (let j = 0; j < idx; j++) {
    if (mascarado[j] === '(') inicios[++d] = j + 1;
    else if (mascarado[j] === ')') d--;
    else if (mascarado[j] === ',') inicios[d] = j + 1;
  }
  return inicios[d];
}

function aplicarInstrucao(estado, instrucao, arquivo) {
  const removerTabela = /^drop\s+table\s+(?:if\s+exists\s+)?([\w."]+)/i.exec(instrucao);
  if (removerTabela) {
    for (const [k, r] of estado) if (r.tabela === nomeTabela(removerTabela[1])) estado.delete(k);
    return;
  }
  const cab = /^(create\s+(?:unlogged\s+)?table(?:\s+if\s+not\s+exists)?|alter\s+table(?:\s+if\s+exists)?(?:\s+only)?)\s+([\w."]+)/i.exec(instrucao);
  if (!cab) return;
  const tabela = nomeTabela(cab[2]), corpo = instrucao.slice(cab[0].length), mascarado = mascararLiterais(corpo);
  const re = /\bdrop\s+constraint\s+(?:if\s+exists\s+)?"?(\w+)"?|\bdrop\s+column\s+(?:if\s+exists\s+)?"?(\w+)"?|\bconstraint\s+"?(\w+)"?\s+check\s*\(|\bcheck\s*\(/gi;
  for (let m; (m = re.exec(mascarado));) {
    if (m[1]) { estado.delete(`${tabela}.${m[1].toLowerCase()}`); continue; }
    if (m[2]) { for (const [k, r] of estado) if (r.tabela === tabela && r.regra?.coluna === m[2].toLowerCase()) estado.delete(k); continue; }
    if (/\bwith\s*$/i.test(mascarado.slice(0, m.index))) continue;
    const abre = m.index + m[0].length - 1, fecha = fechamento(corpo, abre);
    if (fecha < 0) continue;
    const expressao = corpo.slice(abre, fecha + 1), regra = analisarExpressaoCheck(expressao);
    let nome = m[3]?.toLowerCase();
    if (!nome) {
      // Nome que o Postgres dá: <tabela sem schema>_<coluna>_check; CHECK de tabela sobre uma coluna só leva o nome dela.
      const trecho = corpo.slice(inicioDoTrecho(mascarado, m.index), m.index).trim()
        .replace(/^add\s+column\s+(?:if\s+not\s+exists\s+)?/i, '').replace(/^add\s+/i, '');
      const coluna = trecho ? /^"?(\w+)"?/.exec(trecho)?.[1]?.toLowerCase() : regra?.coluna;
      nome = `${tabela.split('.').pop()}_${coluna ? `${coluna}_` : ''}check`;
    }
    estado.set(`${tabela}.${nome}`, { tabela, restricao: nome, expressao, regra, arquivo });
    re.lastIndex = fecha + 1;
  }
}

// Estado final das CHECK depois de todas as migrations, em ordem de nome de arquivo.
export function restricoesDasMigrations(arquivos) {
  const estado = new Map();
  for (const { nome, texto } of [...arquivos].sort((a, b) => a.nome.localeCompare(b.nome))) {
    for (const instrucao of instrucoesSql(texto)) aplicarInstrucao(estado, instrucao, nome);
  }
  return [...estado.values()];
}

// Linhas do catálogo ({tabela, restricao, validada, definicao}) → mesmas linhas com a regra lida.
export function restricoesDoCatalogo(linhas) {
  return linhas.map(l => ({ ...l, tabela: nomeTabela(l.tabela), regra: analisarDefinicaoCheck(l.definicao) }));
}

export const regrasDaColuna = (restricoes, tabela, coluna) =>
  restricoes.filter(r => r.regra && r.tabela === tabela && r.regra.coluna === coluna);

// ---------- leitura das listas do aplicativo no código-fonte ----------
// Para constantes que não dá para importar no Node (ficam em .jsx). Só aceita literais: se a constante
// passar a ser montada de outro jeito, a leitura falha com o nome dela, em vez de comparar errado.

function lerStringJs(s, i) {
  const aspa = s[i];
  let valor = '';
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { valor += s[++j]; continue; }
    if (s[j] === aspa) return { valor, fim: j + 1 };
    valor += s[j];
  }
  throw new Error('Texto sem aspa de fechamento');
}

const pularEspacos = (s, i) => { while (/\s/.test(s[i] || '')) i++; return i; };

function lerArrayJs(s, i, nome) {
  const itens = [];
  i = pularEspacos(s, i + 1);
  while (s[i] !== ']') {
    let r;
    if (s[i] === '"' || s[i] === "'") r = lerStringJs(s, i);
    else if (s[i] === '[') r = lerArrayJs(s, i, nome);
    else throw new Error(`${nome}: a lista deixou de ser só de textos fixos (trecho "${s.slice(i, i + 30)}"). Atualize o contrato em tests/pend14-contrato-app-banco.test.js.`);
    itens.push(r.valor);
    i = pularEspacos(s, r.fim);
    if (s[i] === ',') i = pularEspacos(s, i + 1);
    else if (s[i] !== ']') throw new Error(`${nome}: lista malformada perto de "${s.slice(i, i + 30)}"`);
  }
  return { valor: itens, fim: i + 1 };
}

// const NOME = [...] ou const NOME = Object.freeze([...]).
export function listaConstante(fonte, nome) {
  const m = new RegExp(`\\bconst\\s+${nome}\\s*=\\s*(?:Object\\.freeze\\(\\s*)?\\[`).exec(fonte);
  if (!m) throw new Error(`Não encontrei a lista ${nome}. Se ela mudou de nome ou de lugar, atualize o contrato em tests/pend14-contrato-app-banco.test.js.`);
  return lerArrayJs(fonte, m.index + m[0].length - 1, nome).valor;
}

// Primeira lista literal depois de um trecho fixo (por exemplo, o id de um <select>).
export function listaAposTrecho(fonte, trecho) {
  const i = fonte.indexOf(trecho);
  if (i < 0) throw new Error(`Não encontrei "${trecho}". Se o campo mudou, atualize o contrato em tests/pend14-contrato-app-banco.test.js.`);
  const abre = fonte.indexOf('[', i);
  return lerArrayJs(fonte, abre, trecho).valor;
}

// Chaves de primeiro nível de const NOME = { ... } (os valores podem ser qualquer coisa).
export function chavesConstante(fonte, nome) {
  const m = new RegExp(`\\bconst\\s+${nome}\\s*=\\s*\\{`).exec(fonte);
  if (!m) throw new Error(`Não encontrei o objeto ${nome}. Se ele mudou de nome ou de lugar, atualize o contrato em tests/pend14-contrato-app-banco.test.js.`);
  const chaves = [];
  let d = 1, esperaChave = true;
  for (let j = m.index + m[0].length; j < fonte.length && d > 0; j++) {
    const c = fonte[j];
    if (c === '"' || c === "'" || c === '`') {
      if (c === '`') throw new Error(`${nome}: texto com crase não é lido pelo contrato`);
      const r = lerStringJs(fonte, j);
      if (d === 1 && esperaChave) { chaves.push(r.valor); esperaChave = false; }
      j = r.fim - 1;
      continue;
    }
    if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
    else if (d === 1 && c === ',') esperaChave = true;
    else if (d === 1 && esperaChave && /[A-Za-z_$]/.test(c)) {
      const id = /^[A-Za-z_$][\w$]*/.exec(fonte.slice(j))[0];
      chaves.push(id); esperaChave = false; j += id.length - 1;
    }
  }
  return chaves;
}

// ---------- comparação ----------

// contratos: [{ nome, origem, tabela, coluna, valores: [...] }]
// fontes: { banco: restricoes do catálogo, migrations: restricoes das migrations }
// Devolve um item por valor que o aplicativo oferece e uma das fontes recusa, e um item por contrato
// sem regra no catálogo (coluna renomeada ou regra removida: o contrato precisa ser revisto).
export function compararContrato(contratos, fontes) {
  const divergencias = [];
  for (const c of contratos) {
    const doBanco = regrasDaColuna(fontes.banco, c.tabela, c.coluna);
    if (!doBanco.length) divergencias.push({ contrato: c.nome, tabela: c.tabela, coluna: c.coluna, fonte: 'banco', valor: null, restricao: null, mensagem: `${c.nome}: o catálogo do banco não tem CHECK simples em ${c.tabela}.${c.coluna}; revise o contrato ou regenere o catálogo.` });
    for (const [fonte, regras] of [['banco', doBanco], ['migrations', regrasDaColuna(fontes.migrations || [], c.tabela, c.coluna)]]) {
      for (const valor of c.valores) {
        for (const r of regras) {
          if (valorAceito(r.regra, valor)) continue;
          divergencias.push({ contrato: c.nome, tabela: c.tabela, coluna: c.coluna, fonte, valor, restricao: r.restricao, mensagem: `${c.nome} (${c.origem}) oferece "${valor}", mas ${fonte === 'banco' ? 'o banco' : 'as migrations'} recusa${fonte === 'banco' ? '' : 'm'} em ${c.tabela}.${c.coluna} (${r.restricao}).` });
        }
      }
    }
  }
  return divergencias;
}

// Listas das migrations que não batem com o catálogo, para as colunas do contrato (CHECK aplicada fora das migrations).
export function divergenciasMigrationsCatalogo(contratos, fontes) {
  const vistas = new Set(), saida = [];
  const conjunto = r => JSON.stringify({ v: [...(r.regra.valores || [])].sort(), p: (r.regra.padroes || []).map(p => p.padrao).sort(), n: r.regra.aceitaNulo });
  for (const c of contratos) {
    const chave = `${c.tabela}.${c.coluna}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    const mig = regrasDaColuna(fontes.migrations, c.tabela, c.coluna), cat = regrasDaColuna(fontes.banco, c.tabela, c.coluna);
    if (!mig.length) continue;
    const a = mig.map(conjunto).sort(), b = cat.map(conjunto).sort();
    if (JSON.stringify(a) !== JSON.stringify(b)) saida.push({ tabela: c.tabela, coluna: c.coluna, migrations: mig.map(r => r.restricao), banco: cat.map(r => r.restricao) });
  }
  return saida;
}

// ---------- catálogo de referência ----------

// Consulta só de leitura ao catálogo. Mesmo filtro usado para gerar o JSON versionado.
export const CONSULTA_CATALOGO = `select c.conrelid::regclass::text as tabela, c.conname as restricao, c.convalidated as validada, pg_get_constraintdef(c.oid) as definicao
from pg_constraint c join pg_namespace n on n.oid = c.connamespace
where c.contype = 'c' and n.nspname = 'public'
  and (pg_get_constraintdef(c.oid) ~ 'ANY \\(ARRAY\\[' or pg_get_constraintdef(c.oid) ~ ' ~\\*? ' or pg_get_constraintdef(c.oid) ~ '= ''[^'']*''::text')
  and pg_get_constraintdef(c.oid) !~ ' AND |jsonb_typeof|"left"|length\\(|ALL \\(|CASE'
order by 1, 2;`;

// Linhas da consulta → conteúdo do JSON versionado. Linha que o leitor não entende é descartada e contada.
export function montarCatalogo(linhas, { projeto, geradoEm }) {
  if (!Array.isArray(linhas)) throw new Error('Esperava a lista de linhas da consulta (array JSON).');
  const campos = ['tabela', 'restricao', 'validada', 'definicao'];
  const aceitas = [], descartadas = [];
  for (const l of linhas) {
    if (!campos.every(k => k in l)) throw new Error(`Linha sem os campos ${campos.join(', ')}: ${JSON.stringify(l).slice(0, 120)}`);
    (analisarDefinicaoCheck(l.definicao) ? aceitas : descartadas).push(Object.fromEntries(campos.map(k => [k, l[k]])));
  }
  aceitas.sort((a, b) => a.tabela.localeCompare(b.tabela) || a.restricao.localeCompare(b.restricao));
  return {
    catalogo: {
      descricao: 'CHECK simples (lista de valores ou formato) do schema public, lidas do catálogo do banco de produção. Referência do teste de contrato app × banco (PEND-14). Não edite à mão: regenere com scripts/gerar-catalogo-checks.mjs.',
      projeto, gerado_em: geradoEm, total: aceitas.length, restricoes: aceitas,
    },
    descartadas,
  };
}
