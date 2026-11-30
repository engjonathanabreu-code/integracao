// CPF ou CNPJ já usado em outro cadastro, em qualquer remessa ou município
// (EDI-C6 na ficha, COD-C4 no Novo morador). Parte dos casos é legítima (a mesma
// pessoa com dois lotes), por isso a regra pede confirmação em vez de recusar.

const digitos = v => String(v ?? '').replace(/\D/g, '');

export const tipoDocumento = v => (digitos(v).length === 14 ? 'CNPJ' : 'CPF');

// Formas em que o documento pode estar gravado: só dígitos ou com a máscara.
export function variantesDocumento(v) {
  const d = digitos(v);
  if (d.length === 11) return [d, `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`];
  if (d.length === 14) return [d, `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`];
  return [];
}

const mesmoCadastro = (a, b) => [a?.id, a?.financeiroRef].filter(Boolean).some(x => x === b?.id || x === b?.financeiroRef);

// Outros cadastros com o mesmo documento. `registros` no formato
// {id, financeiroRef, codigo, nome, municipioId, remessaId, documento}.
export function outrosComDocumento(registros, atual, documento) {
  const alvo = digitos(documento);
  if (alvo.length !== 11 && alvo.length !== 14) return [];
  const vistos = [], saida = [];
  for (const r of registros || []) {
    if (!r || digitos(r.documento) !== alvo || mesmoCadastro(r, atual)) continue;
    if (vistos.some(v => mesmoCadastro(v, r))) continue;
    vistos.push(r); saida.push(r);
  }
  return saida.sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
}

// Fichas já carregadas neste aparelho (as do resumo não trazem documento).
export function registrosLocais(processos) {
  return (processos || []).filter(p => !p?._resumo).map(p => ({ id: p.id, financeiroRef: p.financeiroRef, codigo: p.codigo, nome: p.requerente?.nome || '', municipioId: p.municipioId, remessaId: p.remessaId,
    documento: digitos(p.requerente?.cpf).length === 11 ? p.requerente.cpf : p.requerente?.cnpj || p.requerente?.cpf || '' }));
}

// Consulta pontual no servidor, só pelo documento digitado: não baixa a lista de CPFs.
// `lerTabela(tabela, campos, filtro)` é a leitura compartilhada (dados-compartilhados.js).
export async function consultarDocumentoNoServidor(documento, lerTabela) {
  const variantes = variantesDocumento(documento);
  if (!variantes.length) return [];
  const lista = encodeURIComponent(`(${variantes.map(v => `"${v}"`).join(',')})`);
  const campoJson = tipoDocumento(documento) === 'CNPJ' ? 'cnpj' : 'cpf';
  const [clientes, fichas] = await Promise.all([
    lerTabela('fin_receb_clientes', 'id,nome,codigo,municipio_id,remessa_id,cpf_cnpj', `&cpf_cnpj=in.${lista}`),
    lerTabela('integracao_moradores', `registro_id,referencia_id,nome:dados->requerente->>nome,codigo:dados->>codigo,municipioId:dados->>municipioId,remessaId:dados->>remessaId,documento:dados->requerente->>${campoJson}`, `&colecao=eq.processos&dados->requerente->>${campoJson}=in.${lista}`),
  ]);
  return [
    ...clientes.map(c => ({ id: c.id, financeiroRef: c.id, codigo: c.codigo, nome: c.nome, municipioId: c.municipio_id, remessaId: c.remessa_id, documento: c.cpf_cnpj })),
    ...fichas.map(e => ({ id: e.registro_id, financeiroRef: e.referencia_id || undefined, codigo: e.codigo, nome: e.nome, municipioId: e.municipioId, remessaId: e.remessaId, documento: e.documento })),
  ];
}

// Texto curto de cada cadastro encontrado: "CAM_012 Maria (Camboriú, Remessa 2)".
export function descreverCadastros(outros, onde = () => '', limite = 3) {
  const nomes = outros.slice(0, limite).map(o => `${o.codigo || 'sem código'} ${o.nome || 'sem nome'}${onde(o) ? ` (${onde(o)})` : ''}`);
  return `${nomes.join('; ')}${outros.length > limite ? ` e mais ${outros.length - limite}` : ''}`;
}

// Pergunta no formato do ModalConfirmar, para a ficha.
export function confirmacaoDocumentoRepetido(outros, documento, onde) {
  if (!outros?.length) return null;
  const tipo = tipoDocumento(documento);
  return {
    titulo: `${tipo} já usado em outro cadastro`,
    texto: `Este ${tipo} também está em ${descreverCadastros(outros, onde)}. Pode ser a mesma pessoa com outro lote; se for erro de digitação, volte e corrija.`,
    rotuloBotao: 'Salvar mesmo assim',
  };
}
