import {compararTextos} from './ordenacao.js';
// Aba Pendências: resumo por tipo (quantos moradores têm cada pendência) e filtro por tipo.
// Só agrupa o que as regras de etapa já calcularam; não muda requisito nem morador.
export const TIPO_ALERTA_DADOS = '__alertas_dados__';
const rotuloPendencia = x => String(x?.label || '').trim() || 'Pendência sem nome';
export function resumoTiposPendencia(grupos = []) {
  const tipos = new Map();
  const somar = (chave, rotulo) => { const t = tipos.get(chave) || { chave, rotulo, qtd: 0 }; t.qtd += 1; tipos.set(chave, t); };
  for (const { pend = [], alertas = [] } of grupos) {
    for (const rotulo of new Set(pend.map(rotuloPendencia))) somar(rotulo, rotulo);
    if (alertas.length) somar(TIPO_ALERTA_DADOS, 'Alertas de dados');
  }
  return [...tipos.values()].sort((a, b) => b.qtd - a.qtd || compararTextos(a.rotulo, b.rotulo));
}
export function filtrarPendenciasPorTipo(grupos = [], tipo = '') {
  if (!tipo) return grupos;
  return grupos.filter(({ pend = [], alertas = [] }) => tipo === TIPO_ALERTA_DADOS ? alertas.length > 0 : pend.some(x => rotuloPendencia(x) === tipo));
}
