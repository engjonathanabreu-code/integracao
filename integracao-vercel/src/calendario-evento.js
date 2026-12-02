// PEND-19: regras do formulário de evento do calendário que dependem do servidor.
import {validarSobreposicaoEvento} from './diagnostico-validacao.js';
import {diasDaSerie} from './validadores.js';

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

// Reserva nova que repete: o servidor confere cada ocorrência da série e recusa a
// criação inteira se uma delas bater em outra reserva ("O ativo já está reservado em
// uma das datas selecionadas"). A tela confere as ocorrências seguintes à primeira (a
// primeira já passa por validarRegrasEvento) com os eventos deste aparelho.
// `evento.inicio`/`fim`: dia e hora locais como o formulário monta ("AAAA-MM-DDTHH:MM:SS").
const DIA=/^\d{4}-\d{2}-\d{2}/;
export function conflitosSerie(evento,eventos=[]){
 const inicio=String(evento?.inicio||''),fim=String(evento?.fim||'');
 if(!evento?.agendaId||!ativo(evento)||!DIA.test(inicio)||!DIA.test(fim)||(evento.recorrencia||'nenhuma')==='nenhuma')return [];
 const duracao=Math.round((Date.parse(fim.slice(0,10)+'T00:00:00Z')-Date.parse(inicio.slice(0,10)+'T00:00:00Z'))/864e5);
 const somarDia=(dia,n)=>{const [a,m,d]=dia.split('-').map(Number),x=new Date(Date.UTC(a,m-1,d+n));return [x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate()].map((v,i)=>String(v).padStart(i?2:4,'0')).join('-');};
 const lista=[];
 for(const dia of diasDaSerie(inicio.slice(0,10),evento.recorrencia,String(evento.recorrenciaAte||'').slice(0,10)).slice(1)){
  const [p]=validarSobreposicaoEvento({...evento,id:evento.id,inicio:dia+inicio.slice(10),fim:somarDia(dia,duracao)+fim.slice(10)},eventos);
  if(p)lista.push({...p,dia,mensagem:`Repetir até: a reserva de ${dia.split('-').reverse().join('/')} bate com outra reserva desta agenda. Escolha outro horário, outra agenda ou uma data final antes desse dia.`});
 }
 return lista;
}
