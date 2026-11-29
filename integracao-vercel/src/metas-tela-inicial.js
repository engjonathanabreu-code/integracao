// Regras visuais da tela inicial de Metas. Só filtram o que já está carregado;
// nada aqui grava, reordena ou muda o status de uma meta.

// Seção "Metas atrasadas": sem repetir a meta vencida que já aparece na semana selecionada.
export function atrasadasForaDaSemana(atrasadas = [], daSemana = []) {
  const naSemana = new Set(daSemana.map(m => m.id));
  return atrasadas.filter(m => !naSemana.has(m.id));
}
