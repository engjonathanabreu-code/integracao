// A lista local do histórico (auditoria) tem teto de linhas: ao gravar, as que
// passam do teto saem da lista deste aparelho. Essa saída aparece na intenção
// como remoção de uma linha de auditoria, mas é só retenção local: nunca é
// enviada ao servidor (ver a conferência em confirmacao-mutacoes.js).
// Quando a linha aparada era a de uma gravação anterior ainda não enviada, a
// fila entendia "esta gravação cita um registro criado pela anterior" e fazia
// uma ficha esperar por outra. Com a anterior recusada, todas as gravações
// seguintes do aparelho paravam (relato de 07/12/2026).
import {referenciasIdentidades} from './aliases-tipados.js';

export const remocaoRetencaoLocal=e=>!!e&&e.colecao==='auditoria'&&typeof e.id==='string'&&!!e.id&&
 e.antes?.existe===true&&e.depois?.existe===false;

// Identidades que a intenção cita de fato; a linha de histórico aparada não conta.
export const referenciasDaIntencao=edicoes=>referenciasIdentidades((Array.isArray(edicoes)?edicoes:[]).filter(e=>!remocaoRetencaoLocal(e)));

// `item` só espera por `d` porque aparou a linha de histórico que `d` criou.
// Qualquer outro motivo de espera (mesma unidade, recurso em comum, ordem
// pedida, dependência explícita, citação real de registro criado) mantém a espera.
export function dependenciaSoPorRetencao(item,d,recursosEfetivos=x=>x?.original?.recursos||[]){
 const o=item?.original,od=d?.original,edicoes=o?.intencao?.edicoes;
 if(!o||!od||item.id===d.id||!Array.isArray(edicoes)||!Array.isArray(od.criadas)||!od.criadas.length)return false;
 if((o.dependencias||[]).includes(d.id))return false;
 const aparadas=new Set(edicoes.filter(remocaoRetencaoLocal).map(e=>e.id));
 if(!od.criadas.some(c=>aparadas.has(c)))return false;
 const recursos=o.recursos||[o.unidade],dele=recursosEfetivos(d),apos=o.apos||[];
 if(od.unidade===o.unidade||dele.some(r=>recursos.includes(r))||apos.includes(od.unidade)||dele.some(r=>apos.includes(r)))return false;
 const citadas=new Set(referenciasDaIntencao(edicoes));
 return !od.criadas.some(c=>citadas.has(c));
}

// Dependências guardadas de `item` sem as que só existem pela retenção local.
// Devolve null quando nada muda. Só para quem nunca saiu do aparelho.
export function dependenciasSemRetencao(item,itens,recursosEfetivos){
 if(item?.estado!=='pendente_local'||item.payload!=null||item.preparado!=null||item.recibo!=null||item.enviadoEm!=null)return null;
 const porId=new Map((Array.isArray(itens)?itens:[]).map(i=>[i.id,i]));
 const falsa=id=>{const d=porId.get(id);return !!d&&dependenciaSoPorRetencao(item,d,recursosEfetivos);};
 const removidas=[...new Set([...(item.dependencias||[]),...(item.escopoArquivos?.dependencias||[])].filter(falsa))];
 return removidas.length?removidas:null;
}
