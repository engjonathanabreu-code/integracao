import PlanejamentoMetas from './PlanejamentoMetas.jsx';
import { gerenciaPlanejamento } from './planejamento-metas.js';
import { metaNaSemana } from './metas-semana.js';
import { atrasadasForaDaSemana, metaNoIndicador, filtrosAtivosMetas, ROTULOS_INDICADOR_META } from './metas-tela-inicial.js';
import ArquivoMetas from './ArquivoMetas.jsx';
import { BibliotecaTeste } from './AgentePessoalTeste.jsx';
import { catalogoDevolutivas } from "./devolutivas-catalogo.js";
import { SETORES } from './permissoes.js';
import MetasAgrupadas from "./MetasAgrupadas.jsx";
import { setoresUnicos, ordenarMetasAtrasadas, corSetor, separarMetasColaborador, ordenarMetasEncerradas, agruparOrdens } from "./metas-organizacao.js";
import Oficios, { IconeOficios } from './Oficios.jsx';
import { podeGerirDevolutivaPosProtocolo, podeAnalisarDevolutiva } from './metas-identidade.js';
import { ChevronLeft, ChevronRight, Search, Filter, ClipboardList, Reply, Target, Eye, ListTodo, Plus, Pencil, Trash2, AlertTriangle, MessageSquare } from "lucide-react";
import { ETAPAS_PROCESSO } from './processo-etapas.js';
import { recusasPorUsuario } from './recusas-metas.js';
import { diaCivilEvento } from './calendario-ocorrencias.js';
import { metaNoSetor, colunaMetasAtivas, gravarOrdemColuna, SEM_SETOR_META, colunasMetasAtivas, atrasadasDaColuna } from './metas-kanban.js';
import AprovacoesPendentesMetas from './AprovacoesPendentesMetas.jsx';
import { controlesBarraMetas } from './interface-regras-onda2.js';
import { confirmacaoRemocaoMeta } from './interface-regras.js';
import { normalizar } from './requisitos-moradores.js';
import { useRef, useState } from "react";
import { ModalMetaERP } from './ModalMetaERP.jsx';
import { ModalAnaliseDevolutiva } from './ModalAnaliseDevolutiva.jsx';
import { ModalDetalheMeta } from './ModalDetalheMeta.jsx';
import { clone, uid, dataBR, dataHoraBR, Tag, Secao, Modal, ModalConfirmar, Indicador, ModalCadastroDevolutiva, carregarTimbradoDocumento, useTimbrado, AMBIENTE, gerenciaMetas, aprovaMetas, respMeta, vePendenteAprovacao, podeAprovarConclusao, podeVerMeta, semanaISO, fimDaSemana, rotuloAssociacao, registrarHistoricoMeta, aprovarConclusaoMeta, useConfirmacaoEdicao, EstadoConfirmacaoEdicao, CartaoMeta } from './App.jsx';

const gerenciaOS = (u) => ["diretoria", "posprotocolo"].includes(u.setor);

function rotuloSemana(inicio) {
  const a = new Date(`${inicio}T12:00:00`); const b = new Date(`${fimDaSemana(inicio)}T12:00:00`);
  return `${a.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} – ${b.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}`;
}

function ModalSetorMeta({ db, inicial, onSalvar, onFechar, envio }) {
  const [nome, setNome] = useState(inicial?.nome || "");
  const [cor, setCor] = useState(corSetor(inicial?.nome, db.setoresMeta));
  const [ativo, setAtivo] = useState(inicial ? inicial.ativo !== false : true);
  const dup = (db.setoresMeta || []).some((s) => s.nome !== inicial?.nome && normalizar(s.nome) === normalizar(nome));
  return (
    <Modal titulo={inicial ? "Editar setor" : "Novo setor"} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={envio?.bloqueada || nome.trim().length < 2 || dup} onClick={() => onSalvar({ nome: nome.trim(), ativo, cor })}>Salvar setor</button></>}>
      {envio && <EstadoConfirmacaoEdicao envio={envio} />}
      <fieldset disabled={envio?.bloqueada} style={{border:0,margin:0,padding:0,minWidth:0}}>
      <label className="rot" htmlFor="stn">Nome do setor</label>
      <input id="stn" className="inp" value={nome} onChange={(e) => setNome(e.target.value)} /><label className="rot" htmlFor="stcor">Cor do setor (cards e calendário)</label><input id="stcor" type="color" value={cor} onChange={e => setCor(e.target.value)} />
      {dup && <div className="msg-erro">Já existe um setor com esse nome.</div>}
      <label className="flex items-center gap-2" style={{ marginTop: 14 }}><span className="chave"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /><span /></span>Setor ativo</label>
      </fieldset>
    </Modal>
  );
}

function ModalOrdemServico({ db, inicial, onSalvar, onFechar, envio }) {
  const [f, setF] = useState(() => inicial ? clone(inicial) : { nome: "", nucleoReferente: "", etapaAtual: "", municipio: "", estado: "SC", observacoes: "" });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal titulo={inicial ? "Editar Ordem de Serviço" : "Nova Ordem de Serviço"} largura={560} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={envio?.bloqueada || f.nome.trim().length < 3} onClick={() => onSalvar({ ...f, nome: f.nome.trim() })}>Salvar</button></>}>
      {envio && <EstadoConfirmacaoEdicao envio={envio} />}
      <fieldset disabled={envio?.bloqueada} style={{border:0,margin:0,padding:0,minWidth:0}}>
      <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="osn">Nome</label><input id="osn" className="inp" value={f.nome} onChange={(e) => set("nome", e.target.value)} placeholder="Ex.: Major Vieira - Alteração NUI Otávio Tabalipa" /></div>
        <div><label className="rot" htmlFor="osm">Município</label><input id="osm" className="inp" value={f.municipio} onChange={(e) => set("municipio", e.target.value)} /></div>
        <div><label className="rot" htmlFor="ose">Estado</label><input id="ose" className="inp" value={f.estado} maxLength={2} onChange={(e) => set("estado", e.target.value.toUpperCase())} /></div>
        <div><label className="rot" htmlFor="osnu">Núcleo referente</label><input id="osnu" className="inp" value={f.nucleoReferente} onChange={(e) => set("nucleoReferente", e.target.value)} /></div>
        <div><label className="rot" htmlFor="oset">Etapa atual</label><select id="oset" className="inp" value={f.etapaAtual} onChange={(e) => set("etapaAtual", e.target.value)}><option value="">Não definida</option>{ETAPAS_PROCESSO.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="oso">Observações</label><textarea id="oso" className="inp" rows={3} value={f.observacoes} onChange={(e) => set("observacoes", e.target.value)} /></div>
      </div>
      </fieldset>
    </Modal>
  );
}

function PaginaMetas({ db, usuario, ir, mutar, setToast, metaInicial, ideiasPlanejamento = [], metasArquivadas = [] }) {
  const timbradoOficios = useTimbrado(db);
  const arrasteMeta = useRef(null);
  const envioSetor = useConfirmacaoEdicao(mutar, setToast), envioOS = useConfirmacaoEdicao(mutar, setToast);
  const [tela, setTela] = useState(() => gerenciaPlanejamento(usuario) && !metaInicial ? "planejamento" : "home");
  const [buscaDevolutiva, setBuscaDevolutiva] = useState("");
  const [buscaTitulo, setBuscaTitulo] = useState("");
  const [semanaOffset, setSemanaOffset] = useState(0);
  const [detalhe, setDetalhe] = useState(() => (db.metas||[]).find(m=>m.id===metaInicial&&podeVerMeta(m,usuario))?.id||null);
  const [editando, setEditando] = useState(null);
  const [analiseDevolutiva, setAnaliseDevolutiva] = useState(null);
  const [cadastroDevolutiva, setCadastroDevolutiva] = useState(null);
  const [setorModal, setSetorModal] = useState(null);
  const [setorRemocao, setSetorRemocao] = useState(null);
  const [osModal, setOsModal] = useState(null);
  const [osAberta, setOsAberta] = useState(null);
  const [comentarioOS, setComentarioOS] = useState("");
  const [filtroSetor, setFiltroSetor] = useState("");
  const [colaborador, setColaborador] = useState(null);
  const [compacto, setCompacto] = useState(true);
  const [mostrarSemMetas, setMostrarSemMetas] = useState(false);
  const [filtroIndicador, setFiltroIndicador] = useState("");
  const hoje = diaCivilEvento(new Date());
  const gerencia = gerenciaMetas(usuario);
  const todasVisiveis = (db.metas || []).filter((m) => podeVerMeta(m, usuario));
  const visiveis = todasVisiveis.filter((m) => metaNoSetor(m, filtroSetor) && normalizar(m.titulo || "").includes(normalizar(buscaTitulo.trim())));
  const metasLocais = visiveis.filter(m=>!m._compartilhado);
  const inicioSemana = semanaISO(semanaOffset);
  const daSemana = visiveis.filter((m) => metaNaSemana(m, inicioSemana));
  const ativas = visiveis.filter((m) => !["Concluído", "Cancelado"].includes(m.status));
  const atrasadas = ativas.filter((m) => m.prazo && m.prazo < hoje);
  const atrasadasAnteriores = atrasadasForaDaSemana(atrasadas, daSemana);
  const aguardandoAprovacao = ativas.filter(vePendenteAprovacao);
  const noIndicador = (m) => metaNoIndicador(m, filtroIndicador, hoje);
  const alternarIndicador = (f) => setFiltroIndicador((x) => (x === f ? "" : f));
  const metasDe = (id) => visiveis.filter((m) => respMeta(m, {id}));
  const recusasDe = (id) => recusasPorUsuario(db.metas, db.usuarios).get(id) || 0;
  const reinicioPaginas = [buscaTitulo.trim(), filtroSetor, filtroIndicador, semanaOffset].join("|");
  const equipe = (gerencia ? (db.usuarios || []).filter((u) => u.ativo && u.setor !== "consulta") : [usuario]).filter(Boolean);
  const [focoComentario, setFocoComentario] = useState(false);
  const abrir = (m, opcoes) => { setFocoComentario(!!opcoes?.comentar); setDetalhe(m.id); };
  // A ordem é da coluna inteira da pessoa: com filtro de setor, a troca acontece entre as metas visíveis sem embaralhar as demais.
  const moverNaColuna = (u, lista, i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= lista.length) return;
    const ordem = colunaMetasAtivas(todasVisiveis, u).map((x) => x.id);
    const a = ordem.indexOf(lista[i].id), b = ordem.indexOf(lista[j].id);
    if (a < 0 || b < 0) return;
    const visiveisOrdenadas = lista.map(x => x.id);
    visiveisOrdenadas.splice(j, 0, visiveisOrdenadas.splice(i, 1)[0]);
    const idsVisiveis = new Set(visiveisOrdenadas);
    let proxima = 0;
    ordem.forEach((id, k) => { if (idsVisiveis.has(id)) ordem[k] = visiveisOrdenadas[proxima++]; });
    mutar((d) => { gravarOrdemColuna(d.metas, u, ordem); return d; }, "Ordem das metas alterada", { detalhe: `${lista[i].titulo} movida para a posição ${j + 1}` });
  };
  const salvarSetor = (dados) => {
    const inicial = setorModal?.id ? setorModal : null;
    envioSetor.executar((d) => { d.setoresMeta = inicial ? d.setoresMeta.map((s) => (s.nome === inicial.nome ? { ...s, ...dados } : s)) : [...(d.setoresMeta || []), { id: uid("st"), ...dados }]; return d; }, inicial ? "Setor de metas alterado" : "Setor de metas criado", { detalhe: dados.nome }, "Setor salvo.", () => setSetorModal(null));
  };
  const salvarOS = (dados) => {
    const inicial = osModal?.id ? osModal : null;
    const o = inicial ? { ...inicial, ...dados } : { id: uid("os"), ...dados, comentarios: [], criadoEm: new Date().toISOString() };
    envioOS.executar((d) => { d.ordensServico = inicial ? d.ordensServico.map((x) => (x.id === o.id ? o : x)) : [...(d.ordensServico || []), o]; return d; }, inicial ? "Ordem de serviço alterada" : "Ordem de serviço criada", { detalhe: o.nome }, "Ordem de serviço salva.", () => setOsModal(null));
  };
  const metasDaOS = (id) => visiveis.filter((m) => m.associacao_tipo === "ordem_servico" && m.associacao_id === id);
  const podeComentarOS = (id) => gerenciaOS(usuario) || metasDaOS(id).some((m) => respMeta(m, usuario));
  // Título e setor valem para Visão atual, Metas Ativas e Ordens de Serviço; o indicador, só na visão atual.
  const filtrosAtivos = ["home", "ativas", "os"].includes(tela) ? filtrosAtivosMetas({ titulo: buscaTitulo, setor: filtroSetor, indicador: tela === "home" && !colaborador ? filtroIndicador : "", semSetor: SEM_SETOR_META }) : [];

  // A barra mostra só o que tem efeito na visão aberta (UI-M7).
  const controles = controlesBarraMetas(tela);
  const barra = (
    <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 14 }}>
      {controles.semana && <><button className="btn btn-sm" onClick={() => setSemanaOffset((x) => x - 1)} aria-label="Semana anterior"><ChevronLeft size={16} /></button>
      <span className="pilula-semana"><span>Semana</span><strong>{rotuloSemana(inicioSemana)}</strong></span>
      <button className="btn btn-sm" onClick={() => setSemanaOffset((x) => x + 1)} aria-label="Próxima semana"><ChevronRight size={16} /></button>
      {semanaOffset !== 0 && <button className="btn btn-sm" onClick={() => setSemanaOffset(0)}>Semana atual</button>}</>}
      {controles.filtros && <label className="metas-busca-titulo"><Search size={14} aria-hidden="true"/><input className="inp" type="search" aria-label="Buscar metas pelo título" placeholder="Buscar título" value={buscaTitulo} onChange={e => setBuscaTitulo(e.target.value)} /></label>}
      {filtrosAtivos.length > 0 && <span className="metas-filtro-ativo"><Filter size={13} aria-hidden="true" />Filtro ativo: {filtrosAtivos.join(" · ")}<button type="button" className="btn-link" onClick={() => { setBuscaTitulo(""); setFiltroSetor(""); setFiltroIndicador(""); }}>Limpar filtros</button></span>}
      <span className="flex flex-wrap gap-2" style={{ marginLeft: "auto" }}>
        {controles.filtros && <select className="inp" style={{ maxWidth: 190 }} value={filtroSetor} onChange={(e) => setFiltroSetor(e.target.value)} aria-label="Filtrar por setor"><option value="">Todos os setores</option>{setoresUnicos(db.setoresMeta).filter((s) => s.ativo !== false).map((s) => <option key={s.id} value={s.nome}>{s.nome}</option>)}{todasVisiveis.some((m) => !m.setor) && <option value={SEM_SETOR_META}>Sem setor</option>}</select>}
        <button className={`btn btn-sm${tela === "os" ? " btn-primario" : ""}`} onClick={() => setTela(tela === "os" ? "home" : "os")}><ClipboardList size={16} aria-hidden="true"/>Ordens de Serviço</button>
        <button className={`btn btn-sm${tela === "devolutivas" ? " btn-primario" : ""}`} onClick={() => setTela(tela === "devolutivas" ? "home" : "devolutivas")}><Reply size={16} />Devolutivas</button>
        <button className={`btn btn-sm${tela === "oficios" ? " btn-primario" : ""}`} onClick={()=>{setColaborador(null);setTela(tela === "oficios" ? "home" : "oficios");}}><IconeOficios size={16}/>Ofícios</button>
        <button className={`btn btn-sm${tela === "ativas" ? " btn-primario" : ""}`} onClick={() => setTela(tela === "ativas" ? "home" : "ativas")}><Target size={16} aria-hidden="true"/>Metas Ativas</button>
        {controles.filtros && <button className="btn btn-sm" onClick={() => setCompacto((x) => !x)} title="Alterna entre a visão condensada e a detalhada">{compacto ? <><Eye size={13} />Detalhado</> : <><ListTodo size={13} />Condensado</>}</button>}
        {gerencia && <button className="btn btn-sm" onClick={() => setSetorModal({})}><Plus size={14} />Setor</button>}

        {gerencia && <button className="btn btn-sm btn-primario" onClick={() => setEditando("nova")}><Plus size={14} />Nova Meta</button>}
      </span>
    </div>
  );

  return (
    <div className="contem largo pagina-metas">
      {!AMBIENTE.DEMO && metasLocais.length>0 && <p role="status" className="card" style={{padding:14}}>Há {metasLocais.length} meta(s) neste aparelho ainda sem confirmação de envio. Elas só aparecerão aos responsáveis após a sincronização. Confira o aviso de salvamento no topo.</p>}
      <div className="cabeca"><div><h1>Metas</h1><p>Controle semanal de metas, ordens de serviço e setores, no mesmo fluxo do ERP.</p></div></div>
      {gerencia && <ArquivoMetas metas={metasArquivadas} usuario={usuario} mutar={mutar} setToast={setToast} registrarHistorico={registrarHistoricoMeta} Modal={Modal} />}
      {gerencia && <div className="flex flex-wrap gap-2" style={{marginBottom:12}}><button className={`btn${tela==='planejamento'?' btn-primario':''}`} onClick={()=>{setColaborador(null);setTela('planejamento');}}>Planejamento futuro</button><button className={`btn${tela==='home'?' btn-primario':''}`} onClick={()=>{setColaborador(null);setTela('home');}}>Visão atual de Metas</button></div>}
      {barra}
      {(tela === "home" || tela === "planejamento") && aprovaMetas(usuario) && <AprovacoesPendentesMetas metas={todasVisiveis} usuarios={db.usuarios} hoje={hoje} podeAprovar={(m) => podeAprovarConclusao(m, usuario)} onAbrir={abrir} setToast={setToast} aprovar={(m) => (AMBIENTE.DEMO ? mutar : mutar.confirmado)((d) => aprovarConclusaoMeta(d, m.id, usuario), "Meta: conclusão aprovada", { detalhe: m.titulo }, { permitirOffline: true })} />}
      {tela==='planejamento' && gerencia && <PlanejamentoMetas db={db} ideias={ideiasPlanejamento} usuario={usuario} mutar={mutar} onAbrir={abrir} onNova={()=>setEditando('nova')} setToast={setToast} registrarHistorico={registrarHistoricoMeta} ModalConfirmar={ModalConfirmar}/>}

      {tela === "devolutivas" && <Secao titulo="Devolutivas" nota="Devolutivas existentes e seus vínculos são preservados. Busque por município, núcleo ou título." acao={gerencia ? <button className="btn btn-primario" onClick={() => setAnaliseDevolutiva("nova")}>Cadastrar devolutiva</button> : podeGerirDevolutivaPosProtocolo(null,usuario) && <button className="btn btn-primario" onClick={() => setCadastroDevolutiva("nova")}>Cadastrar devolutiva</button>}>
        <input className="inp" aria-label="Buscar devolutivas" placeholder="Município, núcleo ou título" value={buscaDevolutiva} onChange={e => setBuscaDevolutiva(e.target.value)} />
        {catalogoDevolutivas((db.metas||[]).filter(m=>podeVerMeta(m,usuario)||podeGerirDevolutivaPosProtocolo(m,usuario))).filter(({meta:m}) => normalizar(`${m.titulo} ${rotuloAssociacao(db,m)}`).includes(normalizar(buscaDevolutiva))).map(({meta:m,vinculadas}) => (
          <div key={m.id} className="card" style={{padding:14,marginTop:10}}>
            <strong>{m.titulo}</strong>
            <p className="ajuda">{rotuloAssociacao(db,m)}{m.devolutiva.chegada ? ` · Recebida em ${dataBR(m.devolutiva.chegada)}` : ""}{m.devolutiva.prazo ? ` · Prazo da devolutiva: ${dataBR(m.devolutiva.prazo)}` : ""}</p>
            <p>{m.devolutiva.analiseIA?.etapa1?.resumo || "Resumo de IA pendente"}</p>
            <p className="ajuda">{vinculadas.length} meta(s) vinculada(s)</p>
            {vinculadas.filter(v => v.id !== m.id).map(v => <button key={v.id} className="btn btn-sm" onClick={() => abrir(v)}>{v.titulo}</button>)}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-sm" onClick={() => abrir(m)}>Abrir devolutiva</button>
              {podeAnalisarDevolutiva(m,usuario) && <button className="btn btn-sm" onClick={() => setAnaliseDevolutiva(m)}>Analisar / revisar material</button>}
              {gerencia && <button className="btn btn-sm" onClick={() => setEditando(m)}>Atribuir / editar meta</button>}
              {podeGerirDevolutivaPosProtocolo(m,usuario) && <button className="btn btn-sm" onClick={() => setCadastroDevolutiva(m)}>Editar devolutiva</button>}
            </div>
          </div>
        ))}
      </Secao>}
      {tela === "oficios" && <><BibliotecaTeste tipo="Ofício"/><Oficios usuario={usuario} modelo={db.modelosDoc?.oficio} timbrado={timbradoOficios} municipios={db.municipios} resolverTimbrado={id => carregarTimbradoDocumento(db,id)}/></>}
      {tela === "home" && !colaborador && (
        <>
          <div className="grade-indicadores" style={{ marginBottom: 14 }}>
            <Indicador titulo="Metas da semana" valor={daSemana.length} onClick={() => setFiltroIndicador("")} ativo={!filtroIndicador} />
            <Indicador titulo="Metas ativas" valor={ativas.length} onClick={() => alternarIndicador("ativas")} ativo={filtroIndicador === "ativas"} />
            <Indicador titulo="Em atraso" valor={atrasadas.length} alerta={atrasadas.length > 0} onClick={() => alternarIndicador("atrasadas")} ativo={filtroIndicador === "atrasadas"} />
            <Indicador titulo="Aguardando aprovação" valor={aguardandoAprovacao.length} onClick={() => alternarIndicador("aprovacao")} ativo={filtroIndicador === "aprovacao"} />
          </div>
          {filtroIndicador && <p className="ajuda" role="status" style={{ margin: "-6px 0 12px" }}>Mostrando só: {ROTULOS_INDICADOR_META[filtroIndicador]}. Toque de novo no indicador para ver todas.</p>}
          <Secao titulo="Semana selecionada" nota="Controle semanal de metas. Os prazos individuais continuam visíveis dentro de cada card.">
            {daSemana.filter(noIndicador).length ? <MetasAgrupadas metas={daSemana.filter(noIndicador)} reinicio={reinicioPaginas} db={db} renderMeta={(m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada={m.prazo && m.prazo < hoje && !["Concluído", "Cancelado"].includes(m.status)} />} /> : <p className="ajuda" style={{ margin: 0 }}>{daSemana.length ? `Nenhuma meta desta semana em ${ROTULOS_INDICADOR_META[filtroIndicador]}.` : buscaTitulo.trim() ? "Nenhuma meta com esse título nesta semana." : "Nenhuma meta programada para esta semana."}</p>}
          </Secao>
          <Secao titulo="Metas atrasadas" nota={`Metas vencidas, da mais atrasada para a mais recente, com setor, responsáveis e dias de atraso em cada card.${atrasadas.length > atrasadasAnteriores.length ? ` ${atrasadas.length - atrasadasAnteriores.length} atrasada(s) da semana selecionada aparece(m) só em Semana selecionada.` : ""}`}>
            {atrasadasAnteriores.filter(noIndicador).length ? <MetasAgrupadas metas={atrasadasAnteriores.filter(noIndicador)} ordenar={ordenarMetasAtrasadas} reinicio={reinicioPaginas} db={db} renderMeta={(m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada />} /> : <p className="ajuda" style={{ margin: 0 }}>{atrasadas.length ? "Nenhuma outra meta atrasada fora da semana selecionada." : "Nenhuma meta atrasada."}</p>}
          </Secao>
          <h3 style={{ fontSize: 17, margin: "18px 0 10px" }}>Colaboradores</h3>
          <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))" }}>
            {equipe.map((u) => {
              const ms = metasDe(u.id); const act = ms.filter((m) => !["Concluído", "Cancelado"].includes(m.status)); const done = ms.filter((m) => m.status === "Concluído");
              const late = act.filter((m) => m.prazo && m.prazo < hoje);
              return (
                <button key={u.id} className="card" style={{ padding: 14, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }} onClick={() => setColaborador(u)}>
                  <strong style={{ color: "var(--titulo)" }}>{u.nome}</strong>
                  <div className="ajuda" style={{ margin: "2px 0 6px" }}>{SETORES[u.setor]?.nome}</div>
                  <div className="flex flex-wrap gap-2"><Tag tipo="pend">{act.length} ativa(s)</Tag>{late.length > 0 && <Tag tipo="bloq">{late.length} em atraso</Tag>}<Tag tipo="ok">{done.length} concluída(s)</Tag><Tag tipo="pend">{recusasDe(u.id)} recusa(s) de aprovação</Tag></div>
                </button>
              );
            })}
          </div>
          {gerencia && (
            <Secao titulo="Setores" nota="A cor de cada setor é compartilhada pelos cards e pelas metas ativas no calendário." acao={<button className="btn btn-sm" onClick={() => setSetorModal({})}><Plus size={14} />Novo setor</button>}>
              {setoresUnicos(db.setoresMeta).filter((s) => s.ativo !== false).map((s) => {
                const qtd = (db.metas || []).filter((m) => m.setor === s.nome).length;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-2 setor-meta-linha" style={{ padding: "12px 0", borderTop: "1px solid var(--line2)" }}>
                    <button className="btn-link" onClick={() => setFiltroSetor(filtroSetor === s.nome ? "" : s.nome)}><strong>{s.nome}</strong> <span className="ajuda" style={{ margin: 0 }}>{qtd} meta(s)</span></button>
                    <span className="flex items-center gap-2">
                      <label className="setor-cor-controle">Cor<input type="color" aria-label={`Cor do setor ${s.nome}`} value={corSetor(s.nome, db.setoresMeta)} onChange={e => { const cor = e.currentTarget.value; mutar(d => { d.setoresMeta = d.setoresMeta.map(x => x.nome === s.nome ? {...x, cor} : x); return d; }, "Cor do setor alterada", {detalhe:s.nome}); }} /></label>
                      <button className="btn-icone" onClick={() => setSetorModal(s)} aria-label={`Editar ${s.nome}`}><Pencil size={14} /></button>
                      <button className="btn-icone" style={{ color: "var(--danger)" }} disabled={qtd > 0} title={qtd ? "Há metas neste setor" : ""} onClick={() => setSetorRemocao({ ...confirmacaoRemocaoMeta("setor", s.nome), onConfirmar: () => mutar((d) => { d.setoresMeta = d.setoresMeta.filter((x) => x.nome !== s.nome); return d; }, "Setor de metas excluído", { detalhe: s.nome }) })} aria-label={`Excluir ${s.nome}`}><Trash2 size={14} /></button>
                    </span>
                  </div>
                );
              })}
            </Secao>
          )}
        </>
      )}

      {tela === "home" && colaborador && (
        <Secao titulo={`Metas de ${colaborador.nome}`} nota={`${SETORES[colaborador.setor]?.nome}. ${metasDe(colaborador.id).filter((m) => !["Concluído", "Cancelado"].includes(m.status)).length} ativa(s), ${metasDe(colaborador.id).filter((m) => !["Concluído", "Cancelado"].includes(m.status) && m.prazo && m.prazo < hoje).length} em atraso.`} acao={<button className="btn btn-sm" onClick={() => setColaborador(null)}><ChevronLeft size={14} />Voltar</button>}>
          {(() => { const { abertas, encerradas } = separarMetasColaborador(metasDe(colaborador.id)); return <>
            {abertas.length > 0 && <MetasAgrupadas metas={abertas} ordenar={ordenarMetasAtrasadas} reinicio={reinicioPaginas} db={db} renderMeta={(m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada={m.prazo && m.prazo < hoje} />} />}
            {!abertas.length && encerradas.length > 0 && <p className="ajuda" style={{ margin: 0 }}>Nenhuma meta em aberto para este colaborador.</p>}
            {encerradas.length > 0 && <details className="metas-encerradas"><summary>Concluídas e canceladas ({encerradas.length})</summary><MetasAgrupadas metas={encerradas} ordenar={ordenarMetasEncerradas} reinicio={reinicioPaginas} db={db} renderMeta={(m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} />} /></details>}
            {!abertas.length && !encerradas.length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma meta para este colaborador.</p>}
          </>; })()}
        </Secao>
      )}

      {tela === "ativas" && (
        <>
          {(() => {
            const colunas = colunasMetasAtivas(equipe, visiveis, mostrarSemMetas && !filtroSetor);
            const semColuna = ativas.filter((m) => !colunas.some(({ metas }) => metas.includes(m)));
            return (<>
          <div className="flex flex-wrap items-center gap-2" style={{ margin: "0 0 10px" }}>
            <p className="ajuda" style={{ margin: 0 }}>{ativas.length} meta(s) em aberto{filtroSetor ? ` ${filtroSetor === SEM_SETOR_META ? "sem setor" : `em ${filtroSetor}`}` : ""}, {colunas.length} pessoa(s). Clique e segure um card para arrastar e organizar a ordem da coluna.</p>
            {gerencia && !filtroSetor && <label className="ajuda" style={{ margin: "0 0 0 auto", display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={mostrarSemMetas} onChange={(e) => setMostrarSemMetas(e.target.checked)} />Mostrar pessoas sem metas ativas</label>}
          </div>
          {!colunas.length && !semColuna.length && <p className="card" style={{ padding: 14 }}>{filtroSetor ? "Nenhuma meta ativa neste setor." : "Nenhuma meta ativa."}</p>}
          {semColuna.length > 0 && <Secao titulo="Metas sem responsável na equipe" nota="Metas em aberto sem responsável ativo na equipe exibida."><div className="grade-metas">{semColuna.map((m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada={m.prazo && m.prazo < hoje} />)}</div></Secao>}
          <div className="quadro quadro-metas-ativas">
            {colunas.map(({ usuario: u, metas: suas }) => {
              const emAtraso = atrasadasDaColuna(suas, hoje);
              return (
                <div key={u.id} className="quadro-col" style={{ minWidth: 300, width: 300 }}>
                  <div className="flex items-center justify-between gap-2 quadro-col-cabeca">
                    <span style={{ fontWeight: 700, color: "var(--titulo)" }}>{u.nome}<span className="ajuda" style={{ display: "block", margin: 0 }}>{SETORES[u.setor]?.nome}</span>{emAtraso > 0 && <Tag tipo="bloq"><AlertTriangle size={12} aria-hidden="true" />{emAtraso} em atraso</Tag>}</span>
                    <span style={{ color: "var(--muted)", fontSize: 13, fontWeight: 600 }}>{suas.length}<span className="ajuda" style={{display:"block"}}>{recusasDe(u.id)} recusa(s)</span></span>
                  </div>
                  <div className="flex flex-col gap-2" style={{ marginTop: 8 }}>
                    {suas.map((m, i) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada={m.prazo && m.prazo < hoje} acoesOrdem={{
                      mover: dir => moverNaColuna(u, suas, i, dir),
                      iniciar: () => { arrasteMeta.current = {coluna: u.id, id: m.id}; },
                      aceita: () => arrasteMeta.current?.coluna === u.id && arrasteMeta.current.id !== m.id,
                      finalizar: () => { arrasteMeta.current = null; },
                      soltar: () => { const origem = suas.findIndex(x => x.id === arrasteMeta.current?.id); if (origem >= 0) moverNaColuna(u, suas, origem, i - origem); arrasteMeta.current = null; }
                    }} />)}
                  </div>
                  {!suas.length && <div style={{ fontSize: 13, color: "var(--muted)", padding: "12px 2px 4px" }}>Nenhuma meta ativa</div>}
                </div>
              );
            })}
          </div>
            </>);
          })()}
        </>
      )}

      {tela === "os" && !osAberta && (
        <Secao titulo="Ordens de Serviço" nota="Demandas avulsas que recebem metas da equipe." acao={gerenciaOS(usuario) && <button className="btn btn-sm btn-primario" onClick={() => setOsModal({})}><Plus size={14} />Nova Ordem de Serviço</button>}>
          {!(db.ordensServico || []).length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma ordem de serviço cadastrada.</p>}
          {agruparOrdens(db.ordensServico || []).map(grupo => <section className="os-municipio" key={grupo.chave}><h3 className="os-municipio-titulo"><span>{grupo.nome}{grupo.estado ? ` / ${grupo.estado}` : ""}</span><span className="tag">{grupo.ordens.length} {grupo.ordens.length === 1 ? "ordem" : "ordens"}</span></h3>{grupo.ordens.map((o, i) => (
            <button key={o.id} className="linha-link" style={{ borderTop: i ? "1px solid var(--line2)" : "none" }} onClick={() => setOsAberta(o.id)}>
              <span>
                <strong style={{ color: "var(--titulo)" }}>{o.nome}</strong>
                <span className="ajuda" style={{ display: "block", margin: 0 }}>{[o.municipio && `${o.municipio}/${o.estado}`, o.nucleoReferente, o.etapaAtual].filter(Boolean).join(" · ") || "Sem detalhes"}. {metasDaOS(o.id).length} meta(s)</span>
              </span>
              <ChevronRight size={16} style={{ color: "var(--muted)" }} />
            </button>
          ))}</section>)}
        </Secao>
      )}

      {tela === "os" && osAberta && (() => {
        const o = (db.ordensServico || []).find((x) => x.id === osAberta);
        if (!o) return null;
        const comentar = () => {
          const t = comentarioOS.trim(); if (!t) return;
          mutar((d) => { const q = d.ordensServico.find((x) => x.id === o.id); q.comentarios = [...(q.comentarios || []), { id: uid("cm"), autor: usuario.nome, texto: t, data: new Date().toISOString() }]; return d; }, "Comentário na ordem de serviço", { detalhe: `${o.nome}: ${t.slice(0, 60)}` });
          setComentarioOS("");
        };
        return (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 12 }}>
              <button className="btn" onClick={() => setOsAberta(null)}><ChevronLeft size={16} />Ordens de Serviço</button>
              <span className="flex gap-2">
                {gerenciaOS(usuario) && <button className="btn btn-sm" onClick={() => setOsModal(o)}><Pencil size={14} />Editar</button>}
                {gerencia && <button className="btn btn-sm btn-primario" onClick={() => setEditando({ associacao_tipo: "ordem_servico", associacao_id: o.id })}><Plus size={14} />Meta para esta OS</button>}
              </span>
            </div>
            <Secao titulo={o.nome} nota={[o.municipio && `${o.municipio}/${o.estado}`, o.nucleoReferente && `Núcleo ${o.nucleoReferente}`, o.etapaAtual].filter(Boolean).join(" · ")}>
              <p style={{ margin: 0 }}>{o.observacoes || "Sem observações."}</p>
            </Secao>
            <Secao titulo={`Metas da ordem de serviço (${metasDaOS(o.id).length})`}>
              <div className="grade-metas">{metasDaOS(o.id).map((m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={abrir} compacto={compacto} atrasada={m.prazo && m.prazo < hoje} />)}</div>
              {!metasDaOS(o.id).length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma meta ligada a esta OS.</p>}
            </Secao>
            <Secao titulo="Comentários">
              {(o.comentarios || []).map((c) => <div key={c.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line2)" }}><strong style={{ fontWeight: 650 }}>{c.autor}</strong> <span className="ajuda" style={{ margin: 0 }}>{dataHoraBR(c.data)}</span><div>{c.texto}</div></div>)}
              {podeComentarOS(o.id) && <div className="flex gap-2" style={{ marginTop: 8 }}><input className="inp" value={comentarioOS} placeholder="Escreva um comentário" onChange={(e) => setComentarioOS(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") comentar(); }} /><button className="btn btn-sm" disabled={!comentarioOS.trim()} onClick={comentar}><MessageSquare size={14} />Comentar</button></div>}
            </Secao>
          </>
        );
      })()}

      {detalhe && <ModalDetalheMeta db={db} metaId={detalhe} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} focarComentario={focoComentario} onEditar={() => { const m = db.metas.find((x) => x.id === detalhe); setDetalhe(null); setFocoComentario(false); setEditando(m); }} onFechar={() => { setDetalhe(null); setFocoComentario(false); }} />}
      {editando && <ModalMetaERP db={db} meta={editando.id ? editando : null} prefill={editando === "nova" || editando.id ? null : editando} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setEditando(null)} />}
      {analiseDevolutiva && <ModalAnaliseDevolutiva db={db} meta={analiseDevolutiva === "nova" ? null : analiseDevolutiva} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setAnaliseDevolutiva(null)} />}
      {cadastroDevolutiva && <ModalCadastroDevolutiva db={db} meta={cadastroDevolutiva === "nova" ? null : cadastroDevolutiva} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setCadastroDevolutiva(null)} />}
      {setorRemocao && <ModalConfirmar {...setorRemocao} onFechar={() => setSetorRemocao(null)} onConfirmar={() => { setSetorRemocao(null); setorRemocao.onConfirmar(); }} />}
      {setorModal && <ModalSetorMeta db={db} inicial={setorModal.id ? setorModal : null} onSalvar={salvarSetor} envio={envioSetor} onFechar={() => { if (envioSetor.fechar()) setSetorModal(null); }} />}
      {osModal && <ModalOrdemServico db={db} inicial={osModal.id ? osModal : null} onSalvar={salvarOS} envio={envioOS} onFechar={() => { if (envioOS.fechar()) setOsModal(null); }} />}
    </div>
  );
}

export { PaginaMetas };
