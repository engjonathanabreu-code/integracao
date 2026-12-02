// PEND-12 (queue side): the ways out of a pending request that never reaches
// "confirmed", and the proof each one needs. Pure rules; the queue applies them
// inside its own transaction (fila-intencoes.js) and the journal obtains the
// proof (diario-compartilhado.js). Nothing here sends, resends or erases: a
// request leaves the queue as `dispensado`, with its original kept for export.
import {terminal,conflitoPreEnvio} from './estado-sincronizacao.js';
import {igualSemantico} from './igualdade-semantica.js';
import {aplicarIntencao} from './intencoes-edicao.js';

// F1-B, the owner's answer of 01/12/2026: days a request stays pending before
// "Arquivar com cópia" is offered. The only place this number lives.
export const DIAS_ARQUIVAR_COM_COPIA=15;
const DIA_MS=86400000;

// No write request of this entry ever left the device: the payload is fixed
// before the first send and never removed, by every client version. Stricter
// than an empty `enviadoEm`, which an imported protocol-1 attempt (already sent
// by the old client) and a request reserved with ready operations also have.
export const nuncaSaiuDoAparelho=i=>!!i&&i.payload==null&&i.preparado==null&&i.recibo==null&&i.enviadoEm==null&&
 i.confirmadoEm==null&&!(i.tentativas>0)&&!(i.tentativasTotais>0);
// A request that carries a file is left out of these exits, as in PEND-03:
// closing it also drops this device's copy of the file in favour of the
// server's (reconhecerArquivos), which for the offline packages of Campo and
// Comercial takes the work not yet synchronised off the screen. It keeps the
// exits it already had (review of a proven refusal, newer version of the file).
const vazio=v=>Object.keys(v||{}).length===0;
// PEND-12 (tela): a meta attachment added on this device keeps its bytes in
// local storage under its own key (ModalDetalheMeta) until the preparation
// uploads them, and the recovery copy collects them only from open entries
// (recuperacao-anexos-metas.js skips a closed one). Closing the request would
// leave those bytes out of every later copy, so it carries a file too.
const PREFIXO_ANEXO_META='integracao-meta-arq-v1-';
const chavesAnexoMeta=metas=>(Array.isArray(metas)?metas:[metas]).flatMap(m=>Array.isArray(m?.arquivos)?m.arquivos.map(a=>a?.chave).filter(c=>typeof c==='string'&&c.startsWith(PREFIXO_ANEXO_META)):[]);
const acrescenta=(antes,depois)=>{const ja=new Set(chavesAnexoMeta(antes));return chavesAnexoMeta(depois).some(c=>!ja.has(c));};
export const levaAnexoMetaLocal=i=>(i?.original?.intencao?.edicoes||[]).some(e=>e?.colecao==='metas'&&e.depois?.existe&&acrescenta(e.antes?.existe?e.antes.valor:[],e.depois.valor))||
 acrescenta(i?.original?.legado?.before?.metas||[],i?.original?.legado?.after?.metas||[]);
export const levaArquivo=i=>!vazio(i?.original?.intencao?.arquivos)||!vazio(i?.preparado?.sent)||levaAnexoMetaLocal(i);
// A request with a receipt was written (its way out is the read-back), one that
// another consumer holds may be sending right now, and the two states that live
// outside the queue have their own exits.
const semSaida=(i,agora)=>!i?.original||typeof i.estado!=='string'||terminal(i)||!!i.recibo||i.leaseAte>agora||
 ['persistencia_falhou','legado_revisao'].includes(i.estado)||levaArquivo(i);
// Proof that lets the user discard a pending request, or null when it cannot be
// discarded:
//  'nunca_enviado'   nothing left this device, so no network is needed;
//  'consulta_pedido' it is parked for review but may have left: only the
//                    explicit JSON null of the request lookup, asked at the
//                    moment of the discard, proves that nothing was written.
// A sent request still being resolved by itself (unknown result, waiting for a
// new attempt) is never discarded: its lookup and resend are still running.
export function provaParaDescartar(i,agora){
 if(semSaida(i,agora))return null;
 if(nuncaSaiuDoAparelho(i))return 'nunca_enviado';
 return i.estado.startsWith('bloqueado')?'consulta_pedido':null;
}
// "Arquivar com cópia": any request pending for DIAS_ARQUIVAR_COM_COPIA days or
// more, in any state without a receipt, with the same two proofs. The age is
// counted from the creation of the request (every later failure or check
// rewrites `atualizadoEm`, so that field says nothing about being stuck).
export function provaParaArquivarComCopia(i,agora){
 if(semSaida(i,agora)||!Number.isFinite(i.criadoEm)||agora-i.criadoEm<DIAS_ARQUIVAR_COM_COPIA*DIA_MS)return null;
 return nuncaSaiuDoAparelho(i)?'nunca_enviado':'consulta_pedido';
}
// What must not change between the request lookup and the closing transaction.
// A send registered in between (registrarEnvio is durable before the request
// leaves) changes it; a consumer still holding the entry is refused by its lease.
export const marcaDoPedido=i=>JSON.stringify([i?.pedido??null,i?.estado??null,i?.enviadoEm??null,i?.tentativas??null,i?.tentativasTotais??null]);
// Recorded on the closed entry. The type is the existing "keep the shared
// value" decision of the review, which is what happened; `saida` and `prova`
// say which way out was used and what proved that nothing was written.
export const SAIDAS_SEM_GRAVACAO=Object.freeze(['descarte','arquivar_com_copia']);
export function decisaoSemGravacao(i,{saida,prova,em}){
 return {tipo:'manter_remoto',em,saida,prova:prova==='nunca_enviado'?'nunca_enviado':'consulta_pedido_ausente',estadoAnterior:i.estado,
  ...(saida==='arquivar_com_copia'?{copiaBaixada:true,diasLimite:DIAS_ARQUIVAR_COM_COPIA}:{})};
}
// Discarded without a write: by the review of a refusal (older clients record
// only the type) or by one of the exits above.
export const descartadaSemGravar=i=>i?.estado==='dispensado'&&!i.recibo&&i.decisao?.tipo==='manter_remoto';

// After a discard, a later edit of the same record still has the discarded
// value as its base (the screen showed it when the edit was made). That value
// never existed on the server, so the three-way merge would call the user's own
// correction a conflict. Where the later edit changed a field whose base is
// exactly what the discarded request wrote there, its base becomes the base of
// the discarded request. Fields the later edit did not change keep their base
// (the merge then takes the server value: the discarded value is not brought
// back), and partial edits of an object or list item that only the discarded
// request had created are left alone (they stay a conflict, for review).
const objeto=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const comId=x=>Array.isArray(x)&&x.every(i=>objeto(i)&&typeof i.id==='string')&&new Set(x.map(i=>i.id)).size===x.length;
function baseAnterior(b,l,d0,d1){
 if(igualSemantico(d0,d1)||igualSemantico(b,l))return b;
 if(objeto(b)&&objeto(l)&&objeto(d1)&&(objeto(d0)||d0===undefined)){
  const saida={};let mudou=false;
  for(const k of new Set([...Object.keys(b),...Object.keys(d0||{})])){
   const v=baseAnterior(b[k],l[k],d0?.[k],d1[k]);
   if(v!==b[k])mudou=true;
   if(v!==undefined)saida[k]=v;
  }
  return mudou?saida:b;
 }
 if(comId(b)&&comId(l)&&comId(d1)&&(comId(d0)||d0===undefined)){
  let mudou=false;const de=(lista,id)=>lista?.find(x=>x.id===id);
  const saida=b.flatMap(x=>{const v=baseAnterior(x,de(l,x.id),de(d0,x.id),de(d1,x.id));if(v!==x)mudou=true;return v===undefined?[]:[v];});
  return mudou?saida:b;
 }
 // A set or list of scalars is merged as a whole elsewhere, and an object both
 // sides hold was edited only in part: neither is rebased as one value.
 if(objeto(b)&&objeto(l)||Array.isArray(b)&&Array.isArray(l))return b;
 return igualSemantico(b,d1)?structuredClone(d0):b;
}
function edicaoSobreBaseAnterior(e,d){
 // Only between edits of a record that existed before both of them.
 if(!e.antes?.existe||!d.antes?.existe||!d.depois?.existe)return e;
 const base=baseAnterior(e.antes.valor,e.depois?.existe?e.depois.valor:undefined,d.antes.valor,d.depois.valor);
 return base===e.antes.valor||base===undefined?e:{...e,antes:{existe:true,valor:base}};
}
// For one list of queue entries, returns item => its edits over the bases of the
// discarded requests it was made on top of, or null when nothing changes. Only
// for a request that was never prepared (no payload: a fixed payload is never
// reinterpreted) and is not itself a replacement (its base is a server read).
// The discarded requests are the ones this entry waited for when it was queued
// (`dependencias`, following replacements), nearest first, so a chain of
// discards walks back to the last value that was not discarded.
export function basesDescartadas(items){
 if(!items.some(descartadaSemGravar))return ()=>null;
 const porId=new Map(items.map(i=>[i.id,i]));
 const resolver=id=>{let d=porId.get(id);const vistos=new Set();while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}return d;};
 // PEND-11, `recusado`: the request was refused on send with proof and a new one
 // is being made from its edits (automatic merge). Its payload stays as it is;
 // the new request reads the edits over the same bases its preparation used.
 return (item,{recusado=false}={})=>{
  const o=item?.original,originais=o?.intencao?.edicoes;
  if(!Array.isArray(originais)||!originais.length||item.payload!=null&&!recusado||o.preparar!==true||o.substitui||o.legado)return null;
  const descartadas=[...new Set((item.dependencias||o.dependencias||[]).map(resolver))]
   .filter(d=>descartadaSemGravar(d)&&d.id!==item.id&&d.ordem<item.ordem).sort((a,b)=>b.ordem-a.ordem);
  let edicoes=originais;
  for(const d of descartadas)for(const anterior of d.original?.intencao?.edicoes||[]){
   const n=edicoes.findIndex(e=>e.colecao===anterior.colecao&&(e.id??null)===(anterior.id??null));
   if(n<0)continue;
   const nova=edicaoSobreBaseAnterior(edicoes[n],anterior);
   if(nova!==edicoes[n])edicoes=edicoes.map((e,k)=>k===n?nova:e);
  }
  return edicoes===originais?null:edicoes;
 };
}
// The alternative is used only when it dissolves conflicts that the stored
// edits have against `db` and adds none: with no conflict both give the same
// result, and a real conflict (the server moved to a third value) stays one.
export function edicoesSemBaseDescartada(alternativa,edicoes,db,opcoes={}){
 if(!alternativa)return edicoes;
 const antes=aplicarIntencao(db,edicoes,opcoes).conflitos;
 if(!antes.length)return edicoes;
 const depois=aplicarIntencao(db,alternativa,opcoes).conflitos,chaves=new Set(antes.map(c=>c.chave));
 return depois.length<antes.length&&depois.every(c=>chaves.has(c.chave))?alternativa:edicoes;
}
// Queues written before this rule: the later edit is already parked as a
// conflict found before any send. One new preparation, with a durable marker.
export const podeReprepararSobreBaseDescartada=(i,agora)=>conflitoPreEnvio(i)&&!i.baseDescartadaReavaliada&&!(i.leaseAte>agora);
