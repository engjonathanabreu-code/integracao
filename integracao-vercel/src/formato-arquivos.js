// PEND-30: what goes to the `integracao` bucket for each file.
// Field photos (`integracao-foto-v4-`, a canonical base64 data URL) go as their
// binary bytes with the real content type: 25% less to send and to store. The
// metadata says so (`formato:'binario'`, `tipo`, `cabecalho`) and the reader
// rebuilds the exact same data URL. Every other file, and every row written
// before, stays text (the old format): readers decide by the row, never by key.
import {separarDataUrl,base64ParaBytes,bytesParaBase64} from './arquivos-locais.js';
const BINARIO=/^integracao-foto-v4-/;
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');

export function corpoDoArquivo(key,value){
 if(BINARIO.test(key)){const d=separarDataUrl(value);if(d)return {formato:'binario',bytes:d.bytes,tipo:d.tipo,cabecalho:d.cabecalho};}
 return {formato:'texto',bytes:new TextEncoder().encode(value),tipo:'text/plain;charset=utf-8'};
}
async function descrever(owner,key,corpo){
 const hash=hex(await crypto.subtle.digest('SHA-256',corpo.bytes));
 const dados={chave:key,path:`${owner}/${hash}`,hash,bytes:corpo.bytes.length};
 if(corpo.formato==='binario')Object.assign(dados,{formato:'binario',tipo:corpo.tipo,cabecalho:corpo.cabecalho});
 return dados;
}
export async function metadadosDoArquivo(owner,key,value){
 const corpo=corpoDoArquivo(key,value);
 return {dados:await descrever(owner,key,corpo),corpo};
}
// Old (text) metadata for the same value: a request prepared by an older build
// is still confirmed against what it actually wrote.
export async function metadadosTexto(owner,key,value){
 return descrever(owner,key,{formato:'texto',bytes:new TextEncoder().encode(value)});
}
// The bytes stored under this metadata for this value (null when they cannot be).
export function bytesGuardados(dados,value){
 if(typeof value!=='string')return null;
 if(dados?.formato==='binario'){
  if(typeof dados.cabecalho!=='string'||!value.startsWith(dados.cabecalho))return null;
  try{return base64ParaBytes(value.slice(dados.cabecalho.length));}catch{return null;}
 }
 return new TextEncoder().encode(value);
}
export const tamanhoGuardado=(dados,value)=>bytesGuardados(dados,value)?.length??-1;
// Text the app uses, from the downloaded object of this row.
export function valorDoObjeto(dados,conteudo){
 if(dados?.formato==='binario'){
  const bytes=conteudo instanceof Uint8Array?conteudo:new Uint8Array(conteudo);
  return dados.cabecalho+bytesParaBase64(bytes);
 }
 return typeof conteudo==='string'?conteudo:new TextDecoder().decode(conteudo);
}
