// PEND-28: one local record per file content of an account, keyed by the
// SHA-256 of the stored value (the same text the app reads back). The file
// queue and the cache keep only a reference {hash,tamanho}; the bytes live here
// once. With IndexedDB the record holds a Blob (binary for a base64 data URL,
// rebuilt byte-exact on read); without it (tests, old fallback) a JSON string.
// D6: bytes of a confirmed file are dropped 30 days after confirmation, keeping
// the record (hash, size, dates), the queue/journal identity, receipt and decision.
export const DIAS_PODA=30;
const DIA_MS=24*60*60*1000;
export const chaveConteudo=(owner,hash)=>`integracao-arquivo-${owner}-${hash}`;
export const chaveIndice=owner=>`integracao-arquivos-indice-${owner}`;

export async function hashTexto(valor){
 const bytes=new TextEncoder().encode(valor);
 return {hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),tamanho:bytes.length};
}

export function base64ParaBytes(b64){
 const bin=atob(b64),out=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
 return out;
}
export function bytesParaBase64(bytes){
 let bin='';const PASSO=0x8000;
 for(let i=0;i<bytes.length;i+=PASSO)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+PASSO));
 return btoa(bin);
}
// A base64 data URL whose payload re-encodes to exactly the same text, or null.
// Anything else (text, odd padding, line breaks) stays as text: never lossy.
export function separarDataUrl(valor){
 if(typeof valor!=='string')return null;
 const m=/^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?((?:;[a-z0-9_.+-]+=[^;,]*)*);base64,([A-Za-z0-9+/]*={0,2})$/i.exec(valor);
 if(!m)return null;
 try{
  const bytes=base64ParaBytes(m[3]);
  if(bytesParaBase64(bytes)!==m[3])return null;
  return {cabecalho:valor.slice(0,valor.length-m[3].length),tipo:m[1]||'application/octet-stream',bytes};
 }catch{return null;}
}

const comBlob=()=>typeof indexedDB!=='undefined'&&typeof Blob!=='undefined';
const ler=async(storage,chave)=>{try{const v=await storage.get(chave);return v==null?null:typeof v==='string'?JSON.parse(v):v;}catch{return null;}};
const gravar=(storage,chave,registro,blob)=>storage.set(chave,blob?registro:JSON.stringify(registro));

// Stores the content once and returns its reference. Writing the same content
// again is a no-op unless its bytes were pruned (then they come back).
export async function guardarConteudo(storage,owner,valor,{agora=Date.now()}={}){
 const ref=await hashTexto(valor),chave=chaveConteudo(owner,ref.hash);
 const existente=await ler(storage,chave);
 if(existente&&existente.conteudo!=null&&existente.hash===ref.hash)return ref;
 const base={v:1,hash:ref.hash,tamanho:ref.tamanho,criadoEm:existente?.criadoEm??agora};
 if(comBlob()){
  const d=separarDataUrl(valor);
  await gravar(storage,chave,{...base,cabecalho:d?.cabecalho??null,conteudo:d?new Blob([d.bytes],{type:d.tipo}):new Blob([valor],{type:'text/plain;charset=utf-8'})},true);
 }else await gravar(storage,chave,{...base,cabecalho:null,conteudo:valor},false);
 return ref;
}
// The stored text, or null when absent or pruned. A record whose content does
// not hash to its key is treated as absent (never handed to the app).
export async function lerConteudo(storage,owner,hash){
 const r=await ler(storage,chaveConteudo(owner,hash));
 if(!r||r.conteudo==null)return null;
 let valor;
 if(typeof r.conteudo==='string')valor=r.conteudo;
 else if(r.cabecalho!=null)valor=r.cabecalho+bytesParaBase64(new Uint8Array(await r.conteudo.arrayBuffer()));
 else valor=await r.conteudo.text();
 return (await hashTexto(valor)).hash===hash?valor:null;
}
// Drops the bytes and keeps the record: identity, checksum, size and dates.
export async function podarConteudo(storage,owner,hash,{agora=Date.now()}={}){
 const chave=chaveConteudo(owner,hash),r=await ler(storage,chave);
 if(!r||r.conteudo==null)return false;
 const {conteudo,cabecalho,...resto}=r;
 await gravar(storage,chave,{...resto,cabecalho:null,conteudo:null,podadoEm:agora},false);
 return true;
}

// Per-account index of contents: {hash:{tamanho,criadoEm,confirmadoEm?,podadoEm?}}.
export async function lerIndice(storage,owner){const v=await ler(storage,chaveIndice(owner));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}
export async function marcarIndice(storage,owner,hash,campos){
 const indice=await lerIndice(storage,owner);
 indice[hash]={...indice[hash],...campos};
 await storage.set(chaveIndice(owner),JSON.stringify(indice));
}
// Pure rule (D6): confirmed at least `dias` days ago, bytes still here, and not
// referenced by a live queue entry. Anything unconfirmed is never pruned.
export function hashesParaPodar(indice,vivos,{agora=Date.now(),dias=DIAS_PODA}={}){
 return Object.entries(indice).filter(([hash,e])=>!vivos.has(hash)&&!e?.podadoEm&&Number.isFinite(e?.confirmadoEm)&&agora-e.confirmadoEm>=dias*DIA_MS).map(([hash])=>hash);
}
export async function podarConfirmados(storage,owner,vivos,{agora=Date.now(),dias=DIAS_PODA}={}){
 const indice=await lerIndice(storage,owner),podados=[];
 for(const hash of hashesParaPodar(indice,vivos,{agora,dias})){
  await podarConteudo(storage,owner,hash,{agora});
  indice[hash]={...indice[hash],podadoEm:agora};podados.push(hash);
 }
 if(podados.length)await storage.set(chaveIndice(owner),JSON.stringify(indice));
 return podados;
}
// Live contents only: what still has bytes on this device.
export async function resumoLocal(storage,owner){
 const indice=await lerIndice(storage,owner);
 const vivos=Object.values(indice).filter(e=>!e?.podadoEm);
 return {arquivos:vivos.length,bytes:vivos.reduce((s,e)=>s+(Number(e?.tamanho)||0),0),podados:Object.keys(indice).length-vivos.length};
}
