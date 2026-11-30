// USO-M5 — 73% dos avisos de metas nunca foram abertos. O pedido de conclusão ia
// para o setor Diretoria inteiro (82 de 95 nunca lidos) e cada passo da mesma meta
// virava mais uma linha no sino. Regras puras: quem chama continua dono da gravação.

// Quem precisa agir no pedido de conclusão: as pessoas ativas que podem aprovar a meta
// (a mesma regra do botão Aprovar), sem quem pediu. Sem ninguém identificado, o aviso
// volta ao setor Diretoria, como antes, para o pedido nunca ficar sem destinatário.
export function destinatariosPedidoConclusao(usuarios, podeAprovar, solicitanteId) {
 const ids = [...new Set((usuarios || []).filter(u => u && u.ativo !== false && u.id && u.id !== solicitanteId && podeAprovar(u)).map(u => u.id))].sort();
 return ids.length ? {usuarios: ids, setores: []} : {usuarios: [], setores: ['diretoria']};
}

// Avisos da mesma meta viram uma linha no sino: a mais recente, com as anteriores
// guardadas em `grupo` para que ler ou arquivar a linha valha para todas. Avisos sem
// `metaId` (os antigos e os de outros assuntos) seguem um por linha. Espera a lista
// já ordenada da mais recente para a mais antiga.
export function agruparAvisosPorMeta(lista) {
 const linhas = [], porMeta = new Map();
 for (const n of lista || []) {
  const chave = typeof n?.metaId === 'string' && n.metaId ? n.metaId : null;
  if (chave && porMeta.has(chave)) { porMeta.get(chave).grupo.push(n.id); continue; }
  const linha = {...n, grupo: [n.id]};
  if (chave) porMeta.set(chave, linha);
  linhas.push(linha);
 }
 return linhas;
}
