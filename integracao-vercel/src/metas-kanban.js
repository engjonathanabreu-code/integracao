import {responsavelMeta} from './metas-identidade.js';
// Quadro de Metas Ativas: uma coluna por pessoa, só com quem tem metas em aberto no filtro escolhido.
export const SEM_SETOR_META='__sem_setor__';
const encerrada=m=>['Concluído','Cancelado'].includes(m.status);
export const metaNoSetor=(m,setor)=>!setor||(setor===SEM_SETOR_META?!m.setor:m.setor===setor);
// A posição é de cada pessoa (ordemColunas[id]); ordemColuna é a posição antiga, única para todos, usada até a pessoa reordenar a própria coluna.
export const posicaoNaColuna=(m,usuario)=>m.ordemColunas?.[usuario?.id]??m.ordemColuna??999;
export const colunaMetasAtivas=(metas,usuario)=>metas.filter(m=>!encerrada(m)&&responsavelMeta(m,usuario)).sort((a,b)=>posicaoNaColuna(a,usuario)-posicaoNaColuna(b,usuario)||(a.prazo||'').localeCompare(b.prazo||''));
// Grava a nova ordem só na coluna de quem reordenou; as outras pessoas da mesma meta mantêm a delas.
export function gravarOrdemColuna(metas,usuario,ids){
 ids.forEach((id,k)=>{const q=metas.find(x=>x.id===id);if(q)q.ordemColunas={...(q.ordemColunas||{}),[usuario.id]:k};});
 return metas;
}
export function colunasMetasAtivas(equipe,metas,incluirVazias=false){
 const colunas=equipe.map(usuario=>({usuario,metas:colunaMetasAtivas(metas,usuario)}));
 return incluirVazias?colunas:colunas.filter(c=>c.metas.length);
}
// Cabeçalho da coluna: total e quantas já passaram do prazo (dia civil AAAA-MM-DD).
export const atrasadasDaColuna=(metas,hoje)=>metas.filter(m=>!encerrada(m)&&m.prazo&&m.prazo<hoje).length;
