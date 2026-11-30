// USO-C12: as pessoas entram em média 3,7 vezes por dia, e a sessão era
// encerrada depois de 2 horas sem uso sem nenhum aviso: o que estava preenchido
// e não salvo se perdia. Regras puras: o App só mede o tempo e mostra o aviso.
export const AVISO_OCIOSO_ANTES_MS = 5 * 60 * 1000;

// "ativo": nada a fazer. "aviso": faltam até 5 minutos. "encerrar": passou do
// limite. "aguardando-envio": passou do limite durante uma gravação em
// andamento; o encerramento espera o envio terminar em vez de cortá-lo.
export function situacaoInatividade({ agora, ultimoUso, limite, antecedencia = AVISO_OCIOSO_ANTES_MS, edicao }) {
  const restanteMs = Math.max(0, limite - (agora - ultimoUso));
  if (restanteMs === 0) return { fase: edicao === "enviando" ? "aguardando-envio" : "encerrar", restanteMs };
  if (restanteMs <= antecedencia) return { fase: "aviso", restanteMs };
  return { fase: "ativo", restanteMs };
}

export function textoAvisoInatividade(restanteMs, edicao) {
  const minutos = Math.max(1, Math.ceil(restanteMs / 60000));
  // Pedido já enviado ou na fila ("pendente") não se perde; só o rascunho do formulário.
  const rascunho = edicao === "rascunho"
    ? " Há um formulário aberto com alterações não salvas: salve antes, porque o que não foi enviado se perde ao encerrar."
    : "";
  return `A sessão será encerrada por falta de uso em ${minutos} ${minutos === 1 ? "minuto" : "minutos"}.${rascunho} Mexa na tela ou toque em Continuar para seguir conectado.`;
}
