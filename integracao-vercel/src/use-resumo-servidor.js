import {useEffect,useState} from 'react';

// VIZ-C7: resumo de pendências e etapas para municípios cujos moradores não estão no aparelho.
// Uma leitura leve (só contagens) por sessão de uso, guardada por alguns minutos para não repetir
// a cada troca de tela. Falhou ou está sem internet: a coluna volta ao botão de carregar.
export const VALIDADE_RESUMO_SERVIDOR_MS=5*60*1000;
let guardado=null;// {chave, em, promessa, grupos}

export function lerResumoGuardado(chave,ler,agora=Date.now()){
  if(guardado&&guardado.chave===chave&&(guardado.promessa||agora-guardado.em<VALIDADE_RESUMO_SERVIDOR_MS))return guardado.promessa||Promise.resolve(guardado.grupos);
  const atual={chave,em:agora,grupos:null,promessa:null};
  atual.promessa=Promise.resolve().then(ler).then(grupos=>{if(guardado===atual)Object.assign(atual,{grupos,promessa:null,em:Date.now()});return grupos;},erro=>{if(guardado===atual)guardado=null;throw erro;});
  guardado=atual;
  return atual.promessa;
}
export const resumoGuardado=chave=>guardado?.chave===chave?guardado.grupos:null;
export function esquecerResumoGuardado(){guardado=null;}

export function useResumoServidor({chave,ativo,ler}){
  const [lido,setLido]=useState(()=>({chave,grupos:resumoGuardado(chave)}));
  useEffect(()=>{
    if(!ativo||!chave)return;
    let vivo=true;
    lerResumoGuardado(chave,ler).then(grupos=>{if(vivo)setLido({chave,grupos});},()=>{});
    return()=>{vivo=false;};
  },[chave,ativo]);// ler muda a cada render; a chave identifica a sessão de uso
  // Nunca mostra o resumo lido por outra conta neste aparelho.
  return lido.chave===chave?lido.grupos:resumoGuardado(chave);
}
