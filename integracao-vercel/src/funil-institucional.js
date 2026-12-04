export const CARTEIRAS_INSTITUCIONAIS = [
  {id:'reserva', nome:'Reserva', descricao:'Núcleos qualificados aguardando capacidade.'},
  {id:'preparacao', nome:'Preparação', descricao:'Construção institucional e pré-mobilização.'},
  {id:'venda', nome:'Venda', descricao:'Núcleos lançados, com produção de contratos.'},
];
export const ETAPAS_MUNICIPAIS = {nuvens:'Nuvens', prospeccao:'Prospecção', carteiras:'Núcleos nas etapas seguintes'};
// Arquivar só tira o município do quadro: o registro, a etapa e o histórico ficam, e ele pode ser restaurado.
export const ETAPAS_ARQUIVAVEIS = ['nuvens','prospeccao'];
export const DESCRICAO_MAX = 2000;
export const arquivada = c => !!c?.arquivado;
const chaveCidade = (nome, uf) => `${String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase()}|${String(uf || '').trim().toUpperCase()}`;
const emProspeccao = (cidades, menos) => cidades.filter(c => c.id !== menos && c.etapa === 'prospeccao' && !arquivada(c)).length;
const LIMITE_PROSPECCAO = 'Prospecção já acompanha quatro municípios. Conclua ou devolva um deles às Nuvens antes de incluir outro.';
const texto = (valor, rotulo) => {
  if (typeof valor !== 'string') throw new Error(`${rotulo} inválidos.`);
  const limpo = valor.trim();
  if (limpo.length > DESCRICAO_MAX) throw new Error(`${rotulo} aceitam até ${DESCRICAO_MAX} caracteres.`);
  return limpo;
};
export const funilVazio = () => ({versao:1, cidades:[], nucleos:[], historico:[]});
export function alterarFunil(base, acao, {autor, data = new Date().toISOString()}) {
  const novo = structuredClone(base || funilVazio());
  if (!autor) throw new Error('Responsável ausente.');
  if (acao.tipo === 'cidade') {
    const anterior = novo.cidades.find(c => c.id === acao.id);
    if (arquivada(anterior)) throw new Error('Município arquivado. Restaure-o antes de alterar.');
    for (const campo of ['municipioId','institucionalId']) if (acao[campo] !== undefined && acao[campo] !== (anterior?.[campo] ?? null)) throw new Error('O fluxo é independente. Preserve as referências anteriores; não crie novos vínculos externos.');
    const nome = String(acao.nome || '').trim(), uf = String(acao.uf || '').trim().toUpperCase();
    if (nome.length < 2 || !/^[A-Z]{2}$/.test(uf)) throw new Error('Informe município e UF.');
    if (novo.cidades.some(c => c.id !== acao.id && chaveCidade(c.nome,c.uf) === chaveCidade(nome,uf))) throw new Error('A cidade já está no fluxo.');
    const etapa = acao.etapa || anterior?.etapa || 'nuvens';
    if (!['nuvens','prospeccao','carteiras'].includes(etapa)) throw new Error('Etapa inválida.');
    if (etapa === 'prospeccao' && emProspeccao(novo.cidades, acao.id) >= 4) throw new Error(LIMITE_PROSPECCAO);
    const cidade = {...anterior,id:acao.id, nome, uf, etapa};
    novo.cidades = [...novo.cidades.filter(c => c.id !== cidade.id), cidade];
  } else if (acao.tipo === 'arquivo' && acao.nucleoId !== undefined) {
    const card = novo.nucleos.find(n => n.nucleoId === acao.nucleoId);
    if (!card) throw new Error('Card não encontrado no fluxo. Atualize a tela.');
    if (acao.arquivar) {
      if (arquivada(card)) throw new Error('Este card já está arquivado.');
      card.arquivado = {em:data, por:autor};
    } else {
      if (!arquivada(card)) throw new Error('Este card não está arquivado.');
      delete card.arquivado;
    }
  } else if (acao.tipo === 'arquivo') {
    const cidade = novo.cidades.find(c => c.id === acao.id);
    if (!cidade) throw new Error('Município não encontrado no fluxo. Atualize a tela.');
    if (acao.arquivar) {
      if (arquivada(cidade)) throw new Error('Este município já está arquivado.');
      if (!ETAPAS_ARQUIVAVEIS.includes(cidade.etapa)) throw new Error('Somente municípios nas Nuvens ou em Prospecção podem ser arquivados.');
      cidade.arquivado = {em:data, por:autor};
    } else {
      if (!arquivada(cidade)) throw new Error('Este município não está arquivado.');
      if (cidade.etapa === 'prospeccao' && emProspeccao(novo.cidades, cidade.id) >= 4) throw new Error('Prospecção já acompanha quatro municípios. Libere uma vaga antes de restaurar este município.');
      delete cidade.arquivado;
    }
  } else if (acao.tipo === 'nucleo') {
    if (acao.carteira !== undefined && !CARTEIRAS_INSTITUCIONAIS.some(c => c.id === acao.carteira)) throw new Error('Selecione uma etapa válida.');
    const anterior = novo.nucleos.find(n => n.nucleoId === acao.nucleoId);
    if (anterior) {
      // Alterar a etapa ou os detalhes mantém todos os identificadores e vínculos anteriores.
      if (arquivada(anterior)) throw new Error('Card arquivado. Restaure-o antes de alterar.');
      if (acao.carteira === undefined && acao.descricao === undefined) throw new Error('Nada a alterar.');
      if (acao.carteira !== undefined) anterior.carteira = acao.carteira;
      if (acao.descricao !== undefined) {
        const descricao = texto(acao.descricao, 'Os detalhes');
        if (descricao) anterior.descricao = descricao; else delete anterior.descricao;
      }
    } else {
      if (acao.carteira === undefined) throw new Error('Selecione uma etapa válida.');
      const cidade = novo.cidades.find(c => c.id === acao.cidadeId);
      if (!cidade || arquivada(cidade) || !['prospeccao','carteiras'].includes(cidade.etapa)) throw new Error('O município do fluxo precisa passar pela Prospecção.');
      const nome = String(acao.nome || '').trim();
      if (nome.length < 2 || nome.length > 120) throw new Error('Informe o título do card (2 a 120 caracteres).');
      if (novo.nucleos.some(n => n.cidadeId === cidade.id && chaveCidade(n.nome,'') === chaveCidade(nome,''))) throw new Error(novo.nucleos.some(n => n.cidadeId === cidade.id && arquivada(n) && chaveCidade(n.nome,'') === chaveCidade(nome,'')) ? 'Já existe um card arquivado com este título no município. Restaure-o em Cards arquivados.' : 'Este núcleo já está no município.');
      const descricao = acao.descricao === undefined ? '' : texto(acao.descricao, 'Os detalhes');
      novo.nucleos.push({nucleoId:acao.nucleoId,cidadeId:cidade.id,nome,carteira:acao.carteira,...(descricao?{descricao}:{})});
      cidade.etapa = 'carteiras';
    }
  } else throw new Error('Ação inválida.');
  novo.historico.push({id:acao.eventoId, data, autor, acao:structuredClone(acao)});
  return novo;
}
export function descreverHistorico(acao) {
  if (acao?.tipo === 'cidade') return `${acao.nome||'Município'} → ${ETAPAS_MUNICIPAIS[acao.etapa]||acao.etapa||'vínculo atualizado'}`;
  if (acao?.tipo === 'arquivo') return acao.nucleoId !== undefined ? `Card “${acao.nome||'sem título'}” ${acao.arquivar?'arquivado':'restaurado'}` : `${acao.nome||'Município'} ${acao.arquivar?'arquivado':'restaurado'}`;
  if (acao?.tipo === 'nucleo') {
    const partes = [];
    if (acao.nome) partes.push(`Card “${acao.nome}” criado`);
    if (acao.carteira) partes.push(`→ ${CARTEIRAS_INSTITUCIONAIS.find(c=>c.id===acao.carteira)?.nome||acao.carteira}`);
    if (!acao.nome && acao.descricao !== undefined) partes.push('Detalhes atualizados');
    return partes.join(' ') || 'Núcleo atualizado';
  }
  return 'Fluxo atualizado';
}
