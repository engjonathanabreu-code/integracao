import { emSegundoPlano, MENSAGEM_SEGUNDO_PLANO, criarConfirmacaoMeta, camposAlterados, resumoEdicaoMeta, devolutivaAoSalvar } from './confirmacao-criacao-meta.js';
import { semanaAoSalvar } from './metas-semana.js';
import { comAutoriaChecklist, mesclarChecklistEditado } from './metas-checklist.js';
import { checklistModeloMeta } from './metas-checklist-modelo.js';
import { resumoAntesDeSalvarMeta } from './metas-resumo-salvar.js';
import { origemAnaliseDevolutiva, AVISO_ANALISE_PENDENTE, marcarAnalisePendenteDevolutiva } from "./devolutivas-ia-validacao.js";
import { catalogoDevolutivas } from "./devolutivas-catalogo.js";
import { podeUsarAgentes } from "./permissoes.js";
import { setoresUnicos } from "./metas-organizacao.js";
import { arquivosOriginaisDevolutiva, validarLoteDevolutiva } from './metas-identidade.js';
import { Trash2, Plus, Copy } from "lucide-react";
import SugestoesMetas from './SugestoesMetas.jsx';
import { recusarConclusaoMeta } from './recusas-metas.js';
import { diaCivilEvento } from './calendario-ocorrencias.js';
import { prazoSugeridoMeta } from './metas-uso.js';
import { errosVisiveisMeta } from './interface-regras.js';
import { erroPrazoSemanaMeta, devolutivaRestaurada, descreverMudancasMeta, aplicarDevolutivaEditada, confirmacaoDesmarcarDevolutiva, statusMetaBloqueadoNaEdicao, opcoesResponsaveisMeta } from './metas-edicao.js';
import { useState, useRef } from "react";
import { MAX_ARQUIVO, EXTENSOES_ACEITAS, clone, uid, dataBR, armazenamento, lerBase64, analisarTeorDevolutivaIA, sugerirIcone, SeletorIcone, confirmarSaidaEdicao, Modal, ModalConfirmar, novaNotificacao, rotuloNucleo, BuscaItem, ORIGENS_DEVOLUTIVA, PREFIXO_ARQ_DEV, AMBIENTE, META_STATUS, aprovaMetas, semanaISO, rotuloAssociacao, registrarHistoricoMeta } from './App.jsx';

const ASSOC_TIPOS = [["plano", "Plano de Trabalho"], ["nucleo", "Processo"], ["ordem_servico", "Ordem de Serviço"], ["avulsa", "Meta avulsa"]];

function ModalMetaERP({ db, meta, usuario, prefill, mutar, setToast, onFechar, onDetalhe }) {
  const nova = !meta;
  const [f, setF] = useState(() => nova
    ? { devolutiva: false, origemDev: "Prefeitura", chegadaDev: diaCivilEvento(new Date()), prazoDev: "", titulo: "", observacoes: "", checklistItens: [], semana_inicio: semanaISO(), prazo: prazoSugeridoMeta(), status: "Em andamento", setor: prefill?.setor || "", associacao_tipo: prefill?.associacao_tipo || "avulsa", associacao_id: prefill?.associacao_id || "", responsaveis: prefill?.responsaveis || [], icone: "" }
    : { devolutiva: !!meta.devolutiva, origemDev: meta.devolutiva?.origem || "Prefeitura", chegadaDev: meta.devolutiva?.chegada || "", prazoDev: meta.devolutiva?.prazo || "", titulo: meta.titulo, observacoes: meta.observacoes || "", checklistItens: (meta.checklist || []).map((c) => ({ id: c.id, titulo: c.titulo, concluido: !!c.concluido })), semana_inicio: meta.semana_inicio || semanaISO(), prazo: meta.prazo || "", status: meta.status, setor: meta.setor || "", associacao_tipo: meta.associacao_tipo || "avulsa", associacao_id: meta.associacao_id || "", responsaveis: [...(meta.responsaveis || [])], icone: meta.icone || "" });
  const camposIniciais = useRef(f);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const [arquivosDev, setArquivosDev] = useState([]);
  const [confirmarDesmarcarDev, setConfirmarDesmarcarDev] = useState(null);
  const [registroDevId, setRegistroDevId] = useState("");
  const registroDev = (db.metas || []).find(m => m.id === registroDevId && m.devolutiva);
  const [salvando, setSalvando] = useState(false);
  const tentativaMeta = useRef(null), preparandoMeta = useRef(false), avisoAnalisePendente = useRef(""), anexosTentativa = useRef([]);
  // One operation (and one goal id) per opening of the form: saving again
  // resumes the same request instead of creating a second goal.
  const idOperacaoMeta = useRef(null), idMetaNova = useRef(null);
  if (!idOperacaoMeta.current) idOperacaoMeta.current = uid("a");
  if (nova && !idMetaNova.current) idMetaNova.current = uid("mt");
  const rascunhoSujo = JSON.stringify(camposIniciais.current) !== JSON.stringify(f) || arquivosDev.length > 0 || !!registroDevId;
  const confirmarCriacao = async () => {
    setSalvando(true); setErroDev("");
    try {
      await tentativaMeta.current.executar();
      setToast((nova ? (AMBIENTE.DEMO ? "Meta criada na demonstração." : "Meta criada e atribuída. Gravação confirmada.") : (AMBIENTE.DEMO ? "Meta atualizada na demonstração." : "Dados da meta atualizados. Gravação confirmada.")) + avisoAnalisePendente.current);
      onFechar(); if (nova && onDetalhe) onDetalhe();
    } catch (e) {
      // Still queued and not in review: not a failure, and no new goal may be created.
      if (emSegundoPlano(e)) { setToast(MENSAGEM_SEGUNDO_PLANO); onFechar(); return; }
      // Nothing was sent: release the form (as the client record does) so the next
      // save uses what is on screen; files kept for this attempt are discarded.
      const naoEnviada = tentativaMeta.current.naoEnviada();
      if (naoEnviada) { const soltos = anexosTentativa.current; anexosTentativa.current = []; tentativaMeta.current = null; Promise.allSettled(soltos.map(a => armazenamento.del(a.chave))); }
      setErroDev(naoEnviada ? `${e.message} Nada foi enviado. O formulário continua aberto; depois de resolver o aviso, tente novamente.` : `${e.message || "Não foi possível confirmar a gravação."} ${nova ? "Não crie outra meta. " : ""}Confira Pendências de sincronização ou confirme novamente este mesmo pedido.`);
    } finally { preparandoMeta.current=false; setSalvando(false); }
  };
  const estadoEdicao = salvando ? "enviando" : tentativaMeta.current && !tentativaMeta.current.naoEnviada() ? "pendente" : rascunhoSujo ? "rascunho" : undefined;
  const fechar = () => {
    if (!preparandoMeta.current && confirmarSaidaEdicao(estadoEdicao)) onFechar();
  };
  const [erroDev, setErroDev] = useState("");
  const addItemChecklist = () => setF((x) => (x.checklistItens.some((y) => !y.titulo.trim()) ? x : { ...x, checklistItens: [...x.checklistItens, { id: uid("c"), titulo: "", concluido: false }] }));
  // USO-M6: checklist vazio ganha como modelo o da meta mais recente do mesmo tipo.
  const modeloChecklist = f.checklistItens.some((x) => x.titulo.trim()) ? null : checklistModeloMeta(db.metas, { titulo: f.titulo, setor: f.setor, associacao_tipo: f.associacao_tipo, devolutiva: f.devolutiva, excluirId: meta?.id });
  const usarModeloChecklist = () => setF((x) => ({ ...x, checklistItens: modeloChecklist.itens.map((titulo) => ({ id: uid("c"), titulo, concluido: false })) }));
  const erros = [];
  if (f.titulo.trim().length < 3) erros.push("Informe o título da meta");
  if (!f.responsaveis.length) erros.push("Selecione ao menos um responsável");
  // USO-M10: 16 metas estavam sem setor; com setores cadastrados, a meta precisa de um.
  const setoresAtivosMeta = setoresUnicos(db.setoresMeta).filter((s) => s.ativo !== false);
  if (setoresAtivosMeta.length && !f.setor) erros.push("Selecione o setor da meta");
  if (f.associacao_tipo !== "avulsa" && !f.associacao_id) erros.push("Selecione o item que será associado à meta");
  // EDI-M6: prazo antes da segunda-feira da semana não é aceito (a devolutiva segue a regra da chegada).
  if (!f.devolutiva && erroPrazoSemanaMeta({ prazo: f.prazo, semana: semanaAoSalvar(f.semana_inicio, meta?.semana_inicio), semanaDigitada: f.semana_inicio }, nova ? null : camposIniciais.current)) erros.push("O prazo não pode ser antes do início da semana");
  if (f.devolutiva) {
    if (nova && !registroDev) erros.push("Cadastre a devolutiva em Metas > Devolutivas e selecione o registro acima");
    if (registroDev && f.associacao_id !== registroDev.associacao_id) erros.push("O núcleo deve ser o mesmo da devolutiva vinculada");
    if (nova && !(db.nucleos || []).some(n => n.id === f.associacao_id && (db.municipios || []).some(m => m.id === n.municipioId))) erros.push("A devolutiva precisa de Município e Núcleo válidos");
    if (f.associacao_tipo !== "nucleo" || !f.associacao_id) erros.push("Uma devolutiva precisa estar ligada a um processo");
    if (!f.chegadaDev) erros.push("Informe a data de chegada da devolutiva");
    if (!f.prazoDev) erros.push("Informe o prazo final para responder");
    if (f.prazoDev && f.chegadaDev && f.prazoDev < f.chegadaDev) erros.push("O prazo não pode ser antes da chegada");
    if (!registroDev && !arquivosDev.length && !devolutivaRestaurada(meta)?.textoOriginal?.trim() && !(meta && (meta.arquivos || []).length)) erros.push("Envie o arquivo da devolutiva");
  }
  const [tocados, setTocados] = useState({}), [tentouSalvar, setTentouSalvar] = useState(false);
  const tocar = (campo) => setTocados((t) => (t[campo] ? t : { ...t, [campo]: true }));
  const ev = errosVisiveisMeta(erros, tocados, tentouSalvar);
  const opcoesAssoc = f.associacao_tipo === "plano" ? (db.planos || []).map((p) => [p.id, p.titulo])
    : f.associacao_tipo === "nucleo" ? (db.nucleos || []).map((n) => [n.id, `${rotuloNucleo(db, n)}${n.nome ? `, ${n.nome}` : ""}${n.responsavel ? ` — ${n.responsavel}` : ""}`])
    : f.associacao_tipo === "ordem_servico" ? (db.ordensServico || []).map((o) => [o.id, o.nome]) : [];
  const salvar = async () => {
    if (preparandoMeta.current || salvando) return;
    if (tentativaMeta.current) { preparandoMeta.current=true; await confirmarCriacao(); return; }
    if (erros.length) { setTentouSalvar(true); setTimeout(() => document.querySelector(".meta-formulario .msg-erro")?.scrollIntoView?.({ block: "center" }), 0); return; }
    preparandoMeta.current=true;
    setSalvando(true); setErroDev("");
    const anexos = registroDev ? clone(arquivosOriginaisDevolutiva(registroDev)) : [];
    let novaAnalise = null, falhaIA = null;
    try {
      if (f.devolutiva && arquivosDev.length) {
        // IA indisponível não cancela o salvamento: a meta e os anexos são gravados e a análise fica pendente.
        try {
        const resultado = await analisarTeorDevolutivaIA(arquivosDev, f.observacoes);
        novaAnalise = { ...origemAnaliseDevolutiva("teor", resultado, usuario), resumo: resultado.resumo || "", itens: (resultado.itens || []).map(it => ({...it,id:uid("iv")})), naoIdentificado: resultado.naoIdentificado || [] };
        } catch (e) { falhaIA = e; }
      }
      for (const arquivo of f.devolutiva ? arquivosDev : []) {
        const base64 = await lerBase64(arquivo);
        const anexo = { id: uid("ar"), nome: arquivo.name, tipo: arquivo.type || "application/octet-stream", tamanho: arquivo.size, chave: `${PREFIXO_ARQ_DEV}${uid("k")}`, por: usuario.nome, data: new Date().toISOString() };
        await armazenamento.set(anexo.chave, `data:${anexo.tipo};base64,${base64}`);
        anexos.push(anexo);
      }
    } catch (e) {
      await Promise.allSettled(anexos.filter(a => !registroDev || !arquivosOriginaisDevolutiva(registroDev).some(original => original.chave === a.chave)).map(a => armazenamento.del(a.chave)));
      setErroDev(`Não foi possível guardar os arquivos: ${e.message}. Tente novamente.`);
      preparandoMeta.current=false; setSalvando(false); return;
    }
    avisoAnalisePendente.current = falhaIA ? AVISO_ANALISE_PENDENTE : "";
    anexosTentativa.current = anexos.filter(a => !registroDev || !arquivosOriginaisDevolutiva(registroDev).some(original => original.chave === a.chave));
    const itens = f.checklistItens.map((x) => ({ ...x, titulo: x.titulo.trim() })).filter((x) => x.titulo);
    const base = { titulo: f.titulo.trim(), observacoes: f.observacoes.trim(), semana_inicio: semanaAoSalvar(f.semana_inicio, meta?.semana_inicio), prazo: f.devolutiva ? f.prazoDev : f.prazo, status: f.status, setor: f.setor, associacao_tipo: f.associacao_tipo, associacao_id: f.associacao_tipo === "avulsa" ? "" : f.associacao_id, responsaveis: f.responsaveis, icone: f.icone,
      devolutiva: f.devolutiva ? { ...devolutivaRestaurada(meta), ...(registroDev ? clone(registroDev.devolutiva) : {}), ...(registroDev ? {registroId:registroDev.devolutiva.registroId || registroDev.id} : {}), ...(novaAnalise ? {analiseIA:{etapa1:{...novaAnalise,arquivosAnalisados:anexos.map(a => ({id:a.id,nome:a.nome,chave:a.chave}))},etapa2:null}} : falhaIA ? {analiseIA:marcarAnalisePendenteDevolutiva((registroDev || meta)?.devolutiva?.analiseIA, falhaIA)} : {}), origem: f.origemDev, chegada: f.chegadaDev, prazo: f.prazoDev } : null };
    if (nova) {
      const m = { id: idMetaNova.current, erpId: null, ...base, criadoPor: usuario.id, nucleos: base.associacao_tipo === "nucleo" ? [base.associacao_id] : [], checklist: itens.map((x) => { const c = { id: x.id || uid("c"), titulo: x.titulo, concluido: !!x.concluido }; return c.concluido ? comAutoriaChecklist(c, { por: usuario.nome, em: new Date().toISOString() }) : c; }), comentarios: [], historico: [], arquivos: anexos };
      tentativaMeta.current=criarConfirmacaoMeta(() => (AMBIENTE.DEMO ? mutar : mutar.confirmado)((d) => {
        d.metas.unshift(m);
        registrarHistoricoMeta(d, m, "Criada", `${m.devolutiva ? `Devolutiva da ${m.devolutiva.origem} recebida em ${dataBR(m.devolutiva.chegada)}` : "Meta"} criada por ${usuario.nome}.`, usuario);
        anexos.forEach(anexo => registrarHistoricoMeta(d, m, "Arquivo enviado", `${anexo.nome}, ${(anexo.tamanho / 1024).toFixed(0)} KB`, usuario));
        const outros = m.responsaveis.filter((id) => id !== usuario.id);
        if (outros.length) novaNotificacao(d, { titulo: `Nova meta: ${m.titulo}`, texto: `${usuario.nome} atribuiu a você. Semana de ${dataBR(m.semana_inicio)}${m.prazo ? `, prazo ${dataBR(m.prazo)}` : ""}.`, rota: { pag: "metas" }, usuarios: outros, metaId: m.id });
        return d;
      }, "Meta criada", { id: idOperacaoMeta.current, detalhe: `${m.titulo}, ${rotuloAssociacao(db, m)}` }, { permitirOffline: true }));
      await confirmarCriacao();
      return;
    } else {
      // Apply only what this form changed since it was opened; fields another
      // user changed meanwhile stay as they are.
      const fi = camposIniciais.current;
      const inicial = { titulo: fi.titulo.trim(), observacoes: fi.observacoes.trim(), semana_inicio: fi.semana_inicio, prazo: fi.devolutiva ? fi.prazoDev : fi.prazo, status: fi.status, setor: fi.setor, associacao_tipo: fi.associacao_tipo, associacao_id: fi.associacao_tipo === "avulsa" ? "" : fi.associacao_id, responsaveis: fi.responsaveis, icone: fi.icone,
        devolutiva: fi.devolutiva ? { ...meta.devolutiva, origem: fi.origemDev, chegada: fi.chegadaDev, prazo: fi.prazoDev } : null };
      const alterado = camposAlterados(inicial, base);
      // Histórico com o valor anterior e o novo de cada campo alterado.
      const opcoesMudanca = { campos: alterado, nomeUsuario: (id) => (db.usuarios || []).find((u) => u.id === id)?.nome || "usuário removido", rotuloAssociacao: (x) => (x.associacao_tipo && x.associacao_tipo !== "avulsa" ? rotuloAssociacao(db, x) : "") };
      const checklistAlterado = JSON.stringify(fi.checklistItens.map((x) => ({ ...x, titulo: x.titulo.trim() })).filter((x) => x.titulo)) !== JSON.stringify(itens);
      // The history describes exactly what is written below, not a comparison with the copy on screen (COD-M6):
      // "de X para Y" for each written field (EDI-M4), plus what that description does not cover
      // (icon, checklist and devolutiva data other than its deadline, already shown as the goal deadline).
      const devolutivaDadosMudaram = !!(inicial.devolutiva && base.devolutiva) && ["origem", "chegada"].some((k) => (inicial.devolutiva[k] || "") !== (base.devolutiva[k] || ""));
      const extrasMud = resumoEdicaoMeta(alterado, base, dataBR, checklistAlterado).filter((x) => x === "ícone" || x === "checklist" || (x === "dados da devolutiva" && devolutivaDadosMudaram));
      const mud = descreverMudancasMeta(inicial, base, opcoesMudanca);
      mud.push(...extrasMud);
      tentativaMeta.current=criarConfirmacaoMeta(() => (AMBIENTE.DEMO ? mutar : mutar.confirmado)((d) => {
        const q = d.metas.find((x) => x.id === meta.id);
        const antesQ = { ...q };
        if (alterado.status) {
          if (q.status === "Aguardando aprovação" && base.status === "Em andamento") recusarConclusaoMeta(q,usuario,"Conclusão devolvida para ajustes pela edição da meta.",uid("h"),new Date().toISOString(),d.usuarios);
          if (base.status !== "Aguardando aprovação") q.solicitacaoConclusao = null;
        }
        for (const k of Object.keys(alterado)) if (k !== "devolutiva") q[k] = base[k];
        // Desmarcar a devolutiva guarda os dados (análise da IA inclusive) em vez de apagá-los (EDI-M3);
        // editada, grava só os campos dela que este formulário mudou (COD-M9).
        if (alterado.devolutiva) aplicarDevolutivaEditada(q, devolutivaAoSalvar(q.devolutiva, inicial.devolutiva, base.devolutiva), usuario, new Date().toISOString());
        if (alterado.associacao_tipo || alterado.associacao_id) q.nucleos = base.associacao_tipo === "nucleo" ? [base.associacao_id] : [];
        const antesChecklist = q.checklist || [];
        if (checklistAlterado) {
          // EDI-M8: marcar ou desmarcar aqui grava quem e quando, como no detalhe da meta.
          const checklistMesclado = mesclarChecklistEditado(antesChecklist, fi.checklistItens, itens, () => uid("c"), { por: usuario.nome, em: new Date().toISOString() });
          q.checklist = checklistMesclado.checklist;
          checklistMesclado.alternados.forEach((c) => registrarHistoricoMeta(d, q, c.concluido ? "Checklist concluído" : "Checklist reaberto", c.titulo, usuario));
          checklistMesclado.adicionados.forEach((x) => registrarHistoricoMeta(d, q, "Checklist adicionado", x.titulo, usuario));
          checklistMesclado.removidos.forEach((c) => registrarHistoricoMeta(d, q, "Checklist removido", c.titulo, usuario));
        }
        if (anexos.length) { q.arquivos = [...(q.arquivos || []), ...anexos]; anexos.forEach(anexo => registrarHistoricoMeta(d, q, "Arquivo enviado", `${anexo.nome}, ${(anexo.tamanho / 1024).toFixed(0)} KB`, usuario)); }
        const mudQ = [...descreverMudancasMeta(antesQ, base, opcoesMudanca), ...extrasMud];
        registrarHistoricoMeta(d, q, "Editada", `Dados da meta atualizados: ${mudQ.join("; ") || "sem mudanças"}.`, usuario);
        return d;
      }, "Meta editada", { id: idOperacaoMeta.current, detalhe: `${meta.titulo}: ${mud.join("; ") || "sem mudanças"}` }, { permitirOffline: true }));
      await confirmarCriacao();
    }
  };
  // Directors creating a goal get three suggestions from the AI agent beside the form.
  const sugerir = nova && podeUsarAgentes(usuario);
  const usarSugestao = (s) => {
    const prazo = new Date(); prazo.setDate(prazo.getDate() + s.prazoDias);
    setF((x) => ({ ...x, titulo: s.titulo, observacoes: s.motivo ? `${s.motivo}${x.observacoes.trim() ? `\n\n${x.observacoes.trim()}` : ""}` : x.observacoes,
      prazo: x.devolutiva ? x.prazo : `${prazo.getFullYear()}-${String(prazo.getMonth() + 1).padStart(2, "0")}-${String(prazo.getDate()).padStart(2, "0")}`,
      checklistItens: [...x.checklistItens.filter((c) => c.titulo.trim()), ...s.checklist.map((titulo) => ({ id: uid("c"), titulo, concluido: false }))] }));
    setToast("Sugestão aplicada. Revise e escolha os responsáveis.");
  };
  return (
    <Modal titulo={nova ? "Nova Meta" : "Editar meta"} largura={sugerir ? 1040 : 640} onFechar={fechar}
      rodape={<><button className="btn" disabled={salvando} onClick={fechar}>Cancelar</button><button className="btn btn-primario" disabled={salvando || (!!tentativaMeta.current && !tentativaMeta.current.podeRetentar())} onClick={salvar}>{salvando ? "Confirmando…" : tentativaMeta.current ? "Confirmar mesmo pedido" : "Salvar"}</button></>}>
      {erroDev && <div className="msg-erro" role="alert">{erroDev}</div>}
      {tentativaMeta.current && <p role="status">Formulário preservado. Uma nova tentativa acompanha este mesmo pedido.</p>}
      <fieldset data-estado-edicao={estadoEdicao} disabled={salvando || !!tentativaMeta.current} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <div className={sugerir ? "meta-com-sugestoes" : undefined}>
      <div className="meta-formulario">
      <label className="tag" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", display: "flex", alignItems: "center", gap: 8, marginBottom: 12, whiteSpace: "normal" }}>
        <span className="chave"><input type="checkbox" checked={f.devolutiva} onChange={(e) => {
          if (!e.target.checked) { const pergunta = !nova && confirmacaoDesmarcarDevolutiva(meta); if (pergunta) { setConfirmarDesmarcarDev(pergunta); return; } }
          set("devolutiva", e.target.checked);
          if (e.target.checked) { set("associacao_tipo", "nucleo"); const guardada = !meta?.devolutiva && devolutivaRestaurada(meta); if (guardada) setF((x) => ({ ...x, origemDev: guardada.origem || x.origemDev, chegadaDev: guardada.chegada || x.chegadaDev, prazoDev: guardada.prazo || x.prazoDev })); }
        }} /><span /></span>
        Esta meta é uma devolutiva
      </label>
      {f.devolutiva && <BuscaItem id="devregistrada" rotulo="Vincular devolutiva cadastrada" mostrarTodos itens={catalogoDevolutivas(db.metas).filter(r => r.meta.id !== meta?.id).map(({meta:m}) => [m.id, m.titulo + " — " + rotuloAssociacao(db,m)])} valor={registroDevId} onEscolher={id => { const m = db.metas.find(x => x.id === id); setRegistroDevId(id); if(m) {setArquivosDev([]);setF(x => ({...x, associacao_tipo:"nucleo", associacao_id:m.associacao_id, origemDev:m.devolutiva.origem, chegadaDev:m.devolutiva.chegada, prazoDev:m.devolutiva.prazo || m.prazo}));} }} placeholder="Buscar por título, município ou núcleo" />}
      {f.devolutiva && ev.registroDev && <div className="msg-erro" role="alert" style={{ marginBottom: 10 }}>{ev.registroDev}</div>}
      {f.devolutiva && (
        <div className="card" style={{ padding: 14, marginBottom: 12 }}>
          <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
            <div><label className="rot" htmlFor="mtdo">Origem</label><select id="mtdo" className="inp" value={f.origemDev} onChange={(e) => set("origemDev", e.target.value)}>{ORIGENS_DEVOLUTIVA.map((o) => <option key={o}>{o}</option>)}</select></div>
            <div><label className="rot" htmlFor="mtdc">Data de chegada</label><input id="mtdc" type="date" className={`inp${ev.chegadaDev ? " erro" : ""}`} value={f.chegadaDev} onBlur={() => tocar("chegadaDev")} onChange={(e) => set("chegadaDev", e.target.value)} />{ev.chegadaDev && <div className="msg-erro" role="alert">{ev.chegadaDev}</div>}</div>
            <div><label className="rot" htmlFor="mtdp">Prazo final</label><input id="mtdp" type="date" className={`inp${ev.prazoDev ? " erro" : ""}`} value={f.prazoDev} onBlur={() => tocar("prazoDev")} onChange={(e) => set("prazoDev", e.target.value)} />{ev.prazoDev && <div className="msg-erro" role="alert">{ev.prazoDev}</div>}</div>
          </div>
          <label className="rot" htmlFor="mtda" style={{ marginTop: 12 }}>Arquivos da devolutiva (até 5)</label>
          <input id="mtda" type="file" multiple accept={EXTENSOES_ACEITAS} disabled={salvando} className="inp" onChange={(e) => {
            const novos = Array.from(e.target.files || []); e.target.value = "";
            if (novos.length + arquivosDev.length + (meta?.arquivos || []).length > 5) { setErroDev("Cada devolutiva permite até 5 arquivos. Remova um arquivo antes de adicionar outro."); return; }
            const invalido = validarLoteDevolutiva(novos, arquivosDev.length + (meta?.arquivos || []).length, EXTENSOES_ACEITAS.split(","), MAX_ARQUIVO);
            if (invalido) { setErroDev(invalido); return; }
            setErroDev(""); setArquivosDev(atuais => [...atuais, ...novos]);
          }} />
          {arquivosDev.map((a, i) => <div key={i} className="flex items-center gap-2" style={{marginTop:6}}><span style={{flex:1}}>{a.name}</span><button className="btn-icone" disabled={salvando} aria-label={`Remover ${a.name}`} onClick={() => {setArquivosDev(atual => atual.filter((_,j) => j !== i));setErroDev("");}}><Trash2 size={14} /></button></div>)}
          {!nova && erroDev && <div className="msg-erro" role="alert">{erroDev}</div>}
          {ev.arquivosDev && <div className="msg-erro" role="alert">{ev.arquivosDev}</div>}
          <div className="ajuda">Os arquivos ficam guardados com a meta e aparecem na aba Devolutivas do processo. O prazo da meta passa a ser o prazo final da devolutiva.</div>
          {meta && (meta.arquivos || []).length > 0 && <div className="ajuda">Já anexado: {(meta.arquivos || []).map((a) => a.nome).join(", ")}</div>}
        </div>
      )}
      <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="mtt">Título da meta (obrigatório)</label><input id="mtt" className={`inp${ev.titulo ? " erro" : ""}`} value={f.titulo} aria-required="true" aria-invalid={!!ev.titulo} onBlur={() => tocar("titulo")} onChange={(e) => set("titulo", e.target.value)} />{ev.titulo && <div className="msg-erro" role="alert">{ev.titulo}</div>}</div>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="mto">Observações</label><textarea id="mto" className="inp" rows={2} value={f.observacoes} placeholder="Contexto, instruções ou observações da meta" onChange={(e) => set("observacoes", e.target.value)} /></div>
        <div style={{ gridColumn: "1 / -1" }}>
          <span className="rot">Checklist ({f.checklistItens.filter((x) => x.concluido).length} de {f.checklistItens.length})</span>
          {f.checklistItens.map((x, i) => (
            <div key={x.id || i} className="item-checklist">
              <input type="checkbox" checked={!!x.concluido} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} aria-label={`Concluir ${x.titulo || "item"}`}
                onChange={() => set("checklistItens", f.checklistItens.map((y, j) => (j === i ? { ...y, concluido: !y.concluido } : y)))} />
              <input className="inp" value={x.titulo} placeholder="Descreva o item" aria-label={`Item ${i + 1} do checklist`}
                onChange={(e) => set("checklistItens", f.checklistItens.map((y, j) => (j === i ? { ...y, titulo: e.target.value } : y)))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItemChecklist(); } }} />
              <button className="btn-icone" onClick={() => set("checklistItens", f.checklistItens.filter((y, j) => j !== i))} aria-label={`Remover item ${i + 1}`}><Trash2 size={14} /></button>
            </div>
          ))}
          <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={addItemChecklist}><Plus size={14} />Adicionar item</button>
          {modeloChecklist && <button className="btn btn-sm" style={{ marginTop: 8, marginLeft: 8 }} onClick={usarModeloChecklist} title={`Meta de ${modeloChecklist.motivo}. Os itens entram desmarcados e podem ser editados antes de salvar.`}><Copy size={14} />Usar o checklist de “{modeloChecklist.titulo}” ({modeloChecklist.itens.length} {modeloChecklist.itens.length === 1 ? "item" : "itens"})</button>}
          <div className="ajuda">Marque os que já estão feitos. O Enter cria o próximo item.</div>
        </div>
        <div><label className="rot" htmlFor="mts">Semana</label><input id="mts" type="date" className="inp" value={f.semana_inicio} onChange={(e) => set("semana_inicio", e.target.value)} />{semanaAoSalvar(f.semana_inicio, meta?.semana_inicio) !== f.semana_inicio && <div className="ajuda">A semana começa na segunda-feira: será gravada como {dataBR(semanaAoSalvar(f.semana_inicio, meta?.semana_inicio))}.</div>}</div>
        <div><label className="rot" htmlFor="mtp">Prazo (opcional)</label><input id="mtp" type="date" className={`inp${ev.prazo ? " erro" : ""}`} min={f.devolutiva ? undefined : semanaAoSalvar(f.semana_inicio, meta?.semana_inicio) || undefined} value={f.devolutiva ? f.prazoDev : f.prazo} disabled={f.devolutiva} onBlur={() => tocar("prazo")} onChange={(e) => set("prazo", e.target.value)} />{f.devolutiva && <div className="ajuda">Vem do prazo final da devolutiva.</div>}{ev.prazo && <div className="msg-erro" role="alert">{ev.prazo}</div>}</div>
        <div><label className="rot" htmlFor="mtst">Status</label><select id="mtst" className="inp" value={f.status} onChange={(e) => set("status", e.target.value)}>{META_STATUS.map((x) => <option key={x} disabled={statusMetaBloqueadoNaEdicao(x, nova ? "" : camposIniciais.current.status, aprovaMetas(usuario))}>{x}</option>)}</select></div>
        <div><label className="rot" htmlFor="mtse">{setoresAtivosMeta.length ? "Setor (obrigatório)" : "Setor"}</label><select id="mtse" className={`inp${ev.setor ? " erro" : ""}`} value={f.setor} aria-invalid={!!ev.setor} onBlur={() => tocar("setor")} onChange={(e) => { tocar("setor"); set("setor", e.target.value); }}><option value="">{setoresAtivosMeta.length ? "Selecione o setor" : "Sem setor"}</option>{setoresAtivosMeta.map((s) => <option key={s.id}>{s.nome}</option>)}</select>{ev.setor && <div className="msg-erro" role="alert">{ev.setor}</div>}</div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="rot" htmlFor="mta">Associar meta a</label>
          <select id="mta" className="inp" value={f.associacao_tipo} onChange={(e) => { set("associacao_tipo", e.target.value); set("associacao_id", ""); }}>{ASSOC_TIPOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          {ev.associacao && <div className="msg-erro" role="alert">{ev.associacao}</div>}
        </div>
        {f.associacao_tipo !== "avulsa" && (
          <div style={{ gridColumn: "1 / -1" }}>
            <BuscaItem id="mtai" rotulo="Item associado" itens={opcoesAssoc} valor={f.associacao_id} onEscolher={(v) => set("associacao_id", v)}
              placeholder={f.associacao_tipo === "nucleo" ? "Buscar por município, remessa ou núcleo" : f.associacao_tipo === "ordem_servico" ? "Buscar pelo nome da ordem de serviço" : "Buscar pelo nome do plano"} />
          </div>
        )}
      </div>
      {/* USO-M10: nenhuma das 180 metas escolheu ícone; a escolha fica recolhida e o card usa o sugerido. */}
      <details style={{ marginTop: 14 }} open={camposIniciais.current.icone ? true : undefined}><summary className="rot" style={{ cursor: "pointer", display: "list-item" }}>Ícone do card (opcional)</summary><SeletorIcone valor={f.icone} sugestao={sugerirIcone(f.titulo)} onEscolher={(v) => set("icone", v)} rotulo="Escolha um ícone ou deixe em auto (o card usa o sugerido)" /></details>
      <span className="rot" style={{ marginTop: 14 }}>Responsáveis (obrigatório)</span>
      <div className="flex flex-wrap gap-2">
        {/* EDI-M10: quem já estava atribuído aparece mesmo inativo, com etiqueta, para poder ser desmarcado. */}
        {opcoesResponsaveisMeta(db.usuarios, nova ? [] : camposIniciais.current.responsaveis).map((u) => (
          <label key={u.id} className={`tag ${f.responsaveis.includes(u.id) ? "tag-neutra" : ""}`} style={{ border: "1px solid var(--line)", padding: "5px 10px", cursor: "pointer" }}>
            <input type="checkbox" checked={f.responsaveis.includes(u.id)} onChange={() => { tocar("responsaveis"); set("responsaveis", f.responsaveis.includes(u.id) ? f.responsaveis.filter((x) => x !== u.id) : [...f.responsaveis, u.id]); }} style={{ accentColor: "#0F5F5B" }} />{u.nome}{u.etiqueta && <span className="ajuda" style={{ margin: "0 0 0 4px" }}>({u.etiqueta})</span>}
          </label>
        ))}
      </div>
      {ev.responsaveis && <div className="msg-erro" role="alert">{ev.responsaveis}</div>}
      {tentouSalvar && erros.length > 0 && <div className="msg-erro" role="alert" style={{ marginTop: 10 }}>Confira os campos destacados acima antes de salvar.{ev.geral ? ` ${ev.geral}` : ""}</div>}
      {/* USO-M7: o que o Salvar vai gravar, visível antes de salvar. */}
      {(() => { const resumo = resumoAntesDeSalvarMeta(nova ? null : camposIniciais.current, { ...f, semana_inicio: semanaAoSalvar(f.semana_inicio, meta?.semana_inicio) }, (id) => (db.usuarios || []).find((u) => u.id === id)?.nome || "Usuário removido"); return resumo.length > 0 && <div className="card" role="status" style={{ padding: "10px 14px", marginTop: 12, background: "var(--soft)" }}><strong style={{ color: "var(--titulo)" }}>{nova ? "Ao salvar, a meta será criada" : "Ao salvar, muda"}</strong><ul style={{ margin: "4px 0 0 18px", padding: 0 }}>{resumo.map((l) => <li key={l}>{l}</li>)}</ul></div>; })()}
      </div>
      {sugerir && <SugestoesMetas setorMeta={f.setor} onUsar={usarSugestao} />}
      </div>
      </fieldset>
      {confirmarDesmarcarDev && <div onKeyDown={(e) => e.stopPropagation()}><ModalConfirmar {...confirmarDesmarcarDev} onFechar={() => setConfirmarDesmarcarDev(null)} onConfirmar={() => { setConfirmarDesmarcarDev(null); set("devolutiva", false); }} /></div>}
    </Modal>
  );
}

export { ModalMetaERP };
