import {igualSemantico} from './igualdade-semantica.js';
import {remapearIdentidades} from './aliases-tipados.js';
const objeto=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const invalido=()=>{throw Object.assign(Error('O recibo não identifica todas as operações. Preserve o pedido original para consulta.'),{code:'RECIBO_INVALIDO'});};
// Legacy receipts remain valid and still require the existing exact read-back.
// The typed protocol never authorizes a resend; since PEND-21 it proves the
// write by itself (reciboComprovaGravacao) and the read only refreshes.
export function validarReciboOperacoes(recibo,operacoes,pedido){
 if(!objeto(recibo))return invalido();
 if(!Object.hasOwn(recibo,'protocoloRecibo'))return false;
 if(recibo.protocoloRecibo!==1||recibo.pedido!==pedido||!objeto(recibo.aliases)||!Array.isArray(recibo.resultados)||recibo.resultados.length!==operacoes.length||!Number.isFinite(Date.parse(recibo.confirmadoEm)))return invalido();
 for(const [indice,original] of operacoes.entries()){
  const op=remapearIdentidades(original,recibo.aliases),r=recibo.resultados[indice];
  if(!objeto(r)||r.indice!==indice||!(typeof r.versao==='string'&&/^[0-9a-f]{32}$/.test(r.versao)||r.tipo==='registro'&&r.disponivel===false&&r.versao===null))return invalido();
  if(op.action&&!op.remove){if(r.tipo!=='acao'||r.acao!==op.action||!Object.hasOwn(r,'canonico'))return invalido();}
  else if(r.tipo!=='registro'||r.tabela!==op.table||!igualSemantico(r.chave,op.key)||r.removido!==!!op.remove||(op.remove||r.disponivel===false?r.canonico!==null:!objeto(r.canonico)))return invalido();
 }
 return true;
}
// PEND-21 (decisão D2, 03/12): a typed receipt that the server issued for this
// exact request proves that every operation was applied in one transaction.
// The read that follows only refreshes the screen. A different value there is
// a later write by someone else or the server's canonical form of the value,
// never a reason to hold the item. Legacy receipts (no protocoloRecibo) keep
// the exact read-back.
export function reciboComprovaGravacao(recibo,operacoes,pedido){
 if(!objeto(recibo)||recibo.protocoloRecibo!==1||!Array.isArray(operacoes)||!operacoes.length)return false;
 try{return validarReciboOperacoes(recibo,operacoes,pedido)===true;}catch{return false;}
}
// PEND-03: until 23/11 the queue fixed an empty batch and "sent" it; the write
// adapter answered {aliases:{}} without any request. Such an entry holds a
// local receipt no server issued: nothing to read back and nothing to resend.
// This only names the candidate; closing it needs the request lookup's
// explicit JSON null (dispensarReciboSemGravacao in fila-intencoes.js).
// A request that carries a file is left out: its bytes may still need an
// upload, so it stays visible in review instead of being closed here.
const vazio=v=>Object.keys(v||{}).length===0;
export const reciboSemGravacao=i=>i?.estado==='confirmado_aguardando_leitura'&&Array.isArray(i.payload)&&i.payload.length===0&&
 objeto(i.recibo)&&!Object.hasOwn(i.recibo,'protocoloRecibo')&&vazio(i.original?.intencao?.arquivos)&&vazio(i.preparado?.sent);
// PEND-22: candidate for discarding a local receipt the server does not know.
// Only a legacy receipt (no protocoloRecibo: typed ones always have their
// server row) of an item with operations to send; empty payloads are PEND-03.
export const reciboLocalDescartavel=i=>i?.estado==='confirmado_aguardando_leitura'&&objeto(i.recibo)&&
 !Object.hasOwn(i.recibo,'protocoloRecibo')&&Array.isArray(i.payload)&&i.payload.length>0;
