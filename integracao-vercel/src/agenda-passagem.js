// PEND-06: quando a fila deve ser percorrida de novo. Antes havia um relógio
// fixo de 3 s enquanto existisse qualquer item não bloqueado, inclusive o que só
// espera outro: 1 bloqueado + 1 dependente mantinha a passagem para sempre.
// Aqui só agenda quem pode andar sozinho, e no próprio vencimento. Quem espera
// outro item não agenda nada: toda mudança de estado da raiz acontece dentro de
// uma passagem ou termina em uma (revisão, suporte, aviso de outra aba, foco,
// reconexão, sessão válida, relógio de 120 s), e o fim dela reavalia a fila.
import {terminal,motivoEspera,podeRetomarLeituraAutomaticamente} from './estado-sincronizacao.js';
import {conciliacaoAutomaticaPendente,proximaConciliacao} from './estado-sincronizacao.js';
// Intervalo mínimo entre passagens automáticas: o mesmo do relógio anterior.
export const PISO_PASSAGEM_MS=3000;
// Acima disto o setTimeout do navegador dispara na hora.
const TETO_TEMPORIZADOR_MS=2147483647;
// Momento em que o item pode ser reservado sem depender de outro; null para o
// que está em revisão, parado até retomada manual ou só esperando outro item.
export function vencimentoDoItem(item,itens,agora,{editando=false}={}){
 const estado=String(item?.estado||'');
 // PEND-11: conflito recusado no envio que ainda tem junção automática a fazer:
 // uma passagem no fim da espera da próxima tentativa, e só enquanto esse
 // momento está no futuro. Com a espera vencida não agenda nada: a tentativa é
 // feita pela primeira passagem que houver (relógio de 120 s, foco, aviso,
 // edição), e uma passagem que não a fizesse não vira laço de 3 s. Cada
 // tentativa grava o marcador e a contagem tem teto.
 if(estado==='bloqueado_conflito'&&conciliacaoAutomaticaPendente(item,agora)){const quando=proximaConciliacao(item);return quando>agora?quando:null;}
 if(!estado||terminal(item)||estado.startsWith('bloqueado')||['persistencia_falhou','legado_revisao'].includes(estado))return null;
 // Releitura esgotada com reparo único disponível: é reaberta no começo da
 // próxima passagem, nunca durante uma edição.
 if(item.proximaTentativa===Number.MAX_SAFE_INTEGER)return !editando&&podeRetomarLeituraAutomaticamente(item,agora)?agora:null;
 if(motivoEspera(item,itens,agora))return null;
 return Math.max(Number(item.proximaTentativa)||0,Number(item.leaseAte)||0);
}
// A espera só depende dos itens vivos e dos que eles citam como dependência
// (seguindo as substituições). O histórico encerrado, que nunca sai do aparelho,
// fica fora da conta: sem isto cada item pendente percorreria a fila inteira.
export function itensQueSeguram(itens){
 const porId=new Map(itens.map(i=>[i.id,i])),manter=new Set();
 const citar=id=>{const vistos=new Set();for(let d=porId.get(id);d&&!vistos.has(d.id);d=porId.get(d.substituidaPor)){vistos.add(d.id);manter.add(d.id);}};
 for(const i of itens)if(!terminal(i)){
  citar(i.id);
  for(const lista of [i.escopoArquivos?.dependencias,i.dependencias,i.original?.dependencias])for(const id of lista||[])citar(id);
 }
 return itens.filter(i=>manter.has(i.id));
}
// Milissegundos até a próxima passagem, ou null quando nada pode andar sozinho.
// `gravando`: há edição ainda sendo guardada neste aparelho (entra na fila em instantes).
export function atrasoProximaPassagem(itens,agora,{editando=false,gravando=false}={}){
 const vivos=itensQueSeguram(itens||[]);
 let vence=gravando?agora:Infinity;
 for(const item of vivos){const v=vencimentoDoItem(item,vivos,agora,{editando});if(v!==null&&v<vence)vence=v;}
 return vence===Infinity?null:Math.min(TETO_TEMPORIZADOR_MS,Math.max(PISO_PASSAGEM_MS,Math.ceil(vence-agora)));
}
