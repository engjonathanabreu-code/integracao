// Teclado e leitor de tela nas janelas (UI-M12).
// Regras puras: recebem a lista de elementos focáveis da janela, na ordem do
// documento, e decidem onde o foco começa e para onde vai o Tab.
// Nada aqui lê ou grava dados.

// O que recebe foco pelo Tab dentro de uma janela.
export const SELETOR_FOCAVEL = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  'details > summary:first-of-type',
  '[contenteditable]:not([contenteditable="false"])',
].join(',');

const CAMPOS = new Set(['input', 'select', 'textarea']);
const nome = el => String(el?.tagName || '').toLowerCase();
const ehFechar = el => el?.dataset?.fecharJanela !== undefined;

// Onde o foco começa ao abrir a janela: no primeiro campo de preenchimento;
// sem campo, no primeiro botão que não seja o X de fechar (em ModalConfirmar é
// "Voltar", nunca a ação destrutiva, que vem depois); só então no X.
// Em tela de toque devolve null: a janela recebe o foco (o leitor de tela
// anuncia o título) sem abrir o teclado do celular a cada janela aberta.
export function focoInicialJanela(itens = [], { toque = false } = {}) {
  if (toque) return null;
  return itens.find(el => CAMPOS.has(nome(el)) && !ehFechar(el))
    || itens.find(el => !ehFechar(el))
    || itens[0]
    || null;
}

// Para onde o Tab (ou Shift+Tab) leva, mantendo o foco dentro da janela.
// Devolve o elemento a focar quando é preciso dar a volta (ou trazer de volta
// um foco que escapou); null quando o navegador pode seguir a ordem normal.
// `janela` é o contêiner: um foco dentro dele que não está na lista (o próprio
// contêiner, ou algo que o navegador foca sozinho) não conta como fuga; só dá a
// volta se não houver item depois (Tab) ou antes (Shift+Tab) dele.
const SEGUE = 4, ANTECEDE = 2; // Node.DOCUMENT_POSITION_FOLLOWING / _PRECEDING
export function destinoTabJanela(itens = [], ativo, voltar = false, janela = null) {
  if (!itens.length) return null;
  const primeiro = itens[0], ultimo = itens[itens.length - 1];
  if (!itens.includes(ativo)) {
    if (!ativo || !janela?.contains?.(ativo)) return voltar ? ultimo : primeiro;
    const lado = voltar ? ANTECEDE : SEGUE;
    return itens.some(el => ativo.compareDocumentPosition(el) & lado) ? null : (voltar ? ultimo : primeiro);
  }
  if (voltar && ativo === primeiro) return ultimo;
  if (!voltar && ativo === ultimo) return primeiro;
  return null;
}
