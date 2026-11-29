// Regras puras de interação das telas (onda 2 do pente fino de Interface).
// Nada aqui lê ou grava dados: só decide o que a tela mostra ou pergunta.

/* ---------- Barra geral de Metas: só o que funciona na visão aberta ---------- */
// semana: navegação de semana (só a visão atual usa a semana escolhida).
// filtros: busca por título, filtro de setor e Condensado/Detalhado, que valem
// para os cartões da visão atual, de Metas Ativas e das Ordens de Serviço.
// Planejamento futuro, Devolutivas e Ofícios têm busca e filtros próprios.
const VISOES_COM_FILTROS = new Set(["home", "ativas", "os"]);
export function controlesBarraMetas(tela) {
  const filtros = VISOES_COM_FILTROS.has(tela);
  return { semana: tela === "home", filtros };
}

/* ---------- Planejamento futuro: excluir plano ---------- */
// Confirmação (formato do ModalConfirmar) antes de excluir um plano que ainda
// não virou meta.
export function confirmacaoExclusaoPlano(titulo) {
  const alvo = String(titulo || "").trim() || "Plano sem título";
  return { titulo: "Excluir este plano?", texto: `"${alvo}" sairá do Planejamento futuro. Metas já existentes não são alteradas.`, rotuloBotao: "Excluir plano" };
}
