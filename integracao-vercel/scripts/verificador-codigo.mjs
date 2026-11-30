// Verificador de código sem dependência nova: usa o @babel/parser e o
// @babel/traverse que o @vitejs/plugin-react já instala. Procura:
//  - nomes usados sem declaração (viram ReferenceError só quando a linha roda);
//  - variáveis, funções e imports declarados e nunca usados;
//  - <button> sem onClick, sem type="submit" e fora de <form> (botão sem ação).
// Uso: node scripts/verificador-codigo.mjs  (lista tudo o que encontrar)
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const raiz = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(raiz + 'package.json');
let parse, traverse;
try {
  ({parse} = require('@babel/parser'));
  traverse = require('@babel/traverse').default;
} catch (e) {
  throw new Error(`Verificador de código: @babel/parser e @babel/traverse não foram encontrados (vêm com @vitejs/plugin-react). ${e.message}`);
}

export const PASTAS = ['src', 'api', 'server'];
const GLOBAIS = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  // Navegador
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history', 'screen', 'indexedDB', 'IDBKeyRange',
  'alert', 'confirm', 'prompt', 'open', 'close', 'print', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame',
  'requestIdleCallback', 'cancelIdleCallback', 'getSelection', 'visualViewport', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'scrollX', 'scrollY',
  'FileReader', 'Image', 'Audio', 'Option', 'HTMLElement', 'HTMLInputElement', 'HTMLCanvasElement', 'OffscreenCanvas', 'createImageBitmap', 'Node', 'NodeFilter',
  'Range', 'Selection', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'DOMParser', 'XMLSerializer', 'Notification', 'ClipboardItem',
  'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'TouchEvent', 'DataTransfer', 'Worker', 'self', 'caches', 'CSS', 'speechSynthesis',
  'SpeechSynthesisUtterance', 'MediaRecorder', 'MediaStream', 'XMLHttpRequest', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'DOMException',
  'getComputedStyle', 'scrollTo', 'top', 'parent', 'frames', 'opener', 'origin', 'crossOriginIsolated', 'isSecureContext',
  // Node
  'process', 'Buffer', '__dirname', '__filename', 'require', 'module', 'exports', 'global',
]);

export function arquivos() {
  return PASTAS.flatMap((pasta) => readdirSync(raiz + pasta, {recursive: true})
    .filter((n) => /\.(jsx?|mjs)$/.test(n)).map((n) => `${pasta}/${n}`.replaceAll('\\', '/'))).sort();
}

const exportada = (b) => {
  const pai = b.path.parentPath;
  return pai?.isExportNamedDeclaration() || pai?.isExportDefaultDeclaration() || pai?.parentPath?.isExportNamedDeclaration();
};
// Desestruturação com ...resto: os irmãos existem para ficar fora do resto.
const irmaoDeResto = (b) => b.path.isVariableDeclarator() && b.path.node.id.type === 'ObjectPattern' && b.path.node.id.properties.some((p) => p.type === 'RestElement');

export function verificarArquivo(arquivo, codigo = readFileSync(raiz + arquivo, 'utf8')) {
  const ast = parse(codigo, {sourceType: 'module', plugins: ['jsx'], errorRecovery: false});
  const naoDeclarados = [], naoUsados = [], botoesSemAcao = [], paramsCatch = new Set();
  traverse(ast, {
    ReferencedIdentifier(p) {
      const nome = p.node.name;
      if (p.isJSXIdentifier() && /^[a-z]/.test(nome)) return;
      if (p.parentPath.isJSXMemberExpression() && p.parentPath.node.object !== p.node) return;
      if (p.parentPath.isUnaryExpression({operator: 'typeof'})) return;
      if (p.scope.hasBinding(nome) || GLOBAIS.has(nome)) return;
      naoDeclarados.push({nome, linha: p.node.loc.start.line});
    },
    Scope(p) {
      for (const [nome, b] of Object.entries(p.scope.bindings)) {
        if (b.referenced || b.kind === 'param' || nome === 'React' || exportada(b) || irmaoDeResto(b)) continue;
        naoUsados.push({nome, linha: b.identifier.loc?.start.line});
      }
    },
    // Parâmetro de catch sem uso (catch (e) {}) é aceito.
    CatchClause(p) { if (p.node.param?.type === 'Identifier') paramsCatch.add(`${p.node.param.name}:${p.node.param.loc.start.line}`); },
    JSXOpeningElement(p) {
      if (p.node.name.name !== 'button') return;
      const atributos = p.node.attributes;
      if (atributos.some((a) => a.type === 'JSXSpreadAttribute' || ['onClick', 'onPointerDown', 'onMouseDown'].includes(a.name?.name))) return;
      const tipo = atributos.find((a) => a.name?.name === 'type');
      if (tipo?.value?.value === 'submit' || tipo?.value?.type === 'JSXExpressionContainer') return;
      if (p.findParent((x) => x.isJSXElement() && x.node.openingElement.name.name === 'form')) return;
      botoesSemAcao.push({linha: p.node.loc.start.line});
    },
  });
  // O mesmo escopo pode ser visitado mais de uma vez; o parâmetro do catch é contado como "let".
  const vistos = new Set();
  const unicos = naoUsados.filter((x) => { const k = `${x.nome}:${x.linha}`; if (vistos.has(k) || paramsCatch.has(k)) return false; vistos.add(k); return true; });
  return {naoDeclarados, naoUsados: unicos, botoesSemAcao};
}

// Conta por arquivo:nome (não por linha), para a base não quebrar quando o código anda.
export function contagem(resultados, campo) {
  const c = {};
  for (const [arquivo, r] of Object.entries(resultados)) for (const x of r[campo]) {
    const k = campo === 'botoesSemAcao' ? arquivo : `${arquivo}:${x.nome}`;
    c[k] = (c[k] || 0) + 1;
  }
  return c;
}

export function verificarTudo() {
  return Object.fromEntries(arquivos().map((a) => [a, verificarArquivo(a)]));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = verificarTudo();
  for (const [arquivo, x] of Object.entries(r)) {
    for (const n of x.naoDeclarados) console.log(`${arquivo}:${n.linha} nome sem declaração: ${n.nome}`);
    for (const n of x.naoUsados) console.log(`${arquivo}:${n.linha} declarado e não usado: ${n.nome}`);
    for (const n of x.botoesSemAcao) console.log(`${arquivo}:${n.linha} botão sem ação`);
  }
}
