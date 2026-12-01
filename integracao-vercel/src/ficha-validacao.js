// Conferências de digitação da ficha do cliente que impedem salvar (EDI-C5).
//
// Só bloqueiam valores digitados nesta edição: um valor antigo, já gravado
// assim, continua aparecendo em vermelho no campo, mas não impede salvar outra
// alteração (quem edita pode nem ter permissão para corrigir aquele campo).

import { erroStatusFicha } from './crm-regras.js';

const so = v => String(v ?? '').replace(/\D/g, '');
const texto = v => String(v ?? '').trim();

// Telefone aceita dígitos e os separadores usuais; letras ou menos de 8 dígitos são erro.
export const telefoneValido = v => !texto(v) || (/^[\d\s()+\-./]+$/.test(texto(v)) && so(v).length >= 8);
export const emailValido = v => !texto(v) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(texto(v));
export const nascimentoValido = (v, hojeISO) => !texto(v) || !hojeISO || texto(v).slice(0, 10) <= hojeISO;

export const MENSAGEM_TELEFONE = 'Use só números, espaços, parênteses e hífen (mínimo de 8 dígitos).';
export const MENSAGEM_EMAIL = 'E-mail inválido. Confira o @ e o domínio.';

// Pessoas da ficha, com o caminho de cada uma no rascunho e como ela é chamada na mensagem.
function pessoasDaFicha(ficha) {
  const lista = [{ pessoa: ficha?.requerente, de: 'do requerente', chave: ['requerente'] }, { pessoa: ficha?.conjuge, de: 'do cônjuge', chave: ['conjuge'] }];
  for (const c of ficha?.corequerentes || []) {
    const nome = c?.pessoa?.nome || 'outro requerente';
    lista.push({ pessoa: c?.pessoa, de: `de ${nome}`, chave: ['corequerentes', c?.id, 'pessoa'] });
    lista.push({ pessoa: c?.conjuge, de: `do cônjuge de ${nome}`, chave: ['corequerentes', c?.id, 'conjuge'] });
  }
  for (const o of ficha?.ocupantes || []) lista.push({ pessoa: o?.pessoa, de: `de ${o?.pessoa?.nome || 'ocupante'}`, chave: ['ocupantes', o?.id, 'pessoa'] });
  return lista;
}
function pessoaSalva(salvo, chave) {
  if (chave.length === 1) return salvo?.[chave[0]];
  const item = (salvo?.[chave[0]] || []).find(x => x?.id === chave[1]);
  return item?.[chave[2]];
}

// Lista no formato do aviso do Salvar ("Telefone do requerente", ...).
export function errosDigitacaoFicha(rascunho, salvo, hojeISO) {
  const erros = [];
  for (const { pessoa, de, chave } of pessoasDaFicha(rascunho)) {
    if (!pessoa) continue;
    const antes = pessoaSalva(salvo, chave) || {};
    const novo = campo => texto(pessoa[campo]) !== texto(antes[campo]);
    if (novo('nascimento') && !nascimentoValido(pessoa.nascimento, hojeISO)) erros.push(`Data de nascimento ${de}, que está no futuro`);
    if (novo('telefone') && !telefoneValido(pessoa.telefone)) erros.push(`Telefone ${de}`);
    if (novo('email') && !emailValido(pessoa.email)) erros.push(`E-mail ${de}`);
    // PEND-01: o cartão do CRM só aceita os cinco status; um valor fora deles derrubaria a gravação da ficha inteira.
    const status = erroStatusFicha(pessoa.statusCRM, antes.statusCRM, chave.length === 1 && chave[0] === 'requerente');
    if (status) erros.push(`Status do cliente ${de}, ${status}`);
  }
  return erros;
}
