import {abrirFilaIntencoes} from './fila-intencoes.js';
// SYNC-M8: as alterações ficam guardadas por conta e só são enviadas quando a
// mesma conta entra conectada neste aparelho. Sair ou trocar de conta avisa,
// e a tela de entrada mostra quantas estão guardadas e de quem.
const quantas=n=>n===1?'1 alteração ainda não enviada':`${n} alterações ainda não enviadas`;

export function textoSairComPendencias(n){
 if(!(n>0))return '';
 return `${n===1?'Há 1 alteração guardada neste aparelho que ainda não foi enviada':`Há ${n} alterações guardadas neste aparelho que ainda não foram enviadas`}. Ela${n===1?'':'s'} fica${n===1?'':'m'} guardada${n===1?'':'s'} para esta conta e só ${n===1?'será enviada':'serão enviadas'} quando você entrar de novo nesta conta, conectado, neste aparelho. Sair mesmo assim?`;
}

export function textoPendenciasLogin(contas,usuarios=[]){
 const entradas=Object.entries(contas||{}).filter(([,n])=>n>0);
 if(!entradas.length)return '';
 const nome=conta=>(usuarios||[]).find(u=>u?.erpRef===conta)?.nome;
 const partes=entradas.map(([conta,n])=>`${quantas(n)} de ${nome(conta)||'outra conta'}`);
 const total=entradas.reduce((t,[,n])=>t+n,0);
 return `Este aparelho guarda ${partes.join('; ')}. ${total===1?'Ela só é enviada':'Elas só são enviadas'} quando a mesma conta entrar conectada neste aparelho.`;
}

export async function contarPendenciasPorConta({fila=null}={}){
 const f=fila||abrirFilaIntencoes();
 try{return await f.contarPorConta();}
 finally{if(!fila)await f.fechar().catch(()=>{});}
}
