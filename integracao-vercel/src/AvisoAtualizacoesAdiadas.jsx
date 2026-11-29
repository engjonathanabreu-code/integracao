import React from 'react';
import {useAtualizacoesAdiadas} from './atualizacoes-adiadas.js';

// SYNC-M7: discreto, acima das janelas e sem bloquear toques. A atualização
// continua adiada até a edição terminar; nada na tela é trocado por ela.
export default function AvisoAtualizacoesAdiadas(){
 const adiadas=useAtualizacoesAdiadas();
 if(!adiadas.pendente)return null;
 return <div role="status" aria-live="polite" data-aviso-atualizacoes-adiadas style={{position:'fixed',top:10,left:'50%',transform:'translateX(-50%)',zIndex:85,maxWidth:'calc(100vw - 32px)',padding:'6px 14px',borderRadius:999,border:'1px solid var(--line)',background:'var(--card)',color:'var(--text)',fontSize:13,boxShadow:'0 6px 18px rgba(15,95,91,.18)',pointerEvents:'none',textAlign:'center'}}>
  Há atualizações de colegas. Elas aparecem quando você terminar esta edição.
 </div>;
}
