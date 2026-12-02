// PEND-18: renumeração automática, uma vez, do cadastro novo recusado por código
// repetido (regras em codigo-cliente-reserva.js). Ligada no App; só age com sessão e
// internet. A troca do código é uma gravação nova da ficha (mutar), com linha no
// histórico; a composição da Fase 1 a junta ao pedido recusado na passagem seguinte.
import {useEffect,useRef} from 'react';
import {requisicao,temSessao} from './dados-compartilhados.js';
import {proximoNumeroLivreMorador} from './codigo-morador.js';
import {renumeracoesPendentes,fichaAindaRecusada,reservarCodigoCliente,chamadaReservaCodigo,aplicarRenumeracao,textoRenumeracao,ACAO_RENUMERACAO} from './codigo-cliente-reserva.js';

// Uma tentativa por recusa e por abertura do aplicativo (`tentadas`); sem reserva
// (sem resposta, SQL não aplicado) a recusa fica como está, com "Corrigir e reenviar".
// `lerDb` devolve a base atual da tela; `montarCodigo(db, remessaId, n)` é o codigoCliente do App.
export function renumerarRecusas({pendencias,lerDb,mutar,avisar=()=>{},montarCodigo,chamar,tentadas,agora=Date.now()}){
 const db=lerDb();
 return Promise.all(renumeracoesPendentes(pendencias,agora).filter(p=>!tentadas.has(p.itemId)&&fichaAindaRecusada(db,p)).map(async plano=>{
  tentadas.add(plano.itemId);
  const montar=n=>montarCodigo(lerDb(),plano.remessaId,n),base=db._baseArquivo||db;
  const reserva=await reservarCodigoCliente({pedido:plano.itemId,remessaId:plano.remessaId,montarCodigo:montar,minimo:proximoNumeroLivreMorador(base.processos||[],plano.remessaId,montar)},chamar);
  if(!reserva||!fichaAindaRecusada(lerDb(),plano))return null;
  try{
   mutar(d=>{aplicarRenumeracao(d,plano,reserva);return d;},ACAO_RENUMERACAO,{processoId:plano.fichaId,remessaId:plano.remessaId,municipioId:plano.municipioId,detalhe:`${plano.codigo} já pertencia a outro cliente; o cadastro recebeu ${reserva.codigo}`});
  }catch{return null;}
  avisar(textoRenumeracao(plano,reserva));
  return {plano,reserva};
 }));
}

export function useRenumeracaoCodigoCliente({ativo,db,pendencias,mutar,avisar,montarCodigo}){
 const tentadas=useRef(new Set()),dbAtual=useRef(db);dbAtual.current=db;
 useEffect(()=>{
  if(!ativo||!dbAtual.current||!temSessao()||navigator.onLine===false)return;
  renumerarRecusas({pendencias,lerDb:()=>dbAtual.current,mutar,avisar,montarCodigo,chamar:chamadaReservaCodigo(requisicao),tentadas:tentadas.current}).catch(()=>{});
 },[ativo,!!db,pendencias]); // eslint-disable-line react-hooks/exhaustive-deps
}
