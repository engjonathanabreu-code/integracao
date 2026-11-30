// Edição de remessa (EDI-C10). O número da remessa no Integração vem do código
// da remessa no Financeiro (fin_receb_remessas.codigo, ex.: "GUA03" → 3) e a
// gravação só leva o título (coluna nome). Mudar o número aqui deixaria o
// Financeiro com o número antigo, então a remessa já vinculada ao Financeiro
// tem o número travado; o título continua editável.
export const remessaNoFinanceiro = remessa => !!remessa?.externo?.financeiro;

// Remessa nova (sem inicial) ou só local (demonstração) pode ter o número escolhido.
export const numeroRemessaEditavel = remessa => !remessa || !remessaNoFinanceiro(remessa);

// Defesa no salvar: mesmo que a tela mande outro número, a remessa do
// Financeiro mantém o número que já tem.
export function dadosRemessaAoSalvar(inicial, dados) {
  if (numeroRemessaEditavel(inicial)) return dados;
  return { ...dados, numero: inicial.numero };
}

export const AVISO_NUMERO_REMESSA_TRAVADO = 'O número vem do código desta remessa no Financeiro e não muda por aqui: mudar só no Integração deixaria o Financeiro com o número antigo. Se o número estiver errado, peça a correção ao Financeiro.';
