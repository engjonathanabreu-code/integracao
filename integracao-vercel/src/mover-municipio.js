// EDI-C9: mover cliente cadastrado no município errado. Só a Diretoria, com motivo.
// No banco a gravação é atômica (integracao_mover_cliente_municipio, em
// supabase/operacoes/pente-fino-onda4/); aqui ficam as regras da tela, a versão local
// usada na demonstração e a revisão manual que fica pendente depois da mudança.
import {podeArquivar} from './arquivamento.js';
import {proximoNumeroLivreMorador} from './codigo-morador.js';
import {requisicao} from './dados-compartilhados.js';
import {problemaDocumentoGravadoNaLinha} from './validadores.js';
import {regraDaFalha} from './diagnostico-validacao.js';

export const MOTIVO_MINIMO_MUNICIPIO = 10;
export const AREAS_REVISAO_MUNICIPIO = [['financeiro', 'Financeiro'], ['crm', 'CRM'], ['documental', 'Documental']];
export const ERRO_FUNCAO_AUSENTE_MUNICIPIO = 'Mover cliente para outro município ainda depende da atualização do banco, que não foi aplicada. Nada foi alterado.';
export const ERRO_SEM_VINCULO_MUNICIPIO = 'Vincule o cadastro ao Financeiro antes de mover de município. Nada foi alterado.';

// A função do banco move o cliente do Financeiro (uuid). Ficha só do Integração (id
// textual, sem financeiroRef) não tem o que mover lá.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idFinanceiroMunicipio = cliente => cliente?.financeiroRef || (UUID.test(String(cliente?.id ?? '')) ? cliente.id : '');

// Perfil ativo da Diretoria (Administrador, Diretor Técnico, Diretor de Projetos), a mesma regra do arquivamento.
export const podeMoverMunicipio = usuario => podeArquivar(usuario);

// Remessas de outros municípios, agrupadas por município e em ordem de nome.
export function destinosMunicipio(db, cliente) {
  const nome = id => (db.municipios || []).find(m => m.id === id)?.nome || '';
  const grupos = new Map();
  for (const r of db.remessas || []) {
    if (!r?.id || !r.municipioId || r.municipioId === cliente?.municipioId || !nome(r.municipioId)) continue;
    if (!grupos.has(r.municipioId)) grupos.set(r.municipioId, { municipioId: r.municipioId, nome: nome(r.municipioId), remessas: [] });
    grupos.get(r.municipioId).remessas.push(r);
  }
  return [...grupos.values()]
    .map(g => ({ ...g, remessas: g.remessas.sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0)) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// PEND-17: a função do banco muda código, município e remessa na linha de
// fin_receb_clientes, e a CHECK do documento (NOT VALID, conferida em todo UPDATE)
// recusa o movimento de um cliente antigo com CPF/CNPJ fora da regra. A tela recusa
// antes, com a mesma mensagem da gravação pela fila.
export const erroDocumentoMunicipio = cliente => problemaDocumentoGravadoNaLinha(cliente)?.mensagem || '';

// Recusa do banco pela CHECK do documento (se a tela não a previu, por exemplo com a
// ficha desatualizada): traduzida pela regra conhecida (diagnostico-validacao.js), com
// a mensagem que aponta o campo e como corrigir no lugar do texto cru da CHECK.
export function mensagemFalhaMunicipio(e, cliente) {
  const regra = regraDaFalha(e);
  if (regra?.regra === 'fin_receb_clientes_cpf_cnpj_tamanho_check') return `${problemaDocumentoGravadoNaLinha(cliente)?.mensagem || regra.orientacao} Nada foi alterado.`;
  return e?.message || 'Não foi possível mover o cliente. Nada foi alterado.';
}

export function erroMovimentoMunicipio({ usuario, cliente, remessa, motivo, rascunhoAberto = false, exigirVinculo = false }) {
  if (!podeMoverMunicipio(usuario)) return 'Somente a Diretoria pode mover cliente para outro município.';
  if (!cliente || cliente._resumo) return 'Abra o município e carregue a ficha antes de mover o cliente.';
  if (exigirVinculo && !idFinanceiroMunicipio(cliente)) return ERRO_SEM_VINCULO_MUNICIPIO;
  const documento = erroDocumentoMunicipio(cliente);
  if (documento) return documento;
  if (rascunhoAberto) return 'Salve ou descarte as alterações da ficha antes de mover o cliente.';
  if (!remessa) return 'Escolha a remessa de destino.';
  if (remessa.municipioId === cliente.municipioId) return 'A remessa escolhida é do mesmo município. Para trocar de remessa no mesmo município, use o campo Remessa da ficha.';
  if (String(motivo ?? '').trim().length < MOTIVO_MINIMO_MUNICIPIO) return `Informe o motivo da mudança (mínimo de ${MOTIVO_MINIMO_MUNICIPIO} caracteres).`;
  return '';
}

const revisaoPendente = (codigoAnterior, codigoNovo, data) => ({ pendente: true, desde: data, codigoAnterior, codigoNovo, areas: { financeiro: null, crm: null, documental: null } });

// Versão local (demonstração) da mesma regra do banco: código novo na sequência da
// remessa de destino, código antigo no histórico, núcleo desvinculado e revisão pendente.
export function moverClienteDeMunicipio(db, { clienteId, remessaId, motivo, usuario, data = new Date().toISOString(), codigoAtual, montarCodigo }) {
  const cliente = (db.processos || []).find(p => p.id === clienteId);
  const remessa = (db.remessas || []).find(r => r.id === remessaId);
  const erro = erroMovimentoMunicipio({ usuario, cliente, remessa, motivo });
  if (erro) throw new Error(erro);
  if (codigoAtual !== undefined && cliente.codigo !== codigoAtual) throw new Error('O código deste cliente mudou desde que a ficha foi aberta. Recarregue a ficha e tente de novo.');
  const outros = (db.processos || []).filter(p => p !== cliente);
  const numeroCliente = proximoNumeroLivreMorador(outros, remessaId, montarCodigo);
  const codigo = montarCodigo(numeroCliente);
  const historico = { data, por: usuario.nome, porId: usuario.id, motivo: String(motivo).trim(), codigoAnterior: cliente.codigo, codigoNovo: codigo,
    municipioAnterior: cliente.municipioId, municipioNovo: remessa.municipioId, remessaAnterior: cliente.remessaId, remessaNova: remessaId, nucleoAnterior: cliente.nucleoId || null };
  Object.assign(cliente, { municipioId: remessa.municipioId, remessaId, nucleoId: '', codigo, numeroCliente });
  cliente.extras = { ...cliente.extras, mudancasMunicipio: [...(Array.isArray(cliente.extras?.mudancasMunicipio) ? cliente.extras.mudancasMunicipio : []), historico],
    revisaoMudancaMunicipio: revisaoPendente(historico.codigoAnterior, codigo, data) };
  return { codigo, codigoAnterior: historico.codigoAnterior, numeroCliente };
}

// Revisão manual de Financeiro, CRM e Documental depois da mudança.
export function revisaoMunicipioPendente(cliente) {
  const r = cliente?.extras?.revisaoMudancaMunicipio;
  if (!r?.pendente) return null;
  const faltando = AREAS_REVISAO_MUNICIPIO.filter(([k]) => !r.areas?.[k]);
  return faltando.length ? { ...r, faltando } : null;
}

export function marcarRevisaoMunicipio(cliente, area, usuario, data = new Date().toISOString()) {
  const r = cliente?.extras?.revisaoMudancaMunicipio;
  if (!r?.pendente) throw new Error('Não há revisão pendente de mudança de município.');
  if (!AREAS_REVISAO_MUNICIPIO.some(([k]) => k === area)) throw new Error('Área de revisão inválida.');
  if (r.areas?.[area]) return cliente;
  const areas = { ...r.areas, [area]: { por: usuario?.nome || '', porId: usuario?.id || '', em: data } };
  const pendente = AREAS_REVISAO_MUNICIPIO.some(([k]) => !areas[k]);
  cliente.extras = { ...cliente.extras, revisaoMudancaMunicipio: { ...r, areas, pendente } };
  return cliente;
}

const uuidInvalido = e => e?.code === '22P02' || /22P02|invalid input syntax for type uuid/i.test(String(e?.message || ''));
const funcaoAusente = e => e?.code === 'PGRST202' || /PGRST202|could not find the function|function .*does not exist/i.test(String(e?.message || ''));

export function criarApiMoverMunicipio(transportar = requisicao) {
  return async ({ cliente, remessaId, motivo }) => {
    const id = idFinanceiroMunicipio(cliente);
    if (!id) throw new Error(ERRO_SEM_VINCULO_MUNICIPIO);
    let resposta;
    try {
      resposta = await transportar('rpc/integracao_mover_cliente_municipio', { method: 'POST', body: JSON.stringify({ p_cliente: id, p_remessa: remessaId, p_motivo: String(motivo ?? '').trim(), p_codigo_atual: cliente?.codigo ?? null }) });
    } catch (e) {
      if (funcaoAusente(e)) throw Object.assign(new Error(ERRO_FUNCAO_AUSENTE_MUNICIPIO), { code: 'PGRST202', cause: e });
      if (uuidInvalido(e)) throw Object.assign(new Error(ERRO_SEM_VINCULO_MUNICIPIO), { code: '22P02', cause: e });
      throw e;
    }
    const valor = Array.isArray(resposta) && resposta.length === 1 ? resposta[0] : resposta;
    if (!valor || typeof valor !== 'object' || !valor.codigo || valor.remessa_id !== remessaId) throw new Error('O servidor não confirmou a mudança de município. Recarregue a ficha antes de tentar de novo.');
    return valor;
  };
}
export const moverClienteMunicipioApi = criarApiMoverMunicipio();
