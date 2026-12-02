// PEND-12 (tela): as saídas que a lista de pendências oferece, fora do React
// para serem testadas com o diário real (use-dados-compartilhados.js só as liga).
// - A lista descarta sempre com a prova da fila (consulta do pedido, ou "nunca
//   enviado" sem rede), mesmo com a prévia do mesmo item aberta: é o que o texto
//   confirmado promete (acoes-pendencias.js). Só o botão da prévia usa o caminho
//   da revisão (diario.descartar sem opções).
// - Lote e "Arquivar com cópia": a cópia completa de recuperação é baixada
//   antes de qualquer encerramento; sem ela (falso ou erro) nada é encerrado.
// `interrompida` diz que a sessão mudou no meio: o lote para ali.
const SESSAO_ALTERADA=()=>Object.assign(new Error('Sessão encerrada.'),{code:'SESSAO_ALTERADA'});
export function criarSaidasLista({diario,baixarCopia,interrompida=()=>false}){
 const d=()=>{const x=diario();if(!x)throw Error('A fila deste aparelho ainda não foi aberta.');return x;};
 const descartar=id=>d().descartar(id,{daLista:true});
 return {
  descartar,
  arquivar:id=>d().arquivarComCopia(id,{baixarCopia}),
  async descartarEmLote(ids){
   const resultado={descartadas:[],mantidas:[]};
   if(await baixarCopia()!==true)throw Object.assign(Error('A cópia não foi baixada. Nada foi descartado.'),{code:'REVISAO_NECESSARIA'});
   for(const id of ids){
    if(interrompida())throw SESSAO_ALTERADA();
    try{await descartar(id);resultado.descartadas.push(id);}
    catch(e){if(e.code==='SESSAO_ALTERADA'||interrompida())throw e;resultado.mantidas.push(id);}
   }
   return resultado;
  }
 };
}
