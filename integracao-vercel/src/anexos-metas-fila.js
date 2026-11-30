// SYNC-M3: o anexo de uma meta anda sozinho na fila de intenções.
// Antes, o envio de um anexo era uma intenção da unidade ["metas",id]: se os
// bytes não subiam, comentários, checklist e qualquer outra gravação da mesma
// meta esperavam por ele. Agora a intenção que só acrescenta anexos (e o
// registro "Arquivo enviado" no histórico) ganha unidade e recursos próprios,
// "anexo-meta:[metaId,anexoId]". Ela continua depois das gravações de dados
// já enfileiradas da meta (`apos`), mas as seguintes não esperam por ela.
// Uma gravação que muda ou cita o anexo (remoção, referência ao arquivo)
// recebe o mesmo recurso e continua esperando por ele.
import {igualSemantico} from './igualdade-semantica.js';
import {edicaoDerivada} from './projecoes-derivadas.js';

// Anexo que ainda não está no servidor: a leitura do servidor projeta os
// anexos gravados com chave "erp-storage|...".
export const anexoMetaPendente=a=>!!a&&typeof a==='object'&&typeof a.id==='string'&&!!a.id&&typeof a.chave==='string'&&!!a.chave&&!a.chave.startsWith('erp-storage|');
export const recursoAnexoMeta=(metaId,anexoId)=>'anexo-meta:'+JSON.stringify([metaId,anexoId]);
const arquivosDe=v=>Array.isArray(v?.arquivos)?v.arquivos:[];
const lado=x=>x?.existe?x.valor:undefined;
const cita=(v,alvos)=>typeof v==='string'?alvos.has(v):!!v&&typeof v==='object'&&Object.values(v).some(x=>cita(x,alvos));

// Recursos de anexo pendente que esta intenção muda (acrescenta, remove,
// altera) ou cita fora da lista de anexos.
export function recursosAnexosMetas(edicoes){
 const recursos=new Set();
 for(const e of edicoes||[]){
  if(e?.colecao!=='metas'||!e.id||edicaoDerivada(e))continue;
  const antes=lado(e.antes),depois=lado(e.depois),anexos=new Map();
  for(const a of [...arquivosDe(antes),...arquivosDe(depois)])if(anexoMetaPendente(a))anexos.set(a.id,a.chave);
  if(!anexos.size)continue;
  const campos=[...new Set([...Object.keys(antes||{}),...Object.keys(depois||{})])].filter(k=>k!=='arquivos'&&!igualSemantico(antes?.[k],depois?.[k]));
  for(const [id,chave] of anexos){
   const mudou=!igualSemantico(arquivosDe(antes).find(x=>x?.id===id),arquivosDe(depois).find(x=>x?.id===id));
   const alvos=new Set([id,chave]);
   if(mudou||campos.some(k=>cita(antes?.[k],alvos)||cita(depois?.[k],alvos)))recursos.add(recursoAnexoMeta(e.id,id));
  }
 }
 return [...recursos];
}

// Lista que só ganhou itens novos (os antigos seguem iguais).
function soAcrescimos(antes,depois,aceita){
 if(antes===undefined)antes=[];
 if(!Array.isArray(antes)||!Array.isArray(depois))return null;
 const porId=new Map(depois.map(x=>[x?.id,x]));
 if(antes.some(x=>typeof x?.id!=='string'||!porId.has(x.id)||!igualSemantico(porId.get(x.id),x)))return null;
 const ids=new Set(antes.map(x=>x.id)),novos=depois.filter(x=>!ids.has(x?.id));
 return novos.every(aceita)?novos:null;
}

// Verdadeiro quando a intenção só acrescenta anexos pendentes a metas que já
// existem (com o registro no histórico). Qualquer outro dado, outra coleção
// (fora a auditoria) ou anexo já do servidor mantém a ordem da meta.
export function intencaoSoDeAnexoMeta(edicoes){
 const relevantes=(edicoes||[]).filter(e=>e?.colecao!=='auditoria'&&!edicaoDerivada(e));
 return relevantes.length>0&&relevantes.every(e=>{
  if(e.colecao!=='metas'||!e.id||!e.antes?.existe||!e.depois?.existe)return false;
  const a=e.antes.valor,d=e.depois.valor;
  if(!a||!d||typeof a!=='object'||typeof d!=='object'||Array.isArray(a)||Array.isArray(d))return false;
  let anexos=0;
  for(const k of new Set([...Object.keys(a),...Object.keys(d)])){
   if(igualSemantico(a[k],d[k]))continue;
   if(k==='arquivos'){const novos=soAcrescimos(a[k],d[k],anexoMetaPendente);if(!novos)return false;anexos+=novos.length;continue;}
   if(k==='historico'&&soAcrescimos(a[k],d[k],x=>typeof x?.id==='string'))continue;
   return false;
  }
  return anexos>0;
 });
}

// Recursos e ordem da intenção: separada, a intenção de anexo usa só os
// recursos dos anexos e fica depois (apos) das gravações de dados da meta.
export function recursosComAnexosMetas(edicoes,recursosDados){
 const anexos=recursosAnexosMetas(edicoes);
 if(anexos.length&&intencaoSoDeAnexoMeta(edicoes))return {recursos:anexos,apos:[...recursosDados]};
 return {recursos:[...recursosDados,...anexos.filter(r=>!recursosDados.includes(r))],apos:[]};
}
