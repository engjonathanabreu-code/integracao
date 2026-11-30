// Histórico da ficha do cliente com o valor anterior e o novo (EDI-C8).
// CPF nunca é gravado no histórico: registra só que o campo mudou.

export const LIMITE_VALOR_HISTORICO = 120;
export const LIMITE_ALTERACOES_HISTORICO = 60;
// UI-C7: a tela diz "Código do cliente", mas o rótulo gravado na auditoria continua o
// de antes, para o Histórico e as buscas por campo juntarem registros antigos e novos.
export const ROTULO_CODIGO_HISTORICO = 'Código do morador';

const campoOculto = chave => /(^|\.)cpf$/i.test(chave);
const valorHistorico = v => {
  if (v === null || v === undefined) return '';
  const t = String(v).replace(/\s+/g, ' ').trim();
  return t.length > LIMITE_VALOR_HISTORICO ? `${t.slice(0, LIMITE_VALOR_HISTORICO - 1).trimEnd()}…` : t;
};

// Converte o caminho da conciliação (itens de lista pelo id) no caminho plano
// da ficha (itens pelo índice), como em achatar().
export function caminhoPlano(objeto, caminho) {
  let atual = objeto;
  const partes = [];
  for (const parte of caminho || []) {
    if (Array.isArray(atual)) {
      const i = atual.findIndex(x => x?.id === parte);
      if (i < 0) return null;
      partes.push(String(i)); atual = atual[i];
    } else { partes.push(String(parte)); atual = atual?.[parte]; }
  }
  return partes.join('.');
}

// `antes` e `depois` são as fichas achatadas; `chaves` são os caminhos alterados.
// `rotular` dá o nome do campo; `ignorar` lista caminhos cujo valor final não é
// desta edição (conflito resolvido com o valor atual).
export function alteracoesFicha(antes, depois, chaves, rotular = k => k, ignorar = []) {
  const fora = new Set(ignorar.filter(Boolean));
  const lista = [];
  for (const chave of chaves || []) {
    if (fora.has(chave)) continue;
    const campo = rotular(chave);
    if (campoOculto(chave)) { lista.push({ campo, oculto: true }); continue; }
    const de = valorHistorico(antes?.[chave]), para = valorHistorico(depois?.[chave]);
    if (de === para) continue;
    lista.push({ campo, de, para });
  }
  return lista.length > LIMITE_ALTERACOES_HISTORICO ? [...lista.slice(0, LIMITE_ALTERACOES_HISTORICO), { campo: `mais ${lista.length - LIMITE_ALTERACOES_HISTORICO} campos`, resumo: true }] : lista;
}

// Linha legível de uma alteração, para o histórico na tela.
export function textoAlteracao(a) {
  if (!a) return '';
  if (a.resumo) return `e ${a.campo}`;
  if (a.oculto) return `${a.campo}: alterado (o valor não é guardado no histórico)`;
  const v = x => (x ? `"${x}"` : 'em branco');
  return `${a.campo}: de ${v(a.de)} para ${v(a.para)}`;
}
