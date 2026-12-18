// As exceções pertencem ao ID da unidade, nunca ao requerente ou à letra do lote.
import {CAMPOS_ENDERECO} from './endereco-requerente.js';
import {conciliarEdicoes} from './concorrencia.js';

export function temEnderecoDaUnidade(unidade) {
  const endereco = unidade?.enderecoImovel;
  return !!endereco && CAMPOS_ENDERECO.some(campo => typeof endereco[campo] === 'string' && endereco[campo].trim() !== '');
}

export function enderecoDaUnidade(ficha, unidade) {
  return (temEnderecoDaUnidade(unidade) ? unidade.enderecoImovel : ficha?.enderecoImovel) || {};
}

// Um campo aberto e esvaziado não cria alteração nem fila. Se já havia
// exceção salva, abrir mão dela grava null para voltar ao endereço comum.
export function editarEnderecoDaUnidade(unidade, original, campo, valor) {
  const enderecoImovel = campo ? { ...unidade.enderecoImovel, [campo]: valor } : null;
  if (temEnderecoDaUnidade({enderecoImovel})) return { ...unidade, enderecoImovel };
  if (temEnderecoDaUnidade(original)) return { ...unidade, enderecoImovel: null };
  const {enderecoImovel: _vazio, ...semEndereco} = unidade;
  return Object.hasOwn(original || {}, 'enderecoImovel')
    ? { ...semEndereco, enderecoImovel: original.enderecoImovel }
    : semEndereco;
}

export function conciliarEnderecoDaUnidade(antes, editado, atual) {
  const {dados, conflitos} = conciliarEdicoes(antes ?? undefined, editado ?? undefined, atual ?? undefined);
  if (conflitos.length) throw new Error("O endereço desta unidade foi alterado em outra sessão. Reabra o cadastro para conferir antes de salvar.");
  return dados ?? null;
}
