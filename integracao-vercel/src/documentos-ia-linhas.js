// Sugestões da IA para o cadastro, campo a campo (pedido do dono de 03/12/2026: a
// leitura de documentos estava em 4/10, com naturalidade vinda do comprovante de
// posse). Três regras, todas puras:
// 1. Cada tipo de documento só sugere os campos que ele comprova. Naturalidade,
//    filiação, nascimento e RG vêm de identidade ou certidão, nunca de contrato,
//    declaração ou conta. Documento de posse não sugere dado de pessoa.
// 2. Endereço lido em documento de posse é o endereço do imóvel, não o de residência.
// 3. Outras pessoas lidas no mesmo arquivo (o cônjuge na certidão de casamento) vão
//    para a pessoa certa do cadastro; filhos, vendedores e testemunhas ficam de fora.
import { destinoDocumento } from './documentos-pessoas.js';
import { marcarPlausibilidade } from './documentos-ia-plausibilidade.js';

const IDENTIFICACAO = ['nome', 'cpf', 'rg', 'rgOrgao', 'rgUf', 'nascimento', 'mae', 'pai', 'naturalidade', 'nacionalidade', 'sexo'];
const ENDERECO = ['logradouro', 'numero', 'bairro', 'municipio', 'uf', 'cep'];
const POSSE = ['area', 'historicoPosse', ...ENDERECO];
const RENDA = ['profissao', 'renda', 'empregador'];
export const CAMPOS_POR_TIPO = Object.freeze({
  identidade: IDENTIFICACAO,
  identidade_conjuge: IDENTIFICACAO,
  estado_civil: ['nome', 'cpf', 'nascimento', 'mae', 'pai', 'naturalidade', 'nacionalidade', 'sexo', 'estadoCivil', 'regimeBens', 'dataUniao', 'dataSeparacao', 'nomeConjuge'],
  comp_residencia: ENDERECO,
  comp_renda: ['cpf', ...RENDA],
  comp_posse: POSSE,
  matricula_origem: POSSE,
});
export const TIPOS_POSSE = Object.freeze(['comp_posse', 'matricula_origem']);

// null: sem tipo (chamadas antigas), sem filtro. Tipos criados nas regras seguem a
// categoria; "outro" e tipos desconhecidos não sugerem nada.
export function camposPermitidos(tipo, categorias = {}) {
  if (tipo === undefined || tipo === null) return null;
  if (CAMPOS_POR_TIPO[tipo]) return CAMPOS_POR_TIPO[tipo];
  const c = categorias?.[tipo];
  return c === 'posse' ? POSSE : c === 'pessoal' ? RENDA : [];
}
const ehPosse = (tipo, categorias) => TIPOS_POSSE.includes(tipo) || (!CAMPOS_POR_TIPO[tipo] && categorias?.[tipo] === 'posse');

const normalizar = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const digitos = v => String(v ?? '').replace(/\D/g, '');
const preenchido = v => v !== undefined && v !== null && String(v).trim() !== '';
const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const PAPEIS_OUTRAS = ['conjuge', 'corequerente', 'ocupante', 'outro_familiar', 'terceiro'];

// Pessoas além da principal, já limpas: só objetos com papel conhecido e campos em texto.
export function outrasPessoasLidas(res) {
  return (Array.isArray(res?.outrasPessoas) ? res.outrasPessoas : []).filter(p => p && typeof p === 'object' && !Array.isArray(p) && PAPEIS_OUTRAS.includes(p.papel))
    .map(p => {
      const campos = p.campos && typeof p.campos === 'object' && !Array.isArray(p.campos) ? Object.fromEntries(Object.entries(p.campos).filter(([, v]) => typeof v === 'string' || Number.isFinite(v))) : {};
      for (const k of ['nome', 'cpf']) if (typeof p[k] === 'string' && p[k].trim() && !preenchido(campos[k])) campos[k] = p[k];
      return { papel: p.papel, campos };
    });
}

function linhasDaPessoa(campos, destino, rascunho, { mapa, permitidos, posse, soPessoa, comPessoaId }) {
  const linhas = [];
  Object.entries(campos || {}).forEach(([k, bruto]) => {
    const m = mapa[k];
    if (!m || !preenchido(bruto) || (permitidos && !permitidos.includes(k))) return;
    if (m.path && (soPessoa || !['requerente', 'conjuge'].includes(destino.id))) return;
    // Nome do cônjuge só vale lido no documento do requerente (no do cônjuge, ele é o próprio requerente).
    if (k === 'nomeConjuge' && destino.id !== 'requerente') return;
    const path = m.path ? (posse ? m.path.replace(/^endereco\./, 'enderecoImovel.') : m.path) : `${destino.path}.${m.campo}`;
    const sugerido = m.fmt ? m.fmt(bruto) : String(bruto).trim();
    if (!sugerido) return;
    const atual = String(getPath(rascunho, path) ?? '');
    const igual = k === 'cpf' ? digitos(atual) === digitos(sugerido) : normalizar(atual) === normalizar(sugerido);
    if (igual) return;
    const rot = m.path ? (path.startsWith('enderecoImovel.') ? `${m.rot} (endereço do imóvel)` : m.rot) : `${m.rot} (${destino.papel}: ${destino.pessoa?.nome || 'a preencher'})`;
    linhas.push({ path, rot, atual, sugerido, ...(!m.path && comPessoaId ? { pessoaId: destino.id, campoPessoa: m.campo } : {}), diverge: atual !== '', cpf: k === 'cpf' });
  });
  return linhas;
}

export function montarLinhasDocumento(res, rascunho, pessoaEscolhida = '', { mapa = {}, categorias = {}, hoje } = {}) {
  const destino = destinoDocumento(res, rascunho, pessoaEscolhida);
  if (!destino) return [];
  const permitidos = camposPermitidos(res.tipo, categorias), posse = ehPosse(res.tipo, categorias);
  const linhas = linhasDaPessoa(res.campos, destino, rascunho, { mapa, permitidos, posse, comPessoaId: true });
  const usados = new Set([destino.id]);
  for (const outra of outrasPessoasLidas(res)) {
    if (outra.papel === 'terceiro' || outra.papel === 'outro_familiar') continue;
    let alvo = destinoDocumento({ pessoa: outra.papel, campos: outra.campos }, rascunho), comPessoaId = true;
    // Cônjuge lido na certidão do requerente e ainda sem nome no cadastro.
    if (!alvo && outra.papel === 'conjuge' && destino.id === 'requerente' && !preenchido(rascunho?.conjuge?.nome)) {
      alvo = { id: 'conjuge', papel: 'conjuge', path: 'conjuge', pessoa: rascunho?.conjuge || {} }; comPessoaId = false;
    }
    if (!alvo || usados.has(alvo.id)) continue;
    usados.add(alvo.id);
    const sem = linhasDaPessoa(outra.campos, alvo, rascunho, { mapa, permitidos: (permitidos || Object.keys(mapa)).filter(k => k !== 'nomeConjuge'), posse, soPessoa: true, comPessoaId });
    linhas.push(...sem);
  }
  const vistos = new Set();
  return marcarPlausibilidade(linhas.filter(l => !vistos.has(l.path) && vistos.add(l.path)), hoje);
}
