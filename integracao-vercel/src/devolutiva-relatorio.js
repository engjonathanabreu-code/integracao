import { escaparDocumento as esc } from "./documento-formato.js";
import { etapa1ConferidaDevolutiva, prontoParaReenviarDevolutiva } from "./devolutivas-ia-validacao.js";

// Relatório da devolutiva para entregar ou arquivar. Usa o mesmo HTML simples
// (títulos, parágrafos e listas) que os geradores de PDF e Word já entendem,
// com o mesmo conteúdo do "Relatório da IA" da tela.
const STATUS_ETAPA2 = { corrigido: "Corrigido", nao_corrigido: "Não corrigido", nao_verificavel: "Não foi possível verificar" };
const dataPadrao = (iso) => { if (!iso) return "não informada"; const [a, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}/${a}`; };
const dataHoraPadrao = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const linha = (rotulo, valor) => `<p><b>${esc(rotulo)}:</b> ${esc(valor)}</p>`;
const lista = (itens) => `<ul>${itens.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;

export function temRelatorioDevolutiva(meta) {
  const a = meta?.devolutiva?.analiseIA;
  return !!(a?.etapa1 || a?.etapa2);
}

export function nomeArquivoDevolutiva(meta) {
  const base = String(meta?.titulo || "devolutiva").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `relatorio-devolutiva-${base || "sem-titulo"}`;
}

export function htmlRelatorioDevolutiva(meta, { contexto = "", categorias = {}, responsaveis = [], geradoEm = new Date().toISOString(), geradoPor = "", dataBR = dataPadrao, dataHoraBR = dataHoraPadrao } = {}) {
  const d = meta?.devolutiva || {};
  const etapa1 = d.analiseIA?.etapa1 || null;
  const etapa2 = d.analiseIA?.etapa2 || null;
  const partes = [`<h1>Relatório da devolutiva</h1>`, `<p><b>${esc(meta?.titulo || "Devolutiva")}</b></p>`];
  if (contexto) partes.push(linha("Vínculo", contexto));
  if (d.origem) partes.push(linha("Origem", d.origem));
  partes.push(linha("Recebida em", dataBR(d.chegada)));
  partes.push(linha("Prazo para responder", d.prazo ? dataBR(d.prazo) : "sem prazo"));
  if (meta?.status) partes.push(linha("Situação da meta", meta.status));
  if (responsaveis.length) partes.push(linha("Responsáveis", responsaveis.join(", ")));

  if (etapa1) {
    partes.push(`<h2>Etapa 1 — Teor da devolutiva</h2>`);
    if (etapa1.resumo) partes.push(`<p>${esc(etapa1.resumo)}</p>`);
    const c = etapa1.conferencia;
    partes.push(`<p><i>${esc(etapa1ConferidaDevolutiva(etapa1) ? `Exigências conferidas pela equipe${c.por ? ` (${c.por})` : ""} em ${dataHoraBR(c.em)}.` : "Exigências como a IA listou, ainda não conferidas pela equipe.")}</i></p>`);
    const itens = etapa1.itens || [];
    if (itens.length) partes.push(`<ol>${itens.map((it) => `<li><b>${esc(categorias[it.categoria] || it.categoria || "Item")}:</b> ${esc(it.descricao)}${it.statusEsperado ? ` Esperado: ${esc(it.statusEsperado)}` : ""}</li>`).join("")}</ol>`);
    else partes.push(`<p>Nenhuma exigência listada.</p>`);
    if (etapa1.naoIdentificado?.length) partes.push(`<h3>Revisar manualmente (a IA não identificou com segurança)</h3>`, lista(etapa1.naoIdentificado));
  }

  if (etapa2) {
    const descricao = (id) => (etapa1?.itens || []).find((x) => x.id === id)?.descricao;
    const pronto = prontoParaReenviarDevolutiva(etapa2, etapa1 ? etapa1.itens : null);
    const pendencias = etapa2.pendencias || [];
    partes.push(`<h2>Etapa 2 — Conferência do trabalho corrigido</h2>`);
    partes.push(`<p><b>${esc(pronto ? "Pronto para responder ao município." : `Ainda falta resolver ${pendencias.length || (etapa2.itens || []).filter((it) => it.status !== "corrigido").length || "conferir"} ponto(s).`)}</b></p>`);
    if (etapa2.resumo) partes.push(`<p>${esc(etapa2.resumo)}</p>`);
    if (etapa2.geradoEm) partes.push(`<p><i>${esc(`Conferido em ${dataHoraBR(etapa2.geradoEm)}${etapa2.por ? ` por ${etapa2.por}` : ""}.${etapa2.comOriginal === false ? " A devolutiva original não estava disponível; a IA usou só a lista de exigências." : ""}`)}</i></p>`);
    if (pendencias.length) partes.push(`<h3>O que ainda falta fazer</h3>`, `<ul>${pendencias.map((p) => `<li>${esc(p.descricao)}${p.refItemId && descricao(p.refItemId) ? ` (item: ${esc(descricao(p.refItemId))})` : ""}${p.oQueFazer ? ` Como resolver: ${esc(p.oQueFazer)}` : ""}</li>`).join("")}</ul>`);
    if ((etapa2.itens || []).length) partes.push(`<h3>Conferência item a item</h3>`, `<ul>${etapa2.itens.map((it) => `<li><b>${esc(STATUS_ETAPA2[it.status] || it.status)}:</b> ${esc(descricao(it.refItemId) || "Item da devolutiva")}${it.observacao ? ` — ${esc(it.observacao)}` : ""}</li>`).join("")}</ul>`);
    if (etapa2.naoIdentificado?.length) partes.push(`<h3>Pontos para o técnico revisar manualmente</h3>`, lista(etapa2.naoIdentificado));
  } else if (etapa1) {
    partes.push(`<p><i>A conferência do trabalho corrigido (etapa 2) ainda não foi feita.</i></p>`);
  }

  if (!etapa1 && !etapa2) partes.push(`<p>Nenhuma análise de IA registrada ainda.</p>`);
  partes.push(`<p style="margin-top:18pt"><i>${esc(`Relatório gerado pelo Integração em ${dataHoraBR(geradoEm)}${geradoPor ? ` por ${geradoPor}` : ""}. A análise foi feita com apoio de IA e deve ser conferida pela equipe técnica.`)}</i></p>`);
  return partes.join("\n");
}
