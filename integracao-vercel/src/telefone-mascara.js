// Máscara de telefone ao digitar (UI-C12).
// Conservadora: só formata o número brasileiro completo com DDD, digitado
// apenas com algarismos, espaços, parênteses, ponto ou hífen:
//   10 dígitos -> (11) 3333-4444     11 dígitos -> (11) 98888-7777
// Qualquer outra coisa fica exatamente como foi digitada: número sem DDD
// (8 ou 9 dígitos), número ainda incompleto, internacional (+), 0800 ou
// prefixo de operadora (começa com 0), mais de um telefone (/), texto.
// Assim o apagar nunca trava e nenhum telefone já gravado muda de sentido.
export function formatarTelefone(valor) {
  const texto = String(valor ?? '');
  if (!/^[\d\s().\-]*$/.test(texto)) return texto;
  const d = texto.replace(/\D/g, '');
  if (d.startsWith('0') || (d.length !== 10 && d.length !== 11)) return texto;
  const meio = d.length === 11 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, meio)}-${d.slice(meio)}`;
}
