import {ativo} from './requisitos-moradores.js';
// Colunas Detalhes de Clientes: o resumo de pendências e etapas só aparece sozinho quando
// todos os moradores ativos do recorte já estão neste aparelho, isto é, quando a contagem
// do servidor bate com a local. Nada é baixado para isso; senão, vale o botão de carregar.
export function ativosPorChave(processos = [], chave = p => p.municipioId) {
  const total = new Map();
  for (const p of processos) if (ativo(p)) { const k = chave(p); total.set(k, (total.get(k) || 0) + 1); }
  return total;
}
export const recorteCarregado = (ativosLocais, ativosEsperados) => Number(ativosEsperados) > 0 && Number(ativosLocais || 0) === Number(ativosEsperados);
