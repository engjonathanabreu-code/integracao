import {useEffect,useRef,useState} from 'react';
import {criarExecutorSuporte,atualizarSuporteComSeguranca} from './suporte-remoto-executor.js';
import {SUPORTE_REMOTO_HABILITADO} from './suporte-remoto-api.js';
import {criarEnvioArquivoPendencias} from './suporte-arquivo-pendencias.js';

export default function SuporteRemotoExecutor({usuario,sync}){
 const atual=useRef();atual.current={usuario,sync};
 const [aviso,setAviso]=useState(null),[ocupado,setOcupado]=useState(false);
 const owner=usuario?.erpRef;
 useEffect(()=>{
  setAviso(null);setOcupado(false);
  if(!SUPORTE_REMOTO_HABILITADO||!owner)return;
  const executor=criarExecutorSuporte({usuario:owner,sync:()=>atual.current.sync,ativo:()=>atual.current.usuario?.erpRef===owner,
   onAtualizacao:()=>{if(atual.current.usuario?.erpRef===owner)setAviso({owner,erro:false});}});
  // Arquivo de pendências pedido pelo operador: canal próprio, consultado a cada
  // minuto, depois do passo do suporte (que registra esta instalação no servidor).
  const arquivo=criarEnvioArquivoPendencias({usuario:owner,sync:()=>atual.current.sync,ativo:()=>atual.current.usuario?.erpRef===owner});
  let voltas=0;
  const passo=()=>{const enviar=voltas++%2===0;executor.passo().catch(()=>{}).finally(()=>{if(enviar)arquivo.passo().catch(()=>{});});};
  passo();const timer=setInterval(passo,30000);
  globalThis.window?.addEventListener('online',passo);globalThis.window?.addEventListener('pageshow',passo);globalThis.document?.addEventListener('visibilitychange',passo);
  return()=>{executor.fechar();arquivo.fechar();clearInterval(timer);globalThis.window?.removeEventListener('online',passo);globalThis.window?.removeEventListener('pageshow',passo);globalThis.document?.removeEventListener('visibilitychange',passo);};
 },[owner]);
 if(!SUPORTE_REMOTO_HABILITADO||!owner)return null;
 const atualizar=async()=>{
  if(ocupado)return;setOcupado(true);
  try{
   const ok=await atualizarSuporteComSeguranca({owner,sync:atual.current.sync});
   if(atual.current.usuario?.erpRef===owner&&!ok)setAviso({owner,erro:true});
  }catch{if(atual.current.usuario?.erpRef===owner)setAviso({owner,erro:true});}
  finally{setOcupado(false);}
 };
 return <>{aviso?.owner===owner&&<div role="status" style={{padding:'8px 18px'}}>
  <p>O suporte solicitou uma atualização do Integração. A tela será mantida enquanto houver edição, envio ou pendência sem recuperação confirmada.</p>
  {aviso.erro&&<p>Não foi possível confirmar um ponto seguro para atualizar. Termine as edições, confira as pendências e abra uma tela sem campos de edição antes de tentar novamente.</p>}
  <button className="btn btn-sm" disabled={ocupado} onClick={atualizar}>{ocupado?'Verificando…':'Verificar e atualizar'}</button>
  <button className="btn btn-sm" disabled={ocupado} onClick={()=>setAviso(null)}>Agora não</button>
 </div>}</>;
}
