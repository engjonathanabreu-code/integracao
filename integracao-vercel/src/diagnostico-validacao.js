import {codificarNumeroFinanceiro} from './contrato-financeiro.js';
// Only schema metadata observed in the database is retained. PostgreSQL details
// can contain a complete failing row; messages/details never enter the journal.
// `orientacoes` is also the allowlist accepted by the remote-support SQL
// (20261112202826_suporte_remoto_exclusivo.sql): never extend it without a migration.
const orientacoes={
 fin_receb_clientes_dia_vencimento_check:'O dia de vencimento deve estar entre 1 e 31.',
 fin_receb_clientes_numero_parcelas_check:'O número de parcelas deve ser positivo ou estar ausente.',
 integracao_moradores_colecao_check:'O vínculo do cliente deve pertencer à coleção de processos.',
 integracao_moradores_dados_check:'Os dados do cliente devem estar no formato de objeto.',
 processos_kanban_etapa_atual_check:'Revise a etapa do núcleo entre as opções disponíveis.',
 processos_kanban_etapa_prefeitura_check:'Revise a etapa da prefeitura entre as opções disponíveis.',
 processos_kanban_prioridade_check:'Revise a prioridade entre as opções disponíveis.',
 profiles_tipo_check:'Revise o perfil entre as opções autorizadas.'
};
export const restricaoPermitida=v=>typeof v==='string'&&Object.hasOwn(orientacoes,v)?v:null;
export const orientacaoRestricao=v=>orientacoes[restricaoPermitida(v)]||null;
export function restricaoDaFalha(e){
 const vistos=new Set();
 while(e&&!vistos.has(e)){
  vistos.add(e);
  if(e.code==='23514'){
   const nome=restricaoPermitida(e.constraint)||restricaoPermitida(typeof e.message==='string'?e.message.match(/\bcheck constraint "([a-z][a-z0-9_]{0,62})"/)?.[1]:null);
   if(nome)return nome;
  }
  e=e.cause;
 }
 return null;
}

// Local rules (field + guidance) for 23514/23P01/P0001. Keys are fixed and
// local-only; the server text is matched, never stored or shown.
const ETAPAS_PREFEITURA=Object.freeze(['Parecer Social','Notificações','Parecer setor Planejamento','Parecer setor Meio Ambiente','Parecer setor Defesa Civil','Despacho de Saneamento','CRF']);
const FLUXOS_HISTORICO=Object.freeze(['interno','prefeitura']);
export const REGRAS_VALIDACAO=Object.freeze({
 // 23514 (nomes da allowlist acima, com o campo do modelo).
 fin_receb_clientes_dia_vencimento_check:{campo:'comercial.diaVencimento',orientacao:orientacoes.fin_receb_clientes_dia_vencimento_check},
 fin_receb_clientes_numero_parcelas_check:{campo:'comercial.parcelas',orientacao:orientacoes.fin_receb_clientes_numero_parcelas_check},
 integracao_moradores_colecao_check:{campo:'colecao',orientacao:orientacoes.integracao_moradores_colecao_check},
 integracao_moradores_dados_check:{campo:'dados',orientacao:orientacoes.integracao_moradores_dados_check},
 processos_kanban_etapa_atual_check:{campo:'etapaProcesso',orientacao:orientacoes.processos_kanban_etapa_atual_check},
 processos_kanban_etapa_prefeitura_check:{campo:'etapaPrefeitura',orientacao:orientacoes.processos_kanban_etapa_prefeitura_check},
 processos_kanban_prioridade_check:{campo:'prioridade',orientacao:orientacoes.processos_kanban_prioridade_check},
 profiles_tipo_check:{campo:'tipoERP',orientacao:orientacoes.profiles_tipo_check},
 processos_kanban_historico_fluxo_check:{campo:'historicoEtapas.fluxo',orientacao:'O fluxo da etapa deve ser interno ou prefeitura.'},
 processos_kanban_observacoes_texto_check:{campo:'observacoes.texto',orientacao:'A observação não pode ficar em branco.'},
 crm_lead_cpf_formato:{campo:'lead_cpf',orientacao:'Revise o formato do CPF ou CNPJ do lead.'},
 crm_negociacao_valida:{campo:'negociacao',orientacao:'Revise a combinação de valor, forma de pagamento, parcelas, desconto e entrada do card.'},
 integracao_crm_cards_check:{campo:'cliente_id / lead_nome',orientacao:'Vincule o cadastro ou informe o nome do lead.'},
 integracao_crm_cards_status_check:{campo:'status',orientacao:'Escolha uma etapa válida do funil comercial.'},
 integracao_arquivos_colecao_check:{campo:'colecao',orientacao:'A coleção informada para o arquivo não é aceita.'},
 integracao_arquivos_dados_check:{campo:'dados',orientacao:'O formato dos metadados do arquivo não é aceito.'},
 integracao_auditoria_colecao_check:{campo:'colecao',orientacao:'A coleção do registro de auditoria não é aceita.'},
 integracao_auditoria_dados_check:{campo:'dados',orientacao:'O formato do registro de auditoria não é aceito.'},
 // Onda 2 (supabase/operacoes/pente-fino-onda2): BD-M6 e BD-C8.
 metas_status_check:{campo:'status',orientacao:'Escolha o status da meta entre Em andamento, Aguardando aprovação, Concluído e Cancelado.'},
 fin_receb_clientes_cpf_cnpj_tamanho_check:{campo:'requerente.cpf',orientacao:'O CPF deve ter 11 dígitos e o CNPJ, 14. Revise o documento ou deixe o campo vazio.'},
 // 23P01: compartilhamento.sql, EXCLUDE (agenda_id =, tstzrange(inicio,fim,'[)') &&) com status ativo.
 integracao_reserva_sem_sobreposicao:{campo:'inicio',orientacao:'Já existe uma reserva ativa nesta agenda no mesmo horário. Escolha outro horário ou outra agenda.'},
 // P0001 de integracao_validar_evento e integracao_gravar.
 evento_participante_invalido:{campo:'participantes',orientacao:'Há participante sem perfil ativo no ERP. Remova-o ou escolha outra pessoa.'},
 evento_reserva_publica:{campo:'publico',orientacao:'Reservas de agenda precisam ser públicas para a equipe.'},
 evento_cor_administracao:{campo:'cor',orientacao:'Somente a administração pode alterar a cor deste evento.'},
 identidade_imutavel:{campo:'id',orientacao:'A identidade do registro não pode ser alterada. Crie um novo registro.'},
 registro_indisponivel:{campo:null,orientacao:'O registro foi removido ou não está mais acessível para você. Recrie-o ou descarte esta alteração.'},
 exclusao_nao_permitida:{campo:null,orientacao:'Este registro não pode ser excluído por esta tela.'},
 // PEND-15: chaves do DETAIL {"regra","campo"} das recusas do banco
 // (supabase/operacoes/pendencias-20261130/20261202030000_recusa_com_identidade.sql).
 // As chaves acima com o mesmo nome (eventos, identidade, registro, exclusão) são as mesmas.
 sessao_invalida:{campo:null,orientacao:'O servidor não reconhece esta conta como ativa. Entre com uma conta ativa ou peça à administração para reativá-la; a alteração continua guardada neste aparelho.'},
 lote_invalido:{campo:null,orientacao:'Esta alteração tem gravações demais para um único envio (o limite é 1000). Informe o suporte antes de descartar.'},
 pedido_invalido:{campo:null,orientacao:'O servidor não conseguiu consultar este pedido no formato em que ele foi guardado. Informe o suporte antes de descartar.'},
 ...Object.fromEntries(['tabela_nao_permitida','identificador_obrigatorio','chave_primaria_invalida','alteracao_invalida','acao_nao_permitida'].map(r=>[r,{campo:null,
  orientacao:'Esta alteração foi montada de um jeito que o servidor não aceita, provavelmente por uma versão antiga do aplicativo. Atualize o aplicativo e refaça a alteração, ou informe o suporte.'}])),
 sem_permissao_registro:{campo:null,orientacao:'Esta conta pode ver o registro, mas não tem permissão para alterá-lo. Peça a alteração a quem tem essa permissão ou descarte esta pendência.'},
 gravacao_nao_autorizada:{campo:null,orientacao:'O servidor não autorizou esta conta a gravar o registro. Peça a alteração a quem tem essa permissão ou descarte esta pendência.'},
 exclusao_nao_autorizada:{campo:null,orientacao:'Esta conta não tem permissão para excluir este registro. Peça a exclusão a quem tem essa permissão ou descarte esta pendência.'},
 status_crm_sem_permissao:{campo:'requerente.statusCRM',orientacao:'Mudar o status comercial desta ficha exige acesso ao CRM e permissão para editar o cadastro. Volte o status ao valor anterior ou peça a mudança a quem tem esse acesso.'},
 ficha_comercial_indisponivel:{campo:'requerente.statusCRM',orientacao:'O cartão desta ficha no CRM está arquivado, então o status comercial não pode ser copiado para ele. Volte o status ao valor anterior ou peça ao Comercial para reabrir o cartão.'},
 leitura_somente_propria:{campo:'lidaPor',orientacao:'Nesta notificação só a sua própria confirmação de leitura pode mudar. Descarte esta alteração; a notificação continua como está.'},
 arquivamento_so_diretoria:{campo:'extras.arquivamento',orientacao:'Somente a Diretoria pode arquivar ou restaurar cadastros. Peça a um diretor ou descarte esta alteração.'},
 valores_contrato_restritos:{campo:'comercial',orientacao:'Somente Diretoria, Comercial e Financeiro podem alterar os valores do contrato do cliente. Volte os valores ao que estavam ou peça a mudança a uma dessas áreas.'},
 confirmacao_matricula_restrita:{campo:'leiturasMatriculas',orientacao:'Somente Projetos ou a administração confirmam sugestões de matrícula. Peça a confirmação a essa equipe ou descarte esta alteração.'},
 registro_associado_sem_acesso:{campo:'entidade_id',orientacao:'Esta conta não tem acesso ao registro ligado a este evento ou conversa. Escolha outro registro associado ou deixe sem associação.'},
 entregavel_sem_acesso:{campo:null,orientacao:'Esta conta não é responsável pela etapa deste entregável. Peça a alteração ao responsável ou à gestão.'},
 entregavel_campos_restritos:{campo:'concluido',orientacao:'Quem é responsável pela etapa só pode marcar ou desmarcar o entregável. Para mudar outros dados, peça à gestão.'},
 etapa_sem_acesso:{campo:null,orientacao:'Esta conta não é responsável por esta etapa do plano. Peça a alteração ao responsável ou à gestão.'},
 etapa_campos_restritos:{campo:'status',orientacao:'Quem é responsável pela etapa só pode mudar o status e as observações. Para mudar outros dados, peça à gestão.'},
 meta_identidade_imutavel:{campo:'id',orientacao:'A identidade e a autoria da meta não podem mudar. Crie outra meta se precisar.'},
 meta_aprovacao_nao_autorizada:{campo:'status',orientacao:'Esta conta não pode aprovar a conclusão da meta. Envie a meta para aprovação em vez de concluí-la.'},
 meta_edicao_restrita:{campo:null,orientacao:'Somente a gestão ou o autor pode editar os dados desta meta. Peça a alteração a eles ou descarte esta pendência.'},
 meta_transicao_nao_autorizada:{campo:'status',orientacao:'Esta conta não pode levar a meta para este status. Escolha outro status ou peça à gestão.'},
 meta_responsaveis_por_atribuicao:{campo:'responsaveis',orientacao:'Os responsáveis da meta só mudam pela atribuição. Refaça a mudança pela tela da meta.'},
 checklist_identidade_invalida:{campo:'concluido_por',orientacao:'O item do checklist só pode ser marcado como concluído em seu próprio nome. Refaça a marcação.'},
 comentario_identidade_imutavel:{campo:'autor_id',orientacao:'A autoria do comentário não pode mudar. Escreva um novo comentário se precisar.'},
 arquivo_identidade_imutavel:{campo:'caminho_storage',orientacao:'O arquivo anexado não pode trocar de meta nem de autor. Envie um novo arquivo se precisar.'},
 // Fase 2, onda 1: regras do registro de validadores (src/validadores.js) que o
 // banco recusa sem nome de CHECK. Mesma chave e mesmo campo do validador, para a
 // recusa que chega do servidor (texto hoje, DETAIL depois) ter o nome que a tela usa.
 codigo_cliente_formato:{campo:'codigo',orientacao:'Use no código do cliente até 64 letras sem acento, números, hífens ou sublinhados, começando por letra ou número e sem espaços.'},
 evento_recorrencia_periodo:{campo:'recorrenciaAte',orientacao:'A data final da repetição deve ficar entre o dia do evento e dois anos depois. Escolha outra data final.'},
 evento_recorrencia_limite:{campo:'recorrenciaAte',orientacao:'A série passaria de 366 ocorrências. Escolha uma data final mais próxima.'},
 // PEND-18: código já usado por outro cliente (23505 do gatilho proteger_codigo, ou do
 // índice por município do BD-C3). Cadastro novo é renumerado sozinho uma vez
 // (codigo-cliente-reserva.js); nos outros casos a pessoa troca o código.
 codigo_cliente_repetido:{campo:'codigo',orientacao:'Este código já pertence a outro cliente. Abra a ficha, troque o código por um que ainda não exista e salve de novo.'},
 // PEND-19: CHECK de erp_eventos e "Recorrência inválida" de mutate (a tela oferecia "A cada 15 dias").
 erp_eventos_recorrencia_check:{campo:'recorrencia',orientacao:'O servidor não aceita esta repetição (por exemplo, "A cada 15 dias"). Escolha Não repete, Toda semana ou Todo mês.'},
});
// PEND-15: the server's stable key, read from DETAIL ({"regra":"…","campo":"…"}).
// Only the key is kept; DETAIL is never stored or shown. A key this client does
// not know is ignored, and the old text rules below still apply.
const chaveDoDetalhe=e=>{
 const d=e?.details??e?.detail;
 if(typeof d!=='string'||d.length>2000||d[0]!=='{')return null;
 try{const r=JSON.parse(d)?.regra;return typeof r==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(r)?r:null;}catch{return null;}
};
export const regraDoDetalhe=e=>{const r=chaveDoDetalhe(e);return r&&Object.hasOwn(REGRAS_VALIDACAO,r)?r:null;};
// "Pedido já utilizado para outra alteração": the server already holds a write
// made with this request id and another payload. Not a refusal of this request:
// its result is unknown. Key (new SQL), own code PEDUS, or the old text (P0001
// in integracao_gravar, PT409 in integracao_consultar_pedido).
const PEDIDO_JA_UTILIZADO=/^Pedido já utilizado para outra alteração/;
export function pedidoJaUtilizado(e){
 const vistos=new Set();
 while(e&&!vistos.has(e)){
  vistos.add(e);
  if(chaveDoDetalhe(e)==='pedido_ja_utilizado'||e.code==='PEDUS'||['P0001','PT409'].includes(e.code)&&typeof e.message==='string'&&PEDIDO_JA_UTILIZADO.test(e.message))return true;
  e=e.cause;
 }
 return false;
}
const P0001=[
 [/^Participante inválido/,'evento_participante_invalido'],
 [/^Reservas de ativos devem ser públicas/,'evento_reserva_publica'],
 [/^Somente a administração pode alterar cores/,'evento_cor_administracao'],
 [/^Identidade do registro não pode ser alterada/,'identidade_imutavel'],
 [/^Registro indisponível ou sem permissão/,'registro_indisponivel'],
 [/^Exclusão (não permitida nesta tabela|não autorizada)/,'exclusao_nao_permitida'],
 // erp_collab_private.mutate (tests/fixtures/chat-mutate-producao.sql), via integracao_gravar.
 [/^A recorrência deve terminar em até dois anos/,'evento_recorrencia_periodo'],
 [/^Limite de 366 ocorrências por série/,'evento_recorrencia_limite'],
 [/^Recorrência inválida/,'erp_eventos_recorrencia_check'],
 // PEND-19: a série de reserva com uma ocorrência sobre outra reserva (mutate confere antes de inserir).
 [/^O ativo já está reservado em uma das datas selecionadas/,'integracao_reserva_sem_sobreposicao'],
];
// 23514 levantada por gatilho, sem nome de CHECK (integracao_projetos_privado.proteger_codigo).
const SEM_RESTRICAO_23514=[
 [/^Use até 64 letras, números, hífens ou sublinhados no código/,'codigo_cliente_formato'],
];
// 23505 do mesmo gatilho (sem nome de restrição) e do índice único por município (BD-C3).
const SEM_RESTRICAO_23505=[
 [/^Este código já pertence a outro morador/,'codigo_cliente_repetido'],
];
const UNICAS_23505=Object.freeze({fin_receb_clientes_codigo_municipio_unico:'codigo_cliente_repetido'});
const nomeUnica=e=>typeof e.constraint==='string'?e.constraint:typeof e.message==='string'?e.message.match(/\bunique constraint "([a-z][a-z0-9_]{0,62})"/)?.[1]:null;
const nomeRestricao=e=>typeof e.constraint==='string'?e.constraint:typeof e.message==='string'?e.message.match(/\b(?:check|exclusion) constraint "([a-z][a-z0-9_]{0,62})"/)?.[1]:null;
// -> null | {codigo:'23514'|'23P01'|'23505'|'P0001', regra, campo, orientacao}; with a
// known DETAIL key (PEND-15), codigo is the refusal's own code (42501, 22023…).
export function regraDaFalha(e){
 const vistos=new Set();
 while(e&&!vistos.has(e)){
  vistos.add(e);
  const chave=regraDoDetalhe(e);
  if(chave)return {codigo:typeof e.code==='string'?e.code:null,regra:chave,...REGRAS_VALIDACAO[chave]};
  const nome=nomeRestricao(e);
  if((e.code==='23514'||e.code==='23P01')&&nome&&Object.hasOwn(REGRAS_VALIDACAO,nome))return {codigo:e.code,regra:nome,...REGRAS_VALIDACAO[nome]};
  if(e.code==='23514'&&!nome&&typeof e.message==='string'){
   const regra=SEM_RESTRICAO_23514.find(([re])=>re.test(e.message))?.[1];
   if(regra)return {codigo:'23514',regra,...REGRAS_VALIDACAO[regra]};
  }
  if(e.code==='23505'&&typeof e.message==='string'){
   const regra=Object.hasOwn(UNICAS_23505,nomeUnica(e)??'')?UNICAS_23505[nomeUnica(e)]:SEM_RESTRICAO_23505.find(([re])=>re.test(e.message))?.[1];
   if(regra)return {codigo:'23505',regra,...REGRAS_VALIDACAO[regra]};
  }
  if(e.code==='P0001'&&typeof e.message==='string'){
   const regra=P0001.find(([re])=>re.test(e.message))?.[1];
   if(regra)return {codigo:'P0001',regra,...REGRAS_VALIDACAO[regra]};
  }
  e=e.cause;
 }
 return null;
}
export const orientacaoRegra=regra=>typeof regra==='string'&&Object.hasOwn(REGRAS_VALIDACAO,regra)?REGRAS_VALIDACAO[regra].orientacao:null;

// Local authenticated UI only. Remote telemetry and exports keep their
// existing minimization. A rule can identify a table, not a row in a batch.
const tabelaPorRegra=Object.freeze({
 crm_lead_cpf_formato:'integracao_crm_cards',crm_negociacao_valida:'integracao_crm_cards',
 integracao_crm_cards_check:'integracao_crm_cards',integracao_crm_cards_status_check:'integracao_crm_cards',
 integracao_reserva_sem_sobreposicao:'erp_eventos',erp_eventos_recorrencia_check:'erp_eventos',
 ...Object.fromEntries(Object.keys(REGRAS_VALIDACAO).flatMap(regra=>{
  const tabela=/^(fin_receb_clientes|integracao_moradores|integracao_arquivos|integracao_auditoria|processos_kanban_historico|processos_kanban_observacoes|processos_kanban|profiles)_/.exec(regra)?.[1];
  return tabela?[[regra,tabela]]:[];
 }))
});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export function detalhesValidacaoLocal(item){
 if(item?.estado!=='bloqueado_validacao'&&item?.estado!=='bloqueado_conflito'||item.recibo)return null;
 const {regra,restricao,codigo}=item.erro||{}, chave=orientacaoRegra(regra)?regra:restricaoPermitida(restricao);
 if(!chave&&!['23514','23P01','P0001'].includes(codigo))return null;
 if(!chave)return {regra:null,campo:null,tabela:null,referencias:[]};
 const tabela=tabelaPorRegra[chave]||null;
 const candidatos=tabela?(item.payload||[]).filter(op=>op.table===tabela||tabela==='erp_eventos'&&op.action==='evento'):[];
 const referencias=[...new Set(candidatos.map(op=>op.key?.id??op.key?.registro_id??op.tempId).filter(uuid))].map(id=>id.slice(0,8));
 return {regra:chave,campo:REGRAS_VALIDACAO[chave].campo,tabela,referencias};
}
// Pure pre-checks for forms (A5). Each returns a list of problems
// {regra,campo,mensagem}; an empty list means the server rule is not violated.
const problema=(regra,extra={})=>({regra,campo:REGRAS_VALIDACAO[regra]?.campo??null,mensagem:REGRAS_VALIDACAO[regra]?.orientacao??'',...extra});
const instante=v=>typeof v==='string'||v instanceof Date?Date.parse(v instanceof Date?v.toISOString():v):NaN;
const ativo=e=>(e?.status??'ativo')==='ativo';

// Mirrors integracao_reserva_sem_sobreposicao: same agendaId, status 'ativo',
// half-open [inicio,fim). Only expanded occurrences present in `eventos` are checked.
export function validarSobreposicaoEvento(evento,eventos=[]){
 if(!evento?.agendaId||!ativo(evento))return [];
 const i=instante(evento.inicio),f=instante(evento.fim);
 if(!Number.isFinite(i)||!Number.isFinite(f))return [];
 if(f<i)return [{regra:'evento_intervalo_invalido',campo:'fim',mensagem:'O fim do evento deve ser posterior ao início.'}];
 const conflitos=(eventos||[]).filter(o=>o&&o.id!==evento.id&&o.agendaId===evento.agendaId&&ativo(o)&&instante(o.inicio)<f&&i<instante(o.fim)).map(o=>o.id);
 return conflitos.length?[problema('integracao_reserva_sem_sobreposicao',{conflitos})]:[];
}

// Event rules enforced by integracao_validar_evento (P0001) plus the overlap.
// `perfisAtivos`: ids (raw or erp_) of active profiles; omitted = not checked.
export function validarRegrasEvento(evento,{eventos=[],perfisAtivos,anterior,administrador=false}={}){
 const lista=[...validarSobreposicaoEvento(evento,eventos)];
 if(evento?.agendaId&&evento.publico===false)lista.push(problema('evento_reserva_publica'));
 if(perfisAtivos){
  const ativos=new Set([...perfisAtivos].map(x=>String(x).replace(/^erp_/,'')));
  const invalidos=(evento?.participantes||[]).filter(p=>!ativos.has(String(p).replace(/^erp_/,'')));
  if(invalidos.length)lista.push(problema('evento_participante_invalido',{participantes:invalidos}));
 }
 if(anterior&&!administrador&&anterior.cor!==evento?.cor)lista.push(problema('evento_cor_administracao'));
 return lista;
}

// Checks proven in the repository (fin_receb_clientes and processos_kanban).
// `processo`: morador (collection processos); `nucleo`: núcleo (processos_kanban).
// etapa_atual/prioridade lists live in the ERP schema: pass them to check.
export function validarRestricoesProcesso({processo,nucleo}={},{etapasProcesso,prioridades}={}){
 const lista=[];
 const c=processo?.comercial;
 if(c&&Object.hasOwn(c,'diaVencimento')){
  const dia=codificarNumeroFinanceiro('diaVencimento',c.diaVencimento);
  if(dia!==null&&!(Number.isInteger(dia)&&dia>=1&&dia<=31))lista.push(problema('fin_receb_clientes_dia_vencimento_check'));
 }
 if(c&&Object.hasOwn(c,'parcelas')){
  const n=codificarNumeroFinanceiro('parcelas',c.parcelas);
  if(n!==null&&!(Number.isFinite(n)&&n>0))lista.push(problema('fin_receb_clientes_numero_parcelas_check'));
 }
 if(nucleo){
  if(nucleo.etapaPrefeitura&&!ETAPAS_PREFEITURA.includes(nucleo.etapaPrefeitura))lista.push(problema('processos_kanban_etapa_prefeitura_check'));
  if(etapasProcesso&&nucleo.etapaProcesso!=null&&!etapasProcesso.includes(nucleo.etapaProcesso))lista.push(problema('processos_kanban_etapa_atual_check'));
  if(prioridades&&nucleo.prioridade!=null&&!prioridades.includes(nucleo.prioridade))lista.push(problema('processos_kanban_prioridade_check'));
  if((nucleo.historicoEtapas||[]).some(h=>h&&h.fluxo!=null&&!FLUXOS_HISTORICO.includes(h.fluxo)))lista.push(problema('processos_kanban_historico_fluxo_check'));
 }
 return lista;
}
