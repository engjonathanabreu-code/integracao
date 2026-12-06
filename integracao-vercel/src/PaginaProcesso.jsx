import { conciliarEdicoes } from './concorrencia.js';
import { emSegundoPlano, MENSAGEM_SEGUNDO_PLANO, criarConfirmacaoMeta } from './confirmacao-criacao-meta.js';
import { linhaDocumentalAtual } from './documentos-pessoas.js';
import { resumoSugestoesIA, contagemSugestoesIA, anotarSugestoesIA } from './documentos-ia-registro.js';
import { cpfDispensado } from './pessoa-menor.js';
import { temSessao, lerTabela as lerTabelaCompartilhada } from './dados-compartilhados.js';
import { camposAlteradosFicha, achatar, rascunhoAposRecarga } from './ficha-alteracoes.js';
import { ESPERA_SALVAMENTO_AUTOMATICO_MS, rascunhoAposSalvar, podeSalvarSozinho, textoCadastroSalvo, textoBarraCadastro } from './ficha-salvamento.js';
import { resolverCodigoMorador, mensagemCodigoRepetido, erroCodigoMorador, consultarCodigoNoServidor, outrosComCodigo } from "./codigo-morador.js";
import { resolverQualificacaoCadastro, qualificacaoParaGravar } from './qualificacoes-nucleo.js';
import { permissoes, SETORES, SETOR_DA_ETAPA } from './permissoes.js';
import { Star, MapPin, UserPlus, Wallet, Landmark, Headset, Sparkles, Camera, ScrollText, MessageSquare, History, Check, AlertTriangle, Undo2, Copy, Pencil, RefreshCw, Trash2, Plus } from "lucide-react";
import { separarQuadraLote } from "../municipio-prf/marcadoresPRF.js";
import { BotaoArquivar } from "./ArquivoCadastros.jsx";
import { campoConfrontante, CONFRONTANTES } from './confrontantes.js';
import { posicaoRolagemAba } from './interface-regras-onda2.js';
import { avisoErrosCadastro, irAoPrimeiroErro, confirmacaoDescarteCadastro } from './interface-regras.js';
import { exigeDocumentoCRM } from './crm-edicao.js';
import { acessoCRM, statusAtualCRM } from './crm-regras.js';
import { contexto, ativo, ehPJ, cnpjValido, cpfValido, so, unidadesDe, ETAPAS, pendencias, TOTAL, requisitosEtapa, preenchido, checklistDoMunicipio, itemRespondido, parseNum, codigoUnidade, MIN_MEMORIAL, letraUnidade } from './requisitos-moradores.js';
import RevisaoConcorrencia from './RevisaoConcorrencia.jsx';
import { errosDigitacaoFicha } from './ficha-validacao.js';
import { avisoDocumentoGravado } from './validadores.js';
import { alteracoesFicha, caminhoPlano, ROTULO_CODIGO_HISTORICO } from './ficha-historico.js';
import { confirmacaoDocumentoRepetido } from './documento-repetido.js';
import { useAtualizacoesAdiadas, adiadaParaFicha, conferirFichaNoServidor } from './atualizacoes-adiadas.js';
import { moverClienteDeMunicipio, AREAS_REVISAO_MUNICIPIO, marcarRevisaoMunicipio, podeMoverMunicipio } from './mover-municipio.js';
import { AvisoRevisaoMunicipio, ModalMoverMunicipio } from './MoverMunicipio.jsx';
import { avisoFichaSemVinculo, MENSAGEM_FICHA_SEM_VINCULO } from './vinculo-ficha.js';
import { remessasParaNovaUnidade } from './nova-unidade.js';
import { useState, useRef, useEffect } from "react";
import { AbaDocumentos } from './AbaDocumentos.jsx';
import { AbaCadastro, BlocoEndereco } from './AbaCadastro.jsx';
import { temEnderecoDaUnidade, conciliarEnderecoDaUnidade, editarEnderecoDaUnidade } from './endereco-unidade.js';
import { AbaComercialCliente } from './AbaComercialCliente.jsx';
import { FinanceiroCliente, HistoricoAtendimento, NUCLEO_ETAPAS, TOTAL_NUCLEO, TAG_FINANCEIRO, TAG_CRM, ROTULOS, clone, uid, dataBR, dataHoraBR, getPath, setPath, SECOES, extrair, bloqueioPeloNucleo, municipioDe, remessaDe, nucleoDe, nomeRemessa, nomeNucleo, codigosUnidades, codigoCliente, IconeEtapa, Tag, Secao, Modal, ModalMotivo, ModalConfirmar, ListaHistorico, caminho, Migalhas, Aviso, Trilha, ListaRequisitos, gerarQualificacao, procurarDocumentoRepetido, ondeCadastro, Miniatura, AMBIENTE, coordBR, useConfirmacaoEdicao, EstadoConfirmacaoEdicao, useCadastros } from './App.jsx';

const SITUACOES = ["Ativo", "Inativo", "Cancelado", "Banido"];

const SECAO_NOME = { requerente: "requerente", conjuge: "cônjuge", corequerentes: "outro requerente", ocupantes: "ocupante", endereco: "endereço", enderecoImovel: "endereço do imóvel", imovel: "imóvel", social: "social", nucleoId: "imóvel", remessaId: "imóvel" };

const contaNoTotal = (r) => !r.opcional;

function rotuloCaminho(k, defs) {
  const partes = k.split(".");
  if (partes[0] === "extras") {
    const def = defs.find((d) => d.id === partes[1]);
    if (!def) return "campo personalizado";
    const subId = /^\d+$/.test(partes[2] || "") ? partes[3] : partes[2];
    const sub = subId ? def.subcampos.find((s) => s.id === subId) : null;
    return sub ? `${def.rotulo}: ${sub.rotulo}` : def.rotulo;
  }
  const ult = partes[partes.length - 1];
  if (partes.includes("enderecoResidencial")) {
    const papel = partes[0] === "corequerentes"
      ? `${partes[2] === "conjuge" ? "cônjuge do " : ""}requerente ${Number(partes[1]) + 2}`
      : SECAO_NOME[partes[0]];
    return ult === "enderecoResidencial" ? `Endereço individual (${papel})` : `${ROTULOS[ult] || ult} (residência de ${papel})`;
  }
  return `${ROTULOS[ult] || ult} (${SECAO_NOME[partes[0]] || partes[0]})`;
}

function PainelEtapa({ db, p, ctx, usuario, mutar, setToast, setModal, onAbrirAba }) {
  const perm = permissoes(usuario);
  const log = { processoId: p.id, remessaId: p.remessaId, municipioId: p.municipioId, nucleoId: p.nucleoId || undefined };
  if (!ativo(p)) {
    return (
      <Secao titulo={`Cliente ${p.situacao.toLowerCase()}`}>
        <p style={{ margin: "0 0 8px" }}>{p.motivoSituacao || "Sem motivo registrado."}</p>
        <p className="ajuda" style={{ margin: "0 0 12px" }}>Não conta para as etapas do núcleo. Os dados continuam guardados.</p>
        {perm.situacao && <button className="btn" onClick={() => setModal({ tipo: "situacao" })}><Undo2 size={16} />Alterar situação</button>}
      </Secao>
    );
  }
  if (p.etapa >= TOTAL) {
    const n = ctx.nucleo;
    return <Secao titulo="Unidade pronta"><p style={{ margin: 0 }}>Todas as etapas da unidade foram cumpridas. {n ? (n.etapa >= TOTAL_NUCLEO ? "O núcleo já concluiu CRF e matrícula." : `CRF e matrícula são feitas no ${n.codigo}, que está em ${NUCLEO_ETAPAS[n.etapa].nome}.`) : ""}</p></Secao>;
  }
  const et = ETAPAS[p.etapa];
  const reqs = requisitosEtapa(et.id, p, ctx);
  const contados = reqs.filter(contaNoTotal);
  const ok = contados.filter((x) => x.ok).length;
  const tudoOk = ok === contados.length;
  const podeEtapa = perm.etapa(et.id);
  const bloqueio = bloqueioPeloNucleo(p, ctx.nucleo);
  const setorNome = SETORES[SETOR_DA_ETAPA[et.id]].nome;
  const alternar = (req) => {
    if (req.bloqueado) return;
    const marcado = req.tipo === "marcador" ? req.marcado : req.ok;
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.checks[req.id] = !q.checks[req.id]; return d; }, marcado ? "Requisito desmarcado" : "Requisito marcado", { ...log, detalhe: `${p.codigo}: ${req.label}` });
  };
  const salvarCampo = (req, valor) => { mutar((d) => { d.processos.find((x) => x.id === p.id).campos[req.id] = valor; return d; }, "Informação da etapa registrada", { ...log, detalhe: `${p.codigo}: ${req.label}: ${valor}` }); setToast(`${req.label} salvo.`); };
  const concluir = () => {
    const prox = p.etapa + 1;
    mutar((d) => { d.processos.find((x) => x.id === p.id).etapa = prox; return d; }, `Etapa concluída: ${et.nome}`, { ...log, detalhe: `${p.codigo} seguiu para ${prox < TOTAL ? ETAPAS[prox].nome : "unidade pronta"}` });
    setToast(prox < TOTAL ? `Etapa concluída. ${p.codigo} seguiu para ${ETAPAS[prox].nome}.` : "Unidade pronta. Falta o núcleo concluir as etapas dele.");
  };
  const retroceder = () => setModal({
    tipo: "motivo", titulo: `Voltar para ${ETAPAS[p.etapa - 1].nome}`, texto: "Use quando algo da etapa anterior precisa ser refeito. Os requisitos cumpridos continuam marcados.", rotuloBotao: "Voltar etapa",
    onConfirmar: (motivo) => { mutar((d) => { { const q=d.processos.find((x) => x.id === p.id);q.etapa=p.etapa-1;q.reaberturaFluxo={de:p.etapa,para:p.etapa-1,motivo:motivo.trim()}; } return d; }, `Etapa reaberta: ${ETAPAS[p.etapa - 1].nome}`, { ...log, detalhe: `${p.codigo}: ${motivo}` }); setModal(null); setToast("Etapa anterior reaberta."); },
  });
  return (
    <section className="card" style={{ padding: 18 }}>
      <div className="flex items-center gap-3">
        <span style={{ width: 48, height: 48, borderRadius: 999, background: "var(--primary)", color: "var(--on-primary, #fff)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}><IconeEtapa id={et.id} tamanho={30} corCheck="#0F5F5B" /></span>
        <div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>{et.grupo === 0 ? `Documental, parte ${p.etapa + 1} de 3` : `Etapa ${p.etapa + 1} de ${TOTAL} da unidade`}. Setor {setorNome}</div>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: 1.2 }}>{et.completo}</h3>
        </div>
      </div>
      <div style={{ fontSize: 13.5, color: tudoOk ? "var(--ok)" : "var(--warning)", fontWeight: 700, marginTop: 10 }}>{ok} de {contados.length} requisitos cumpridos</div>
      <ListaRequisitos reqs={reqs} podeMarcar={podeEtapa} onAlternar={alternar} onCampo={salvarCampo} onEscolha={() => {}} onAbrirAba={onAbrirAba} />
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14, marginTop: 4 }}>
        <button className="btn btn-primario" style={{ width: "100%", justifyContent: "center" }} disabled={!tudoOk || !podeEtapa || !!bloqueio} onClick={concluir}>
          <Check size={16} />{p.etapa === TOTAL - 1 ? "Concluir a unidade" : `Concluir e seguir para ${ETAPAS[p.etapa + 1].nome}`}
        </button>
        <div className="ajuda" style={{ marginTop: 6, color: bloqueio && tudoOk && podeEtapa ? "var(--warning)" : undefined }}>
          {!podeEtapa ? `Somente o setor ${setorNome} ou a Diretoria conclui esta etapa.` : bloqueio || (!tudoOk ? "O botão libera quando todos os requisitos estiverem cumpridos." : "Tudo certo para concluir.")}
        </div>
        {p.etapa > 0 && (podeEtapa || perm.diretor) && <button className="btn-link" style={{ marginTop: 8 }} onClick={retroceder}><Undo2 size={14} />Voltar para a etapa anterior</button>}
      </div>
    </section>
  );
}

// Blocos de qualificação do processo. Os gerados são recalculados na tela e não são gravados (BD-C5); os migrados do Integrado e os editados à mão ficam gravados.
const MODOS_QUALIFICACAO = [["simples", "Simples"], ["completa", "Completa"], ["basica", "Básica (Integrado)"], ["memorial", "Memorial"], ["crf", "CRF"], ["compromisso", "Compromisso"], ["topografia", "Topografia"]];

const qualificacaoVazia = () => ({ textos: {}, origem: {}, faltas: {}, atualizadoEm: "", por: "", desatualizada: false });

function atualizarQualificacao(p, usuario, forcar = false) {
  return qualificacaoParaGravar(p.qualificacao, { forcar, por: usuario?.nome || "sistema" });
}

function AbaQualificacao({ p, usuario, perm, mutar, setToast }) {
  const [modo, setModo] = useState("simples");
  const [editando, setEditando] = useState(null);
  const q = p.qualificacao || null;
  const salvo = q?.textos?.[modo];
  const origem = q?.origem?.[modo] || "";
  const {texto,faltas} = resolverQualificacaoCadastro(p,gerarQualificacao,modo);
  const modosDisponiveis = MODOS_QUALIFICACAO.filter(([k]) => ["simples", "completa"].includes(k) || preenchido(q?.textos?.[k]));
  const podeEditar = perm.diretor || perm.setor === "comercial" || perm.setor === "juridico" || perm.setor === "posprotocolo";
  const log = { processoId: p.id, remessaId: p.remessaId, municipioId: p.municipioId, nucleoId: p.nucleoId || undefined };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setToast("Qualificação copiada."); } catch (e) { setToast("Não foi possível copiar. Selecione o texto e copie manualmente."); }
    mutar((d) => d, "Qualificação copiada", { ...log, detalhe: MODOS_QUALIFICACAO.find(([k]) => k === modo)?.[1] || modo });
  };
  const regerar = () => {
    mutar((d) => { const x = d.processos.find((y) => y.id === p.id); x.qualificacao = atualizarQualificacao(x, usuario, true); return d; }, "Qualificação regenerada", { ...log, detalhe: p.codigo });
    setToast("Qualificação gerada de novo a partir do cadastro.");
  };
  const salvarEdicao = () => {
    const t = (editando || "").trim();
    mutar((d) => { const x = d.processos.find((y) => y.id === p.id); const qq = { ...qualificacaoVazia(), ...(x.qualificacao || {}) }; qq.textos = { ...qq.textos, [modo]: t }; qq.origem = { ...qq.origem, [modo]: "editada" }; qq.faltas = { ...qq.faltas, [modo]: [] }; qq.atualizadoEm = new Date().toISOString(); qq.por = usuario.nome; x.qualificacao = qq; return d; }, "Qualificação editada à mão", { ...log, detalhe: `${p.codigo}: ${modo}` });
    setEditando(null); setToast("Texto salvo. Ele não muda mais sozinho; use \"Gerar de novo\" para voltar ao automático.");
  };
  const rotuloOrigem = { gerada: "Gerada pelo sistema", editada: "Editada à mão", migrada: "Trazida do Integrado" }[origem] || (salvo ? "Salva" : "Gerada pelo sistema");
  return (
    <Secao titulo="Qualificação dos beneficiários" nota="Montada pelo sistema a partir do cadastro, sempre com os dados atuais. Só os textos editados à mão ou trazidos do Integrado ficam salvos no processo.">
      <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 12 }}>
        <div className="flex flex-wrap gap-1" role="tablist">
          {modosDisponiveis.map(([k, n]) => <button key={k} role="tab" aria-selected={modo === k} className={`btn btn-sm${modo === k ? " btn-primario" : ""}`} onClick={() => { setModo(k); setEditando(null); }}>{n}</button>)}
        </div>
        <div className="flex flex-wrap gap-1">
          <button className="btn btn-sm" onClick={copiar}><Copy size={14} />Copiar texto</button>
          {podeEditar && editando === null && <button className="btn btn-sm" onClick={() => setEditando(texto || "")}><Pencil size={14} />Editar</button>}
          {podeEditar && ["simples", "completa"].includes(modo) && <button className="btn btn-sm" onClick={regerar}><RefreshCw size={14} />Gerar de novo</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 10 }}>
        <Tag tipo={origem === "gerada" ? "ok" : origem ? "neutra" : "pend"}>{rotuloOrigem}</Tag>
        {q?.desatualizada && ["simples", "completa"].includes(modo) && origem !== "gerada" && <Tag tipo="pend"><AlertTriangle size={12} />O cadastro mudou depois deste texto</Tag>}
        {q?.atualizadoEm && <span className="ajuda" style={{ margin: 0 }}>Atualizada em {dataHoraBR(q.atualizadoEm)}{q.por ? `, por ${q.por}` : ""}</span>}
      </div>
      {editando !== null ? (
        <div>
          <textarea className="inp memorial-texto" rows={8} value={editando} onChange={(e) => setEditando(e.target.value)} aria-label="Texto da qualificação" />
          <div className="flex gap-2" style={{ marginTop: 8 }}><button className="btn" onClick={() => setEditando(null)}>Cancelar</button><button className="btn btn-primario" onClick={salvarEdicao}><Check size={15} />Salvar texto</button></div>
        </div>
      ) : (
        <p style={{ margin: 0, padding: 16, fontSize: 15.5, lineHeight: 1.7, background: "var(--hover)", border: "1px solid var(--line)", borderRadius: 12, maxWidth: "78ch", whiteSpace: "pre-wrap" }}>{texto || "Sem texto para este modo."}</p>
      )}
      {faltas.length > 0 && <div style={{ marginTop: 10, color: "var(--danger)" }}><strong>Faltam dados:</strong> {Array.from(new Set(faltas)).join(", ")}.</div>}
    </Secao>
  );
}

// Observações por morador (como os comentários do Integrado). Mesmo formato das observações do núcleo.
function AbaObservacoesProcesso({ p, usuario, mutar, setToast, cancelado, pedidoAgente }) {
  const [texto, setTexto] = useState(pedidoAgente?.conteudo||"");
  const [filtro, setFiltro] = useState("todas");
  const perm = permissoes(usuario);
  const pode = perm.setor !== "consulta" && !cancelado;
  const lista = [...(p.observacoes || [])].sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const setores = Array.from(new Set(lista.map((o) => o.setor).filter(Boolean)));
  const visiveis = filtro === "todas" ? lista : lista.filter((o) => o.setor === filtro);
  const log = { processoId: p.id, remessaId: p.remessaId, municipioId: p.municipioId, nucleoId: p.nucleoId || undefined };
  const registrar = () => {
    const t = texto.trim(); if (!t) return;
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.observacoes = [...(q.observacoes || []), { id: uid("ob"), autor: usuario.nome, setor: SETORES[usuario.setor]?.nome || "", texto: t, data: new Date().toISOString(), controle: "editavel" }]; return d; }, "Observação no morador", { ...log, detalhe: `${p.codigo}: ${t.slice(0, 60)}` });
    setTexto(""); setToast(AMBIENTE.DEMO ? "Observação registrada na demonstração." : "Observação aguardando confirmação.");
  };
  const registrouAgente=useRef(false);
  useEffect(()=>{if(pedidoAgente?.conteudo&&pode&&!registrouAgente.current){registrouAgente.current=true;registrar();}},[]);
  const remover = (o) => {
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.observacoes = (q.observacoes || []).filter((y) => y.id !== o.id); return d; }, "Observação removida", { ...log, detalhe: `${p.codigo}: ${o.texto.slice(0, 60)}` });
  };
  return (
    <Secao titulo={`Observações da equipe${lista.length ? ` (${lista.length})` : ""}`} nota="Anotações sobre este cliente, visíveis para toda a equipe. As permanentes vieram do Integrado ou de etapas concluídas e não podem ser apagadas.">
      {pode && (
        <div className="flex gap-2" style={{ marginBottom: 12 }}>
          <textarea className="inp" rows={2} value={texto} placeholder="Escreva uma observação" onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) registrar(); }} aria-label="Nova observação" />
          <button className="btn btn-primario" style={{ alignSelf: "flex-end" }} disabled={!texto.trim()} onClick={registrar}><MessageSquare size={14} />Registrar</button>
        </div>
      )}
      {setores.length > 1 && (
        <div className="flex flex-wrap gap-1" style={{ marginBottom: 10 }}>
          {["todas", ...setores].map((s) => <button key={s} className={`btn btn-sm${filtro === s ? " btn-primario" : ""}`} onClick={() => setFiltro(s)}>{s === "todas" ? "Todas" : s}</button>)}
        </div>
      )}
      {visiveis.length === 0 && <p className="ajuda" style={{ margin: 0 }}>Nenhuma observação registrada.</p>}
      {visiveis.map((o) => (
        <div key={o.id} className="flex items-start justify-between gap-2" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontWeight: 650 }}>{o.autor}</strong> <span className="ajuda" style={{ margin: 0 }}>{o.setor ? `${o.setor}, ` : ""}{dataHoraBR(o.data)}{o.origem ? `, ${o.origem}` : ""}{o.controle === "permanente" ? " · permanente" : ""}</span>
            <div style={{ whiteSpace: "pre-wrap" }}>{o.texto}</div>
          </div>
          {pode && o.controle !== "permanente" && (perm.diretor || o.autor === usuario.nome) && <button className="btn-icone" aria-label="Remover observação" onClick={() => remover(o)}><Trash2 size={14} /></button>}
        </div>
      ))}
    </Secao>
  );
}

// BD-C3: código editado na ficha conferido no servidor antes de gravar (o banco recusa repetido).
// Sem conexão (null, sem esperar) ou demora acima de 8 s fica a conferência local; o banco continua barrando.
function procurarCodigoRepetido(atual, codigo) {
  if (AMBIENTE.DEMO || !temSessao() || navigator.onLine === false) return null;
  return Promise.race([consultarCodigoNoServidor(codigo, lerTabelaCompartilhada), new Promise((_, falhar) => setTimeout(() => falhar(new Error("tempo esgotado")), 8000))])
    .then((remotos) => outrosComCodigo(remotos, atual, codigo, atual.municipioId), () => []);
}

function PaginaProcesso({ db, usuario, processoId, ir, mutar, setToast, abaInicial, pedidoAgente, recarregar, continuarPreenchendo }) {
  const p = db.processos.find((x) => x.id === processoId);
  const perm = permissoes(usuario);
  const [aba, setAba] = useState(abaInicial || "cadastro");
  // No celular as abas ficam numa linha com rolagem lateral; a escolhida fica à vista (UI-C8).
  const abasFicha = useRef(null);
  useEffect(() => { const el = abasFicha.current, sel = el?.querySelector('[aria-selected="true"]'); if (!sel) return; const a = el.getBoundingClientRect(), b = sel.getBoundingClientRect(); const x = posicaoRolagemAba(el.scrollLeft, a.left, a.width, b.left, b.width); if (x !== null) el.scrollLeft = x; }, [aba]);
  const [observacaoPendente,setObservacaoPendente] = useState(false);
  const [rascunho, setRascunho] = useState(() => {if(!p)return null;const base=({ ...extrair(p), codigo: p.codigo });if(pedidoAgente?.ajustes&&(perm.cadastro||perm.social)){base.requerente={...base.requerente,...pedidoAgente.ajustes};}return base;});
  const baseFormulario=useRef(p?({ ...extrair(p), codigo: p.codigo }):null);
  // A decisão usa o rascunho mais recente: uma escolha feita logo depois de a ficha chegar de novo
  // (antes deste efeito rodar) não pode ser apagada pela versão do servidor.
  useEffect(()=>{
    const base=baseFormulario.current, proximo=p ? { ...extrair(p), codigo: p.codigo } : null;
    setRascunho((atual)=>{ const r=rascunhoAposRecarga(atual, base, proximo); if (r===proximo) baseFormulario.current=proximo; return r; });
  },[p]); // eslint-disable-line react-hooks/exhaustive-deps
  const [iaPaths, setIaPaths] = useState([]);
  const iaSugestoes = useRef({});
  const [modal, setModal] = useState(null);
  // Nova unidade em outra remessa: o mesmo Novo cliente das páginas de remessa e núcleo.
  const cad = useCadastros({ db, usuario, ir, mutar, setToast });

  const tentativaCadastro = useRef(null), enviandoCadastro = useRef(false), fichaAtual = useRef(p);
  fichaAtual.current = p;
  const [confirmandoCadastro, setConfirmandoCadastro] = useState(false);
  const [erroCadastro, setErroCadastro] = useState("");
  const [faltandoCadastro, setFaltandoCadastro] = useState([]);
  const envioSituacao = useConfirmacaoEdicao(mutar, setToast);
  // SYNC-C8: com rascunho aberto a tela não é trocada; a cada aviso adiado de
  // colega que pode ser desta ficha, confere só ela no servidor e avisa.
  const adiadas = useAtualizacoesAdiadas();
  const [alteradaFora, setAlteradaFora] = useState(false);
  const rascunhoAberto = !!p && !!rascunho && camposAlteradosFicha(rascunho, baseFormulario.current).length > 0;
  useEffect(() => {
    if (!rascunhoAberto) { setAlteradaFora(false); return undefined; }
    if (AMBIENTE.DEMO || alteradaFora || !adiadaParaFicha(adiadas, p)) return undefined;
    let vivo = true;
    conferirFichaNoServidor(p).then((mudou) => { if (vivo && mudou) setAlteradaFora(true); });
    return () => { vivo = false; };
  }, [adiadas.contador, rascunhoAberto]); // eslint-disable-line react-hooks/exhaustive-deps
  // Conflito no mesmo campo: lista os campos e guarda, por campo, qual valor fica (meu ou o atual).
  const [conflitosCadastro, setConflitosCadastro] = useState([]); const escolhasCadastro = useRef({});
  const documentoConfirmado = useRef(""), conferindoDocumento = useRef(false), conferindoCodigo = useRef(false);
  const [salvoEm, setSalvoEm] = useState(null);
  // USO-C1: a ficha do cliente recém-cadastrado grava sozinha a cada pausa na digitação.
  const [autoSalvar, setAutoSalvar] = useState(!!continuarPreenchendo);
  const [esperaAuto, setEsperaAuto] = useState("");
  const rascunhoAtual = useRef(rascunho), rascunhoEnviado = useRef(null), salvandoAuto = useRef(false), recusaAuto = useRef(""), salvarAutoRef = useRef(null);
  rascunhoAtual.current = rascunho;
  useEffect(() => {
    if (!autoSalvar) return undefined;
    const espera = setTimeout(() => salvarAutoRef.current?.(), ESPERA_SALVAMENTO_AUTOMATICO_MS);
    return () => clearTimeout(espera);
  }, [rascunho, autoSalvar, confirmandoCadastro]);

  if (!p || !rascunho) return <div className="contem"><Migalhas itens={caminho(db, {})} ir={ir} /><p>Cliente não encontrado.</p></div>;
  const r = remessaDe(db, p.remessaId);
  const ctx = contexto(db, p);
  const cancelado = !ativo(p);
  const defs = (db.campos?.lista || []).filter((c) => !campoConfrontante(c.id));
  const alterados = camposAlteradosFicha(rascunho, baseFormulario.current);
  // EDI-C8: o histórico da ficha usa os valores achatados para gravar o anterior e o novo.
  const planoAtual = achatar(rascunho); const planoSalvo = achatar(baseFormulario.current);
  const sujo = alterados.length > 0;

  const confirmarCadastro = async () => {
    if (enviandoCadastro.current) return;
    enviandoCadastro.current = true;
    setConfirmandoCadastro(true); setErroCadastro("");
    try {
      await tentativaCadastro.current.executar();
      tentativaCadastro.current = null;
      const ficha = fichaAtual.current;
      if (ficha) {
        const salvo = { ...extrair(ficha), codigo: ficha.codigo }, enviado = rascunhoEnviado.current;
        baseFormulario.current = salvo;
        setRascunho((atual) => rascunhoAposSalvar(enviado, atual, salvo));
      }
      setIaPaths([]); iaSugestoes.current = {}; escolhasCadastro.current = {}; setConflitosCadastro([]);
      setSalvoEm({ data: new Date().toISOString(), automatico: salvandoAuto.current });
      if (!salvandoAuto.current) setToast(AMBIENTE.DEMO ? "Cadastro salvo na demonstração." : "Cadastro salvo. Gravação confirmada.");
    } catch (e) {
      if (salvandoAuto.current) recusaAuto.current = JSON.stringify(rascunhoAtual.current);
      // Still queued and not in review: keep the same request, without an error.
      if (emSegundoPlano(e)) { setErroCadastro(""); setToast(MENSAGEM_SEGUNDO_PLANO); return; }
      const naoEnviada=tentativaCadastro.current.naoEnviada();
      if (naoEnviada) tentativaCadastro.current = null;
      const conflitos = e?.conflitosFicha || e?.cause?.conflitosFicha;
      if (conflitos?.length) { setConflitosCadastro(conflitos); setTimeout(() => document.querySelector(".conflitos-ficha")?.scrollIntoView?.({ block: "center" }), 0); }
      setErroCadastro(naoEnviada ? e.message : `${e.message} Confira Pendências de sincronização ou confirme este mesmo pedido.`);
    } finally {
      enviandoCadastro.current = false;
      setConfirmandoCadastro(false);
    }
  };
  const salvar = async ({ automatico = false } = {}) => {
    if (enviandoCadastro.current) return;
    salvandoAuto.current = automatico === true;
    if (tentativaCadastro.current) return confirmarCadastro();
    const invalidos = [];
    // O banco recusa cliente sem nome: avisar aqui em vez de virar pendência de sincronização.
    if (!String(rascunho.requerente.nome || "").trim()) invalidos.push(ehPJ(rascunho.requerente) ? "Razão social do requerente, que é obrigatória" : "Nome do requerente, que é obrigatório");
    // Antes da etapa Contrato o cadastro ainda é comercial: o documento pode ficar em branco, mas, se informado, precisa ser válido.
    const documentoObrigatorio = exigeDocumentoCRM(rascunho.requerente.statusCRM);
    if (ehPJ(rascunho.requerente)) { if ((rascunho.requerente.cnpj || documentoObrigatorio) && !cnpjValido(rascunho.requerente.cnpj)) invalidos.push(rascunho.requerente.cnpj ? "CNPJ do requerente" : "CNPJ do requerente, que é obrigatório a partir da etapa Contrato"); }
    else if ((rascunho.requerente.cpf || (documentoObrigatorio && !cpfDispensado(rascunho.requerente))) && !cpfValido(rascunho.requerente.cpf)) invalidos.push(rascunho.requerente.cpf ? "CPF do requerente" : "CPF do requerente, que é obrigatório a partir da etapa Contrato");
    if (rascunho.conjuge.cpf && !cpfValido(rascunho.conjuge.cpf)) invalidos.push("CPF do cônjuge");
    (rascunho.corequerentes || []).forEach((c) => { if (ehPJ(c.pessoa) ? (c.pessoa.cnpj && !cnpjValido(c.pessoa.cnpj)) : (c.pessoa.cpf && !cpfValido(c.pessoa.cpf))) invalidos.push(`documento de ${c.pessoa.nome || "outro requerente"}`); if (c.conjuge?.cpf && !cpfValido(c.conjuge.cpf)) invalidos.push(`CPF do cônjuge de ${c.pessoa.nome || "outro requerente"}`); });
    (rascunho.ocupantes || []).forEach((o) => { if (o.pessoa?.cpf && !cpfValido(o.pessoa.cpf)) invalidos.push(`CPF de ${o.pessoa.nome || "ocupante"}`); });
    if (rascunho.endereco.cep && so(rascunho.endereco.cep).length !== 8) invalidos.push("CEP da residência");
    if (rascunho.enderecoImovel?.cep && so(rascunho.enderecoImovel.cep).length !== 8) invalidos.push("CEP do imóvel");
    // Nascimento no futuro, telefone com letras e e-mail malformado digitados nesta edição.
    invalidos.push(...errosDigitacaoFicha(rascunho, baseFormulario.current, new Date().toISOString().slice(0, 10)));
    const avisoCadastro = avisoErrosCadastro(invalidos);
    if (invalidos.length && salvandoAuto.current) return recusarAuto(avisoCadastro.mensagem);
    setFaltandoCadastro(avisoCadastro.faltando);
    const avisar = salvandoAuto.current ? recusarAuto : setToast;
    if (invalidos.length) { setErroCadastro(avisoCadastro.mensagem); if (aba !== "cadastro" && !observacaoPendente) setAba("cadastro"); setTimeout(() => irAoPrimeiroErro(document), 0); return; }
    const remessaNova = remessaDe(db, rascunho.remessaId);
    if (!remessaNova || remessaNova.municipioId !== p.municipioId) { avisar("Escolha uma remessa do município do cliente."); return; }
    const nucleoSel = rascunho.nucleoId ? nucleoDe(db, rascunho.nucleoId) : null;
    if (nucleoSel && nucleoSel.remessaId && nucleoSel.remessaId !== rascunho.remessaId) { avisar(`O ${nucleoSel.codigo} pertence a ${nomeRemessa(db, remessaDe(db, nucleoSel.remessaId))}. Escolha outro núcleo.`); return; }
    const vincular = nucleoSel && !nucleoSel.remessaId;
    let alteracaoCodigo;
    try {
      if (rascunho.codigo !== baseFormulario.current.codigo && (cancelado || !(perm.editarClientes || perm.cadastro))) throw new Error("Você não tem permissão para editar o código do cliente.");
      alteracaoCodigo = resolverCodigoMorador({ atual: { ...p, codigo: baseFormulario.current.codigo }, rascunho, processos: (db._baseArquivo || db).processos });
    } catch (e) { avisar(e.message); return; }
    if (alteracaoCodigo && conferindoCodigo.current) return;
    const buscaCodigo = alteracaoCodigo ? procurarCodigoRepetido(p, alteracaoCodigo.codigo) : null;
    if (buscaCodigo) {
      conferindoCodigo.current = true;
      let repetidos = [];
      try { repetidos = await buscaCodigo; } finally { conferindoCodigo.current = false; }
      if (repetidos.length) { avisar(mensagemCodigoRepetido(repetidos, p.municipioId, (o) => ondeCadastro(db, o))); return; }
    }
    // Documento do requerente digitado nesta edição e já usado em outro cadastro: confirmar antes de salvar.
    const documentoDe = (x) => so(ehPJ(x?.requerente) ? x.requerente.cnpj : x?.requerente?.cpf);
    const documentoNovo = documentoDe(rascunho);
    if (documentoNovo && documentoNovo !== documentoDe(baseFormulario.current) && documentoConfirmado.current !== documentoNovo) {
      if (conferindoDocumento.current) return;
      conferindoDocumento.current = true;
      let outros = [];
      try { outros = await procurarDocumentoRepetido(db, p, documentoNovo); } finally { conferindoDocumento.current = false; }
      // O salvamento automático (USO-C1) não abre a pergunta no meio da digitação: espera o Salvar de quem digitou.
      if (outros.length && salvandoAuto.current) { recusarAuto("O documento digitado já aparece em outro cadastro. Toque em Salvar alterações para conferir."); return; }
      if (outros.length) { setModal({ tipo: "confirmar", ...confirmacaoDocumentoRepetido(outros, documentoNovo, (o) => ondeCadastro(db, o)), onConfirmar: () => { setModal(null); documentoConfirmado.current = documentoNovo; salvar(); } }); return; }
    }
    const novoCodigo = alteracaoCodigo?.codigo;
    const novoNumero = alteracaoCodigo?.numeroCliente;
    const nomes = Array.from(new Set(alterados.map((k) => (k === "codigo" ? ROTULO_CODIGO_HISTORICO : rotuloCaminho(k, [...defs, ...CONFRONTANTES])))));
    const viaIA = alterados.filter((k) => iaPaths.includes(k)).length;
    // IA-C4: cada campo sugerido pela IA vai ao histórico com o valor anterior, o sugerido e o aceito.
    const camposIA = resumoSugestoesIA(iaSugestoes.current, (path) => getPath(rascunho, path));
    const extrasDetalhe = `${vincular ? `. ${nucleoSel.codigo} colocado em ${nomeRemessa(db, remessaNova)}` : ""}${novoCodigo ? `. Código alterado para ${novoCodigo}` : ""}`;
    const escolhas = escolhasCadastro.current;
    // Histórico com valor anterior e novo (CPF só como "alterado"); campo em conflito resolvido com o valor atual não é desta edição.
    const alteracoes = alteracoesFicha(planoSalvo, planoAtual, alterados, (k) => (k === "codigo" ? ROTULO_CODIGO_HISTORICO : rotuloCaminho(k, [...defs, ...CONFRONTANTES])), Object.entries(escolhas).filter(([, v]) => v === "remoto").map(([k]) => caminhoPlano(rascunho, JSON.parse(k))));
    rascunhoEnviado.current = rascunho; setEsperaAuto("");
    tentativaCadastro.current = criarConfirmacaoMeta(() => (AMBIENTE.DEMO ? mutar : mutar.confirmado)((d) => {
      const q = d.processos.find((x) => x.id === p.id);
      if (!q) throw new Error("Este cadastro está indisponível. Reabra a ficha.");
      const remoto = { ...extrair(q), codigo: q.codigo };
      const { dados, conflitos } = conciliarEdicoes(baseFormulario.current, rascunho, remoto, escolhas);
      if (conflitos.length) throw Object.assign(new Error(`A ficha mudou nos mesmos campos (${conflitos.length}). Escolha abaixo qual valor fica em cada um.`), { conflitosFicha: conflitos });
      SECOES.forEach(k => { q[k] = dados[k]; });
      if (novoCodigo) {
        const erro = erroCodigoMorador(novoCodigo, d.processos, p);
        if (erro) throw new Error(erro);
        q.codigo = novoCodigo; q.numeroCliente = novoNumero;
      }
      // A qualificação salva acompanha o cadastro: regenerada a cada alteração, a menos que tenha sido editada à mão (aí só marca como desatualizada)
      q.qualificacao = atualizarQualificacao(q, usuario);
      if (vincular) d.nucleos.find((x) => x.id === nucleoSel.id).remessaId = rascunho.remessaId;
      return d;
    }, "Cadastro alterado", { processoId: p.id, municipioId: p.municipioId, remessaId: rascunho.remessaId, detalhe: `${nomes.join(", ")}${camposIA.length ? `. ${contagemSugestoesIA(camposIA)}` : viaIA ? `. ${viaIA} sugerido(s) pela IA e revisado(s)` : ""}${extrasDetalhe}`, alteracoes, ...(camposIA.length ? { camposIA } : {}) }, { permitirOffline: true, retomarTransporteCadastro: true }));
    await confirmarCadastro();
  };
  const aplicarIA = (linhas) => {
    if(tentativaCadastro.current)return;
    if(observacaoPendente&&!window.confirm("Há uma observação não salva. Abrir o cadastro e descartar o texto?"))return;
    setObservacaoPendente(false);
    setRascunho((rr) => { const c = clone(rr); linhas.forEach((l) => { const atual = linhaDocumentalAtual(l, c); if (atual) setPath(c, atual.path, atual.sugerido); }); return c; });
    setIaPaths((a) => Array.from(new Set([...a, ...linhas.map((l) => l.path)])));
    iaSugestoes.current = anotarSugestoesIA(iaSugestoes.current, linhas.map((l) => linhaDocumentalAtual(l, rascunho)).filter(Boolean));
    mutar((d) => d, "Sugestões da IA levadas ao cadastro para revisão", { processoId: p.id, remessaId: p.remessaId, detalhe: `${linhas.length} campo(s)` });
    setAba("cadastro");
    setToast(`${linhas.length} ${linhas.length === 1 ? "campo preenchido" : "campos preenchidos"}. Revise os destaques e salve.`);
  };
  const recusarAuto = (mensagem) => { recusaAuto.current = JSON.stringify(rascunhoAtual.current); setEsperaAuto(`Salvamento automático em espera. ${mensagem}`); };
  salvarAutoRef.current = () => {
    if (!podeSalvarSozinho({ ligado: autoSalvar, sujo, pendente: !!tentativaCadastro.current, enviando: enviandoCadastro.current, recusado: recusaAuto.current, assinatura: JSON.stringify(rascunho) })) return;
    // Sugestão da IA levada ao cadastro espera a revisão e o Salvar de quem revisou.
    if (alterados.some((k) => iaPaths.includes(k))) return recusarAuto("Revise os campos sugeridos pela IA e toque em Salvar alterações.");
    salvar({ automatico: true });
  };
  const salvarSituacao = (situacao, motivo) => {
    // The modal stays open until the server confirms; a failure is shown inside it.
    envioSituacao.executar((d) => { const q = d.processos.find((x) => x.id === p.id); q.situacao = situacao; q.motivoSituacao = motivo; return d; }, `Situação do morador: ${situacao}`, { processoId: p.id, remessaId: p.remessaId, municipioId: p.municipioId, nucleoId: p.nucleoId || undefined, detalhe: `${p.codigo}, de ${p.situacao} para ${situacao}: ${motivo}` },
      `${p.codigo} agora está ${situacao.toLowerCase()}. Gravação confirmada.`, () => setModal(null));
  };
  // EDI-C9: no servidor a mudança de município é uma função atômica do banco; na demonstração, a mesma regra local.
  const moverMunicipioDemo = ({ remessaId, motivo }) => {
    const opcoes = { clienteId: p.id, remessaId, motivo, usuario, codigoAtual: p.codigo };
    const teste = clone(db._baseArquivo || db);
    const r = moverClienteDeMunicipio(teste, { ...opcoes, montarCodigo: (n) => codigoCliente(teste, remessaId, n) });
    mutar((d) => { moverClienteDeMunicipio(d, { ...opcoes, montarCodigo: (n) => codigoCliente(d, remessaId, n) }); return d; }, "Cliente movido para outro município",
      { processoId: p.id, municipioId: remessaDe(db, remessaId)?.municipioId, remessaId, detalhe: `Código anterior ${p.codigo}, novo código ${r.codigo}. Motivo: ${String(motivo).trim()}` });
    return { codigo: r.codigo, codigo_anterior: p.codigo };
  };
  const concluirMudancaMunicipio = async (resultado, remessa) => {
    setModal(null);
    setToast(`${resultado.codigo_anterior || p.codigo} agora é ${resultado.codigo}, em ${municipioDe(db, remessa?.municipioId)?.nome || "outro município"}.${AMBIENTE.DEMO ? "" : " Gravação confirmada."} Financeiro, CRM e Documental ficam marcados para revisão.`);
    if (!AMBIENTE.DEMO) await Promise.resolve(recarregar?.({ force: true, fichas: [p.id] })).catch(() => {});
  };
  const marcarRevisaoMudanca = async (area) => {
    const rotulo = AREAS_REVISAO_MUNICIPIO.find(([k]) => k === area)?.[1] || area;
    try {
      await (AMBIENTE.DEMO ? mutar : mutar.confirmado)((d) => { const q = d.processos.find((x) => x.id === p.id); if (!q) throw new Error("Este cadastro está indisponível. Reabra a ficha."); marcarRevisaoMunicipio(q, area, usuario); return d; },
        "Revisão após mudança de município", { processoId: p.id, municipioId: p.municipioId, remessaId: p.remessaId, detalhe: `${p.codigo}: ${rotulo} revisado` });
      setToast(`${rotulo} marcado como revisado.${AMBIENTE.DEMO ? "" : " Gravação confirmada."}`);
    } catch (e) { setToast(e?.message || "Não foi possível registrar a revisão."); }
  };
  const irComCuidado = ir;

  const n = ctx.nucleo;
  // PEND-17: documento gravado fora da regra do banco (um dos clientes antigos).
  const avisoDocumento = avisoDocumentoGravado(p);
  const irAoDocumento = () => {
    if (aba !== "cadastro") { if (observacaoPendente && !window.confirm("Há uma observação não salva. Trocar de aba e descartar?")) return; setObservacaoPendente(false); setAba("cadastro"); }
    setTimeout(() => { const campo = document.getElementById(avisoDocumento.campo); campo?.scrollIntoView?.({ block: "center" }); campo?.focus?.(); }, 0);
  };
  return (
    <div className="contem" data-estado-edicao={confirmandoCadastro ? "enviando" : tentativaCadastro.current ? "pendente" : sujo ? "rascunho" : undefined}>
      <Migalhas itens={caminho(db, { municipioId: p.municipioId, remessaId: p.remessaId, nucleoId: p.nucleoId || null, semNucleo: p.nucleoId ? null : p.remessaId, final: p.codigo })} ir={irComCuidado} />
      {cad.elemento}
      <div className="cabeca">
        <div>
          <h1>{p.codigo} {p.requerente?.nome || "Novo cliente"}{p.checks?.liderLocal && <Star size={20} className="estrela-lider" style={{ marginLeft: 8, verticalAlign: "-2px" }} aria-label="Potencial líder local" />}</h1>
          <p>{nomeRemessa(db, r)}, {n ? nomeNucleo(n) : "sem núcleo"}{p.conjuge?.nome ? `, com ${p.conjuge.nome}` : ""}{unidadesDe(p).length > 1 ? `. ${unidadesDe(p).length} unidades: ${codigosUnidades(p).join(", ")}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {p.requerente?.statusCRM && <Tag tipo={TAG_CRM[statusAtualCRM(p.requerente.statusCRM)]}>{p.requerente.statusCRM}</Tag>}
          {p.requerente?.statusFinanceiro && <Tag tipo={TAG_FINANCEIRO[p.requerente.statusFinanceiro]}>{p.requerente.statusFinanceiro}</Tag>}
          {perm.situacao ? <button className={`btn btn-sm${cancelado ? " btn-perigo" : ""}`} onClick={() => setModal({ tipo: "situacao" })}>Situação: {p.situacao}</button> : <Tag tipo={cancelado ? "bloq" : "ok"}>{p.situacao}</Tag>}
          <BotaoArquivar colecao="processos" registro={p} />
          {podeMoverMunicipio(usuario) && <button className="btn btn-sm" onClick={() => setModal({ tipo: "municipio" })}><MapPin size={13} />Mover de município</button>}
          {perm.criarMoradores && !cancelado && municipioDe(db, p.municipioId) && <button className="btn btn-sm" data-nova-unidade-botao="sim" disabled={!remessasParaNovaUnidade(db.remessas, p).length} title={remessasParaNovaUnidade(db.remessas, p).length ? "Cria um cadastro novo, com código novo, copiando os dados pessoais deste cliente" : "Crie a remessa da nova unidade antes; outra unidade nesta mesma remessa é adicionada na aba Unidades"} onClick={() => cad.abrir({ tipo: "morador", municipio: municipioDe(db, p.municipioId), copiarDe: p, chave: uid("nu") })}><UserPlus size={13} />Nova unidade em outra remessa</button>}
        </div>
      </div>
      <AvisoRevisaoMunicipio p={p} podeMarcar={!cancelado && (perm.editarClientes || perm.cadastro)} onMarcar={marcarRevisaoMudanca} ui={{ Aviso }} />
      {avisoDocumento && <div style={{ marginBottom: 12 }} data-documento-gravado="fora-da-regra"><Aviso acao={<button type="button" className="btn btn-sm" onClick={irAoDocumento}>Corrigir o documento</button>}>{avisoDocumento.mensagem}</Aviso></div>}
      {avisoFichaSemVinculo(p) && <div style={{ marginBottom: 12 }} data-ficha-sem-vinculo="sim"><Aviso>{MENSAGEM_FICHA_SEM_VINCULO}</Aviso></div>}

      <div className="card" style={{ padding: "22px 14px 18px" }}>
        <Trilha rotulo="Etapas da unidade" estacoes={[
          ...ETAPAS.map((e, i) => {
            const estado = i < p.etapa ? "feita" : i === p.etapa && ativo(p) ? "atual" : "futura";
            const pend = estado === "atual" ? pendencias(db, p).length : 0;
            const concl = estado === "feita" ? db.auditoria.find((a) => a.processoId === p.id && a.acao === `Etapa concluída: ${e.nome}`) : null;
            const bloq = estado === "atual" && !pend ? bloqueioPeloNucleo(p, n) : null;
            return { chave: e.id, nome: e.nome, icone: e.id, titulo: e.completo, estado, pend, sub: estado === "feita" ? (concl ? `Em ${dataBR(concl.data)}` : "Concluída") : estado === "atual" ? (pend ? `${pend} ${pend === 1 ? "pendência" : "pendências"}` : bloq ? "Aguardando o núcleo" : "Pronta para concluir") : e.grupo === 0 ? "Documental" : "" };
          }),
          { chave: "crf", nome: "CRF e Matrícula", icone: "matricula", titulo: "Feitas no núcleo", estado: n && n.etapa >= TOTAL_NUCLEO ? "feita" : n && n.etapa === 4 && p.etapa >= TOTAL ? "atual" : "futura", pend: 0, sub: "No núcleo" },
        ]} />
      </div>

      {conflitosCadastro.length > 0 && <div className="card conflitos-ficha" style={{ marginTop: 16, overflow: "hidden" }}><RevisaoConcorrencia conflitos={conflitosCadastro} dados={rascunho} rotular={(c) => rotuloCaminho(c.caminho.join("."), [...defs, ...CONFRONTANTES])} resolver={async (novas) => { escolhasCadastro.current = { ...escolhasCadastro.current, ...novas }; setConflitosCadastro([]); setErroCadastro(""); await salvar(); }} /></div>}
      <div className="layout-proc" style={{ marginTop: 16 }}>
        <div>
          <div ref={abasFicha} className="abas abas-destaque abas-ficha" role="tablist" aria-label="Partes da ficha" style={{ marginBottom: 16 }}>
            {[
              ["cadastro", "Cadastro", UserPlus, 0, sujo ? "não salvo" : ""],
              ["unidades", "Unidade" + (unidadesDe(p).length > 1 ? "s" : ""), MapPin, unidadesDe(p).length > 1 ? unidadesDe(p).length : 0],
              ["comercial", "Comercial", Wallet, (p.documentosGerados || []).length],
              ...(perm.financeiro ? [["financeiro", "Financeiro", Landmark, 0]] : []),
              ["atendimentosCRM", "Atendimentos", Headset, 0],
              ["documentos", "Documentos", Sparkles, (p.docs || []).filter((d) => d.status === "recebido").length],
              ["campo", "Campo", Camera, (p.campo?.fotos || []).length],
              ["qualificacao", "Qualificação", ScrollText, 0, p.qualificacao?.desatualizada ? "desatualizada" : ""],
              ["observacoes", "Observações", MessageSquare, (p.observacoes || []).length],
              ["historico", "Histórico", History, 0],
            ].map(([id, nome, Icone, contador, nota]) => (
              <button key={id} role="tab" className="aba" aria-selected={aba === id} onClick={() => { if(id===aba)return; if (observacaoPendente && !window.confirm("Há uma observação não salva. Trocar de aba e descartar?")) return; setObservacaoPendente(false); setAba(id); }} title={nome}>
                {Icone ? <Icone size={15} /> : null}
                <span>{nome}</span>
                {contador > 0 && <span className="conta-aba">{contador}</span>}
                {nota && <span className="nota-aba">{nota}</span>}
              </button>
            ))}
          </div>
          {aba === "cadastro" && !sujo && !tentativaCadastro.current && salvoEm && <div className="tag tag-ok" role="status" style={{ borderRadius: 10, padding: "9px 12px", whiteSpace: "normal", marginBottom: 10 }}><Check size={14} />{textoCadastroSalvo(salvoEm)}</div>}
          {aba === "cadastro" && autoSalvar && <div className="card flex flex-wrap items-center justify-between gap-2" style={{ padding: "10px 14px", marginBottom: 10, background: "var(--soft)" }}><span><strong style={{ color: "var(--titulo)" }}>Continuar preenchendo.</strong> A ficha é salva sozinha alguns segundos depois que você para de digitar.</span><button type="button" className="btn btn-sm" onClick={() => setAutoSalvar(false)}>Salvar só quando eu pedir</button></div>}
          {aba === "cadastro" && autoSalvar && esperaAuto && sujo && <div className="tag tag-pend" role="status" style={{ borderRadius: 10, padding: "9px 12px", whiteSpace: "normal", marginBottom: 10 }}><AlertTriangle size={14} />{esperaAuto}</div>}
          {aba === "cadastro" && <fieldset disabled={confirmandoCadastro ? !salvandoAuto.current : !!tentativaCadastro.current} style={{border:0,margin:0,padding:0,minWidth:0}}><AbaCadastro p={p} db={db} rascunho={rascunho} setRascunho={setRascunho} iaPaths={iaPaths} faltando={faltandoCadastro} perm={perm} cancelado={cancelado} podeStatusCRM={acessoCRM(usuario).comercial} /></fieldset>}
          {aba === "documentos" && <div data-observacao-pendente={observacaoPendente ? "true" : undefined}><AbaDocumentos p={p} db={db} usuario={usuario} perm={perm} mutar={mutar} setToast={setToast} rascunho={rascunho} aplicarIA={aplicarIA} cancelado={cancelado} onEdicaoPendente={setObservacaoPendente} recarregar={recarregar} /></div>}
          {aba === "cadastro" && p.geo && (
            <div className="card" style={{ padding: "10px 14px", marginTop: 10 }}>
              <span className="flex flex-wrap items-center gap-2">
                <MapPin size={15} style={{ color: "var(--primary)" }} />
                <span className="ajuda" style={{ margin: 0 }}>Marcado no mapa em {coordBR(p.geo.lat)}, {coordBR(p.geo.lng)}, por {p.geo.por} em {dataBR(p.geo.data)}</span>
                {n && <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => irComCuidado({ pag: "nucleo", id: n.id, aba: "mapa" })}>Ver no mapa</button>}
              </span>
            </div>
          )}
          {aba === "financeiro" && <FinanceiroCliente p={p} usuario={usuario} />}
          {aba === "atendimentosCRM" && <HistoricoAtendimento usuario={usuario} clienteId={p.financeiroRef || p.id} />}
      {aba === "comercial" && <AbaComercialCliente db={db} p={p} usuario={usuario} ir={irComCuidado} mutar={mutar} setToast={setToast} />}
          {aba === "unidades" && <AbaUnidades db={db} p={p} usuario={usuario} mutar={mutar} setToast={setToast} />}
          {aba === "campo" && <AbaCampo db={db} p={p} usuario={usuario} ir={irComCuidado} />}
          {aba === "qualificacao" && <AbaQualificacao p={p} usuario={usuario} perm={perm} mutar={mutar} setToast={setToast} />}
          {aba === "observacoes" && <AbaObservacoesProcesso pedidoAgente={pedidoAgente} p={p} usuario={usuario} mutar={mutar} setToast={setToast} cancelado={cancelado} />}
          {aba === "historico" && <Secao titulo="Histórico do processo" nota="Registro de quem fez o quê. Valores de CPF não são gravados no histórico."><ListaHistorico itens={db.auditoria.filter((a) => a.processoId === p.id)} vazio="Nenhuma ação registrada ainda." /></Secao>}
        </div>
        <aside className="lateral">
          <PainelEtapa db={db} p={p} ctx={ctx} usuario={usuario} mutar={mutar} setToast={setToast} setModal={setModal} onAbrirAba={id=>{if(id===aba)return;if(observacaoPendente&&!window.confirm("Há uma observação não salva. Trocar de aba e descartar?"))return;setObservacaoPendente(false);setAba(id);}} />
        </aside>
      </div>

      {(sujo || confirmandoCadastro || !!tentativaCadastro.current || erroCadastro) && (
        <div className="barra-salvar">
          <div className="flex flex-wrap items-center justify-between gap-2" style={{ maxWidth: 1320, margin: "0 auto", padding: "12px 26px" }}>
            <span role="status">{confirmandoCadastro ? (salvandoAuto.current ? "Salvando automaticamente…" : "Aguardando confirmação do cadastro…") : tentativaCadastro.current ? "Confirmação do cadastro pendente" : textoBarraCadastro(alterados)}</span>
            {erroCadastro && <span role="alert">{erroCadastro}</span>}
            {alteradaFora && !tentativaCadastro.current && <span role="status">Outra pessoa alterou esta ficha enquanto você editava. Ao salvar, campos diferentes são combinados; se a mesma informação mudou dos dois lados, a alteração vai para Pendências para você escolher.</span>}
            <div className="flex gap-2">
              <button className="btn" style={{ background: "transparent", color: "var(--bg)", borderColor: "currentColor" }} disabled={confirmandoCadastro || !!tentativaCadastro.current} onClick={() => setModal({ tipo: "confirmar", ...confirmacaoDescarteCadastro(alterados.length), onConfirmar: () => { setModal(null); baseFormulario.current = { ...extrair(p), codigo: p.codigo }; setRascunho(baseFormulario.current); setIaPaths([]); iaSugestoes.current = {}; setErroCadastro(""); escolhasCadastro.current = {}; setConflitosCadastro([]); } })}>Descartar</button>
              <button className="btn btn-primario btn-barra-acao" disabled={confirmandoCadastro || (tentativaCadastro.current ? !tentativaCadastro.current.podeRetentar() : !sujo)} onClick={salvar}><Check size={16} />{confirmandoCadastro ? "Confirmando…" : tentativaCadastro.current ? "Confirmar mesmo pedido" : "Salvar alterações"}</button>
            </div>
          </div>
        </div>
      )}
      {modal?.tipo === "motivo" && <ModalMotivo {...modal} onFechar={() => setModal(null)} />}
      {modal?.tipo === "confirmar" && <ModalConfirmar {...modal} onFechar={() => setModal(null)} />}
      {modal?.tipo === "situacao" && <ModalSituacao p={p} envio={envioSituacao} onSalvar={salvarSituacao} onFechar={() => { if (envioSituacao.fechar()) setModal(null); }} />}
      {modal?.tipo === "municipio" && <ModalMoverMunicipio db={db} p={p} usuario={usuario} rascunhoAberto={sujo || !!tentativaCadastro.current} rotuloRemessa={(x) => `${nomeRemessa(db, x)}${x.titulo ? `, ${x.titulo}` : ""}`} demo={AMBIENTE.DEMO} executarDemo={moverMunicipioDemo} aoConcluir={concluirMudancaMunicipio} onFechar={() => setModal(null)} ui={{ Modal }} />}
    </div>
  );
}

function AbaCampo({ db, p, usuario, ir }) {
  const checklist = checklistDoMunicipio(db, p?.municipioId).filter((i) => i.ativo);
  const resp = p.campo?.respostas || {};
  const fotos = p.campo?.fotos || [];
  const perm = permissoes(usuario);
  const valor = (i) => { const v = resp[i.id]; if (i.tipo === "check") return v === true ? "Confirmado" : "Não confirmado"; if (i.tipo === "simnao") return v === "sim" ? "Sim" : v === "nao" ? "Não" : "Sem resposta"; return preenchido(v) ? v : "Sem resposta"; };
  return (
    <div className="flex flex-col gap-3">
      <Secao titulo="Levantamento de campo" nota={p.campo?.data ? `Registrado em ${dataHoraBR(p.campo.data)} por ${p.campo.por}.` : "Nenhuma visita registrada ainda."}
        acao={p.nucleoId && <button className={`btn btn-sm${perm.campo ? " btn-primario" : ""}`} onClick={() => ir({ pag: "campo", nucleoId: p.nucleoId, processoId: p.id })}><Camera size={14} />{perm.campo ? "Preencher no Top. Campo" : "Ver no Top. Campo"}</button>}>
        {!p.nucleoId && <p className="ajuda" style={{ margin: 0 }}>Defina o núcleo do cliente para usar o Top. Campo.</p>}
        {fotos.length > 0 && <div className="grade-fotos" style={{ marginBottom: 12 }}>{fotos.map((f) => <div key={f.id}><span className="rot">{f.tipo === "fachada" ? "Fachada" : f.legenda || "Foto"}</span><Miniatura foto={f} /></div>)}</div>}
        {Array.from(new Set(checklist.map((i) => i.grupo || "Geral"))).map((g) => (
          <div key={g} style={{ marginBottom: 10 }}>
            <h4 style={{ margin: "6px 0", fontSize: 14, color: "var(--titulo)" }}>{g}</h4>
            {checklist.filter((i) => (i.grupo || "Geral") === g).map((i) => <div key={i.id} className="flex justify-between gap-3" style={{ padding: "5px 0", borderTop: "1px solid var(--line2)", fontSize: 14 }}><span>{i.rotulo}</span><span style={{ color: itemRespondido(i, resp[i.id]) ? "var(--text)" : "var(--warning)", fontWeight: 600 }}>{valor(i)}</span></div>)}
          </div>
        ))}
        {p.campo?.geo && <p className="ajuda">Localização: {p.campo.geo.lat}, {p.campo.geo.lng} (precisão de {p.campo.geo.precisao} m)</p>}
      </Secao>
    </div>
  );
}

function ModalSituacao({ p, envio, onSalvar, onFechar }) {
  const [situacao, setSituacao] = useState(p.situacao);
  const [motivo, setMotivo] = useState("");
  const valido = situacao !== p.situacao && motivo.trim().length >= 10;
  const efeito = { Ativo: "Volta a contar nas etapas do núcleo.", Inativo: "Fica parado e não conta nas etapas do núcleo. Pode voltar a ativo.", Cancelado: "Desistiu ou foi retirado do processo. Não conta nas etapas do núcleo.", Banido: "Impedido de participar, por exemplo por fraude. Não conta nas etapas do núcleo." };
  return (
    <Modal titulo={`Situação de ${p.codigo}`} onFechar={onFechar} rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className={`btn ${situacao === "Ativo" ? "btn-primario" : "btn-perigo"}`} disabled={!valido || !!envio?.bloqueada} onClick={() => onSalvar(situacao, motivo.trim())}>Salvar situação</button></>}>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Situação">
        {SITUACOES.map((s) => (
          <label key={s} className="flex items-start gap-2" style={{ padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 10, background: situacao === s ? "var(--soft)" : "var(--card)", cursor: "pointer" }}>
            <input type="radio" name="situacao" checked={situacao === s} onChange={() => setSituacao(s)} style={{ marginTop: 3, accentColor: "#0F5F5B" }} />
            <span><strong style={{ color: "var(--titulo)" }}>{s}</strong>{s === p.situacao ? " (atual)" : ""}<span className="ajuda" style={{ display: "block", margin: 0 }}>{efeito[s]}</span></span>
          </label>
        ))}
      </div>
      <label className="rot" htmlFor="motsit" style={{ marginTop: 12 }}>Motivo</label>
      <textarea id="motsit" className="inp" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <div className="ajuda">Mínimo de 10 caracteres. Fica no histórico com o seu nome.</div>
      {envio && <EstadoConfirmacaoEdicao envio={envio} />}
    </Modal>
  );
}

/* ---------------- unidades do cliente e memorial do núcleo ---------------- */
function EnderecoImovelDaUnidade({ unidade, codigo, enderecoComum, pode, atualizar }) {
  const [aberto, setAberto] = useState(false);
  const temProprio = temEnderecoDaUnidade(unidade);
  const proprio = temProprio || (pode && aberto);
  const base = `endereco-${unidade.id}`;
  const form = { rascunho: { [base]: unidade.enderecoImovel }, ia: [], set: (path, valor) => {
    const campo = path.split(".").at(-1);
    atualizar(campo, valor);
  } };
  const resumo = [enderecoComum?.logradouro, enderecoComum?.numero, enderecoComum?.bairro,
    [enderecoComum?.municipio, enderecoComum?.uf].filter(Boolean).join("/")].filter(Boolean).join(", ");
  return <fieldset className="grupo-campo" style={{ marginTop: 14 }}>
    <legend>Endereço do imóvel da unidade {codigo}</legend>
    {pode && <label className="flex items-center gap-2" style={{ marginBottom: 8 }}>
      <input type="checkbox" checked={proprio} onChange={e => {
        setAberto(e.target.checked);
        if (!e.target.checked && unidade.enderecoImovel) atualizar(null, null);
      }} />
      Informar endereço próprio desta unidade
    </label>}
    {proprio
      ? <BlocoEndereco form={form} base={base} dis={!pode} />
      : <p className="ajuda" style={{ margin: 0 }}>{resumo ? `Usa o endereço do imóvel no Cadastro: ${resumo}.` : "Usa o endereço do imóvel no Cadastro, ainda não informado."}</p>}
  </fieldset>;
}

function AbaUnidades({ db, p, usuario, mutar, setToast }) {
  const perm = permissoes(usuario);
  const inativo = !ativo(p);
  const podeTopo = !inativo && perm.etapa("topografia");
  const podeArea = !inativo && perm.areaUnidade;
  const podeProjeto = !inativo && perm.loteQuadraUnidade;
  const podeEstrutura = !inativo && perm.editarClientes;
  const podeEnderecoUnidade = !inativo && perm.editarClientes && perm.acao("clientes", "editar");
  const uns = unidadesDe(p);
  const [rasc, setRasc] = useState(() => clone(uns));
  const baseUnidades = useRef(clone(uns));
  const [remover, setRemover] = useState(false);
  const [salvando,setSalvando] = useState(false);
  const salvandoRef = useRef(false);
  const tentativaUnidades = useRef(null);
  const [confirmacaoPendente,setConfirmacaoPendente] = useState(false);
  const [erroSalvar,setErroSalvar] = useState("");
  const ids = uns.map((u) => u.id).join("|");
  useEffect(() => {
    baseUnidades.current = uns.map(u => baseUnidades.current.find(a=>a.id===u.id) || clone(u));
    setRasc((r) => { const porId = Object.fromEntries(r.map((u) => [u.id, u])); return uns.map((u) => porId[u.id] || clone(u)); });
  }, [ids]); // eslint-disable-line
  const unidadesRecebidas = JSON.stringify(uns);
  useEffect(() => {
    if (!tentativaUnidades.current && JSON.stringify(rasc) === JSON.stringify(baseUnidades.current) && unidadesRecebidas !== JSON.stringify(baseUnidades.current)) {
      baseUnidades.current=clone(uns);setRasc(clone(uns));
    }
  }, [unidadesRecebidas,rasc,salvando,confirmacaoPendente]); // eslint-disable-line
  const sujo = confirmacaoPendente || JSON.stringify(rasc) !== JSON.stringify(baseUnidades.current);
  useEffect(() => { if (!sujo) return; const avisar = e => { e.preventDefault(); e.returnValue = ""; }; window.addEventListener("beforeunload", avisar); return () => window.removeEventListener("beforeunload", avisar); }, [sujo]);
  const log = { processoId: p.id, remessaId: p.remessaId, municipioId: p.municipioId, nucleoId: p.nucleoId || undefined };
  const setCampo = (i, k, v) => setRasc((r) => r.map((u, j) => { if(j !== i)return u; if(k === "lote" || k === "quadra"){const separado=separarQuadraLote(u.loteQuadra);const novo={...u,lote:u.lote ?? separado.lote,quadra:u.quadra ?? separado.quadra,[k]:v};return {...novo,loteQuadra:novo.lote && novo.quadra ? `Lote ${novo.lote}, Quadra ${novo.quadra}` : ""};}return {...u,[k]:v}; }));
  const setEndereco = (id, campo, valor) => setRasc(r => r.map(u => u.id !== id ? u
    : editarEnderecoDaUnidade(u, baseUnidades.current.find(antiga => antiga.id === id), campo, valor)));
  const erroArea = (u) => (u.area && !(parseNum(u.area) > 0) ? "Informe um número maior que zero" : "");
  const salvar = async () => {
    if (salvandoRef.current) return;
    if (!tentativaUnidades.current?.retentar && rasc.some(erroArea)) { setToast("Corrija a área antes de salvar."); return; }
    if (!tentativaUnidades.current?.retentar && podeEnderecoUnidade && rasc.some(u => {
      const antes = baseUnidades.current.find(x => x.id === u.id);
      return JSON.stringify(u.enderecoImovel) !== JSON.stringify(antes?.enderecoImovel)
        && u.enderecoImovel?.cep && so(u.enderecoImovel.cep).length !== 8;
    })) { setToast("Corrija o CEP da unidade antes de salvar."); return; }
    const tentativa = tentativaUnidades.current?.retentar ? tentativaUnidades.current : { rascunho: clone(rasc), base: clone(baseUnidades.current) };
    const mud = [];
    tentativa.rascunho.forEach((u, i) => {
      const antes = tentativa.base.find((x) => x.id === u.id) || {};
      const partes = [];
      if ((antes.area || "") !== u.area) partes.push(`área ${u.area || "apagada"}`);
      if ((antes.loteQuadra || "") !== u.loteQuadra) partes.push(`lote e quadra ${u.loteQuadra || "apagado"}`);
      if ((antes.memorial || "") !== u.memorial) partes.push(`memorial com ${u.memorial.trim().length} caracteres`);
      if (podeEnderecoUnidade && JSON.stringify(antes.enderecoImovel) !== JSON.stringify(u.enderecoImovel))
        partes.push(temEnderecoDaUnidade(u) ? "endereço próprio atualizado" : "voltou ao endereço do cadastro");
      if (partes.length) mud.push(`${codigoUnidade(p, i)}: ${partes.join(", ")}`);
    });
    tentativaUnidades.current=tentativa;
    salvandoRef.current=true;setSalvando(true);setErroSalvar("");
    try {
    if (tentativa.retentar) await tentativa.retentar();
    else await mutar.confirmado((d) => {
      const q = d.processos.find((x) => x.id === p.id);
      if (!q) throw new Error("O cadastro não está mais disponível. Reabra a unidade antes de salvar.");
      q.unidades = unidadesDe(q).map(atual => {
        const editada = tentativa.rascunho.find(u => u.id === atual.id), antes = tentativa.base.find(u => u.id === atual.id);
        if (!editada || !antes) return atual;
        const novo = { ...atual };
        for (const k of Object.keys(editada)) if (JSON.stringify(editada[k]) !== JSON.stringify(antes[k])) {
          if (k === "enderecoImovel") {
            if (podeEnderecoUnidade) novo[k] = conciliarEnderecoDaUnidade(antes[k], editada[k], atual[k]);
            continue;
          }
          if (JSON.stringify(atual[k]) !== JSON.stringify(antes[k])) throw new Error("A unidade foi alterada. Reabra o cadastro antes de salvar.");
          novo[k] = clone(editada[k]);
        }
        return novo;
      });
      return d;
    }, "Unidades atualizadas", { ...log, detalhe: mud.join(". ") });
    baseUnidades.current=clone(tentativa.rascunho);
    tentativaUnidades.current=null;setConfirmacaoPendente(false);
    setToast("Unidades salvas.");
    } catch(e) {
      const retentar=e.retentarConfirmacao || tentativa.retentar;
      tentativaUnidades.current=retentar ? {...tentativa,retentar} : null;
      setConfirmacaoPendente(!!retentar);
      setErroSalvar(e.message || "Não foi possível confirmar o salvamento. Suas alterações foram preservadas.");
    }
    finally {salvandoRef.current=false;setSalvando(false);}
  };
  const adicionar = () => {
    const novo = { id: uid("un"), area: "", memorial: "", loteQuadra: "" };
    const codigos = [...uns, novo].map((_, i) => `${p.codigo}${String.fromCharCode(65 + i)}`);
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.unidades = [...unidadesDe(q), novo]; return d; }, "Unidade adicionada ao cliente", { ...log, detalhe: `${p.codigo} agora tem ${codigos.length} unidades: ${codigos.join(", ")}` });
    setToast(`Unidade ${codigos[codigos.length - 1]} criada.${uns.length === 1 ? ` A primeira passou a ser ${codigos[0]}.` : ""}`);
  };
  const removerUltima = () => {
    const ultima = uns[uns.length - 1];
    const codigo = codigoUnidade(p, uns.length - 1);
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.unidades = unidadesDe(q).filter((u) => u.id !== ultima.id); return d; }, "Unidade removida do cliente", { ...log, detalhe: `${codigo} removida${ultima.memorial ? ", com memorial descartado" : ""}` });
    setRemover(false); setToast(AMBIENTE.DEMO ? `${codigo} removida.` : "Remoção da unidade aguardando confirmação.");
  };
  const completo = (u) => ({ area: (parseNum(u.area) || 0) > 0, memorial: (u.memorial || "").trim().length >= MIN_MEMORIAL, lote: preenchido(u.loteQuadra) });
  return (
    <div className="flex flex-col gap-3" data-edicao-pendente={sujo ? "true" : undefined}>
      <Secao titulo={uns.length > 1 ? `${uns.length} unidades a regularizar` : "Unidade a regularizar"}
        nota={uns.length > 1 ? `Cada unidade recebe uma letra no código: ${codigosUnidades(p).join(", ")}.` : `Código ${p.codigo}. Se o cliente tiver outra unidade, adicione aqui: os códigos passam a ter letras (${p.codigo}A, ${p.codigo}B).`}
        acao={podeEstrutura && <button className="btn btn-sm" onClick={adicionar} disabled={sujo} title={sujo ? "Salve as alterações antes" : ""}><Plus size={14} />Adicionar unidade</button>}>
        <p className="ajuda" style={{ margin: 0 }}>A área medida pode ser preenchida pela Topografia ou por Projetos. O memorial da unidade mantém a elaboração pela Topografia; lote e quadra, por Projetos. Os dados entram no PRF.</p>
        {preenchido(p.imovel?.area) && <p className="ajuda" style={{ margin: "4px 0 0" }}>Área declarada no documento de posse: {p.imovel.area} m².</p>}
      </Secao>
      {rasc.map((u, i) => {
        const c = completo(u);
        const codigo = codigoUnidade(p, i);
        return (
          <section key={u.id} className="card" style={{ padding: 18 }}>
            <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 12 }}>
              <span className="flex items-center gap-2"><span className="codigo-unidade">{codigo}</span>{uns.length > 1 && <span className="ajuda" style={{ margin: 0 }}>Unidade {letraUnidade(p, i)}</span>}</span>
              <span className="flex flex-wrap gap-1">
                <Tag tipo={c.area ? "ok" : "pend"}>{c.area ? <Check size={12} /> : null}Área</Tag>
                <Tag tipo={c.memorial ? "ok" : "pend"}>{c.memorial ? <Check size={12} /> : null}Memorial</Tag>
                <Tag tipo={c.lote ? "ok" : undefined}>{c.lote ? <Check size={12} /> : null}Lote e quadra</Tag>
              </span>
            </div>
            <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
              <div>
                <label className="rot" htmlFor={`area-${u.id}`}>Área medida (m²)</label>
                <input id={`area-${u.id}`} className={`inp${erroArea(u) ? " erro" : ""}`} inputMode="decimal" value={u.area} disabled={!podeArea} onChange={(e) => setCampo(i, "area", e.target.value)} />
                {erroArea(u) ? <div className="msg-erro">{erroArea(u)}</div> : !podeArea && <div className="ajuda">Preenchido pela Topografia ou por Projetos</div>}
              </div>
              <div>
                <label className="rot" htmlFor={`lote-${u.id}`}>Lote no projeto</label>
                <input id={`lote-${u.id}`} className="inp" placeholder="Ex.: 12" value={u.lote ?? separarQuadraLote(u.loteQuadra).lote} disabled={!podeProjeto} onChange={(e) => setCampo(i, "lote", e.target.value)} />
                <label className="rot" htmlFor={`quadra-${u.id}`}>Quadra no projeto</label><input id={`quadra-${u.id}`} className="inp" value={u.quadra ?? separarQuadraLote(u.loteQuadra).quadra} disabled={!podeProjeto} onChange={e => setCampo(i, "quadra", e.target.value)} />
                {u.loteQuadra && <p className="ajuda">Cadastro anterior: {u.loteQuadra}</p>}
                {!podeProjeto && <div className="ajuda">Preenchido pelo Projeto</div>}
              </div>
            </div>
            {(uns.length > 1 || u.enderecoImovel) && <EnderecoImovelDaUnidade unidade={u} codigo={codigo}
              enderecoComum={p.enderecoImovel} pode={podeEnderecoUnidade}
              atualizar={(campo, valor) => setEndereco(u.id, campo, valor)} />}
            <label className="rot" htmlFor={`memorial-${u.id}`} style={{ marginTop: 14 }}>Memorial descritivo da unidade {codigo}</label>
            <textarea id={`memorial-${u.id}`} className="inp memorial-texto" rows={9} value={u.memorial} disabled={!podeTopo} placeholder="Cole aqui o texto do memorial descritivo desta unidade." onChange={(e) => setCampo(i, "memorial", e.target.value)} />
            <div className="ajuda" style={{ color: u.memorial && !c.memorial ? "var(--warning)" : undefined }}>
              {u.memorial.trim().length.toLocaleString("pt-BR")} caracteres{u.memorial && !c.memorial ? `. Mínimo de ${MIN_MEMORIAL} para valer como memorial.` : ""}{!podeTopo ? ". Preenchido pela Topografia." : ""}
            </div>
          </section>
        );
      })}
      {(podeTopo || podeProjeto || podeArea || podeEnderecoUnidade) && (
        <div className="salvar-flutuante">
          <span>{confirmacaoPendente ? "O salvamento aguarda confirmação. Suas alterações estão preservadas." : sujo ? "Há alterações não salvas nas unidades." : "Unidades salvas."}</span>
          <span className="flex gap-2">
            {sujo && <button className="btn" disabled={salvando || confirmacaoPendente} onClick={() => { baseUnidades.current=clone(uns);setRasc(clone(uns));setErroSalvar(""); }}>Descartar</button>}
            <button className="btn btn-primario" disabled={!sujo || salvando} onClick={salvar}><Check size={16} />{salvando ? "Salvando..." : confirmacaoPendente ? "Confirmar salvamento" : "Salvar unidades"}</button>
          </span>
        </div>
      )}
      {erroSalvar && <p className="msg-erro" role="alert">{erroSalvar}{confirmacaoPendente ? " Confirme a tentativa anterior antes de salvar novas alterações." : ""}</p>}
      {podeEstrutura && uns.length > 1 && <button className="btn-link" style={{ color: "var(--danger)", alignSelf: "flex-start" }} disabled={sujo} onClick={() => setRemover(true)}><Trash2 size={14} />Remover a unidade {codigoUnidade(p, uns.length - 1)}</button>}
      {remover && <ModalConfirmar titulo={`Remover ${codigoUnidade(p, uns.length - 1)}?`} texto={`A última unidade sai do cliente${uns[uns.length - 1].memorial ? " e o memorial dela é descartado" : ""}.${uns.length === 2 ? ` Com uma unidade só, o código volta a ser ${p.codigo}, sem letra.` : ""}`} rotuloBotao="Remover unidade" onFechar={() => setRemover(false)} onConfirmar={removerUltima} />}
    </div>
  );
}

export { PaginaProcesso };
