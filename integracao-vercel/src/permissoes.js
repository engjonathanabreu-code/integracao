import {acaoPermitida} from './permissoes-contrato.js';
export const SETORES = {
  diretoria: { nome: "Diretoria", descricao: "Acesso total, como administrador" },
  comercial: { nome: "Comercial", descricao: "Mobilização, contrato e análise documental" },
  topografia: { nome: "Topografia", descricao: "Topografia, levantamento de campo e memorial" },
  projeto: { nome: "Projeto", descricao: "Projeto de REURB e PRF" },
  posprotocolo: { nome: "Pós-protocolo", descricao: "Prefeitura, CRF e matrícula" },
  juridico: { nome: "Jurídico", descricao: "Análise jurídica, contratos e devolutivas" },
  financeiro: { nome: "Financeiro", descricao: "Clientes, planos de trabalho, calendário, chat e gestão financeira" },
  consulta: { nome: "Consulta", descricao: "Só visualiza" },
};
export const FUNCOES = ["Diretor", "Coordenador", "Analista", "Técnico", "Advogado", "Assistente", "Estagiário"];
// ERP Administrador is mapped to the application's Diretor role at login.
// A locally edited function/sector must never override the canonical ERP type.
export function podeUsarAgentes(usuario) {
  if (!usuario || usuario.ativo === false) return false;
  if (usuario.tipoERP) return ['Administrador', 'Diretor Técnico', 'Diretor de Projetos', 'Diretor de Projeto'].includes(usuario.tipoERP);
  return usuario.funcao === 'Diretor';
}
export const SETOR_DA_ETAPA = { mobilizacao: "comercial", contrato: "comercial", documental: "comercial", topografia: "topografia", projeto: "projeto", prefeitura: "posprotocolo", crf: "posprotocolo" };
export function permissoes(u) {
  const s = u?.setor || "consulta";
  const dir = s === "diretoria";
  // O setor canônico pode diferir do tipo ERP. Só estas novas capacidades usam
  // o setor Projetos adicional; isso não amplia etapas ou memorial individual.
  const projetos = s === "projeto" || [u?.tipoERP,u?.setorERP].some(v => ['projeto','projetos'].includes(String(v || '').trim().toLowerCase()));
  const tipoERP = String(u?.tipoERP || '').trim().toLowerCase();
  const setorERP = String(u?.setorERP || '').trim().toLowerCase();
  const ativo = Boolean(u && u.ativo !== false);
  const perfilCanonico = Boolean(u?.erpRef || u?.origem === 'ERP' || tipoERP || setorERP);
  const diretorERP = ['diretor técnico','diretor de projetos','diretor de projeto'].includes(tipoERP);
  const financeiro = ativo && (perfilCanonico
    ? tipoERP === 'administrador' || (!diretorERP && (tipoERP === 'financeiro' || setorERP === 'financeiro'))
    : s === 'financeiro');
  const financeiroResumo = financeiro || (ativo && (perfilCanonico ? diretorERP : dir));
  return {
    setor: s, diretor: dir, nome: SETORES[s]?.nome || "Consulta",
    // EDI-C1: o setor de consulta (inclui tipos do ERP sem setor próprio) só lê a ficha.
    editarClientes: !!u && u.ativo !== false && s !== "consulta",
    editarEstrutura: !!u && u.ativo !== false,
    criarNucleosRemessas: !!u && u.ativo !== false,
    criarMoradores: !!u && u.ativo !== false,
    financeiro, financeiroResumo,
    planos: acaoPermitida(u,"planos","editar",dir || s === "comercial" || s === "financeiro"),
    criarPlanos: acaoPermitida(u,"planos","criar",dir || s === "comercial" || s === "financeiro"),
    acao: (recurso,acao,herdado=true) => acaoPermitida(u,recurso,acao,herdado),
    verCPF: s === "financeiro" || dir || s === "comercial" || s === "projeto",
    cadastro: s === "financeiro" || dir || s === "comercial",
    social: dir || s === "comercial",
    imovel: dir || s === "comercial" || s === "topografia",
    validarDocs: dir || s === "comercial",
    juridico: dir || s === "juridico",
    forcarValidacao: dir,
    situacao: dir || s === "comercial",
    estrutura: dir || s === "comercial",
    criterio: dir || s === "comercial",
    nucleos: dir,
    campo: dir || s === "topografia",
    mapaNucleo: acaoPermitida(u,"nucleos","editar",dir || ["comercial","topografia"].includes(s) || projetos),
    importacaoGeografica: acaoPermitida(u,"nucleos","editar",dir || s === "topografia" || projetos),
    memorialNucleo: acaoPermitida(u,"nucleos","editar",dir || s === "topografia" || projetos),
    areaUnidade: acaoPermitida(u,"clientes","editar",dir || s === "topografia" || projetos),
    loteQuadraUnidade: acaoPermitida(u,"clientes","editar",dir || projetos),
    campoOffline: !!u,
    prf: dir || s === "projeto",
    modeloPRF: dir || s === "projeto",
    config: dir, importar: dir, usuarios: dir,
    etapa: (etapaId) => dir || SETOR_DA_ETAPA[etapaId] === s,
    secao: (setorSecao) => dir || setorSecao === s,
  };
}

// Setor de cada tipo de perfil do ERP no modo compartilhado; o servidor usa o mesmo mapa para conferir permissões.
export const SETOR_POR_TIPO_PERFIL = { Administrador:'diretoria', 'Diretor Técnico':'diretoria', 'Diretor de Projetos':'diretoria', Financeiro:'financeiro', Comercial:'comercial', Atendimentos:'comercial', Topografia:'topografia', Projetos:'projeto', 'Pós-protocolo':'posprotocolo', 'Jurídico':'juridico' };
// PEND-20 (decisão D5): o setor do usuário é editado no Integração e gravado em
// profiles.setor com estes rótulos, os mesmos que as funções do banco já comparam
// (Financeiro, Projetos, Topografia, Pós-protocolo, Jurídico). Diretoria vem só do tipo.
export const ROTULO_PERFIL_POR_SETOR = { diretoria:'Diretoria', comercial:'Comercial', topografia:'Topografia', projeto:'Projetos', posprotocolo:'Pós-protocolo', juridico:'Jurídico', financeiro:'Financeiro', consulta:'Consulta' };
export const rotuloPerfilDoSetor = setor => ROTULO_PERFIL_POR_SETOR[setor] ?? null;
const SETOR_DO_ROTULO = { comercial:'comercial', atendimentos:'comercial', topografia:'topografia', projeto:'projeto', projetos:'projeto', posprotocolo:'posprotocolo', juridico:'juridico', financeiro:'financeiro', consulta:'consulta' };
// Rótulo de profiles.setor → setor do Integração; null quando não é um setor (Administrador, Marketing, vazio…).
export const setorDoRotuloPerfil = rotulo => SETOR_DO_ROTULO[String(rotulo || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_-]/g, '')] || null;
// Diretoria pelo tipo; depois o setor gravado no perfil; sem setor reconhecido, o tipo
// (Financeiro também pelo tipo). Mesma regra de public.integracao_setor_do_perfil (PEND-20).
export function setorDoPerfilERP(perfil, mapa) {
  const original = mapa[perfil.tipo] || 'consulta';
  if (original === 'diretoria') return original;
  const doPerfil = setorDoRotuloPerfil(perfil.setor);
  if (doPerfil) return doPerfil;
  return String(perfil.tipo || '').trim().toLowerCase() === 'financeiro' ? 'financeiro' : original;
}
