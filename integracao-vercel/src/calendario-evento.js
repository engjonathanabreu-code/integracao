// PEND-19: regras do formulário de evento do calendário que dependem do servidor.

// Quem cria o evento sempre participa: erp_collab_private.mutate acrescenta o
// criador a `participantes` na criação. Se a tela deixasse o criador de fora, o
// servidor gravaria outra lista e a conferência da gravação nunca fecharia. Vale
// para quem salva o próprio evento (novo, ou ainda não criado no servidor e
// editado pelo criador); quem edita o evento de outra pessoa não muda essa lista.
export function participantesComCriador(participantes,criador){
 const lista=[...(participantes||[])];
 return criador&&!lista.includes(criador)?[...lista,criador]:lista;
}
