import {ativo,TOTAL} from './requisitos-moradores.js';
import {arquivadoDiretamente} from './arquivamento.js';
// Colunas Detalhes de Clientes: o resumo de pendências e etapas só aparece sozinho quando
// todos os moradores ativos do recorte já estão neste aparelho, isto é, quando a contagem
// do servidor bate com a local. Nada é baixado para isso; senão, vale o botão de carregar.
export function ativosPorChave(processos = [], chave = p => p.municipioId) {
  const total = new Map();
  for (const p of processos) if (ativo(p)) { const k = chave(p); total.set(k, (total.get(k) || 0) + 1); }
  return total;
}
export const recorteCarregado = (ativosLocais, ativosEsperados) => Number(ativosEsperados) > 0 && Number(ativosLocais || 0) === Number(ativosEsperados);

// Resumo leve do servidor (VIZ-C7, onda 4): /api/resumo-moradores com agrupado=true devolve só
// contagens por município, remessa e núcleo, já com a mesma regra de pendências da ficha.
// Cada grupo: [municipioId, remessaId, nucleoId, ativos, comPend, cont] (cont por etapa, 0..TOTAL).
export function agruparResumoMoradores(moradores = []) {
  const grupos = new Map();
  for (const p of moradores) {
    if (!ativo(p) || arquivadoDiretamente(p)) continue;
    const chave = JSON.stringify([p.municipioId ?? null, p.remessaId ?? null, p.nucleoId || '']);
    let g = grupos.get(chave);
    if (!g) grupos.set(chave, g = [...JSON.parse(chave), 0, 0, Array(TOTAL + 1).fill(0)]);
    g[3]++;
    if (Number(p._pendencias) > 0) g[4]++;
    const etapa = Number(p.etapa);
    g[5][Number.isInteger(etapa) && etapa >= 0 && etapa <= TOTAL ? etapa : 0]++;
  }
  return [...grupos.values()];
}

// Soma os grupos de um recorte (município e, se informada, remessa), sem os arquivados
// por município, remessa ou núcleo. Devolve null quando o servidor não tem ninguém ativo nele.
export function resumoDoRecorte(grupos, { municipioId, remessaId }, arquivados = {}) {
  if (!Array.isArray(grupos)) return null;
  const fora = (conjunto, id) => !!id && !!conjunto?.has?.(id);
  const cont = Array(TOTAL + 1).fill(0);
  let ativos = 0, comPend = 0;
  for (const [m, r, n, a, c, etapas] of grupos) {
    if (m !== municipioId || (remessaId !== undefined && (r ?? null) !== (remessaId ?? null))) continue;
    if (fora(arquivados.municipios, m) || fora(arquivados.remessas, r) || fora(arquivados.nucleos, n)) continue;
    ativos += Number(a) || 0; comPend += Number(c) || 0;
    (etapas || []).forEach((x, i) => { if (i <= TOTAL) cont[i] += Number(x) || 0; });
  }
  return ativos ? { ativos, comPend, cont } : null;
}
