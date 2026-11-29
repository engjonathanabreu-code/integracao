import {useSyncExternalStore} from 'react';
import {planejarAvisos} from './avisos-registros.js';
// SYNC-M7/SYNC-C8/EDI-M5: avisos de tempo real adiados porque há uma janela,
// formulário ou ficha em edição (protecao-edicao.js). A tela não é trocada
// durante a edição; este estado só permite dizer que há atualizações, e quais.
// Avisos que chegam até JANELA_PROPRIA_MS depois de uma gravação deste
// aparelho no mesmo grupo são tratados como eco dela, não como de colegas.
export const JANELA_PROPRIA_MS=15000;
// Grupos que a pessoa vê nas telas. Presença (usuarios), auditoria/avisos
// (auxiliar) e '*' (conferência de foco/rede/outra aba) não indicam, sozinhos,
// mudança de um colega e não acendem o aviso.
export const GRUPOS_VISIVEIS=Object.freeze(['metas','clientes','processos','planos','calendario','chat']);
const VAZIO=Object.freeze({pendente:false,grupos:[],registros:{},contador:0});
let estado=VAZIO,aplicador=null,conferidor=null;
const ouvintes=new Set();
const avisar=()=>ouvintes.forEach(f=>{try{f();}catch{/* um ouvinte não impede os demais */}});

// pendentes: Map grupo -> Set|null (avisos-registros). alheios: grupos com ao
// menos um aviso que não era o eco de gravação deste aparelho. contador: total
// de avisos alheios recebidos, para quem precisa conferir de novo a cada um.
export function resumoAdiadas(pendentes,alheios=new Set(),contador=0){
 if(!pendentes?.size)return VAZIO;
 const filtrados=new Map([...pendentes].filter(([g])=>GRUPOS_VISIVEIS.includes(g)&&alheios.has(g)));
 if(!filtrados.size)return VAZIO;
 const {grupos,registros}=planejarAvisos(filtrados);
 if(!grupos.length&&!Object.keys(registros).length)return VAZIO;
 return {pendente:true,grupos,registros,contador};
}
export function definirAdiadas(pendentes,alheios,contador){
 const novo=resumoAdiadas(pendentes,alheios,contador);
 if(JSON.stringify(novo)===JSON.stringify(estado))return;
 estado=novo;avisar();
}
// O hook de sincronização registra como aplicar já (fora da espera) e como
// conferir uma ficha no servidor sem trocar a tela.
export function registrarAdiadas({aplicar=null,conferirFicha=null}={}){aplicador=aplicar;conferidor=conferirFicha;}
export const aplicarAdiadas=()=>aplicador?Promise.resolve().then(aplicador).catch(()=>false):Promise.resolve(false);
export const conferirFichaNoServidor=p=>conferidor?Promise.resolve().then(()=>conferidor(p)).catch(()=>false):Promise.resolve(false);
const assinar=f=>{ouvintes.add(f);return()=>ouvintes.delete(f);};
const obter=()=>estado;
export function useAtualizacoesAdiadas(){return useSyncExternalStore(assinar,obter,obter);}

export function adiadaParaMeta(e,id){
 return !!e?.pendente&&(e.grupos.includes('metas')||!!e.registros.metas?.includes(id));
}
export function adiadaParaFicha(e,ficha){
 if(!e?.pendente||!ficha)return false;
 if(e.grupos.includes('clientes'))return true;
 const ids=e.registros.clientes||[];
 return ids.includes(String(ficha.id))||ficha.financeiroRef!=null&&ids.includes(String(ficha.financeiroRef));
}
