// Abas internas: as conferências de "sair da tela" valem por aba (abas-internas.js).
// Cada aba guarda o seu conteúdo num nó próprio; a aba à vista fica dentro da página
// e as outras ficam fora dela, montadas, esperando a pessoa voltar.
export const rolagem = new Map();
export const NOS_ABAS = new Map();

export function noDaAba(id) {
  let no = NOS_ABAS.get(id);
  if (!no) { no = document.createElement('div'); no.className = 'aba-conteudo'; no.dataset.abaInterna = id; NOS_ABAS.set(id, no); }
  return no;
}

const SELETOR_OBS = '[data-observacao-pendente="true"], .obs-doc[data-edicao-pendente="true"]';
export const SELETOR_IA = '[data-ia-analisando="true"]';
const ESTADOS = ['enviando', 'pendente', 'rascunho'];

// Estado de edição mais forte dentro destas raízes (document e/ou nós das abas).
export function estadoEdicaoEm(raizes) {
  const estados = raizes.filter(Boolean).flatMap(r => [...r.querySelectorAll('[data-estado-edicao]')].map(el => el.dataset.estadoEdicao));
  return ESTADOS.find(e => estados.includes(e));
}
export const existeEm = (raizes, seletor) => raizes.filter(Boolean).some(r => !!r.querySelector(seletor));
// Todas as telas abertas: a página e as abas guardadas fora dela.
export const todasAsRaizes = () => [document, ...NOS_ABAS.values()];

// Conferências antes de trocar a tela de uma aba ou fechá-la. confirmarSaidaEdicao é o
// mesmo aviso de sempre (rascunho, envio pendente); a leitura da IA ganha aviso próprio.
export function podeDeixarTela(raizes, confirmarSaidaEdicao, { fechando = false } = {}) {
  if (!confirmarSaidaEdicao(estadoEdicaoEm(raizes))) return false;
  if (existeEm(raizes, SELETOR_OBS) && !window.confirm(fechando ? 'Há uma observação não salva nesta aba. Fechar e descartar o texto?' : 'Há uma observação não salva. Sair e descartar o texto?')) return false;
  if (existeEm(raizes, SELETOR_IA) && !window.confirm(fechando ? 'A IA ainda está lendo um documento nesta aba. Fechar a aba cancela a leitura. Fechar mesmo assim?' : 'A IA ainda está lendo um documento. Sair desta tela cancela a leitura. Para fazer outra coisa enquanto isso, abra uma nova aba. Sair mesmo assim?')) return false;
  return true;
}

export const guardarRolagem = id => rolagem.set(id, window.scrollY || 0);

