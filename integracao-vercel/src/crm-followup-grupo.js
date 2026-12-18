import {MAX_DIAS_FOLLOWUP,diaFollowup} from './crm-followup.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LIMITE_GRUPO_FOLLOWUP=20;

// Somente cartões presentes na carteira carregada e sem follow-up pendente.
export function elegiveisFollowUpGrupo(itens,followups){
 const pendentes=new Set((followups||[]).filter(f=>f.status==='pendente').map(f=>f.card_id));
 const vistos=new Set();
 return (itens||[]).filter(i=>{
  if(!UUID.test(i?.card?.id||'')||pendentes.has(i.card.id)||vistos.has(i.card.id))return false;
  vistos.add(i.card.id);return true;
 });
}
export function prepararFollowUpGrupo(ids,itens,dias,novoPedido=()=>crypto.randomUUID(),diaBase=diaFollowup()){
 const ordem=[...new Set(ids)];
 if(!Number.isInteger(dias)||dias<1||dias>MAX_DIAS_FOLLOWUP||ordem.length<2||ordem.length>LIMITE_GRUPO_FOLLOWUP)throw Error('Selecione um prazo válido e de 2 a 20 clientes.');
 const porId=new Map(itens.map(i=>[i.card.id,i]));
 if(ordem.some(id=>!porId.has(id)))throw Error('A carteira mudou. Confira os clientes selecionados.');
 return ordem.map(id=>({id,nome:porId.get(id).nome,dias,diaBase,pedido:novoPedido(),estado:'aguardando'}));
}

// RPC individual já autorizado: uma confirmação por cartão, sem alterar uma
// pendência existente (p_anterior=null). O mesmo pedido sobrevive a cada tentativa.
export async function agendarFollowUpGrupo(itens,{gravar,conferir=()=>{},atualizar=()=>{},obterDia=diaFollowup}){
 const resultado=itens.slice();
 for(let j=0;j<resultado.length;j++){
  const item=resultado[j];
  if(item.estado==='confirmado')continue;
  conferir(); // Não iniciar outro cartão se houve logout/troca de sessão.
  if(item.diaBase!==obterDia())throw Error('O dia mudou em Brasília. Feche o grupo, confira os prazos atuais e selecione um novo prazo para os clientes sem agendamento.');
  try{
   const id=await gravar('integracao_crm_followup',{p_card:item.id,p_pedido:item.pedido,p_anterior:null,p_dias:item.dias,p_resumo:''});
   conferir();
   if(!UUID.test(id||''))throw Error('O servidor não confirmou o agendamento.');
   resultado[j]={...item,estado:'confirmado',erro:''};
  }catch(e){
   conferir();
   resultado[j]={...item,estado:'revisar',erro:e.message||'Não foi possível confirmar.'};
   // Uma falha de transporte pode significar resposta perdida. Preserve o
   // pedido original e deixe o restante intacto até uma nova tentativa explícita.
   if(!e.status||e.status===401||e.status===429||e.status>=500){atualizar(resultado.slice());break;}
  }
  atualizar(resultado.slice());
 }
 return resultado;
}
