// IA-C4: registro do que a IA sugeriu para o cadastro e do que a pessoa aceitou ao salvar.
// Funções puras; o registro vai junto da entrada de histórico "Cadastro alterado".
const texto = v => (v === undefined || v === null ? '' : String(v));
const igual = (a, b) => texto(a).trim().replace(/\s+/g, ' ').toLowerCase() === texto(b).trim().replace(/\s+/g, ' ').toLowerCase();
const documento = path => /(^|\.)(cpf|cnpj)$/.test(String(path || ''));
// CPF e CNPJ entram no histórico só com os dois últimos dígitos à vista.
export function mascararDocumento(valor) {
  const s = texto(valor), total = s.replace(/\D/g, '').length;
  let vistos = 0;
  return s.replace(/\d/g, d => (++vistos > total - 2 ? d : '*'));
}
// Acrescenta as sugestões levadas ao cadastro. Uma segunda sugestão para o mesmo campo
// atualiza o valor sugerido e mantém o valor anterior original.
export function anotarSugestoesIA(registro, linhas) {
  const novo = { ...(registro || {}) };
  for (const l of linhas || []) {
    if (!l?.path) continue;
    novo[l.path] = { rot: texto(l.rot) || l.path, anterior: novo[l.path] ? novo[l.path].anterior : texto(l.atual), sugerido: texto(l.sugerido) };
  }
  return novo;
}
// Lista para o histórico: campo, valor anterior, sugerido pela IA, aceito (o que foi salvo) e o resultado.
export function resumoSugestoesIA(registro, valorSalvo) {
  return Object.entries(registro || {}).map(([path, s]) => {
    const aceito = texto(valorSalvo(path));
    const resultado = igual(aceito, s.sugerido) ? 'aceito' : igual(aceito, s.anterior) ? 'recusado' : 'editado';
    const mostrar = documento(path) ? mascararDocumento : texto;
    return { campo: s.rot, path, anterior: mostrar(s.anterior), sugerido: mostrar(s.sugerido), aceito: mostrar(aceito), resultado };
  });
}
export function contagemSugestoesIA(lista) {
  const n = r => (lista || []).filter(x => x.resultado === r).length;
  const partes = [[n('aceito'), 'aceita(s)'], [n('editado'), 'editada(s)'], [n('recusado'), 'recusada(s)']].filter(([q]) => q).map(([q, r]) => `${q} ${r}`);
  return partes.length ? `Sugestões da IA: ${partes.join(', ')}` : '';
}
