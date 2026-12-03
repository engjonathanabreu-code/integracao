// PEND-28 (D6): the journal keeps every request forever (aliases, receipts and
// dependency proofs need the closed ones), but the bytes of its files are only
// needed while something can still be sent or proven with them. 30 days after a
// request closed, its file values leave the device; identity (key, version,
// expected), the checksum of the request, receipt and decision stay, and each
// file keeps `podado:{hash,tamanho,em}` as proof of what was there.
import {DIAS_PODA,hashTexto} from './arquivos-locais.js';
const DIA_MS=24*60*60*1000;
const TERMINAIS=['confirmado','dispensado','substituido'];
const vivo=i=>!TERMINAIS.includes(i?.estado);
const fechadoEm=i=>[i.confirmadoEm,i.decisao?.em,i.atualizadoEm].find(Number.isFinite);
const arquivosDe=i=>Object.keys(i?.original?.intencao?.arquivos||{});
// PEND-25: the last version of an old copy of a device package (old account
// file, or a previous identification of this device) is closed without a write
// when this installation's copy takes over. It never reached the server as
// this device's copy: its bytes stay in the journal and the full recovery copy.
const copiaAntigaDoPacote=i=>i?.decisao?.tipo==='copia_do_pacote_por_aparelho';

// Closed requests whose bytes may go. A request a live one still depends on, or
// that wrote a file a live request also carries, keeps its bytes: the live one
// may need that chain to prove its base (arquivosDaIntencao).
export function intencoesParaPodar(itens,{agora=Date.now(),dias=DIAS_PODA}={}){
 const vivos=itens.filter(vivo);
 const protegidas=new Set(vivos.flatMap(i=>[...(i.dependencias||[]),...(i.original?.dependencias||[]),...(i.escopoArquivos?.dependencias||[])]));
 const arquivosVivos=new Set(vivos.flatMap(arquivosDe));
 return itens.filter(i=>!vivo(i)&&!copiaAntigaDoPacote(i)&&!protegidas.has(i.id)&&Number.isFinite(fechadoEm(i))&&agora-fechadoEm(i)>=dias*DIA_MS&&
  arquivosDe(i).length&&!arquivosDe(i).some(id=>arquivosVivos.has(id))&&
  Object.values(i.original.intencao.arquivos).some(a=>typeof a?.value==='string'));
}
async function podarMapa(mapa,em){
 let n=0;
 for(const a of Object.values(mapa||{})){
  if(typeof a?.value!=='string')continue;
  const {hash,tamanho}=await hashTexto(a.value);
  delete a.value;a.podado={hash,tamanho,em};n++;
 }
 return n;
}
// Mutates the given (cloned) request. Returns the number of values dropped.
export async function podarBytesIntencao(item,{agora=Date.now()}={}){
 let n=await podarMapa(item.original?.intencao?.arquivos,agora);
 n+=await podarMapa(item.preparado?.sent,agora);
 if(n)item.bytesPodadosEm=agora;
 return n;
}
