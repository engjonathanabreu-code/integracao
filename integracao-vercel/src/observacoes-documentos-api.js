import { requisicao } from './dados-compartilhados.js';
import { validarObservacao } from './observacoes-documentos.js';

export function criarApiObservacoesDocumentos(transportar = requisicao) {
  const operar = async (acao, processoId, dados) => {
    if (!processoId) throw Error('Cliente não identificado.');
    const resposta = await transportar('rpc/integracao_documentos_observacoes_operar', { method: 'POST', body: JSON.stringify({ p_acao: acao, p_processo_id: String(processoId), p_dados: dados }) });
    const valor = Array.isArray(resposta) && resposta.length === 1 ? resposta[0] : resposta;
    if (!valor || typeof valor !== 'object') throw Error('O servidor não confirmou a operação. Seu texto foi mantido.');
    return valor;
  };
  const confirmar = (row, id) => { if (row.id !== id || !Number.isInteger(row.versao) || row.versao < 1) throw Error('O servidor não confirmou a gravação. Seu texto foi mantido.'); return row; };
  return {
    async listar(processoId, { inicio = 0, limite = 20, excluidas = false } = {}) {
      const data = await operar('listar', processoId, { inicio, limite, excluidas });
      if (!Array.isArray(data.itens) || !Number.isInteger(data.total)) throw Error('Não foi possível carregar as observações.');
      return data;
    },
    async salvar(processoId, { id, versao, conteudo }) {
      return confirmar(await operar('salvar', processoId, { id, versao, conteudo: validarObservacao(conteudo) }), id);
    },
    async marcar(processoId, { id, versao, itemId, marcado }) {
      if (!processoId || !id || !Number.isInteger(versao) || versao < 1 || !/^[A-Za-z0-9_-]{1,64}$/.test(itemId || '') || typeof marcado !== 'boolean') throw Error('Item ou versão do checklist inválida.');
      const resposta = await transportar('rpc/integracao_documentos_observacoes_marcar', { method: 'POST', body: JSON.stringify({
        p_processo_id: String(processoId), p_id: id, p_versao: versao, p_item_id: itemId, p_marcado: marcado,
      }) });
      const row = confirmar((Array.isArray(resposta) && resposta.length === 1 ? resposta[0] : resposta) || {}, id);
      const blocks = row.conteudo?.blocks;
      const item = Array.isArray(blocks) && blocks.find(b => b?.id === itemId && b.type === 'check');
      if (row.processo_id !== String(processoId) || row.versao < versao || row.versao > versao + 1 || item?.checked !== marcado) throw Error('O servidor não confirmou este item do checklist.');
      return row;
    },
    async excluir(processoId, { id, versao }) { return confirmar(await operar('excluir', processoId, { id, versao }), id); },
    async restaurar(processoId, { id, versao }) { return confirmar(await operar('restaurar', processoId, { id, versao }), id); }
  };
}
export const observacoesDocumentosApi = criarApiObservacoesDocumentos();
