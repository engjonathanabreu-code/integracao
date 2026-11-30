// IA-M9: "Conferir de novo" (e "Analisar teor") com o mesmo material não paga outra análise.
// Cache só em memória da aba, como em documentos-ia-sessao.js: guarda o resultado já validado,
// nunca o arquivo, o texto ou o token. A chave junta a impressão (SHA-256) de cada arquivo, o
// texto colado, as exigências conferidas, a versão das instruções e o usuário.
import { VERSAO_INSTRUCOES_DEVOLUTIVA } from './devolutivas-ia-validacao.js';

export const AVISO_ANALISE_REAPROVEITADA = 'Nada mudou desde a última análise: o resultado anterior foi reaproveitado, sem nova cobrança da IA.';
const hex = buffer => Array.from(new Uint8Array(buffer), x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));

export async function chaveAnaliseDevolutiva({ usuarioId, etapa, arquivos = [], grupos = [arquivos.length], texto = '', itens = [] }) {
  if (!usuarioId || !Object.hasOwn(VERSAO_INSTRUCOES_DEVOLUTIVA, etapa)) return null;
  const impressoes = [];
  for (const arquivo of arquivos) impressoes.push(`${arquivo?.type || ''}:${await sha256(await arquivo.arrayBuffer())}`);
  const exigencias = (Array.isArray(itens) ? itens : []).map(it => [it?.id || '', it?.categoria || '', it?.descricao || '', it?.statusEsperado || '']);
  return sha256(new TextEncoder().encode(JSON.stringify({
    usuarioId: String(usuarioId), etapa, versao: VERSAO_INSTRUCOES_DEVOLUTIVA[etapa], grupos, impressoes, texto: String(texto || '').trim(), exigencias,
  })));
}

export function criarCacheAnaliseDevolutiva({ ttlMs = 30 * 60 * 1000, maxEntradas = 12, agora = Date.now } = {}) {
  const entradas = new Map();
  const limpar = () => {
    for (const [chave, e] of entradas) if (agora() - e.criada >= ttlMs) entradas.delete(chave);
    while (entradas.size > maxEntradas) entradas.delete(entradas.keys().next().value);
  };
  return {
    limpar: () => entradas.clear(),
    // analisar só é chamada quando não há resultado igual guardado; falhas nunca ficam no cache.
    async executar(entrada, analisar) {
      const chave = await chaveAnaliseDevolutiva(entrada);
      limpar();
      const guardada = chave && entradas.get(chave);
      if (guardada) return { resultado: structuredClone(guardada.resultado), reaproveitado: true };
      const resultado = await analisar();
      if (chave) { entradas.set(chave, { criada: agora(), resultado: structuredClone(resultado) }); limpar(); }
      return { resultado, reaproveitado: false };
    },
  };
}
