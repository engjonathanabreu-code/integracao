// Regras visuais da tela inicial de Metas. Só filtram o que já está carregado;
// nada aqui grava, reordena ou muda o status de uma meta.

// Seção "Metas atrasadas": sem repetir a meta vencida que já aparece na semana selecionada.
export function atrasadasForaDaSemana(atrasadas = [], daSemana = []) {
  const naSemana = new Set(daSemana.map(m => m.id));
  return atrasadas.filter(m => !naSemana.has(m.id));
}

// Indicadores do topo viram filtro das seções da tela inicial. "" mostra tudo.
const ENCERRADAS = ['Concluído', 'Cancelado'];
export const ROTULOS_INDICADOR_META = { ativas: 'Metas ativas', atrasadas: 'Em atraso', aprovacao: 'Aguardando aprovação' };
export function metaNoIndicador(meta, filtro, hoje) {
  if (!filtro || !ROTULOS_INDICADOR_META[filtro]) return true;
  const aberta = !ENCERRADAS.includes(meta?.status);
  if (filtro === 'ativas') return aberta;
  if (filtro === 'atrasadas') return aberta && !!meta.prazo && meta.prazo < hoje;
  return meta?.status === 'Aguardando aprovação';
}
