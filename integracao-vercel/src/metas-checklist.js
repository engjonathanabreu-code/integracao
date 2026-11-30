// EDI-M2: a edição da meta aplica ao checklist somente o que mudou no formulário
// (itens adicionados, removidos, renomeados ou marcados), sobre a lista atual.
// O que um colega alterou enquanto o formulário estava aberto é preservado.
const limpar = itens => (itens || []).map(x => ({ ...x, titulo: String(x.titulo || '').trim() })).filter(x => x.titulo);

// EDI-M8: com `autoria` ({por, em}), item marcado grava quem marcou e quando
// (como o detalhe da meta); desmarcado, limpa os dois. `alternados` lista os
// itens existentes cuja marcação mudou, para o histórico.
export const comAutoriaChecklist = (item, autoria) => (!autoria ? item
  : { ...item, concluido_por: item.concluido ? autoria.por : '', concluido_em: item.concluido ? autoria.em : '' });

export function mesclarChecklistEditado(atual, inicial, final, novoId = () => undefined, autoria = null) {
  const antes = limpar(inicial), depois = limpar(final), lista = atual || [];
  const noInicio = new Map(antes.filter(x => x.id != null).map(x => [x.id, x]));
  const noFim = new Map(depois.filter(x => x.id != null).map(x => [x.id, x]));
  const removidos = lista.filter(c => noInicio.has(c.id) && !noFim.has(c.id)), alternados = [];
  const checklist = lista.filter(c => !removidos.includes(c)).map(c => {
    const de = noInicio.get(c.id), para = noFim.get(c.id);
    if (!de || !para) return c;
    const proximo = { ...c };
    if (para.titulo !== de.titulo) proximo.titulo = para.titulo;
    if (!!para.concluido !== !!de.concluido && !!proximo.concluido !== !!para.concluido) {
      proximo.concluido = !!para.concluido;
      const marcado = comAutoriaChecklist(proximo, autoria);
      alternados.push(marcado);
      return marcado;
    }
    return proximo;
  });
  const adicionados = depois.filter(x => x.id == null || !noInicio.has(x.id))
    .filter(x => x.id == null || !lista.some(c => c.id === x.id))
    .map(x => { const item = { id: x.id || novoId(), titulo: x.titulo, concluido: !!x.concluido }; return item.concluido ? comAutoriaChecklist(item, autoria) : item; });
  return { checklist: [...checklist, ...adicionados], adicionados, removidos, alternados };
}
