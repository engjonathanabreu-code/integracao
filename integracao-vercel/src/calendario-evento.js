// PEND-19: regras do formulário de evento do calendário que dependem do servidor.
import {validarSobreposicaoEvento} from './diagnostico-validacao.js';

// Quem cria o evento sempre participa: erp_collab_private.mutate acrescenta o
// criador a `participantes` na criação. Se a tela deixasse o criador de fora, o
// servidor gravaria outra lista e a conferência da gravação nunca fecharia. Vale
// para quem salva o próprio evento (novo, ou ainda não criado no servidor e
// editado pelo criador); quem edita o evento de outra pessoa não muda essa lista.
export function participantesComCriador(participantes,criador){
 const lista=[...(participantes||[])];
 return criador&&!lista.includes(criador)?[...lista,criador]:lista;
}

// Reserva de agenda: o banco recusa duas reservas ativas da mesma agenda no mesmo
// horário (EXCLUDE integracao_reserva_sem_sobreposicao, erro 23P01). A tela confere
// com os eventos deste aparelho, que podem estar desatualizados; por isso a edição
// de reserva também é conferida no servidor antes de entrar na fila.
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ativo=e=>(e?.status??'ativo')==='ativo';
const mesmoInstante=(a,b)=>a===b||Date.parse(a)===Date.parse(b);
// Edição (antes existe) que pode bater em outra reserva: reserva ativa com agenda cuja
// agenda, início ou fim mudou, ou que volta a ficar ativa. A criação não entra: o
// servidor confere a série inteira na própria criação (mutate) e recusa com P0001.
export function reservaPrecisaConferir(antes,depois){
 if(!antes||!depois?.agendaId||!ativo(depois))return false;
 return !ativo(antes)||antes.agendaId!==depois.agendaId||!mesmoInstante(antes.inicio,depois.inicio)||!mesmoInstante(antes.fim,depois.fim);
}
// Reservas ativas da mesma agenda que cruzam o horário, lidas no servidor. Toda reserva
// com agenda é visível a qualquer usuário ativo (política eventos_read de erp_eventos).
// `lerTabela(tabela, campos, filtro)` é a leitura compartilhada (dados-compartilhados.js).
export async function consultarReservasNoServidor(evento,lerTabela){
 const i=new Date(evento?.inicio),f=new Date(evento?.fim);
 if(!UUID.test(String(evento?.agendaId||''))||!Number.isFinite(i.getTime())||!Number.isFinite(f.getTime()))return [];
 // Instantes (não o dia): o filtro do servidor é por timestamptz.
 const linhas=await lerTabela('erp_eventos','id,agenda_id,inicio,fim,status',`&agenda_id=eq.${evento.agendaId}&status=eq.ativo&inicio=lt.${encodeURIComponent(f.toISOString())}&fim=gt.${encodeURIComponent(i.toISOString())}`);
 return (linhas||[]).map(r=>({id:r.id,agendaId:r.agenda_id,inicio:r.inicio,fim:r.fim,status:r.status}));
}
// O que este aparelho já mudou e ainda está na fila vale sobre o servidor: a reserva
// cancelada ou movida aqui sai antes desta edição, na ordem da fila.
export function conflitosReserva(evento,remotos,locais=[]){
 const porId=new Map((locais||[]).filter(e=>e?.id).map(e=>[e.id,e]));
 return validarSobreposicaoEvento(evento,(remotos||[]).map(r=>porId.get(r.id)??r));
}
// -> {situacao:'livre'|'ocupada'|'a_confirmar', problemas}. Falha de rede, de sessão ou
// demora acima de `tempoLimite` deixam a reserva "a confirmar": a edição segue para a
// fila e o banco continua barrando a sobreposição.
export async function conferirReserva(evento,{lerTabela,locais=[],tempoLimite=8000}={}){
 let espera;
 try{
  const remotos=await Promise.race([consultarReservasNoServidor(evento,lerTabela),new Promise((_,falhar)=>{espera=setTimeout(()=>falhar(new Error('tempo esgotado')),tempoLimite);})]);
  const problemas=conflitosReserva(evento,remotos,locais);
  return problemas.length?{situacao:'ocupada',problemas}:{situacao:'livre',problemas:[]};
 }catch{return {situacao:'a_confirmar',problemas:[]};}
 finally{clearTimeout(espera);}
}
