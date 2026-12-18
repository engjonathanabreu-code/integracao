// O endereço comum continua na ficha. Apenas a exceção vai junto com a pessoa,
// seguindo os mesmos IDs, permissões e o mesmo pedido de gravação do cadastro.
export const CAMPOS_ENDERECO = ['logradouro','numero','complemento','bairro','localidade','municipio','uf','cep'];
export function temEnderecoIndividual(pessoa) {
 const e = pessoa?.enderecoResidencial;
 return !!e && CAMPOS_ENDERECO.some(k => typeof e[k] === 'string' && e[k].trim() !== '');
}
export const enderecoResidencialDe = (ficha, pessoa) =>
 (temEnderecoIndividual(pessoa) ? pessoa.enderecoResidencial : ficha?.endereco) || {};

// Sem exceções para o casal, mantenha o texto coletivo dos cadastros antigos.
// Endereço próprio incompleto não deve misturar campos com o endereço comum.
export function complementoResidencial(ficha, pessoa, conjuge, formatar) {
 const primeiro = enderecoResidencialDe(ficha, pessoa);
 if (!conjuge) return formatar(primeiro, false, pessoa?.sexo);
 const segundo = enderecoResidencialDe(ficha, conjuge);
 if (CAMPOS_ENDERECO.every(k => String(primeiro[k] ?? '').trim() === String(segundo[k] ?? '').trim())) {
  return formatar(primeiro, true, '');
 }
 return `cada qual em seu endereço: ${pessoa.nome} (${formatar(primeiro, false, pessoa.sexo)}) e ${conjuge.nome} (${formatar(segundo, false, conjuge.sexo)})`;
}
