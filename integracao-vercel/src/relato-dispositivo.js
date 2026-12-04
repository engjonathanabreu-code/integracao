// PEND-26 — transporte do relato do aparelho e dos descartes ("este aparelho
// não existe mais"). Funciona com o banco atual e passa a usar a coluna
// `ambiente` e a tabela de descartes do SQL
// supabase/migrations/20261204122349_pend26_aparelhos_parados.sql (aplicado em 04/12/2026).
import {requisicao} from './dados-compartilhados.js';

const TABELA='integracao_sincronizacao_dispositivos',DESCARTES='integracao_sincronizacao_descartes';
const CAMPOS='usuario_id,instalacao_id,versao,resumo,ultimo_contato';
export const REVER_SUPORTE_MS=6*60*60*1000;
// Banco sem a coluna/tabela nova: PostgREST responde PGRST204 (coluna do corpo),
// 42703 (coluna do select), PGRST205/42P01 (tabela). O validador novo recusa um
// ambiente fora da lista com 22023 "Ambiente inválido".
const colunaAusente=e=>['PGRST204','42703'].includes(e?.code)||e?.code==='22023'&&/Ambiente/i.test(e?.message||'');
const tabelaAusente=e=>['PGRST205','42P01'].includes(e?.code)||e?.status===404;

export function criarRelatoDispositivo({requisitar=requisicao,agora=Date.now}={}){
 // null: ainda não se sabe; false: o banco não tem, rever depois de REVER_SUPORTE_MS.
 const suporte={ambiente:null,ambienteEm:0,descartes:null,descartesEm:0};
 const tentar=(chave)=>suporte[chave]!==false||agora()-suporte[chave+'Em']>REVER_SUPORTE_MS;
 const marcar=(chave,valor)=>{suporte[chave]=valor;suporte[chave+'Em']=agora();};
 async function relatar({usuario_id,instalacao_id,versao,resumo,ambiente}){
  const enviar=corpo=>requisitar(`${TABELA}?on_conflict=usuario_id,instalacao_id`,{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(corpo)});
  const base={usuario_id,instalacao_id,versao,resumo};
  if(ambiente&&tentar('ambiente')){
   try{await enviar({...base,ambiente});marcar('ambiente',true);return {ambiente:true};}
   catch(e){if(!colunaAusente(e))throw e;marcar('ambiente',false);}
  }
  await enviar(base);return {ambiente:false};
 }
 async function lerRelatos({conta=null}={}){
  const filtro=conta?`&usuario_id=eq.${encodeURIComponent(conta)}`:'';
  const ler=async campos=>{const rows=[];for(let offset=0;;offset+=500){const page=await requisitar(`${TABELA}?select=${campos}${filtro}&order=usuario_id,instalacao_id&limit=500&offset=${offset}`);rows.push(...page);if(page.length<500)return rows;}};
  if(tentar('ambiente')){
   try{const rows=await ler(CAMPOS+',ambiente');if(suporte.ambiente===null)marcar('ambiente',true);return rows;}
   catch(e){if(!colunaAusente(e))throw e;marcar('ambiente',false);}
  }
  return ler(CAMPOS);
 }
 async function lerDescartes(){
  if(!tentar('descartes'))return {disponivel:false,descartes:[]};
  try{
   const descartes=await requisitar(`${DESCARTES}?select=usuario_id,instalacao_id,descartado_em&order=descartado_em.desc&limit=1000`);
   marcar('descartes',true);return {disponivel:true,descartes:Array.isArray(descartes)?descartes:[]};
  }catch(e){if(!tabelaAusente(e))throw e;marcar('descartes',false);return {disponivel:false,descartes:[]};}
 }
 // O banco registra quem e quando (descartado_por/descartado_em) e recusa
 // aparelho com contato nas últimas 48 h.
 async function descartar({usuario_id,instalacao_id,motivo=''}){
  await requisitar(DESCARTES,{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({usuario_id,instalacao_id,motivo:String(motivo||'').trim().slice(0,200)||null})});
 }
 return {relatar,lerRelatos,lerDescartes,descartar,get suporte(){return {...suporte};}};
}
export const relatoDispositivo=criarRelatoDispositivo();
