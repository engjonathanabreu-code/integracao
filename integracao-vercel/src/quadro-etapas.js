import {limitarResultados} from './busca-clientes.js';
// Quadro de etapas: cada coluna desenha um lote de cartões por vez. O total da coluna
// continua sendo o de todos os moradores e o restante fica a um toque de distância.
export const LOTE_QUADRO_ETAPAS = 30;
export const cartoesDaColuna = (itens = [], mostrados = LOTE_QUADRO_ETAPAS) => limitarResultados(itens, Math.max(LOTE_QUADRO_ETAPAS, Number(mostrados) || 0));
export const proximoLoteQuadro = (mostrados = LOTE_QUADRO_ETAPAS) => Math.max(LOTE_QUADRO_ETAPAS, Number(mostrados) || 0) + LOTE_QUADRO_ETAPAS;
