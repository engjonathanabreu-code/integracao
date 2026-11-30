// Leitura completa da carga de um município (integracao_moradores_carga) com as
// proteções de BD-C2 e SYNC-C10, usada pelo navegador (dados-compartilhados.js) e
// pelo servidor (contatos-nucleo.js, USO-C5).
//
// BD-C2: os clientes também vêm em páginas de 500 (clientes_paginados). Enquanto o
// banco não tiver o parâmetro (semParametro(e), PGRST202/404) volta à carga antiga,
// com todos os clientes na página 0.
// SYNC-C10: as páginas usam OFFSET; uma ficha incluída ou removida entre duas páginas
// desloca a seguinte. Cada página paginada traz revisao_clientes: mudança entre
// páginas, contagem diferente dos totais da página 0 ou linha repetida refazem a
// leitura inteira, até `tentativas` vezes; depois, erro de `alterada()`. Nunca devolve
// lista parcial. Uma página só é uma leitura única do banco e é aceita como veio.
export const TENTATIVAS_CARGA_MUNICIPIO = 3;

export async function lerCargaMunicipio({ pagina, semParametro = () => false, conferir = () => {}, alterada, tentativas = TENTATIVAS_CARGA_MUNICIPIO }) {
  let paginado = true;
  const semRepeticao = (lista, chave) => new Set(lista.map(chave)).size === lista.length;
  for (let tentativa = 1; ; tentativa++) {
    let carga;
    try { carga = await pagina(0, paginado); } catch (e) { conferir(); if (!paginado || !semParametro(e)) throw e; paginado = false; carga = await pagina(0, paginado); }
    conferir();
    const totalClientes = paginado && Number.isSafeInteger(carga.total_clientes) ? carga.total_clientes : null;
    const revisada = paginado && Object.prototype.hasOwnProperty.call(carga, 'revisao_clientes');
    const fim = Math.max(carga.total || 0, totalClientes ?? 0);
    let revisaoMudou = false;
    for (let inicio = 500; inicio < fim; inicio += 500) {
      const next = await pagina(inicio, paginado); conferir();
      if (revisada && next.revisao_clientes !== carga.revisao_clientes) { revisaoMudou = true; break; }
      if (totalClientes !== null) carga.clientes.push(...next.clientes);
      carga.complementos.push(...next.complementos);
    }
    // A single page is one statement snapshot: rows and totals always agree.
    const completa = !revisaoMudou && (totalClientes === null || carga.clientes.length === totalClientes) && (fim <= 500 ||
      semRepeticao(carga.clientes, c => c.id) && semRepeticao(carga.complementos, e => e.registro_id) &&
      (!Number.isSafeInteger(carga.total) || carga.complementos.length === carga.total));
    if (completa) return carga;
    if (tentativa >= tentativas) throw alterada();
  }
}
