// IA-M5: a rota /api/ia recusa pedidos acima de 4,25 MB (corpo JSON, com os arquivos em base64).
// Funções puras para somar os arquivos antes de enviar e avisar na hora da escolha.
export const LIMITE_PEDIDO_IA = 4250000;
// Espaço reservado para a instrução e o JSON do pedido.
export const FOLGA_TEXTO_PEDIDO_IA = 60000;
export const tamanhoBase64 = bytes => 4 * Math.ceil(Math.max(0, Number(bytes) || 0) / 3);
const mb = bytes => (bytes / 1048576).toFixed(1).replace('.', ',');
// Quanto de arquivo cabe num pedido, em bytes antes do base64.
export const LIMITE_ARQUIVOS_PEDIDO_IA = Math.floor((LIMITE_PEDIDO_IA - FOLGA_TEXTO_PEDIDO_IA) * 3 / 4);

// Faixa do que os arquivos vão ocupar: PDF e imagem já aceita pela IA vão como estão;
// os demais formatos e imagens grandes são convertidos para no máximo `maxEnvio` (por isso o mínimo é 0).
export function faixaArquivosIA(arquivos, { nativos = [], maxEnvio = Infinity } = {}) {
  let minimo = 0, maximo = 0;
  for (const a of arquivos || []) {
    const t = Number(a?.size ?? a?.tamanho) || 0, tipo = a?.type ?? a?.tipo ?? '';
    if (tipo === 'application/pdf' || (nativos.includes(tipo) && t <= maxEnvio)) { minimo += t; maximo += t; }
    else maximo += Math.min(t, maxEnvio);
  }
  return { minimo, maximo };
}
// Aviso na escolha: `bloqueia` quando com certeza não cabe; senão só avisa quando pode não caber.
export function avisoTamanhoArquivosIA(arquivos, opcoes) {
  const { minimo, maximo } = faixaArquivosIA(arquivos, opcoes), limite = mb(LIMITE_ARQUIVOS_PEDIDO_IA);
  if (minimo > LIMITE_ARQUIVOS_PEDIDO_IA) return { bloqueia: true, mensagem: `Os arquivos desta análise somam ${mb(minimo)} MB e cada análise aceita até ${limite} MB. Envie menos arquivos ou PDFs menores por vez.` };
  if (maximo > LIMITE_ARQUIVOS_PEDIDO_IA) return { bloqueia: false, mensagem: `Os arquivos desta análise podem passar de ${limite} MB, o limite de cada análise. As imagens serão reduzidas antes do envio; se ainda passar, a análise avisa antes de enviar.` };
  return null;
}
// Conferência final, no pedido já montado: nada é enviado se passar do limite da rota.
export function conferirTamanhoPedidoIA(corpo) {
  const bytes = new TextEncoder().encode(String(corpo ?? '')).length;
  if (bytes > LIMITE_PEDIDO_IA) throw new Error(`os arquivos desta análise somam cerca de ${mb(bytes * 3 / 4)} MB depois de preparados e cada análise aceita até ${mb(LIMITE_ARQUIVOS_PEDIDO_IA)} MB. Nada foi enviado à IA: envie menos arquivos ou PDFs menores por vez`);
  return bytes;
}
