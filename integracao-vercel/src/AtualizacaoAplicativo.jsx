import {useEffect,useRef,useState} from 'react';
import {criarVerificadorAtualizacao,INTERVALO_VERSAO_MS} from './atualizacao-aplicativo.js';
import {atualizarSuporteComSeguranca} from './suporte-remoto-executor.js';
import {edicaoVisivelParaAtualizar} from './suporte-remoto-local.js';
import {temEdicaoEmAndamento} from './protecao-edicao.js';

// PEND-05 — confere a versão publicada a cada 120 s. A recarga passa sempre
// pelo ponto seguro do suporte remoto: sozinha, só com a fila encerrada; pelo
// botão, também com alterações aguardando envio já gravadas no aparelho.
const NOVA_TENTATIVA_MS=20000;
export default function AtualizacaoAplicativo({usuario,sync}){
 const atual=useRef();atual.current={usuario,sync};
 const [aviso,setAviso]=useState(null),[dispensada,setDispensada]=useState(null),[recusada,setRecusada]=useState(false),[ocupado,setOcupado]=useState(false);
 const owner=usuario?.erpRef;
 useEffect(()=>{
  setAviso(null);setDispensada(null);setRecusada(false);setOcupado(false);
  if(!owner)return;
  const recarregar=()=>atualizarSuporteComSeguranca({owner,sync:atual.current.sync,preparo:{automatica:true}});
  const verificador=criarVerificadorAtualizacao({pendencias:()=>atual.current.sync?.pendencias?.length,
   editando:()=>temEdicaoEmAndamento()||edicaoVisivelParaAtualizar(),recarregar,onAviso:a=>{if(atual.current.usuario?.erpRef===owner)setAviso(a);}});
  // O ponto seguro recusa enquanto uma passagem de sincronização está em curso;
  // duas novas tentativas curtas evitam esperar o próximo ciclo só por isso.
  let espera=null;
  const conferir=async restantes=>{
   const resultado=await verificador.passo().catch(()=>'nada');
   if(resultado==='recusada'&&restantes>0)espera=setTimeout(()=>{void conferir(restantes-1);},NOVA_TENTATIVA_MS);
  };
  const timer=setInterval(()=>{clearTimeout(espera);void conferir(2);},INTERVALO_VERSAO_MS);
  return()=>{verificador.fechar();clearInterval(timer);clearTimeout(espera);};
 },[owner]);
 if(!owner||!aviso||aviso.versao===dispensada)return null;
 const atualizar=async()=>{
  if(ocupado)return;setOcupado(true);setRecusada(false);
  try{
   const ok=await atualizarSuporteComSeguranca({owner,sync:atual.current.sync,preparo:{comPendencias:true}});
   if(atual.current.usuario?.erpRef===owner&&!ok)setRecusada(true);
  }catch{if(atual.current.usuario?.erpRef===owner)setRecusada(true);}
  finally{setOcupado(false);}
 };
 return <div role="status" data-atualizacao-aplicativo style={{padding:'8px 18px'}}>
  <p>Há uma versão nova do Integração. Ela entra sozinha quando não houver edição aberta nem alteração aguardando envio. Se preferir, atualize agora: o que aguarda envio continua guardado neste aparelho.</p>
  {recusada&&<p>Ainda não foi possível atualizar com segurança. Salve ou feche o que estiver preenchendo, abra uma tela sem campos de preenchimento e tente de novo.</p>}
  <button className="btn btn-sm" disabled={ocupado} onClick={atualizar}>{ocupado?'Verificando…':'Atualizar agora'}</button>
  <button className="btn btn-sm" disabled={ocupado} onClick={()=>setDispensada(aviso.versao)}>Agora não</button>
 </div>;
}
