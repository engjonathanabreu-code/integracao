// PEND-28 (D6): once per account and session, after a queue pass, drop the
// local bytes of what was confirmed 30+ days ago: the journal's file values
// (fila-intencoes podarBytesConfirmados) and the content records of the file
// cache (arquivos-compartilhados podarArquivosLocais). Best effort: a failure
// changes nothing and the next session tries again.
import {abrirFilaIntencoes} from './fila-intencoes.js';
import {podarArquivosLocais} from './arquivos-compartilhados.js';
const feitas=new Set();
export async function podarAparelho(conta,{abrirFila=abrirFilaIntencoes,podarArquivos=podarArquivosLocais}={}){
 if(typeof conta!=='string'||!conta||feitas.has(conta))return null;
 feitas.add(conta);
 const r={intencoes:0,arquivos:0};
 try{const f=abrirFila();try{r.intencoes=await f.podarBytesConfirmados(conta);}finally{await f.fechar();}}catch{/* tenta na próxima sessão */}
 try{r.arquivos=(await podarArquivos()).length;}catch{/* idem */}
 return r;
}
export const esquecerPodas=()=>feitas.clear();
