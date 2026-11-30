import { AVISO_ANALISE_REAPROVEITADA, criarCacheAnaliseDevolutiva } from "./devolutivas-ia-cache.js";
import { editarItensEtapa1Devolutiva, ERRO_ITEM_DEVOLUTIVA_VAZIO, origemAnaliseDevolutiva, prontoParaReenviarDevolutiva, etapa1ConferidaDevolutiva, conferirEtapa1Devolutiva, marcarAnalisePendenteDevolutiva, AVISO_ANALISE_PENDENTE, validarConferenciaDevolutiva, erroRespostaDevolutivaIA } from "./devolutivas-ia-validacao.js";
import { avisoTamanhoArquivosIA } from "./ia-tamanho-pedido.js";
import { podeAnalisarDevolutiva, arquivoDevolutivaAceito, arquivosOriginaisDevolutiva } from './metas-identidade.js';
import { Loader2, Sparkles, Pencil, Trash2, Check, Plus } from "lucide-react";
import { diaCivilEvento } from './calendario-ocorrencias.js';
import { useState, useEffect } from "react";
import { MAX_ARQUIVO, TIPOS_NATIVOS_IA, EXTENSOES_ACEITAS, MAX_ENVIO_IA, uid, dataBR, dataHoraBR, armazenamento, lerBase64, CATEGORIAS_ANALISE_DEVOLUTIVA, blocosDeArquivosIA, chamarIA, analisarTeorDevolutivaIA, nucleoDe, Tag, Modal, rotuloNucleo, BuscaItem, PREFIXO_ARQ_DEV, resumoEtapa2, RelatorioEtapa2, META_STATUS, gerenciaMetas, semanaISO, registrarHistoricoMeta, useConfirmacaoEdicao, EstadoConfirmacaoEdicao } from './App.jsx';

const MAX_LOTE_DEVOLUTIVA = 6;

const cacheAnaliseDevolutiva = criarCacheAnaliseDevolutiva(); // IA-M9: mesmo material não paga outra análise

// Etapa 2: a mesma IA recebe a devolutiva original (arquivos e/ou texto) e o trabalho já corrigido,
// confere item a item o que a etapa 1 apontou e diz o que ainda falta fazer antes de responder ao município.
async function analisarRespostaDevolutivaIA({ itensEtapa1, arquivosOriginais = [], textoOriginal = "", arquivosResposta = [] }) {
  if (!arquivosResposta.length) throw new Error("anexe ao menos um documento do trabalho corrigido");
  const temOriginal = arquivosOriginais.length > 0 || !!textoOriginal?.trim();
  const blocosOriginais = arquivosOriginais.length ? await blocosDeArquivosIA(arquivosOriginais) : [];
  const blocosResposta = await blocosDeArquivosIA(arquivosResposta);
  const listaItens = (itensEtapa1 || []).map((it, idx) => `${idx + 1}. [id:${it.id}] (${CATEGORIAS_ANALISE_DEVOLUTIVA[it.categoria] || it.categoria}) ${it.descricao} — esperado: ${it.statusEsperado || "sem detalhe"}`).join("\n");
  const instrucao = `Você é analista técnico sênior de regularização fundiária (REURB) no Brasil, trabalhando para a Integral Soluções em Engenharia.
Uma devolutiva da prefeitura/órgão pediu alterações num núcleo de REURB. A equipe executou as correções e agora precisa saber se o trabalho está pronto para ser reenviado ou se ainda falta algo.
${temOriginal ? `Os PRIMEIROS ${arquivosOriginais.length ? `${arquivosOriginais.length} documento(s) anexado(s)` : "trecho(s) abaixo"} são a DEVOLUTIVA ORIGINAL. ${arquivosOriginais.length && blocosResposta.length ? `Os ${blocosResposta.length} documento(s) seguinte(s) são o TRABALHO CORRIGIDO.` : "Os documentos anexados são o TRABALHO CORRIGIDO."}` : `Os documentos anexados são o TRABALHO CORRIGIDO. A devolutiva original não está anexada; use a lista de exigências abaixo como referência.`}
${textoOriginal?.trim() ? `Texto da devolutiva original:\n"""\n${textoOriginal.trim()}\n"""\n` : ""}
Exigências extraídas da devolutiva na primeira análise:
${listaItens || "(nenhum item registrado)"}

Faça a conferência em duas passadas:
1) Para CADA exigência da lista acima, compare o que a devolutiva pediu com o que aparece no trabalho corrigido e diga se foi corrigida, não foi corrigida, ou se não é possível verificar com o material enviado. Se não conseguir confirmar com segurança (documento não contempla aquele ponto, informação ilegível, etc.), use "nao_verificavel" e explique em "observacao" — nunca presuma que foi corrigido sem evidência clara.
2) Releia a devolutiva original por inteiro${temOriginal ? "" : " (pela lista de exigências)"} e verifique se existe algo que ela pede e que ainda não foi atendido, mesmo que não esteja na lista acima (a primeira análise pode ter deixado passar). Tudo o que ainda falta entra em "pendencias", com uma orientação objetiva do que a equipe precisa fazer.
Se encontrar no trabalho corrigido alguma alteração relevante que a devolutiva não pediu, ou algo que introduziu um erro novo, cite em "naoIdentificado".
"pronto" só é true se não houver nenhuma pendência e nenhum item "nao_corrigido".
Responda apenas com um objeto JSON válido, sem markdown e sem texto fora do JSON, neste formato:
{"resumo":"até 40 palavras resumindo a conferência","pronto":true,"itens":[{"refItemId":"id do item da lista acima","status":"corrigido|nao_corrigido|nao_verificavel","observacao":"até 25 palavras explicando o que foi visto no documento"}],"pendencias":[{"refItemId":"id do item da lista, ou vazio se for algo novo","descricao":"o que ainda falta","oQueFazer":"orientação objetiva para a equipe, até 40 palavras"}],"naoIdentificado":["alteração ou ponto encontrado no documento que não estava na lista, ou item que não deu para conferir e por quê"]}
Exemplo de resposta válida (fictício, só para mostrar o formato; use os ids da lista acima e não copie o conteúdo):
{"resumo":"Uma exigência foi atendida e outra não pôde ser conferida.","pronto":false,"itens":[{"refItemId":"iv_exemplo1","status":"corrigido","observacao":"A planta nova mostra a área corrigida do lote 3."},{"refItemId":"iv_exemplo2","status":"nao_verificavel","observacao":"O memorial corrigido não foi anexado."}],"pendencias":[{"refItemId":"iv_exemplo2","descricao":"Memorial do lote 3 não conferido.","oQueFazer":"Anexar o memorial corrigido e conferir de novo."}],"naoIdentificado":[]}
Escreva em português do Brasil, direto e sem jargão desnecessário.`;
  const meta = {};
  return { ...validarConferenciaDevolutiva(await chamarIA([...blocosOriginais, ...blocosResposta, { type: "text", text: instrucao }], 6000, "devolutiva_conferencia", meta).catch(erroRespostaDevolutivaIA), itensEtapa1), modeloIA: meta.modelo || "" };
}

// Recupera um anexo guardado com a meta como File, para reenviar à IA
async function arquivoDoArmazenamento(arq) {
  const dataUrl = await armazenamento.get(arq.chave);
  if (!dataUrl) return null;
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], arq.nome, { type: arq.tipo || blob.type || "application/octet-stream" });
}

function ModalAnaliseDevolutiva({ db, meta, usuario, mutar, setToast, onFechar }) {
  const nova = !meta;
  const autorizado = podeAnalisarDevolutiva(meta,usuario);
  const [nucleoId, setNucleoId] = useState(meta?.associacao_id || "");
  const [municipioId, setMunicipioId] = useState((db.nucleos || []).find(n => n.id === meta?.associacao_id)?.municipioId || "");
  const [chegada, setChegada] = useState(meta?.devolutiva?.chegada || diaCivilEvento(new Date()));
  const [prazo, setPrazo] = useState(meta?.devolutiva?.prazo || "");
  const [textoLivre, setTextoLivre] = useState(meta?.devolutiva?.textoOriginal || meta?.observacoes || "");
  const [arquivosEtapa1, setArquivosEtapa1] = useState([]);
  const [arquivosEtapa2, setArquivosEtapa2] = useState([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [etapa1, setEtapa1] = useState(meta?.devolutiva?.analiseIA?.etapa1 || null);
  const [etapa2, setEtapa2] = useState(meta?.devolutiva?.analiseIA?.etapa2 || null);
  const [salvando, setSalvando] = useState(false);
  // IA-M4: as exigências da IA podem ser corrigidas e só são gravadas depois de conferidas pela equipe.
  const [conferido, setConferido] = useState(false);
  const [edicaoItem, setEdicaoItem] = useState(null);
  useEffect(() => { setConferido(false); setEdicaoItem(null); }, [etapa1]);
  const alterarItensEtapa1 = (fn) => { setEtapa1((e) => editarItensEtapa1Devolutiva(e, fn(e?.itens || []))); setEtapa2(null); };
  const concluirEdicaoItem = () => {
    if (!edicaoItem.descricao.trim()) { setErro(ERRO_ITEM_DEVOLUTIVA_VAZIO); return; }
    setErro("");
    const item = { categoria: edicaoItem.categoria, descricao: edicaoItem.descricao.trim(), statusEsperado: edicaoItem.statusEsperado.trim() };
    alterarItensEtapa1((itens) => itens.some((it) => it.id === edicaoItem.id) ? itens.map((it) => it.id === edicaoItem.id ? { ...it, ...item } : it) : [...itens, { ...item, id: edicaoItem.id }]);
  };
  const opcoesNucleo = (db.nucleos || []).filter(n => !nova || n.municipioId === municipioId).map((n) => [n.id, `${rotuloNucleo(db, n)}${n.nome ? `, ${n.nome}` : ""}${n.responsavel ? ` — ${n.responsavel}` : ""}`]).sort((a, b) => a[1].localeCompare(b[1], "pt-BR", { numeric: true, sensitivity: "base" }));

  const validarArquivos = (lista, juntos = []) => {
    const arr = Array.from(lista);
    if (arr.length > MAX_LOTE_DEVOLUTIVA) { setErro(`Envie no máximo ${MAX_LOTE_DEVOLUTIVA} arquivos por vez.`); return null; }
    const grande = arr.find((a) => a.size > MAX_ARQUIVO);
    if (grande) { setErro(`"${grande.name}" passa do tamanho permitido.`); return null; }
    const outroTipo = arr.find((a) => !arquivoDevolutivaAceito(a, EXTENSOES_ACEITAS.split(",")));
    if (outroTipo) { setErro(`"${outroTipo.name}" não é PDF nem imagem.`); return null; }
    // IA-M5: soma com o que vai junto na mesma análise (na etapa 2, a devolutiva original).
    const aviso = avisoTamanhoArquivosIA([...arr, ...juntos], { nativos: TIPOS_NATIVOS_IA, maxEnvio: MAX_ENVIO_IA });
    if (aviso?.bloqueia) { setErro(aviso.mensagem); return null; }
    setErro(aviso ? aviso.mensagem : "");
    return arr;
  };

  const rodarEtapa1 = async () => {
    if (!autorizado || carregando || salvando) return;
    if (!nucleoId || !municipioId || !(db.nucleos || []).some(n => n.id === nucleoId && n.municipioId === municipioId)) { setErro("Selecione Município e Núcleo antes de analisar."); return; }
    setErro(""); setCarregando("etapa1");
    try {
      const originais = arquivosEtapa1.length ? arquivosEtapa1 : await carregarOriginais();
      const { resultado, reaproveitado } = await cacheAnaliseDevolutiva.executar({ usuarioId: usuario.id, etapa: "teor", arquivos: originais, texto: textoLivre }, () => analisarTeorDevolutivaIA(originais, textoLivre));
      if (reaproveitado) setToast(AVISO_ANALISE_REAPROVEITADA);
      setEtapa1({ ...origemAnaliseDevolutiva("teor", resultado, usuario), resumo: resultado.resumo || "", itens: (resultado.itens || []).map((it) => ({ ...it, id: uid("iv") })), naoIdentificado: resultado.naoIdentificado || [], arquivosAnalisados: arquivosEtapa1.length ? arquivosEtapa1.map((a) => ({ nome: a.name })) : anexosOriginais().map(a=>({id:a.id,nome:a.nome,chave:a.chave})) });
      setEtapa2(null);
    } catch (e) { setErro(e.message); } finally { setCarregando(false); }
  };

  // Arquivos da devolutiva original: os escolhidos agora ou, numa meta já salva, os guardados com ela
  const anexosOriginais = () => arquivosOriginaisDevolutiva(meta);
  const carregarOriginais = async () => {
    const anexos = anexosOriginais();
    if (anexos.length > MAX_LOTE_DEVOLUTIVA) throw Error(`Selecione até ${MAX_LOTE_DEVOLUTIVA} arquivos originais para esta análise.`);
    if (!anexos.length && meta?.devolutiva?.analiseIA?.etapa1?.arquivosAnalisados?.length) throw Error('O arquivo original não foi localizado. Anexe novamente a devolutiva original antes de analisar.');
    const arquivos = await Promise.all(anexos.map(arquivoDoArmazenamento));
    if (arquivos.some(a=>!a)) throw Error('Não foi possível carregar a devolutiva original. Reabra a meta ou anexe o original novamente.');
    return arquivos;
  };
  const rodarEtapa2 = async () => {
    if (!autorizado || carregando || salvando) return;
    setErro(""); setCarregando("etapa2");
    try {
      let arquivosOriginais = arquivosEtapa1;
      if (!arquivosOriginais.length && meta) arquivosOriginais = await carregarOriginais();
      const textoOriginal = textoLivre.trim() || (arquivosOriginais.length ? "" : (meta?.observacoes || ""));
      const { resultado, reaproveitado } = await cacheAnaliseDevolutiva.executar({ usuarioId: usuario.id, etapa: "conferencia", arquivos: [...arquivosOriginais, ...arquivosEtapa2], grupos: [arquivosOriginais.length, arquivosEtapa2.length], texto: textoOriginal, itens: etapa1?.itens || [] }, () => analisarRespostaDevolutivaIA({ itensEtapa1: etapa1?.itens || [], arquivosOriginais, textoOriginal, arquivosResposta: arquivosEtapa2 }));
      if (reaproveitado) setToast(AVISO_ANALISE_REAPROVEITADA);
      const itens = resultado.itens || [];
      const pendencias = resultado.pendencias || [];
      const pronto = prontoParaReenviarDevolutiva(resultado, etapa1?.itens || []);
      setEtapa2({ ...origemAnaliseDevolutiva("conferencia", resultado, usuario), resumo: resultado.resumo || "", pronto, itens, pendencias, naoIdentificado: resultado.naoIdentificado || [], comOriginal: arquivosOriginais.length > 0 || !!textoOriginal, arquivosAnalisados: arquivosEtapa2.map((a) => ({ nome: a.name })) });
    } catch (e) { setErro(e.message); } finally { setCarregando(false); }
  };

  const envio = useConfirmacaoEdicao(mutar, setToast);
  const fechar = () => { if (!salvando && envio.fechar()) onFechar(); };

  const podeSalvar = autorizado && !!municipioId && !!nucleoId && (!!etapa1 || arquivosEtapa1.length > 0 || !!textoLivre.trim()) && !salvando && !carregando && !envio.bloqueada;

  const salvar = async () => {
    if (!podeSalvar) return;
    setSalvando(true); setErro("");
    try {
      let etapa1Salvar = etapa1, falhaIA = null;
      if (!etapa1Salvar) {
        // IA indisponível não cancela o salvamento: a devolutiva e os anexos são gravados e a análise fica pendente.
        try {
        const resultado = await analisarTeorDevolutivaIA(arquivosEtapa1.length ? arquivosEtapa1 : await carregarOriginais(), textoLivre);
        etapa1Salvar = {...origemAnaliseDevolutiva("teor", resultado, usuario),resumo:resultado.resumo || "",itens:(resultado.itens || []).map(it => ({...it,id:uid("iv")})),naoIdentificado:resultado.naoIdentificado || []};
        setEtapa1(etapa1Salvar);
        } catch (e) { falhaIA = e; }
        if (etapa1Salvar) { setErro("A IA listou as exigências da devolutiva. Confira, corrija se preciso e marque a conferência antes de salvar."); return; }
      }
      if (etapa1Salvar && !etapa1ConferidaDevolutiva(etapa1Salvar)) {
        if (edicaoItem) { setErro("Conclua ou cancele a correção da exigência antes de salvar."); return; }
        if (!conferido) { setErro("Confira as exigências listadas pela IA e marque a conferência antes de salvar."); return; }
        etapa1Salvar = conferirEtapa1Devolutiva(etapa1Salvar, usuario);
      }
      const gravarLote = async (arquivos) => {
        const anexos = [];
        for (const a of arquivos) {
          const base64 = await lerBase64(a);
          const anexo = { id: uid("ar"), nome: a.name, tipo: a.type || "application/octet-stream", tamanho: a.size, chave: `${PREFIXO_ARQ_DEV}${uid("k")}`, por: usuario.nome, data: new Date().toISOString() };
          await armazenamento.set(anexo.chave, `data:${anexo.tipo};base64,${base64}`);
          anexos.push(anexo);
        }
        return anexos;
      };
      const anexosEtapa1 = await gravarLote(arquivosEtapa1);
      const anexosEtapa2 = await gravarLote(arquivosEtapa2);
      const nucleo = nucleoDe(db, nucleoId);
      const devolutiva = {
        origem: meta?.devolutiva?.origem || "Prefeitura",
        ...meta?.devolutiva, chegada, prazo, textoOriginal: textoLivre.trim(),
        analiseIA: {
          ...(falhaIA ? marcarAnalisePendenteDevolutiva(null, falhaIA) : {}),
          etapa1: etapa1Salvar ? { ...etapa1Salvar, arquivosAnalisados: anexosEtapa1.length ? anexosEtapa1.map((a) => ({ id:a.id, nome:a.nome, chave:a.chave })) : (etapa1Salvar.arquivosAnalisados || []) } : (meta?.devolutiva?.analiseIA?.etapa1 || null),
          etapa2: etapa2 ? { ...etapa2, arquivosAnalisados: anexosEtapa2.length ? anexosEtapa2.map((a) => ({ id:a.id, nome:a.nome, chave:a.chave })) : (etapa2.arquivosAnalisados || []) } : null,
        },
      };
      if (nova) {
        const m = {
          id: uid("mt"), erpId: null,
          titulo: `Devolutiva - ${nucleo ? rotuloNucleo(db, nucleo) : "núcleo"} - ${dataBR(chegada)}`,
          observacoes: textoLivre.trim(),
          semana_inicio: semanaISO(), prazo: prazo || "", status: META_STATUS[0], setor: "",
          associacao_tipo: "nucleo", associacao_id: nucleoId,
          responsaveis: [], icone: "",
          devolutiva,
          criadoPor: usuario.id, nucleos: [nucleoId],
          checklist: [], comentarios: [], historico: [],
          arquivos: [...anexosEtapa1, ...anexosEtapa2],
        };
        await envio.executar((d) => {
          d.metas.unshift(m);
          registrarHistoricoMeta(d, m, "Devolutiva registrada", falhaIA ? `Registrada por ${usuario.nome}. Análise de IA pendente.` : `Análise de IA (etapa 1) gerada por ${usuario.nome}.`, usuario);
          if (etapa2) registrarHistoricoMeta(d, m, "Análise de IA", "Etapa 2 (conferência do trabalho corrigido) gerada.", usuario);
          return d;
        }, "Devolutiva: análise de IA", { detalhe: m.titulo }, falhaIA ? `Devolutiva registrada.${AVISO_ANALISE_PENDENTE}` : "Devolutiva registrada com o relatório da IA.", onFechar);
      } else {
        await envio.executar((d) => {
          const q = d.metas.find((x) => x.id === meta.id);
          q.devolutiva = devolutiva;
          q.arquivos = [...(q.arquivos || []), ...anexosEtapa1, ...anexosEtapa2];
          registrarHistoricoMeta(d, q, "Análise de IA", etapa2 ? `Etapa 2 (conferência do trabalho corrigido) gerada por ${usuario.nome}: ${resumoEtapa2(etapa2).pronto ? "pronto para responder ao município" : `ainda falta ${resumoEtapa2(etapa2).pendentes || resumoEtapa2(etapa2).contagem.nao_corrigido || 0} ponto(s)`}.` : falhaIA ? "Devolutiva salva. Análise de IA pendente." : "Etapa 1 (teor da devolutiva) atualizada.", usuario);
          return d;
        }, "Devolutiva: análise de IA atualizada", { detalhe: meta.titulo }, falhaIA ? `Devolutiva salva.${AVISO_ANALISE_PENDENTE}` : "Relatório da IA atualizado.", onFechar);
      }
    } catch (e) { setErro(`Não foi possível salvar: ${e.message}`); } finally { setSalvando(false); }
  };

  return (
    <Modal titulo={nova ? "Análise de Devolutivas" : `Análise de Devolutivas — ${meta.titulo}`} largura={720} onFechar={fechar}
      rodape={<><button className="btn" onClick={fechar}>Voltar</button><button className="btn btn-primario" disabled={!podeSalvar} onClick={salvar}>{salvando ? <Loader2 size={16} className="girando" /> : null}Salvar</button></>}>
      <EstadoConfirmacaoEdicao envio={envio} />
      <fieldset disabled={salvando || envio.bloqueada} style={{border:0,margin:0,padding:0,minWidth:0}}>
      <div className="card" style={{ padding: 14, marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, margin: "0 0 10px" }}>1. Devolutiva recebida</h3>
        {nova ? (
          <div style={{ marginBottom: 10 }}>
            <BuscaItem id="admun" rotulo="Município (obrigatório)" mostrarTodos itens={(db.municipios || []).map(m => [m.id,m.nome])} valor={municipioId} onEscolher={id => {setMunicipioId(id);setNucleoId("");}} placeholder="Selecione o município" />
            <BuscaItem id="adnu" mostrarTodos ajuda="Todos os núcleos cadastrados e não arquivados, mesmo sem metas." rotulo="Núcleo (obrigatório)" itens={opcoesNucleo} valor={nucleoId} onEscolher={setNucleoId} placeholder="Buscar por município, remessa ou núcleo" />
          </div>
        ) : (
          <div className="ajuda" style={{ marginBottom: 10 }}>Núcleo: <strong>{nucleoDe(db, nucleoId) ? rotuloNucleo(db, nucleoDe(db, nucleoId)) : "—"}</strong></div>
        )}
        <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div><label className="rot" htmlFor="adch">Data de chegada</label><input id="adch" disabled={!gerenciaMetas(usuario)} type="date" className="inp" value={chegada} onChange={(e) => setChegada(e.target.value)} /></div>
          <div><label className="rot" htmlFor="adpz">Prazo final (opcional)</label><input id="adpz" disabled={!gerenciaMetas(usuario)} type="date" className="inp" value={prazo} onChange={(e) => setPrazo(e.target.value)} /></div>
        </div>
        <label className="rot" htmlFor="adarq" style={{ marginTop: 10 }}>Arquivos da devolutiva (PDF ou imagem)</label>
        <input id="adarq" disabled={!!carregando||salvando} type="file" className="inp" multiple accept={EXTENSOES_ACEITAS} onChange={(e) => { const arr = validarArquivos(e.target.files); if (arr) {setArquivosEtapa1(arr);setEtapa1(null);setEtapa2(null);} }} />
        <label className="rot" htmlFor="adtxt" style={{ marginTop: 10 }}>Ou cole o texto da devolutiva (opcional)</label>
        <textarea id="adtxt" disabled={!!carregando||salvando} className="inp" rows={3} value={textoLivre} onChange={(e) => {setTextoLivre(e.target.value);setEtapa1(null);setEtapa2(null);}} placeholder="Cole aqui o texto recebido, se não houver arquivo digital" />
        <button className="btn btn-sm btn-primario" style={{ marginTop: 10 }} disabled={!autorizado || !!carregando || salvando} onClick={rodarEtapa1}>{carregando === "etapa1" ? <Loader2 size={14} className="girando" /> : <Sparkles size={14} />}Analisar teor da devolutiva</button>

        {etapa1 && (
          <div style={{ marginTop: 14, borderTop: "1px solid var(--line2)", paddingTop: 10 }}>
            <p style={{ margin: "0 0 8px" }}>{etapa1.resumo}</p>
            {etapa1.itens.map((it) => edicaoItem?.id === it.id ? null : (
              <div key={it.id} style={{ padding: "6px 0", borderTop: "1px solid var(--line2)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tipo="neutra">{CATEGORIAS_ANALISE_DEVOLUTIVA[it.categoria] || it.categoria}</Tag>
                  {autorizado && !edicaoItem && <span className="flex gap-2" style={{ marginLeft: "auto" }}>
                    <button type="button" className="btn btn-sm" aria-label={`Corrigir exigência: ${it.descricao}`} onClick={() => setEdicaoItem({ id: it.id, categoria: it.categoria, descricao: it.descricao || "", statusEsperado: it.statusEsperado || "" })}><Pencil size={13} />Corrigir</button>
                    <button type="button" className="btn btn-sm" aria-label={`Remover exigência: ${it.descricao}`} onClick={() => alterarItensEtapa1((itens) => itens.filter((x) => x.id !== it.id))}><Trash2 size={13} />Remover</button>
                  </span>}
                </div>
                <div style={{ marginTop: 4 }}>{it.descricao}</div>
                {it.statusEsperado && <div className="ajuda" style={{ margin: "2px 0 0" }}>Esperado: {it.statusEsperado}</div>}
              </div>
            ))}
            {edicaoItem && (
              <div style={{ padding: "8px 0", borderTop: "1px solid var(--line2)" }}>
                <label className="rot" htmlFor="adedcat">Categoria</label>
                <select id="adedcat" className="inp" value={edicaoItem.categoria} onChange={(e) => setEdicaoItem((x) => ({ ...x, categoria: e.target.value }))}>{Object.entries(CATEGORIAS_ANALISE_DEVOLUTIVA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <label className="rot" htmlFor="adeddesc" style={{ marginTop: 8 }}>O que o município pediu</label>
                <textarea id="adeddesc" className="inp" rows={2} value={edicaoItem.descricao} onChange={(e) => setEdicaoItem((x) => ({ ...x, descricao: e.target.value }))} />
                <label className="rot" htmlFor="adedesp" style={{ marginTop: 8 }}>O que deve constar depois de corrigido (opcional)</label>
                <textarea id="adedesp" className="inp" rows={2} value={edicaoItem.statusEsperado} onChange={(e) => setEdicaoItem((x) => ({ ...x, statusEsperado: e.target.value }))} />
                <div className="flex gap-2" style={{ marginTop: 8 }}><button type="button" className="btn btn-sm" onClick={() => setEdicaoItem(null)}>Cancelar</button><button type="button" className="btn btn-sm btn-primario" onClick={concluirEdicaoItem}><Check size={13} />Concluir correção</button></div>
              </div>
            )}
            {autorizado && !edicaoItem && <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setEdicaoItem({ id: uid("iv"), categoria: "outro", descricao: "", statusEsperado: "" })}><Plus size={13} />Incluir exigência</button>}
            {etapa1ConferidaDevolutiva(etapa1)
              ? <p className="ajuda" style={{ margin: "10px 0 0" }}>Exigências conferidas{etapa1.conferencia.por ? ` por ${etapa1.conferencia.por}` : ""} em {dataHoraBR(etapa1.conferencia.em)}.</p>
              : autorizado && <label className="flex items-start gap-2" style={{ marginTop: 10, fontSize: 13.5 }}><input type="checkbox" checked={conferido} disabled={!!edicaoItem} onChange={(e) => setConferido(e.target.checked)} style={{ width: 17, height: 17, marginTop: 2, accentColor: "#0F5F5B" }} /><span>Conferi as exigências listadas com a devolutiva original. Só depois disso elas são gravadas na meta.</span></label>}
            {!!etapa1.naoIdentificado?.length && (
              <div className="msg-erro" style={{ marginTop: 10 }}>
                <strong>A IA não conseguiu identificar com segurança (revisar manualmente):</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{etapa1.naoIdentificado.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </div>

      {(
        <div className="card" style={{ padding: 14 }}>
          <h3 style={{ fontSize: 15, margin: "0 0 4px" }}>2. Anexar e conferir o material corrigido</h3>
          <p className="ajuda" style={{ margin: "0 0 10px" }}>Anexe as plantas, memoriais e documentos já corrigidos. A mesma IA compara a devolutiva original com o material novo, confere item por item e lista o que ainda falta antes de responder ao município.{meta && !arquivosEtapa1.length ? ` A devolutiva original guardada com a meta (${anexosOriginais().length} arquivo(s)) vai junto.` : ""}</p>
          {!etapa1 && <p role="status" className="ajuda">Você já pode selecionar o material corrigido. Primeiro conclua a análise da devolutiva na etapa 1 para liberar a comparação.</p>}
          <label className="rot" htmlFor="adarq2">Arquivos do trabalho corrigido (PDF ou imagem)</label>
          <input id="adarq2" disabled={!!carregando||salvando} type="file" className="inp" multiple accept={EXTENSOES_ACEITAS} onChange={(e) => { const arr = validarArquivos(e.target.files, arquivosEtapa1.length ? arquivosEtapa1 : anexosOriginais()); if (arr) {setArquivosEtapa2(arr);setEtapa2(null);} }} />
          <button className="btn btn-sm btn-primario" style={{ marginTop: 10 }} disabled={!autorizado || !!carregando || salvando || !etapa1 || !arquivosEtapa2.length} onClick={rodarEtapa2}>{carregando === "etapa2" ? <Loader2 size={14} className="girando" /> : <Sparkles size={14} />}{etapa2 ? "Conferir de novo" : "Conferir se ainda falta algo"}</button>

        </div>
      )}

      <section className="card" style={{padding:14,marginTop:14}}>
        <h3 style={{fontSize:15,margin:"0 0 8px"}}>3. Relatório da comparação</h3>
        {etapa2 ? <RelatorioEtapa2 etapa1={etapa1} etapa2={etapa2}/> : <p className="ajuda">Após conferir o material corrigido, o relatório aparece aqui, indicando o que foi atendido, o que ainda falta e o que a IA não conseguiu verificar.</p>}
        <p className="ajuda">Clique em Salvar para guardar a análise na meta. Depois, abra “Ver relatório da IA” para consultá-la novamente.</p>
      </section>
      {erro && <div className="msg-erro" style={{ marginTop: 12 }}>{erro}</div>}
      </fieldset>
    </Modal>
  );
}

export { ModalAnaliseDevolutiva };
