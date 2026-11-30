import { exigirAcao } from './atribuicoes-api.js';
import { destinatariosPedidoConclusao } from './metas-avisos.js';
import { arquivarMeta } from './metas-arquivo.js';
import { analisePendenteDevolutiva } from "./devolutivas-ia-validacao.js";
import { podeAnalisarDevolutiva } from './metas-identidade.js';
import { Check, FolderOpen, Loader2, Pencil, Undo2, Reply, Sparkles, AlertTriangle, Trash2, Plus, Paperclip, Download, Upload, MessageSquare } from "lucide-react";
import { solicitarConclusaoMeta, recusarConclusaoMeta, totalRecusasMeta } from './recusas-metas.js';
import { anexoMetaPendente } from './anexos-metas-fila.js';
import { historicoMetaCompleto, carregarHistoricoMeta } from './historico-metas.js';
import { confirmacaoRemocaoMeta } from './interface-regras.js';
import { historicoComentarioEditado, historicoComentarioApagado, podeEditarDadosMeta, autorDoComentarioMeta } from './metas-edicao.js';
import { useAtualizacoesAdiadas, camposMetaAlterados, adiadaParaMeta, aplicarAdiadas, listaEmPortugues } from './atualizacoes-adiadas.js';
import { useState, useRef, useEffect } from "react";
import { ModalAnaliseDevolutiva } from './ModalAnaliseDevolutiva.jsx';
import { MAX_ARQUIVO, clone, uid, dataBR, dataHoraBR, armazenamento, lerBase64, baixarArquivo, Tag, confirmarSaidaEdicao, Modal, ModalMotivo, ModalConfirmar, Aviso, novaNotificacao, VerArquivoMeta, ModalRelatorioDevolutiva, resumoEtapa2, AMBIENTE, gerenciaMetas, aprovaMetas, respMeta, vePendenteAprovacao, podeSolicitarConclusao, podeAprovarConclusao, podeColaborarMeta, fimDaSemana, rotuloAssociacao, nucleoDaMeta, registrarHistoricoMeta, aprovarConclusaoMeta, useConfirmacaoEdicao, EstadoConfirmacaoEdicao } from './App.jsx';

const PREFIXO_ARQ_META = "integracao-meta-arq-v1-";

const TAG_META = { Concluído: "ok", Cancelado: "bloq", "Aguardando aprovação": "pend" };

function ModalDetalheMeta({ db, metaId, usuario, ir, mutar, setToast, onEditar, onFechar, focarComentario = false }) {
  const [item, setItem] = useState("");
  const [comentario, setComentario] = useState("");
  const [comentarioEditado, setComentarioEditado] = useState(null);
  const [excluir, setExcluir] = useState(false);
  const [remocao, setRemocao] = useState(null);
  const [recusando, setRecusando] = useState(false);
  const [motivoRecusa, setMotivoRecusa] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erroArquivo, setErroArquivo] = useState("");
  const [analiseIA, setAnaliseIA] = useState(false);
  const [confirmarRevisao, setConfirmarRevisao] = useState(false);
  const [relatorioIA, setRelatorioIA] = useState(false);
  const entradaArquivo = useRef(null);
  // USO-M12: aberta pelo "Comentar" do cartão, a meta já mostra a caixa de comentário com o cursor nela.
  const campoComentario = useRef(null);
  useEffect(() => { if (!focarComentario) return; const el = campoComentario.current; el?.scrollIntoView?.({ block: "center" }); el?.focus?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const envio = useConfirmacaoEdicao(mutar, setToast);
  // USO-M4: o histórico inteiro desta meta é baixado ao abrir a janela (a leitura geral traz só as conclusões).
  const [historicoMeta, setHistoricoMeta] = useState(() => (historicoMetaCompleto(metaId) ? "pronto" : "carregando"));
  useEffect(() => {
    if (historicoMeta === "pronto" && !historicoMetaCompleto(metaId)) { setHistoricoMeta("carregando"); return; }
    if (historicoMeta !== "carregando") return;
    let vivo = true;
    carregarHistoricoMeta(metaId).then((ok) => { if (vivo) setHistoricoMeta(ok ? "pronto" : "erro"); });
    return () => { vivo = false; };
  }, [metaId, historicoMeta, db]);
  // EDI-M5: com aviso adiado desta meta, Editar primeiro carrega a versão atual
  // (nenhum formulário está aberto ainda) e, se ela mudou, mostra o que mudou.
  const adiadas = useAtualizacoesAdiadas();
  const [mudancaMeta, setMudancaMeta] = useState(null), [carregandoVersao, setCarregandoVersao] = useState(false), [versaoCarregada, setVersaoCarregada] = useState(0);
  const versaoVista = useRef(null);
  useEffect(() => {
    if (!versaoVista.current) return;
    const { antes, carregada } = versaoVista.current; versaoVista.current = null;
    const campos = carregada ? camposMetaAlterados(antes, (db.metas || []).find((x) => x.id === metaId)) : [];
    if (carregada && !campos.length) { onEditar(); return; }
    setMudancaMeta(campos);
  }, [versaoCarregada]); // eslint-disable-line react-hooks/exhaustive-deps
  const fechar = () => { if (!enviando && confirmarSaidaEdicao(envio.estado?.fase || ((item || comentario || comentarioEditado || motivoRecusa) && "rascunho"))) onFechar(); };
  const m = (db.metas || []).find((x) => x.id === metaId);
  const editar = async () => {
    if (AMBIENTE.DEMO || mudancaMeta || !adiadaParaMeta(adiadas, metaId)) { onEditar(); return; }
    const antes = clone(m); setCarregandoVersao(true);
    const carregada = await aplicarAdiadas();
    setCarregandoVersao(false); versaoVista.current = { antes, carregada }; setVersaoCarregada((n) => n + 1);
  };
  if (!m) return null;
  const gerencia = gerenciaMetas(usuario);
  const colabora = podeColaborarMeta(m, usuario);
  const nomeUsuario = (id) => (db.usuarios || []).find((u) => u.id === id)?.nome || "Usuário removido";
  const alterar = (fn, acao, descricao) => mutar((d) => { const q = d.metas.find((x) => x.id === m.id); fn(q, d); registrarHistoricoMeta(d, q, acao, descricao, usuario); return d; }, `Meta: ${acao.toLowerCase()}`, { detalhe: `${m.titulo}${descricao ? `: ${descricao}` : ""}` });
  const concluir = (semRevisao = false) => {
    if (m.devolutiva && semRevisao !== true) {setConfirmarRevisao(true);return;}
    setConfirmarRevisao(false);
    const id = uid("h"), data = new Date().toISOString();
    envio.executar(d => { const q=d.metas.find(x=>x.id===m.id); if (!q || !solicitarConclusaoMeta(q,usuario,id,data)) return d;
      novaNotificacao(d,{titulo:`Conclusão solicitada: ${q.titulo}`,texto:`${usuario.nome} enviou para aprovação.`,rota:{pag:"metas"},...destinatariosPedidoConclusao(d.usuarios,aprovaMetas,usuario.id),metaId:q.id});return d;
    }, "Meta: conclusão solicitada", {detalhe:m.titulo}, "Meta enviada para aprovação.", onFechar);
  };
  const recusar = () => {
    const id = uid("h"), data = new Date().toISOString();
    envio.executar(d => { const q=d.metas.find(x=>x.id===m.id); if (!q || !recusarConclusaoMeta(q,usuario,motivoRecusa,id,data,d.usuarios)) return d;
      const solicitante=q.recusasConclusao.at(-1).solicitanteId;
      novaNotificacao(d,{titulo:`Conclusão recusada: ${q.titulo}`,texto:motivoRecusa.trim(),rota:{pag:"metas"},usuarios:[...new Set([...(q.responsaveis||[]),...(solicitante?[solicitante]:[])])],metaId:q.id});return d;
    }, "Meta: conclusão recusada", {detalhe:`${m.titulo}: ${motivoRecusa.trim()}`}, "Recusa registrada. A meta voltou para Em andamento.", onFechar);
  };
  const aprovar = () => envio.executar(d => aprovarConclusaoMeta(d, m.id, usuario), "Meta: conclusão aprovada", { detalhe: m.titulo }, "Conclusão aprovada.", onFechar);
  const enviarAnexo = async (arq) => {
    setErroArquivo("");
    if (!arq || enviando || envio.bloqueada) return;
    if (m.devolutiva && (m.arquivos || []).length >= 5) { setErroArquivo("Cada devolutiva permite até 5 arquivos."); return; }
    if (arq.size > MAX_ARQUIVO) { setErroArquivo(`"${arq.name}" passa do tamanho permitido.`); return; }
    setEnviando(true);
    try {
      const base64 = await lerBase64(arq);
      const anexo = { id: uid("ar"), nome: arq.name, tipo: arq.type || "application/octet-stream", tamanho: arq.size, chave: `${PREFIXO_ARQ_META}${uid("k")}`, por: usuario.nome, data: new Date().toISOString() };
      await armazenamento.set(anexo.chave, `data:${anexo.tipo};base64,${base64}`);
      alterar((q) => { q.arquivos = [...(q.arquivos || []), anexo]; }, "Arquivo enviado", `${arq.name}, ${(arq.size / 1024).toFixed(0)} KB`);
      setToast(AMBIENTE.DEMO ? "Arquivo anexado na demonstração." : "Anexo preparado neste aparelho. Ele aparece como Enviando até subir; comentários e checklist não esperam por ele.");
    } catch (e) { setErroArquivo(`Não foi possível enviar: ${e.message}.`); }
    finally { setEnviando(false); if (entradaArquivo.current) entradaArquivo.current.value = ""; }
  };
  const baixarAnexo = async (a) => {
    try {
      await exigirAcao("metas","exportar"); await exigirAcao("documentos","exportar");
      const dataUrl = await armazenamento.get(a.chave);
      if (!dataUrl) throw new Error("arquivo não encontrado");
      baixarArquivo(a.nome, await (await fetch(dataUrl)).blob(), a.tipo);
    } catch (e) { setToast("Não foi possível abrir o arquivo."); }
  };
  const removerAnexo = async (a) => {
    // Earlier durable intentions can still reference this local payload.
    // Remove metadata only; preserve bytes until reachability can be proven.
    alterar((q) => { q.arquivos = (q.arquivos || []).filter((x) => x.id !== a.id); }, "Arquivo removido", a.nome);
    setToast(AMBIENTE.DEMO ? "Anexo removido na demonstração." : "Remoção do anexo aguardando confirmação.");
  };
  // EDI-M7: o autor corrige ou apaga o próprio comentário; o histórico guarda o antes e o depois.
  const salvarComentarioEditado = () => {
    const c = (m.comentarios || []).find((x) => x.id === comentarioEditado?.id), texto = comentarioEditado?.texto.trim();
    if (!c || !texto) return;
    if (texto !== c.texto) alterar((q) => { const x = (q.comentarios || []).find((y) => y.id === c.id); if (x) x.texto = texto; }, "Comentário editado", historicoComentarioEditado(c.texto, texto));
    setComentarioEditado(null);
  };
  const apagarComentario = (c) => setRemocao({ ...confirmacaoRemocaoMeta("comentario", c.texto), onConfirmar: () => alterar((q) => { q.comentarios = (q.comentarios || []).filter((y) => y.id !== c.id); }, "Comentário apagado", historicoComentarioApagado(c.texto)) });
  const nucleo = nucleoDaMeta(db, m);
  const acaoConclusao = podeSolicitarConclusao(m, usuario) ? <button className="btn btn-primario" disabled={envio.bloqueada} onClick={concluir}>Enviar para aprovação</button>
    : podeAprovarConclusao(m, usuario) ? <button className="btn btn-primario" disabled={envio.bloqueada} onClick={aprovar}><Check size={15} />Aprovar conclusão</button>
    : vePendenteAprovacao(m) && respMeta(m, usuario) ? <Tag tipo="pend">Aguardando aprovação</Tag> : null;
  return (
    <Modal titulo={m.titulo} largura={680} onFechar={fechar}
      rodape={<><button className="btn" onClick={fechar}>Fechar</button>{gerencia && <button className="btn btn-perigo" onClick={() => setExcluir(true)}><FolderOpen size={15} />Arquivar</button>}{podeEditarDadosMeta(m, usuario, gerencia) && <button className="btn" disabled={envio.bloqueada || carregandoVersao} onClick={editar}>{carregandoVersao ? <Loader2 size={15} className="girando" /> : <Pencil size={15} />}{carregandoVersao ? "Carregando versão atual…" : "Editar"}</button>}{podeAprovarConclusao(m,usuario) && <button className="btn btn-perigo" onClick={() => setRecusando(true)}><Undo2 size={15} />Recusar conclusão</button>}{acaoConclusao}</>}>
      <EstadoConfirmacaoEdicao envio={envio} />
      {mudancaMeta && <div role="status" style={{ marginBottom: 12 }}><Aviso tipo="info">{mudancaMeta.length ? `Outra pessoa alterou esta meta enquanto você a via (${listaEmPortugues(mudancaMeta)}). Os dados desta janela já são os atuais; toque em Editar para continuar.` : "Outra pessoa alterou Metas enquanto esta janela estava aberta, e a versão atual ainda não pôde ser carregada. Feche e abra a meta de novo antes de editar, ou toque em Editar para continuar assim mesmo."}</Aviso></div>}
      {recusando && <section className="bloco-modal" aria-label="Recusar conclusão">
        <label className="rot" htmlFor="motivo-recusa-meta">Motivo da recusa</label>
        <textarea id="motivo-recusa-meta" className="inp" rows={3} autoFocus value={motivoRecusa} onChange={e=>setMotivoRecusa(e.target.value)} />
        <p className="ajuda">A meta voltará para Em andamento. Esta recusa contará uma vez para a meta e para quem solicitou a aprovação.</p>
        <div className="flex gap-2"><button className="btn" onClick={()=>setRecusando(false)}>Cancelar recusa</button><button className="btn btn-perigo" disabled={envio.bloqueada || !motivoRecusa.trim()} onClick={recusar}>Confirmar recusa</button></div>
      </section>}
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
        <Tag>{rotuloAssociacao(db, m)}</Tag><Tag tipo={TAG_META[m.status]}>{m.status}</Tag><Tag>{m.setor || "Sem setor"}</Tag><Tag tipo={totalRecusasMeta(m) ? "pend" : "neutra"}>{totalRecusasMeta(m)} recusa(s) de aprovação</Tag>
        {m.devolutiva && <Tag tipo="pend"><Reply size={12} />Devolutiva {m.devolutiva.origem}, chegou em {dataBR(m.devolutiva.chegada)}</Tag>}
        {nucleo && <button className="btn btn-sm" onClick={() => { onFechar(); ir({ pag: "nucleo", id: nucleo.id }); }}>Abrir processo</button>}
      </div>
      <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
        <div className="indicador"><span className="indicador-titulo">Semana</span><span style={{ fontWeight: 650 }}>{dataBR(m.semana_inicio)} a {dataBR(fimDaSemana(m.semana_inicio))}</span></div>
        <div className="indicador"><span className="indicador-titulo">Prazo</span><span style={{ fontWeight: 650 }}>{m.prazo ? dataBR(m.prazo) : "Sem prazo"}</span></div>
        <div className="indicador"><span className="indicador-titulo">Responsáveis</span><span style={{ fontWeight: 650 }}>{(m.responsaveis || []).map(nomeUsuario).join(", ") || "Sem responsável"}</span></div>
      </div>
      <p className="obs-modal">{m.observacoes || "Sem observações."}</p>

      {confirmarRevisao && <Modal titulo="Revisão altamente recomendada" onFechar={() => setConfirmarRevisao(false)} rodape={<><button className="btn" onClick={() => concluir(true)}>Enviar sem revisão</button><button className="btn btn-primario" onClick={() => {setConfirmarRevisao(false);setAnaliseIA(true);}}>Enviar material corrigido à IA</button></>}><p>Antes de enviar a meta para aprovação, recomendamos conferir o material corrigido com a devolutiva original. Essa revisão é opcional.</p></Modal>}
      {m.devolutiva && (() => {
        const etapa1 = m.devolutiva.analiseIA?.etapa1;
        const etapa2 = m.devolutiva.analiseIA?.etapa2;
        const { contagem, pendentes, pronto } = resumoEtapa2(etapa2, etapa1);
        return (
          <section className="bloco-modal">
            <h3 className="titulo-bloco">Análise de IA da devolutiva</h3>
            {etapa1?.resumo && <p>{etapa1.resumo}</p>}
            {!etapa1 && <p className="ajuda" style={{ margin: "0 0 8px" }}>A devolutiva ainda não foi analisada pela IA.</p>}
            {analisePendenteDevolutiva(m.devolutiva) && <p className="msg-erro" role="status" style={{ margin: "0 0 8px" }}>Análise de IA pendente{analisePendenteDevolutiva(m.devolutiva).desde ? ` desde ${dataHoraBR(analisePendenteDevolutiva(m.devolutiva).desde)}` : ""}: a devolutiva e os anexos foram salvos, mas a IA não respondeu ({analisePendenteDevolutiva(m.devolutiva).motivo || "serviço indisponível"}).</p>}
            {etapa1 && (
              <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 8 }}>
                <Tag tipo="neutra"><Sparkles size={12} />Etapa 1: {etapa1.itens.length} item(ns) a corrigir</Tag>
                {etapa2 ? (pronto ? <Tag tipo="ok"><Check size={12} />Etapa 2: pronto para responder</Tag> : <Tag tipo="bloq"><AlertTriangle size={12} />Etapa 2: ainda falta {pendentes || contagem.nao_corrigido || 0} ponto(s)</Tag>) : <Tag tipo="pend">Etapa 2 pendente: conferir o trabalho corrigido</Tag>}
                {!!contagem.nao_verificavel && <Tag tipo="pend">{contagem.nao_verificavel} não verificável(is)</Tag>}
              </div>
            )}
            {etapa1 && !etapa2 && <p className="ajuda" style={{ margin: "0 0 8px" }}>Altamente recomendado antes de concluir: envie o material corrigido para revisão pela IA. A revisão é opcional e compara o material com a devolutiva original.</p>}
            <div className="flex flex-wrap gap-2">
              {etapa1 && <button className="btn btn-sm" onClick={() => setRelatorioIA(true)}><Sparkles size={13} />Ver relatório da IA</button>}
              {podeAnalisarDevolutiva(m,usuario) && <button className="btn btn-sm btn-primario" onClick={() => setAnaliseIA(true)}><Sparkles size={13} />{!etapa1 ? "Analisar devolutiva" : etapa2 ? "Conferir de novo" : "Conferir trabalho corrigido"}</button>}
            </div>
          </section>
        );
      })()}

      <section className="bloco-modal">
      <h3 className="titulo-bloco">Checklist <span className="conta-bloco">{(m.checklist || []).filter((c) => c.concluido).length} de {(m.checklist || []).length}</span></h3>
      {(m.checklist || []).map((c) => (
        <div key={c.id} className="flex items-center gap-2 linha-checklist" style={{ padding: "4px 0" }}>
          <input id={`ck-${c.id}`} type="checkbox" checked={!!c.concluido} disabled={!colabora} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} aria-label={c.titulo}
            onChange={() => alterar((q) => { const x = q.checklist.find((y) => y.id === c.id); x.concluido = !x.concluido; x.concluido_por = x.concluido ? usuario.nome : ""; x.concluido_em = x.concluido ? new Date().toISOString() : ""; }, c.concluido ? "Checklist reaberto" : "Checklist concluído", c.titulo)} />
          <label htmlFor={`ck-${c.id}`} style={{ flex: 1, cursor: colabora ? "pointer" : "default", textDecoration: c.concluido ? "line-through" : "none", color: c.concluido ? "var(--muted)" : "var(--text)" }}>{c.titulo}{c.concluido && c.concluido_por ? <span className="ajuda" style={{ margin: "0 0 0 6px" }}>por {c.concluido_por}</span> : null}</label>
          {colabora && <button className="btn-icone" onClick={() => setRemocao({ ...confirmacaoRemocaoMeta("checklist", c.titulo), onConfirmar: () => alterar((q) => { q.checklist = q.checklist.filter((y) => y.id !== c.id); }, "Checklist removido", c.titulo) })} aria-label={`Remover ${c.titulo}`}><Trash2 size={13} /></button>}
        </div>
      ))}
      {colabora && (
        <div className="flex gap-2" style={{ marginTop: 6 }}>
          <input className="inp" value={item} placeholder="Novo item do checklist" onChange={(e) => setItem(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && item.trim()) { alterar((q) => { q.checklist = [...(q.checklist || []), { id: uid("c"), titulo: item.trim(), concluido: false }]; }, "Checklist adicionado", item.trim()); setItem(""); } }} />
          <button className="btn btn-sm" disabled={!item.trim()} onClick={() => { alterar((q) => { q.checklist = [...(q.checklist || []), { id: uid("c"), titulo: item.trim(), concluido: false }]; }, "Checklist adicionado", item.trim()); setItem(""); }}><Plus size={14} />Adicionar</button>
        </div>
      )}

      </section>

      <section className="bloco-modal">
      <h3 className="titulo-bloco">Arquivos <span className="conta-bloco">{(m.arquivos || []).length}</span></h3>
      {(m.arquivos || []).map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-2" style={{ padding: "8px 0", borderTop: "1px solid var(--line2)" }}>
          <Paperclip size={15} style={{ color: "var(--muted)", flex: "none" }} />
          <span style={{ flex: 1, minWidth: 140 }}><strong style={{ fontWeight: 650 }}>{a.nome}</strong><span className="ajuda" style={{ display: "block", margin: 0 }}>{(a.tamanho / 1024).toFixed(0)} KB, enviado por {a.por} em {dataBR(a.data)}</span></span>
          {!AMBIENTE.DEMO && anexoMetaPendente(a) && <span title="O arquivo ainda está subindo deste aparelho. Comentários e checklist desta meta não esperam por ele."><Tag tipo="pend"><Loader2 size={12} className="girando" />Enviando</Tag></span>}
          <VerArquivoMeta arquivo={a} />
          <button className="btn btn-sm" onClick={() => baixarAnexo(a)}><Download size={13} />Baixar</button>
          {colabora && <button className="btn-icone" onClick={() => setRemocao({ ...confirmacaoRemocaoMeta("anexo", a.nome), onConfirmar: () => removerAnexo(a) })} aria-label={`Remover ${a.nome}`}><Trash2 size={14} /></button>}
        </div>
      ))}
      {!(m.arquivos || []).length && <p className="ajuda" style={{ margin: 0 }}>Nenhum arquivo enviado.</p>}
      {colabora && (
        <div style={{ marginTop: 8 }}>
          <input ref={entradaArquivo} type="file" style={{ display: "none" }} onChange={(e) => enviarAnexo(e.target.files?.[0])} />
          <button className="btn btn-sm" disabled={enviando} onClick={() => entradaArquivo.current?.click()}>{enviando ? <Loader2 size={13} className="girando" /> : <Upload size={13} />}Enviar arquivo</button>
          {erroArquivo && <div className="msg-erro">{erroArquivo}</div>}
          <div className="ajuda">PDF, imagem ou documento, até 25 MB. Devolutivas permitem até 5 arquivos.</div>
        </div>
      )}

      </section>

      <section className="bloco-modal">
      <h3 className="titulo-bloco">Comentários <span className="conta-bloco">{(m.comentarios || []).length}</span></h3>
      {!(m.comentarios || []).length && <p className="ajuda" style={{ margin: 0 }}>Nenhum comentário ainda.</p>}
      {(m.comentarios || []).map((c) => <div key={c.id} className="linha-comentario"><span className="flex flex-wrap items-baseline gap-2"><strong style={{ fontWeight: 700, color: "var(--titulo)" }}>{c.autor}</strong><span className="ajuda" style={{ margin: 0 }}>{dataHoraBR(c.data)}</span>{colabora && autorDoComentarioMeta(c, usuario) && comentarioEditado?.id !== c.id && <span className="flex gap-1" style={{ marginLeft: "auto" }}><button className="btn-icone" onClick={() => setComentarioEditado({ id: c.id, texto: c.texto || "" })} aria-label="Editar comentário"><Pencil size={13} /></button><button className="btn-icone" onClick={() => apagarComentario(c)} aria-label="Apagar comentário"><Trash2 size={13} /></button></span>}</span>
        {comentarioEditado?.id === c.id ? <div className="flex gap-2" style={{ marginTop: 4 }}><input className="inp" autoFocus aria-label="Corrigir comentário" value={comentarioEditado.texto} onChange={(e) => setComentarioEditado({ id: c.id, texto: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setComentarioEditado(null); } if (e.key === "Enter") salvarComentarioEditado(); }} /><button className="btn btn-sm" onClick={() => setComentarioEditado(null)}>Cancelar</button><button className="btn btn-sm btn-primario" disabled={!comentarioEditado.texto.trim()} onClick={salvarComentarioEditado}>Salvar</button></div> : <div style={{ marginTop: 2 }}>{c.texto}</div>}</div>)}
      {colabora && (
        <div className="flex gap-2" style={{ marginTop: 6 }}>
          <input ref={campoComentario} className="inp" value={comentario} placeholder="Escreva um comentário" aria-label="Escreva um comentário" onChange={(e) => setComentario(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && comentario.trim()) { alterar((q) => { q.comentarios = [...(q.comentarios || []), { id: uid("cm"), autor: usuario.nome, autorId: usuario.id, texto: comentario.trim(), data: new Date().toISOString() }]; }, "Comentário adicionado", comentario.trim().slice(0, 60)); setComentario(""); } }} />
          <button className="btn btn-sm" disabled={!comentario.trim()} onClick={() => { alterar((q) => { q.comentarios = [...(q.comentarios || []), { id: uid("cm"), autor: usuario.nome, autorId: usuario.id, texto: comentario.trim(), data: new Date().toISOString() }]; }, "Comentário adicionado", comentario.trim().slice(0, 60)); setComentario(""); }}><MessageSquare size={14} />Comentar</button>
        </div>
      )}

      </section>

      <section className="bloco-modal historico">
      <h3 className="titulo-bloco">Histórico {historicoMeta === "pronto" && <span className="conta-bloco">{(m.historico || []).length}</span>}</h3>
      {historicoMeta === "carregando" ? <p className="ajuda" role="status" style={{ margin: 0 }}><Loader2 size={13} className="girando" /> Carregando histórico…</p>
        : historicoMeta === "erro" ? <p className="ajuda" style={{ margin: 0 }}>Não foi possível carregar o histórico agora. Confira a conexão. <button className="btn-link" onClick={() => setHistoricoMeta("carregando")}>Tentar de novo</button></p>
        : (m.historico || []).length ? m.historico.map((h) => (
        <div key={h.id} className="linha-historico">
          <span className="ponto-historico" aria-hidden="true" />
          <span><strong style={{ color: "var(--titulo)", fontWeight: 700 }}>{h.acao}</strong>{h.descricao ? `: ${h.descricao}` : ""}<span className="ajuda" style={{ display: "block", margin: 0 }}>{h.autor}, {dataHoraBR(h.data)}</span></span>
        </div>
      )) : <p className="ajuda" style={{ margin: 0 }}>Sem histórico.</p>}
      </section>
      {analiseIA && <ModalAnaliseDevolutiva db={db} meta={m} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setAnaliseIA(false)} />}
      {relatorioIA && <ModalRelatorioDevolutiva db={db} usuario={usuario} meta={m} onFechar={() => setRelatorioIA(false)} />}
      {remocao && <div onKeyDown={(e) => e.stopPropagation()}><ModalConfirmar {...remocao} onFechar={() => setRemocao(null)} onConfirmar={() => { setRemocao(null); remocao.onConfirmar(); }} /></div>}
      {excluir && <ModalMotivo titulo="Arquivar esta meta?" texto="A meta sai das listas e dos indicadores e fica guardada no Arquivo de metas, com checklist, comentários, anexos e histórico. A Diretoria pode restaurá-la quando quiser." rotuloBotao="Arquivar meta" perigo onFechar={() => setExcluir(false)} onConfirmar={(motivo) => { try { Promise.resolve(mutar((d) => { arquivarMeta(d, m.id, motivo, usuario); registrarHistoricoMeta(d, m, "Arquivada", `Meta arquivada por ${usuario.nome}. Motivo: ${motivo}`, usuario); return d; }, "Meta arquivada", { detalhe: `${m.titulo}. Meta arquivada. Motivo: ${motivo}` })).catch((e) => setToast(e.message)); } catch (e) { setToast(e.message); return; } setExcluir(false); onFechar(); setToast(AMBIENTE.DEMO ? "Meta arquivada na demonstração." : "Arquivamento da meta aguardando confirmação."); }} />}
    </Modal>
  );
}

export { ModalDetalheMeta };
