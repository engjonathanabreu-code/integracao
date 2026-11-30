// Regras puras da edição de meta (formulário Editar meta).
import { identidadeMeta } from './metas-identidade.js';

/* ---------- EDI-M3: desmarcar "Esta meta é uma devolutiva" ---------- */
// Campos de controle acrescentados ao guardar; não fazem parte da devolutiva.
const CONTROLE_GUARDADA = ['guardadaEm', 'guardadaPor', 'guardadaPorId'];

const temConteudo = devolutiva => !!devolutiva && typeof devolutiva === 'object' && Object.keys(devolutiva).length > 0;

// Pergunta (formato do ModalConfirmar) antes de desmarcar a devolutiva de uma
// meta já gravada. Meta nova ou sem dados de devolutiva: nada a perguntar.
export function confirmacaoDesmarcarDevolutiva(meta) {
  if (!temConteudo(meta?.devolutiva)) return null;
  const analise = meta.devolutiva.analiseIA ? 'a análise da IA, os itens apontados' : 'os dados';
  return {
    titulo: 'Desmarcar a devolutiva?',
    texto: `Ao salvar, ${analise} e as datas da devolutiva deixam de aparecer nesta meta. Nada é apagado: os dados ficam guardados e voltam se a opção for marcada de novo. Os arquivos anexados continuam na meta.`,
    rotuloBotao: 'Desmarcar devolutiva',
  };
}

// Devolutiva que volta ao marcar de novo a opção: a atual ou a guardada, sem os campos de controle.
export function devolutivaRestaurada(meta) {
  if (temConteudo(meta?.devolutiva)) return meta.devolutiva;
  const guardada = meta?.devolutivaGuardada;
  if (!temConteudo(guardada)) return null;
  const copia = { ...guardada };
  for (const k of CONTROLE_GUARDADA) delete copia[k];
  return copia;
}

// Aplica na meta (dentro da mutação) a devolutiva do formulário. Ao desmarcar,
// a devolutiva gravada vai para devolutivaGuardada em vez de ser descartada; ao
// marcar de novo, a guarda é limpa porque os dados voltaram para devolutiva.
// Devolve 'guardada', 'restaurada' ou '' para o histórico.
export function aplicarDevolutivaEditada(meta, devolutiva, usuario, agora) {
  const anterior = meta.devolutiva;
  meta.devolutiva = devolutiva;
  if (!devolutiva && temConteudo(anterior)) {
    meta.devolutivaGuardada = { ...anterior, guardadaEm: agora, guardadaPor: usuario?.nome || '', guardadaPorId: usuario?.id || '' };
    return 'guardada';
  }
  if (devolutiva && meta.devolutivaGuardada) {
    meta.devolutivaGuardada = null;
    return 'restaurada';
  }
  return '';
}

/* ---------- EDI-M4: histórico com o valor anterior e o novo ---------- */
const LIMITE_TEXTO = 80;
const dataBR = iso => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const resumir = texto => {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return t.length > LIMITE_TEXTO ? `${t.slice(0, LIMITE_TEXTO - 1).trimEnd()}…` : t;
};
const entreAspas = (texto, vazio) => (resumir(texto) ? `"${resumir(texto)}"` : vazio);
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Lista "campo: de X para Y" para cada campo que mudou entre `antes` e `depois`
// (objetos no formato da meta). `campos`, quando informado, limita a conferência
// aos campos que o formulário alterou. `nomeUsuario` traduz ids de responsáveis
// e `rotuloAssociacao` descreve o item associado.
export function descreverMudancasMeta(antes = {}, depois = {}, { campos, nomeUsuario = id => id, rotuloAssociacao } = {}) {
  const mudou = k => (!campos || campos[k]) && !igual(antes[k], depois[k]);
  const linhas = [];
  const de = (rotulo, a, b) => linhas.push(`${rotulo}: de ${a} para ${b}`);
  if (mudou('titulo')) de('título', entreAspas(antes.titulo, 'sem título'), entreAspas(depois.titulo, 'sem título'));
  if (mudou('status')) de('status', antes.status || 'sem status', depois.status || 'sem status');
  if (mudou('prazo')) de('prazo', dataBR(antes.prazo) || 'sem prazo', dataBR(depois.prazo) || 'sem prazo');
  if (mudou('semana_inicio')) de('semana', dataBR(antes.semana_inicio) || 'sem semana', dataBR(depois.semana_inicio) || 'sem semana');
  if (mudou('setor')) de('setor', antes.setor || 'sem setor', depois.setor || 'sem setor');
  if (mudou('responsaveis')) {
    const nomes = lista => (lista || []).map(nomeUsuario).filter(Boolean).join(', ') || 'ninguém';
    de('responsáveis', nomes(antes.responsaveis), nomes(depois.responsaveis));
  }
  if (rotuloAssociacao && (mudou('associacao_tipo') || mudou('associacao_id'))) de('associação', rotuloAssociacao(antes) || 'avulsa', rotuloAssociacao(depois) || 'avulsa');
  if (mudou('observacoes')) de('observações', entreAspas(antes.observacoes, 'em branco'), entreAspas(depois.observacoes, 'em branco'));
  if (mudou('devolutiva') && !antes.devolutiva !== !depois.devolutiva) linhas.push(depois.devolutiva ? 'marcada como devolutiva' : 'deixou de ser devolutiva (dados guardados)');
  return linhas;
}

/* ---------- EDI-M6: prazo antes do início da semana ---------- */
export const ERRO_PRAZO_ANTES_DA_SEMANA = 'O prazo não pode ser antes do início da semana';
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
// Prazo (YYYY-MM-DD) anterior à segunda-feira em que a meta é gravada. Datas
// incompletas (campo sendo apagado) não são julgadas aqui.
export const prazoAntesDaSemana = (prazo, semana) => DATA_ISO.test(String(prazo || '')) && DATA_ISO.test(String(semana || '')) && prazo < semana;
// Mensagem de erro do formulário, ou ''. `semana` é a segunda-feira que será
// gravada. Na edição, só bloqueia se este formulário mexeu no prazo ou na
// semana: meta antiga já incoerente continua editável nos outros campos.
export function erroPrazoSemanaMeta({ prazo, semana, semanaDigitada = semana }, inicial = null) {
  if (!prazoAntesDaSemana(prazo, semana)) return '';
  if (inicial && prazo === inicial.prazo && semanaDigitada === inicial.semana_inicio) return '';
  return ERRO_PRAZO_ANTES_DA_SEMANA;
}

/* ---------- EDI-M7: o autor corrige ou apaga o próprio comentário ---------- */
// Só quem escreveu (pelo id gravado no comentário, nunca pelo nome) vê Editar e
// Apagar. Comentário antigo sem id do autor fica como está. O banco aceita a
// mesma coisa: meta_comentarios permite alterar e apagar ao autor.
export function autorDoComentarioMeta(comentario, usuario) {
  const autor = identidadeMeta(comentario?.autorId);
  return !!autor && !!usuario && usuario.ativo !== false && [usuario.id, usuario.erpRef].filter(Boolean).some((id) => identidadeMeta(id) === autor);
}
// Texto do histórico ao corrigir ("de X para Y") e ao apagar.
export const historicoComentarioEditado = (antes, depois) => `de ${entreAspas(antes, 'em branco')} para ${entreAspas(depois, 'em branco')}`;
export const historicoComentarioApagado = (texto) => entreAspas(texto, 'comentário em branco');

/* ---------- EDI-M9: regra única de quem edita os dados da meta ---------- */
// É a regra que o banco aplica a todo o formulário: integracao_metas_privado.
// visivel(meta, true), isto é, a gerência de Metas ou o autor da meta, vale para
// os dados da meta, os responsáveis e a exclusão da linha. `gerencia` é
// gerenciaMetas(usuario) da tela (Diretoria). Ficam de fora, por serem parciais
// no banco: a ação metas.editar do contrato (libera a linha da meta, mas não os
// responsáveis) e o Pós-protocolo, que edita a devolutiva pela regra própria
// (podeGerirDevolutivaPosProtocolo). Ser responsável ou do mesmo setor não basta.
export function podeEditarDadosMeta(meta, usuario, gerencia = false) {
  if (!meta || !usuario || usuario.ativo === false || usuario.setor === 'consulta') return false;
  if (gerencia) return true;
  return !!meta.criadoPor && [usuario.id, usuario.erpRef].filter(Boolean).some((id) => identidadeMeta(id) === identidadeMeta(meta.criadoPor));
}
// Quem edita sem poder aprovar não escolhe "Concluído" no formulário: o banco
// recusaria (a conclusão passa pelo pedido de aprovação). Se a meta já está
// concluída, a opção continua disponível.
export const statusMetaBloqueadoNaEdicao = (status, statusInicial, aprova) => status === 'Concluído' && !aprova && statusInicial !== 'Concluído';

/* ---------- EDI-M10: responsável desativado continua visível para ser desmarcado ---------- */
// Opções do campo Responsáveis: quem está ativo (fora do perfil de consulta) e,
// com etiqueta, quem já estava atribuído à meta ao abrir o formulário mesmo que
// tenha sido desativado, passado a consulta ou removido. Assim dá para
// desmarcá-lo; ninguém inativo novo pode ser escolhido (o banco recusaria).
export function opcoesResponsaveisMeta(usuarios = [], atribuidos = []) {
  const lista = usuarios || [];
  const opcoes = lista.filter((u) => u.ativo && u.setor !== 'consulta').map((u) => ({ id: u.id, nome: u.nome, etiqueta: '' }));
  for (const id of atribuidos || []) {
    if (!id || opcoes.some((o) => o.id === id)) continue;
    const u = lista.find((x) => x.id === id) || lista.find((x) => x.erpRef && identidadeMeta(x.erpRef) === identidadeMeta(id));
    if (u && opcoes.some((o) => o.id === u.id)) continue;
    opcoes.push({ id, nome: u?.nome || 'Usuário removido', etiqueta: !u ? 'removido' : u.ativo === false ? 'inativo' : 'sem acesso a metas' });
  }
  return opcoes;
}
