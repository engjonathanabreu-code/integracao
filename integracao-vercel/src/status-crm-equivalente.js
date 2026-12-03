// PEND-23: grafias equivalentes do status comercial da ficha.
// "Cliente Ativo" (grafia antiga, recusada pelo CHECK do cartão do CRM desde
// 30/11) e "Cliente ativo" (grafia atual) são o mesmo status. Na comparação da
// fila (junção por campo contra o servidor), uma grafia antiga que difere da
// atual só por maiúsculas, acentos ou espaços vira a grafia atual: com o
// servidor já em "Cliente ativo" não há conflito e nada é enviado; com outro
// valor, o que segue para o servidor é a grafia aceita. Status antigos de outro
// significado ("Contato feito", "Proposta enviada") não são trocados aqui.
// Cópia para comparação: nunca altera a intenção guardada nem carga já enviada.
import {STATUS_CRM} from './crm-regras.js';
const normalizar=v=>String(v).normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
export function grafiaAtualStatusCrm(v){
 if(typeof v!=='string'||STATUS_CRM.includes(v)||!v.trim())return null;
 const n=normalizar(v);return STATUS_CRM.find(s=>normalizar(s)===n)||null;
}
export function ajustarComparacaoStatusCrm(edicoes){
 return edicoes.map(original=>{
  if(original?.colecao!=='processos'||!original.id)return original;
  const trocar=['antes','depois'].filter(l=>grafiaAtualStatusCrm(original[l]?.valor?.requerente?.statusCRM));
  if(!trocar.length)return original;
  const e=structuredClone(original);
  for(const l of trocar)e[l].valor.requerente.statusCRM=grafiaAtualStatusCrm(e[l].valor.requerente.statusCRM);
  return e;
 });
}
