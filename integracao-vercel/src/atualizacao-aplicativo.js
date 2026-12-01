// PEND-05 — o aparelho compara a própria versão com a publicada em
// /version.json. Só recarrega sozinho com a fila vazia e sem edição; nos
// outros casos mostra o aviso e deixa a decisão com quem está usando.
import {VERSAO_CLIENTE} from './diagnostico-sincronizacao.js';

export const INTERVALO_VERSAO_MS=120000;
const CHAVE_TENTATIVA='integracao-atualizacao-tentada';
const valida=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);

// 'nada' | 'avisar' | 'recarregar'. Na dúvida (quantidade desconhecida de
// pendências, versão ilegível) nunca recarrega. `tentada` é a versão para a
// qual esta aba já recarregou: se a recarga não trouxe a versão nova, a
// seguinte não é automática, para não recarregar em laço.
export function decidirAtualizacao({versaoLocal,versaoPublicada,pendencias,editando=false,tentada=null}={}){
 if(!valida(versaoLocal)||!valida(versaoPublicada)||versaoPublicada===versaoLocal)return 'nada';
 if(pendencias!==0||editando||tentada===versaoPublicada)return 'avisar';
 return 'recarregar';
}

// Sem rede, sem arquivo (desenvolvimento devolve a página) ou com conteúdo
// fora da regra: null, que nunca vira decisão.
export async function lerVersaoPublicada(buscar=globalThis.fetch){
 try{
  const resposta=await buscar('/version.json',{cache:'no-store',credentials:'omit'});
  if(!resposta?.ok)return null;
  const versao=(await resposta.json())?.versao;
  return valida(versao)?versao:null;
 }catch{return null;}
}

// `recarregar` é o ponto seguro que já existe (atualizarSuporteComSeguranca):
// devolve true só quando a recarga foi disparada. Resultado de cada passo:
// 'nada' | 'avisar' | 'recusada' (o ponto seguro não liberou) | 'recarregar'.
// Uma leitura só não basta: o service worker instalado antes de /version.json
// ficar fora do cache continua no controle até todas as abas fecharem e
// responde com a cópia que guardou na checagem anterior, atualizando depois. A
// versão publicada só vale (aviso ou recarga) quando duas leituras seguidas
// trazem a mesma; a primeira leitura de uma versão diferente não muda nada.
export function criarVerificadorAtualizacao({versaoLocal=VERSAO_CLIENTE,lerVersao=lerVersaoPublicada,pendencias,editando,recarregar,
 memoria=globalThis.sessionStorage,online=()=>globalThis.navigator?.onLine!==false,visivel=()=>globalThis.document?.visibilityState!=='hidden',onAviso=()=>{}}={}){
 let emCurso=false,encerrado=false,anterior=null;
 async function passo(){
  if(emCurso||encerrado||!online()||!visivel())return 'nada';
  emCurso=true;
  try{
   const versaoPublicada=await lerVersao();
   if(encerrado||versaoPublicada===null)return 'nada';
   const repetida=versaoPublicada===anterior;anterior=versaoPublicada;
   let tentada=null,lembra=true;
   try{tentada=memoria.getItem(CHAVE_TENTATIVA);}catch{lembra=false;}
   let decisao=decidirAtualizacao({versaoLocal,versaoPublicada,pendencias:pendencias(),editando:editando()||!lembra,tentada});
   if(decisao!=='nada'&&!repetida)return 'nada';
   if(decisao==='recarregar'){
    // Registra antes: sem conseguir lembrar da tentativa não há recarga automática.
    try{memoria.setItem(CHAVE_TENTATIVA,versaoPublicada);}catch{decisao='avisar';}
   }
   if(decisao==='recarregar'){
    let disparada=false;
    try{disparada=await recarregar()===true;}catch{}
    if(disparada)return 'recarregar';
    // Nada foi recarregado: a próxima checagem pode tentar de novo sozinha.
    try{memoria.removeItem(CHAVE_TENTATIVA);}catch{}
    decisao='recusada';
   }
   if(!encerrado)onAviso(decisao==='nada'?null:{versao:versaoPublicada});
   return decisao;
  }finally{emCurso=false;}
 }
 return {passo,fechar:()=>{encerrado=true;}};
}
