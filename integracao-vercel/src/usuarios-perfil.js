// PEND-20: entrada no sistema. Para quem entra pela conta do ERP e já está ligado
// ao perfil, o cadastro (nome, e-mail, setor, tipo, função) vem da leitura do perfil
// e de Configurações > Usuários: a entrada altera só a presença. Antes ela regravava
// esses campos com derivações próprias (função por tipo, setorERP vazio) e criava
// edições que a releitura não confirmava.
// Devolve o registro de quem entrou, ou null quando ele foi acrescentado agora.
export function registrarEntrada(usuarios, u, agora, igualEmail = (a, b) => a === b) {
  const q = usuarios.find((x) => x.id === u.id || (u.erpRef && x.erpRef === u.erpRef) || (u.email && igualEmail(x.email, u.email)));
  if (!q) { usuarios.push({ ...u, online: true, ultimaAtividade: agora }); return null; }
  if (u.erpRef && q.erpRef === u.erpRef) Object.assign(q, { online: true, ultimaAtividade: agora });
  // Cadastro local ainda sem vínculo com o perfil (modo demonstração ou legado): como antes.
  else Object.assign(q, { nome: u.nome || q.nome, email: u.email || q.email, setor: u.setor || q.setor, setorERP: u.setorERP || q.setorERP, tipoERP: u.tipoERP ?? q.tipoERP, funcao: u.funcao || q.funcao, erpRef: u.erpRef || q.erpRef, ativo: true, online: true, ultimaAtividade: agora });
  return q;
}
