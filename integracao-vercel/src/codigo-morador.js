export const normalizarCodigoMorador = valor => String(valor ?? '').trim().toUpperCase();
const identidade = valor => String(valor ?? '').trim().toLowerCase();
const mesmoMorador = (p, atual) => {
  const ids = typeof atual === 'object' && atual ? [atual.id, atual.financeiroRef] : [atual];
  return [p.id, p.financeiroRef].some(id => identidade(id) && ids.some(outro => identidade(outro) === identidade(id)));
};
export function erroCodigoMorador(codigo, processos, idAtual) {
  const valor = normalizarCodigoMorador(codigo);
  if (!valor) return 'Informe o código do cliente.';
  if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(valor)) return 'Use até 64 letras, números, hífens ou sublinhados no código.';
  if (processos.some(p => !mesmoMorador(p, idAtual) && normalizarCodigoMorador(p.codigo) === valor)) return 'Este código já pertence a outro cliente.';
  return '';
}
// Keep legacy safe numbers and serialize larger integers as exact decimal strings.
function numeroSerializavel(numero) {
  return numero <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(numero) : numero.toString();
}

export function proximoNumeroMorador(processos, remessaId) {
  let maior = 0n;
  for (const p of processos) {
    if (p.remessaId !== remessaId) continue;
    const armazenado = p.numeroCliente;
    const exato = typeof armazenado === 'string' && /^\d+$/.test(armazenado) && BigInt(armazenado) > 0n
      ? armazenado
      : Number.isSafeInteger(armazenado) && armazenado > 0 ? armazenado : null;
    const trecho = String(p.codigo ?? '').split('_')[1] || p.codigo || '';
    const digitos = String(trecho).replace(/\D/g, '');
    const numero = BigInt(exato ?? (digitos || '0'));
    if (numero > maior) maior = numero;
  }
  return numeroSerializavel(maior + 1n);
}

export function numeroDoCodigoMorador(codigo) {
  const sufixo = String(codigo ?? '').match(/(\d+)$/)?.[1];
  return numeroSerializavel(BigInt(sufixo || '0'));
}

export function resolverCodigoMorador({ atual, rascunho, processos }) {
  // Vincular ou mover entre remessas não é uma solicitação para renumerar.
  if (normalizarCodigoMorador(rascunho.codigo) === normalizarCodigoMorador(atual.codigo)) return null;
  const codigo = normalizarCodigoMorador(rascunho.codigo);
  const erro = erroCodigoMorador(codigo, processos, atual);
  if (erro) throw new Error(erro);
  const numeroCliente = numeroDoCodigoMorador(codigo);
  return { codigo, numeroCliente };
}

// Próximo número cujo código ainda não pertence a nenhum morador. O número
// seguinte ao maior da remessa pode gerar um código já usado (outra remessa com
// o mesmo prefixo, código editado à mão): nesse caso segue até achar um livre.
export function proximoNumeroLivreMorador(processos, remessaId, montarCodigo) {
  const usados = new Set(processos.map(p => normalizarCodigoMorador(p.codigo)));
  let numero = BigInt(proximoNumeroMorador(processos, remessaId));
  for (let i = 0; i <= processos.length && usados.has(normalizarCodigoMorador(montarCodigo(numeroSerializavel(numero)))); i++) numero += 1n;
  return numeroSerializavel(numero);
}

// O código é calculado quando o formulário abre; até a gravação outro cadastro
// (deste aparelho ou vindo da sincronização) pode ter ocupado o mesmo código.
// Refaz a conta na hora de gravar: mantém o código se continua livre, senão
// devolve o próximo livre. Não altera `novo` nem `processos`.
export function codigoMoradorAoGravar(novo, processos, montarCodigo) {
  const outros = processos.filter(p => p !== novo && !mesmoMorador(p, novo));
  const codigo = normalizarCodigoMorador(novo.codigo);
  if (codigo && !outros.some(p => normalizarCodigoMorador(p.codigo) === codigo)) return { codigo: novo.codigo, numeroCliente: novo.numeroCliente, mudou: false };
  const numeroCliente = proximoNumeroLivreMorador(outros, novo.remessaId, montarCodigo);
  return { codigo: montarCodigo(numeroCliente), numeroCliente, mudou: true };
}

// BD-C3: o banco recusa código repetido (gatilho em fin_receb_clientes e, depois
// de corrigidos os casos antigos, índice único por município). Antes de gravar um
// código editado na ficha, a tela confere no servidor só o código digitado e avisa
// onde ele já está em uso. `lerTabela(tabela, campos, filtro)` é a leitura
// compartilhada (dados-compartilhados.js). O ilike traz também variações de
// maiúsculas; a comparação exata é feita aqui, com a mesma normalização do banco.
export async function consultarCodigoNoServidor(codigo, lerTabela) {
  const valor = normalizarCodigoMorador(codigo);
  if (!valor || !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(valor)) return [];
  const linhas = await lerTabela('fin_receb_clientes', 'id,codigo,municipio_id,remessa_id', `&codigo=ilike.${encodeURIComponent(valor)}`);
  return (linhas || []).filter(c => normalizarCodigoMorador(c.codigo) === valor)
    .map(c => ({ id: c.id, financeiroRef: c.id, codigo: c.codigo, municipioId: c.municipio_id, remessaId: c.remessa_id }));
}

// Outros clientes com o mesmo código, sem contar o próprio (pela ficha ou pelo
// Financeiro). Os do mesmo município vêm primeiro.
export function outrosComCodigo(registros, atual, codigo, municipioId) {
  const valor = normalizarCodigoMorador(codigo);
  if (!valor) return [];
  const vistos = new Set();
  return (registros || []).filter(r => {
    if (!r || normalizarCodigoMorador(r.codigo) !== valor || mesmoMorador(r, atual)) return false;
    const chave = identidade(r.financeiroRef || r.id);
    if (vistos.has(chave)) return false;
    vistos.add(chave); return true;
  }).sort((a, b) => Number(b.municipioId === municipioId) - Number(a.municipioId === municipioId));
}

export function mensagemCodigoRepetido(outros, municipioId, onde = () => '') {
  if (!outros?.length) return '';
  const o = outros[0];
  const local = o.municipioId === municipioId ? 'neste município' : `em ${onde(o) || 'outro município'}`;
  return `O código ${normalizarCodigoMorador(o.codigo)} já é usado por outro cliente ${local}${onde(o) && o.municipioId === municipioId ? ` (${onde(o)})` : ''}. Escolha outro código.`;
}
