import { assinaturaCalendario } from './dados-compartilhados.js';
import { permissoes, SETORES } from './permissoes.js';
import { setoresUnicos, corSetor } from "./metas-organizacao.js";
import { Link2, Plus, ChevronLeft, ChevronRight, Pencil, X, CalendarDays, EyeOff, Copy, RefreshCw } from "lucide-react";
import FaixasMetas from "./FaixasMetas.jsx";
import { filtrarMetasCalendario, ocorreNoDia } from "./calendario-periodos.js";
import { useCardCalendario } from './use-card-calendario.js';
import { diaCivilEvento } from './calendario-ocorrencias.js';
import { gestaoCalendario, podeVerEventoCalendario, setorCalendario, rotuloPrazo } from './calendario-prazos.js';
import { useState, useEffect } from "react";
import { ModalMetaERP } from './ModalMetaERP.jsx';
import { ModalDetalheMeta } from './ModalDetalheMeta.jsx';
import { dataBR, Secao, Modal, gerenciaMetas, segundaDaSemana, MESES, itensDoCalendario, ModalEvento } from './App.jsx';

const DIAS_SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

const naMinhaAgenda = (u, chave) => (u.agendaPessoal || []).includes(chave);

const VISOES_CAL = [["dia", "Dia", 1], ["semana", "Semana", 7], ["quinzena", "Quinzena", 14], ["mes", "Mês", 0], ["trimestre", "Trimestre", 0]];

const HORA_INICIO = 6;

const HORA_FIM = 21;

function periodoDaVisao(visao, ref) {
  if (visao === "mes" || visao === "trimestre") {
    const meses = visao === "mes" ? 1 : 3;
    const ini = new Date(ref.ano, ref.mes, 1);
    const fim = new Date(ref.ano, ref.mes + meses, 0);
    return { ini, fim, meses };
  }
  const dias = visao === "dia" ? 1 : visao === "semana" ? 7 : 14;
  const ini = visao === "dia" ? new Date(ref.ano, ref.mes, ref.dia || 1) : segundaDaSemana(new Date(ref.ano, ref.mes, ref.dia || 1));
  ini.setHours(0, 0, 0, 0);
  const fim = new Date(ini); fim.setDate(ini.getDate() + dias - 1);
  return { ini, fim, dias };
}

function diasDoPeriodo(ini, fim) {
  const inicio = new Date(ini); inicio.setDate(inicio.getDate() - ((inicio.getDay() + 6) % 7));
  const ultimo = new Date(fim); ultimo.setDate(ultimo.getDate() + (6 - ((ultimo.getDay() + 6) % 7)));
  const lista = [];
  for (let d = new Date(inicio); d <= ultimo; d.setDate(d.getDate() + 1)) lista.push(new Date(d));
  return lista;
}

function ModalEditarAgenda({ agenda, onFechar, onSalvar }) {
  const [nome, setNome] = useState(agenda.nome);
  const [cor, setCor] = useState(agenda.cor);
  const valido = nome.trim().length > 0 && nome.trim().length <= 120 && /^#[0-9a-f]{6}$/i.test(cor);
  return <Modal titulo="Editar agenda" onFechar={onFechar} rodape={<><button className="btn" onClick={onFechar}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={() => onSalvar({nome: nome.trim(), cor})}>Salvar agenda</button></>}>
    <label className="rot" htmlFor="agenda-nome">Nome da agenda</label><input id="agenda-nome" className="inp" maxLength={120} value={nome} onChange={e => setNome(e.target.value)} />
    <label className="rot" htmlFor="agenda-cor">Cor da agenda</label><div className="flex items-center gap-2"><input id="agenda-cor" type="color" value={/^#[0-9a-f]{6}$/i.test(cor) ? cor : '#2563b8'} onChange={e => setCor(e.target.value)} /><input aria-label="Código da cor" className="inp" maxLength={7} value={cor} onChange={e => setCor(e.target.value)} /></div>
  </Modal>;
}

// The feed address is a calendar password: it comes from the RPC of the person
// signed in, is never stored in the browser and can be replaced at any time.
function ModalGoogleAgenda({ usuario, onFechar, setToast }) {
  const [estado, setEstado] = useState({ carregando: true, erro: "", token: "", convites: true, resumo: true });
  const pedir = (ajustes) => {
    setEstado((e) => ({ ...e, carregando: true, erro: "" }));
    assinaturaCalendario(ajustes).then((dados) => setEstado({ carregando: false, erro: "", ...dados }))
      .catch((e) => setEstado((x) => ({ ...x, carregando: false, erro: e.message })));
  };
  useEffect(() => { pedir(); }, []);
  const endereco = estado.token ? `${window.location.origin}/api/calendario-ics?t=${estado.token}` : "";
  const copiar = async () => {
    try { await navigator.clipboard.writeText(endereco); setToast("Endereço copiado. Cole no Google Agenda."); }
    catch { setToast("Selecione o endereço e copie com Ctrl+C."); }
  };
  return (
    <Modal titulo="Google Agenda e e-mail" largura={620} onFechar={onFechar} rodape={<button className="btn" onClick={onFechar}>Fechar</button>}>
      <Secao titulo="Assinar no Google Agenda" nota="Os seus eventos passam a aparecer no Google Agenda, no celular e no Outlook, e continuam atualizados sozinhos.">
        {estado.carregando && !endereco ? <p className="ajuda">Preparando o seu endereço…</p> : (
          <>
            <label className="rot" htmlFor="ics-endereco">Endereço particular da sua agenda</label>
            <div className="flex items-center gap-2">
              <input id="ics-endereco" className="inp" readOnly value={endereco} onFocus={(e) => e.target.select()} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }} />
              <button className="btn btn-sm" onClick={copiar} disabled={!endereco}><Copy size={14} />Copiar</button>
            </div>
            <ol className="ajuda" style={{ margin: "10px 0 0", paddingLeft: 18, lineHeight: 1.7 }}>
              <li>Abra o Google Agenda no computador.</li>
              <li>Ao lado de <strong>Outras agendas</strong>, clique no <strong>+</strong> e escolha <strong>Aceitar URL</strong>.</li>
              <li>Cole o endereço acima e clique em <strong>Adicionar agenda</strong>.</li>
            </ol>
            <p className="ajuda" style={{ marginTop: 8 }}>Guarde o endereço só para você: quem tiver o link vê os seus compromissos. O Google releva a agenda de tempos em tempos, então uma mudança pode levar algumas horas para aparecer ali — no e-mail ela chega na hora.</p>
            <button className="btn btn-sm" style={{ marginTop: 10 }} disabled={estado.carregando} onClick={() => pedir({ regerar: true })}><RefreshCw size={14} />Gerar um novo endereço</button>
          </>
        )}
      </Secao>
      <Secao titulo="E-mails do calendário" nota={usuario.email ? `Enviados para ${usuario.email}, o e-mail do seu cadastro no ERP.` : "Seu cadastro no ERP está sem e-mail; peça à diretoria para incluir."}>
        <label className="flex items-center gap-2"><span className="chave"><input type="checkbox" checked={estado.convites} disabled={estado.carregando} onChange={(e) => pedir({ convites: e.target.checked })} /><span /></span>Convites, alterações e cancelamentos dos meus eventos</label>
        <label className="flex items-center gap-2" style={{ marginTop: 8 }}><span className="chave"><input type="checkbox" checked={estado.resumo} disabled={estado.carregando} onChange={(e) => pedir({ resumo: e.target.checked })} /><span /></span>Resumo da minha agenda toda manhã</label>
        <p className="ajuda" style={{ marginTop: 10 }}>O convite vem com o evento anexado: no Gmail e no Outlook ele entra na agenda direto, com os botões de confirmar ou recusar.</p>
      </Secao>
      {estado.erro && <div className="msg-erro" style={{ marginTop: 10 }}>{estado.erro}</div>}
    </Modal>
  );
}

function PaginaCalendario({ db, usuario, ir, mutar, setToast, eventoInicial }) {
  const [filtroUsuario, setFiltroUsuario] = useState("");
  const [filtroSetor, setFiltroSetor] = useState("");
  const [filtroMetas, setFiltroMetas] = useState("");
  const [metaAberta, setMetaAberta] = useState(null);
  const [metaEditando, setMetaEditando] = useState(null);
  const [agendaEditando, setAgendaEditando] = useState(null);
  const [coresAbertas, setCoresAbertas] = useState(false);
  const podeGerenciar = gestaoCalendario(usuario);
  const agora = new Date();
  const [visao, setVisao] = useState("semana");
  const dataInicial=(db.eventos||[]).find(e=>e.id===eventoInicial&&podeVerEventoCalendario(e,db,usuario))?.fim;
  const dataRef=dataInicial?new Date(diaCivilEvento(dataInicial)+"T12:00:00"):agora;
  const [ref, setRef] = useState({ ano: dataRef.getFullYear(), mes: dataRef.getMonth(), dia: dataRef.getDate() });
  const [dia, setDia] = useState(agora.toISOString().slice(0, 10));
  const [evento, setEvento] = useState(() => (db.eventos||[]).find(e=>e.id===eventoInicial&&podeVerEventoCalendario(e,db,usuario))||null);
  const [agendasOcultas, setAgendasOcultas] = useState([]);
  const [verOcultos, setVerOcultos] = useState(false);
  const [novoEm, setNovoEm] = useState(null);
  const [googleAgenda, setGoogleAgenda] = useState(false);
  const cardDia=useCardCalendario(visao,ref,evento,novoEm);
  const abrirDia=iso=>{setDia(iso);cardDia.abrir();};
  const perm = permissoes(usuario);
  const ocultos = usuario.calendarioOculto || [];
  const alternarAgenda = (chave) => mutar((d) => { const u = d.usuarios.find((x) => x.id === usuario.id); const lista = u.agendaPessoal || []; u.agendaPessoal = lista.includes(chave) ? lista.filter((x) => x !== chave) : [...lista, chave]; return d; }, "Agenda pessoal alterada", { detalhe: chave });
  const ocultar = (chave, titulo) => { mutar((d) => { const u = d.usuarios.find((x) => x.id === usuario.id); u.calendarioOculto = [...(u.calendarioOculto || []), chave]; return d; }, "Item ocultado do calendário", { detalhe: titulo }); setToast("Item ocultado do seu calendário."); };
  const mostrar = (chave) => mutar((d) => { const u = d.usuarios.find((x) => x.id === usuario.id); u.calendarioOculto = (u.calendarioOculto || []).filter((x) => x !== chave); return d; }, "Item voltou ao calendário", { detalhe: chave });
  const todos = filtrarMetasCalendario(itensDoCalendario(db, usuario, {usuarioId: filtroUsuario, setor: filtroSetor}), filtroMetas).filter((i) => !(i.tipo === "evento" && agendasOcultas.includes(i.evento.agendaId)));
  const setoresFiltro = [...new Set([...(db.usuarios || []).map(u => setorCalendario(u.setor)), ...(db.metas || []).map(m => setorCalendario(m.setor))])].filter(Boolean).sort();
  const rotuloSetor = valor => SETORES[valor]?.nome || (db.metas || []).find(m => setorCalendario(m.setor) === valor)?.setor || valor;
  const periodo = periodoDaVisao(visao, ref);
  const dias = diasDoPeriodo(periodo.ini, periodo.fim);
  const noPeriodo = (d) => d >= periodo.ini && d <= periodo.fim;
  const colunas = 7;
  const horaEmMinutos = (iso) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
  const colunasHora = visao === "dia" || visao === "semana" || visao === "quinzena";
  const semanasHora = visao === "quinzena" ? 2 : 1;
  const diasDoPeriodoDireto = [];
  if (colunasHora) { for (let d = new Date(periodo.ini); d <= periodo.fim; d.setDate(d.getDate() + 1)) diasDoPeriodoDireto.push(new Date(d)); }
  const blocosHora = Array.from({ length: semanasHora }, (_, k) => diasDoPeriodoDireto.slice(k * 7, k * 7 + 7));
  const rotuloPeriodo = visao === "dia" ? periodo.ini.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })
    : visao === "mes" ? `${MESES[ref.mes]} de ${ref.ano}`
    : visao === "trimestre" ? `${MESES[periodo.ini.getMonth()]} a ${MESES[periodo.fim.getMonth()]} de ${periodo.fim.getFullYear()}`
    : `${periodo.ini.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} – ${periodo.fim.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}`;
  const hoje = agora.toISOString().slice(0, 10);
  const doDia = todos.filter((i) => ocorreNoDia(i, dia)).sort((a, b) => Number(a.tipo === "meta" && a.atrasada) - Number(b.tipo === "meta" && b.atrasada) || (a.hora || "").localeCompare(b.hora || ""));
  const mudarPeriodo = (n) => {
    if (visao === "mes" || visao === "trimestre") { const passo = visao === "mes" ? 1 : 3; const d = new Date(ref.ano, ref.mes + n * passo, 1); setRef({ ano: d.getFullYear(), mes: d.getMonth(), dia: 1 }); setDia(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-01`); return; }
    const d = new Date(periodo.ini); d.setDate(d.getDate() + n * (visao === "dia" ? 1 : visao === "semana" ? 7 : 14));
    setRef({ ano: d.getFullYear(), mes: d.getMonth(), dia: d.getDate() }); setDia(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`);
  };
  const abrirItem = (i) => {
    if (i.tipo === "evento") setEvento(i.evento);
    else if (i.tipo === "meta") { cardDia.fechar(); setMetaAberta(i.meta.id); }
    else ir({ pag: "plano", id: i.plano.id });
  };
  return (
    <div className="contem largo">
      <div className="cabeca">
        <div><h1>Calendário</h1><p>Reuniões, reservas da sala e do carro, idas a campo e os prazos das metas e dos planos. Dois cliques em um dia ou em um horário criam um evento ali.</p></div>
        <span className="flex flex-wrap items-center gap-2">
          <button className="btn" onClick={() => setGoogleAgenda(true)}><Link2 size={16} />Google Agenda e e-mail</button>
          {perm.setor !== "consulta" && <button className="btn btn-primario" onClick={() => setEvento("novo")}><Plus size={16} />Novo evento</button>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
        <button className="btn btn-sm" onClick={() => mudarPeriodo(-1)} aria-label="Período anterior"><ChevronLeft size={16} /></button>
        <strong style={{ minWidth: 210, textAlign: "center", color: "var(--titulo)", fontSize: 17 }}>{rotuloPeriodo}</strong>
        <button className="btn btn-sm" onClick={() => mudarPeriodo(1)} aria-label="Próximo período"><ChevronRight size={16} /></button>
        <button className="btn btn-sm" onClick={() => { setRef({ ano: agora.getFullYear(), mes: agora.getMonth(), dia: agora.getDate() }); setDia(hoje); }}>Hoje</button>
        <span className="flex gap-1" role="group" aria-label="Visualização">
          {VISOES_CAL.map(([v, t]) => <button key={v} className={`btn btn-sm${visao === v ? " btn-primario" : ""}`} onClick={() => { setVisao(v); setRef({ ano: new Date(dia + "T12:00:00").getFullYear(), mes: new Date(dia + "T12:00:00").getMonth(), dia: new Date(dia + "T12:00:00").getDate() }); }}>{t}</button>)}
        </span>
        <span className="flex flex-wrap gap-2" style={{ marginLeft: "auto" }}>
          {(db.agendas || []).map((a) => (
            <span key={a.id} className="flex items-center gap-1"><button className={`btn btn-sm${agendasOcultas.includes(a.id) ? "" : " btn-primario"}`} style={agendasOcultas.includes(a.id) ? {} : { background: a.cor, borderColor: a.cor }} onClick={() => setAgendasOcultas((o) => (o.includes(a.id) ? o.filter((x) => x !== a.id) : [...o, a.id]))} aria-pressed={!agendasOcultas.includes(a.id)}>{a.nome}</button>{podeGerenciar && <button className="btn-icone" aria-label={`Editar agenda ${a.nome}`} title={`Editar agenda ${a.nome}`} onClick={() => setAgendaEditando(a)}><Pencil size={14} /></button>}</span>
          ))}
        </span>
      </div>
      {podeGerenciar ? <div className="filtros-calendario">
        <div><label className="rot" htmlFor="cal-setor">Setor</label><select id="cal-setor" className="inp" value={filtroSetor} onChange={(e) => { setFiltroSetor(e.target.value); setFiltroUsuario(""); }}><option value="">Todos os setores</option>{setoresFiltro.map(setor => <option key={setor} value={setor}>{rotuloSetor(setor)}</option>)}</select></div>
        <div><label className="rot" htmlFor="cal-usuario">Usuário / agente</label><select id="cal-usuario" className="inp" value={filtroUsuario} onChange={(e) => setFiltroUsuario(e.target.value)}><option value="">{filtroSetor ? "Todo o setor" : "Todos os usuários"}</option>{(db.usuarios || []).filter(u => !filtroSetor || setorCalendario(u.setor) === filtroSetor).map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></div>
        <div><label className="rot" htmlFor="cal-metas">Metas</label><select id="cal-metas" className="inp" value={filtroMetas} onChange={(e) => setFiltroMetas(e.target.value)}><option value="">Ativas e atrasadas</option><option value="ativas">Ativas no prazo</option><option value="atrasadas">Atrasadas</option></select></div>
        <button className="btn btn-sm" onClick={() => { setFiltroSetor(""); setFiltroUsuario(usuario.id); }}>Minhas metas e etapas</button>
        {(filtroSetor || filtroUsuario || filtroMetas) && <button className="btn btn-sm" onClick={() => { setFiltroSetor(""); setFiltroUsuario(""); setFiltroMetas(""); }}>Limpar filtros</button>}
      </div>
      : <div className="flex flex-wrap items-end gap-3" style={{ marginBottom: 12 }}><div><label className="rot" htmlFor="cal-metas">Metas</label><select id="cal-metas" className="inp" value={filtroMetas} onChange={(e) => setFiltroMetas(e.target.value)}><option value="">Ativas e atrasadas</option><option value="ativas">Ativas no prazo</option><option value="atrasadas">Atrasadas</option></select></div><p className="ajuda">Você está vendo seu calendário e as agendas compartilhadas.</p></div>}
      <p className="ajuda">Metas ativas com prazo e etapas atribuídas em andamento. Itens concluídos ou cancelados ficam fora do calendário. Os filtros mostram os dados disponíveis para sua conta.</p>
      <div className="cal-cores-setores">
        <button className="btn btn-sm" aria-expanded={coresAbertas} onClick={() => setCoresAbertas(v => !v)}>Cores das metas por setor</button>
        {coresAbertas && <><p className="ajuda">Cada setor já tem uma cor. Alterar a cor atualiza todas as suas metas no calendário.{!gerenciaMetas(usuario) && " A diretoria pode editar as cores."}</p><div className="cal-paleta">{setoresUnicos(db.setoresMeta).filter(s => s.ativo !== false || todos.some(i => i.meta?.setor === s.nome)).map(s => <label key={s.id}><input type="color" aria-label={`Cor das metas de ${s.nome}`} value={corSetor(s.nome, db.setoresMeta)} disabled={!gerenciaMetas(usuario)} onInput={e => { const cor = e.currentTarget.value; mutar(d => { d.setoresMeta = d.setoresMeta.map(x => x.nome === s.nome ? {...x, cor} : x); return d; }, "Cor do setor alterada", {detalhe:s.nome}); }} /><span>{s.nome}</span></label>)}</div></>}
      </div>
      <div className="layout-calendario" style={cardDia.aberto ? undefined : {gridTemplateColumns:"minmax(0,1fr)"}}>
        {colunasHora ? (
          <div className="card agenda-horas" style={{ padding: 10 }}>
            {blocosHora.map((diasSemana, idxSemana) => (
            <div key={idxSemana} className={idxSemana ? "bloco-semana separado" : "bloco-semana"}>
            <div className="agenda-cabecalho" style={{ gridTemplateColumns: `52px repeat(${diasSemana.length}, minmax(0, 1fr))` }}>
              <span />
              {diasSemana.map((d) => {
                const iso = d.toISOString().slice(0, 10);
                const doDiaTodos = todos.filter((i) => ocorreNoDia(i, iso));
                return (
                  <button key={iso} className={`cabecalho-dia${iso === dia ? " escolhido" : ""}${iso === hoje ? " hoje" : ""}`} onClick={() => abrirDia(iso)}>
                    <span>{DIAS_SEMANA[(d.getDay() + 6) % 7]}</span>
                    <strong>{d.getDate()}/{String(d.getMonth() + 1).padStart(2, "0")}</strong>
                    {doDiaTodos.filter((i) => i.tipo !== "evento").length > 0 && <span className="ajuda" style={{ margin: 0 }}>{doDiaTodos.filter((i) => i.tipo !== "evento").length} prazo(s)</span>}
                  </button>
                );
              })}
            </div>
            <FaixasMetas itens={todos} dias={diasSemana.map(d => d.toISOString().slice(0, 10))} aoAbrir={abrirItem} recuo />
            <div className="faixa-prazos" style={{ gridTemplateColumns: `52px repeat(${diasSemana.length}, minmax(0, 1fr))` }}>
              <span className="rot" style={{ margin: 0, alignSelf: "center" }}>prazos</span>
              {diasSemana.map((d) => {
                const iso = d.toISOString().slice(0, 10);
                return (
                  <span key={iso} className="celula-prazo">
                    {todos.filter((i) => ocorreNoDia(i, iso) && i.tipo !== "evento" && i.tipo !== "meta").map((i) => (
                      <button key={i.id} className="chip-prazo" style={{ background: i.cor }} onClick={() => abrirItem(i)} title={rotuloPrazo(i)}>{rotuloPrazo(i)}</button>
                    ))}
                  </span>
                );
              })}
            </div>
            <div className="corpo-agenda" style={{ gridTemplateColumns: `52px repeat(${diasSemana.length}, minmax(0, 1fr))` }}>
              <div className="coluna-horas">
                {Array.from({ length: HORA_FIM - HORA_INICIO }, (_, k) => <span key={k} className="marca-hora">{String(HORA_INICIO + k).padStart(2, "0")}:00</span>)}
              </div>
              {diasSemana.map((d) => {
                const iso = d.toISOString().slice(0, 10);
                const eventos = todos.filter((i) => ocorreNoDia(i, iso) && i.tipo === "evento");
                return (
                  <div key={iso} className={`coluna-dia${iso === hoje ? " hoje" : ""}`} onClick={() => abrirDia(iso)}
                    onDoubleClick={(ev) => {
                      if (perm.setor === "consulta") return;
                      const r = ev.currentTarget.getBoundingClientRect();
                      const minutos = HORA_INICIO * 60 + Math.round(((ev.clientY - r.top) / 52) * 60 / 15) * 15;
                      const h = Math.min(HORA_FIM - 1, Math.max(HORA_INICIO, Math.floor(minutos / 60)));
                      setDia(iso); setNovoEm({ dia: iso, hora: `${String(h).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}` });
                    }}>
                    {Array.from({ length: HORA_FIM - HORA_INICIO }, (_, k) => <span key={k} className="linha-hora" />)}
                    {eventos.map((i) => {
                      const ini = Math.max(HORA_INICIO * 60, horaEmMinutos(i.evento.inicio));
                      const fim = Math.min(HORA_FIM * 60, Math.max(ini + 30, horaEmMinutos(i.evento.fim)));
                      const topo = ((ini - HORA_INICIO * 60) / 60) * 52;
                      const altura = Math.max(24, ((fim - ini) / 60) * 52);
                      return (
                        <button key={i.id} className="bloco-evento" style={{ top: topo, height: altura, background: i.cor, opacity: i.cancelado ? 0.5 : 1 }} onClick={(ev) => { ev.stopPropagation(); abrirItem(i); }} title={rotuloPrazo(i)}>
                          <strong>{i.hora}</strong> {i.titulo}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            </div>
            ))}
          </div>
        ) : (
        <div className="card" style={{ padding: 10 }}>
          <div className="grade-calendario cabecalho-calendario" style={{ gridTemplateColumns: `repeat(${colunas}, 1fr)` }}>{DIAS_SEMANA.map((d) => <span key={d}>{d}</span>)}</div>
          <div>
          {Array.from({ length: Math.ceil(dias.length / 7) }, (_, semana) => dias.slice(semana * 7, semana * 7 + 7)).map((diasSemana) => <div key={diasSemana[0].toISOString()} style={{ position: "relative" }}>
            <FaixasMetas itens={todos.filter(i => !i.atrasada)} dias={diasSemana.map(d => d.toISOString().slice(0, 10))} aoAbrir={abrirItem} noMes limite={2} />
            <div className={`grade-calendario${visao === "trimestre" ? " compacta" : ""}`} style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`, marginBottom: 4 }}>
            {diasSemana.map((d) => {
              const iso = d.toISOString().slice(0, 10);
              const noMes = noPeriodo(d);
              const itens = todos.filter((i) => ocorreNoDia(i, iso) && (i.tipo !== "meta" || i.atrasada)).sort((a,b) => Number(a.tipo === "meta" && a.atrasada) - Number(b.tipo === "meta" && b.atrasada));
              const metasSemana = todos.filter(i => i.tipo === "meta" && !i.atrasada && diasSemana.some(d => ocorreNoDia(i, d.toISOString().slice(0, 10))));
              const metasOcultas = metasSemana.slice(2).filter(i => ocorreNoDia(i, iso)).length;
              const limiteEventos = visao === "trimestre" ? 1 : 2;
              const excedentes = Math.max(0, itens.length - limiteEventos) + metasOcultas;
              return (
                <button key={iso} className={`dia-cal${noMes ? "" : " fora"}${iso === dia ? " escolhido" : ""}${iso === hoje ? " hoje" : ""}`} onClick={() => abrirDia(iso)}
                  onDoubleClick={() => { if (perm.setor !== "consulta") { setDia(iso); setNovoEm({ dia: iso, hora: "" }); } }}
                  title="Um clique abre o dia. Dois cliques criam um evento." aria-label={`${d.getDate()} de ${MESES[d.getMonth()]}, ${itens.length + metasSemana.filter(i => ocorreNoDia(i, iso)).length} itens`}>
                  <span className="numero-dia">{d.getDate()}</span>
                  {!!metasSemana.length && <span aria-hidden="true" style={{ height: Math.min(2, metasSemana.length) * 27 + 5, flex: "none" }} />}
                  {itens.slice(0, limiteEventos).map((i) => <span key={i.id} className="evento-resumo-dia" style={{ background: i.cor, opacity: i.cancelado ? 0.4 : 1 }} title={rotuloPrazo(i)}>{rotuloPrazo(i)}</span>)}
                  {excedentes > 0 && <span className="ajuda" style={{ margin: 0, fontSize: 10 }}>+{excedentes} · ver dia</span>}
                </button>
              );
            })}
            </div>
          </div>)}
          </div>
        </div>
        )}
        {cardDia.aberto && <div ref={cardDia.ref} role="region" aria-label="Detalhes do dia">
        <Secao titulo={`Dia ${dataBR(dia)}`} nota={doDia.length ? `${doDia.length} item(ns)` : "Nada marcado neste dia."}
          acao={<span className="flex gap-2"><button className="btn-icone" aria-label="Fechar detalhes do dia" onClick={cardDia.fechar}><X size={16} /></button>{ocultos.length > 0 && <button className="btn btn-sm" onClick={() => setVerOcultos(true)}>Itens ocultados ({ocultos.length})</button>}{perm.setor !== "consulta" && <button className="btn btn-sm" onClick={() => setEvento("novo")}><Plus size={14} />Evento</button>}</span>}>
          {doDia.map((i) => (
            <button key={i.id} className="linha-link" onClick={() => abrirItem(i)}>
              <span className="flex items-start gap-2" style={{ minWidth: 0 }}>
                <span style={{ width: 4, alignSelf: "stretch", borderRadius: 4, background: i.cor, flex: "none" }} />
                <span>
                  <strong style={{ color: "var(--titulo)", textDecoration: i.cancelado ? "line-through" : "none" }}>{i.titulo}</strong>
                  <span className="ajuda" style={{ display: "block", margin: 0 }}>
                    {i.tipo === "evento" ? `${i.hora || "dia inteiro"}${i.evento.agendaId ? `, ${(db.agendas || []).find((a) => a.id === i.evento.agendaId)?.nome}` : ""}${i.evento.participantes?.length ? `, ${i.evento.participantes.length} participante(s)` : ""}`
                      : i.tipo === "meta" ? `Meta${i.meta.setor ? ` do setor ${i.meta.setor}` : ""}, ${(i.meta.responsaveis || []).map((id) => (db.usuarios || []).find((u) => u.id === id)?.nome).filter(Boolean).join(", ") || "sem responsável"}${i.atrasada ? ". Atrasada" : ""}`
                      : `Etapa do plano, ${(i.etapa.responsaveis || []).map((id) => (db.usuarios || []).find((u) => u.id === id)?.nome).filter(Boolean).join(", ")}${i.atrasada ? ". Atrasada" : ""}`}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-1" style={{ flex: "none" }}>
                <span role="button" tabIndex={0} className="btn-icone" title={naMinhaAgenda(usuario, i.chave) ? "Remover da minha agenda" : "Adicionar à minha agenda"} onClick={(ev) => { ev.stopPropagation(); alternarAgenda(i.chave); }} onKeyDown={(ev) => { if (ev.key === "Enter") { ev.stopPropagation(); alternarAgenda(i.chave); } }}><CalendarDays size={14} /></span>
                <span role="button" tabIndex={0} className="btn-icone" title="Ocultar do meu calendário" onClick={(ev) => { ev.stopPropagation(); ocultar(i.chave, i.titulo); }} onKeyDown={(ev) => { if (ev.key === "Enter") { ev.stopPropagation(); ocultar(i.chave, i.titulo); } }}><EyeOff size={14} /></span>
                <ChevronRight size={16} style={{ color: "var(--muted)" }} />
              </span>
            </button>
          ))}
        </Secao>
        </div>}
      </div>
      {metaAberta && <ModalDetalheMeta db={db} metaId={metaAberta} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} onEditar={() => { setMetaEditando(db.metas.find(m => m.id === metaAberta)); setMetaAberta(null); }} onFechar={() => setMetaAberta(null)} />}
      {metaEditando && <ModalMetaERP db={db} meta={metaEditando} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => { setMetaAberta(metaEditando.id); setMetaEditando(null); }} />}
      {agendaEditando && podeGerenciar && <ModalEditarAgenda key={agendaEditando.id} agenda={agendaEditando} onFechar={() => setAgendaEditando(null)} onSalvar={(dados) => {
        mutar(d => { Object.assign(d.agendas.find(a => a.id === agendaEditando.id), dados); return d; }, "Agenda editada", {detalhe: dados.nome});
        setAgendaEditando(null); setToast("Agenda atualizada. Acompanhe a confirmação de gravação.");
      }} />}
      {evento && <ModalEvento db={db} usuario={usuario} inicial={evento === "novo" ? null : evento} diaPadrao={dia} mutar={mutar} setToast={setToast} onFechar={() => setEvento(null)} />}
      {googleAgenda && <ModalGoogleAgenda usuario={usuario} setToast={setToast} onFechar={() => setGoogleAgenda(false)} />}
      {novoEm && <ModalEvento key={`${novoEm.dia}_${novoEm.hora}`} db={db} usuario={usuario} inicial={null} diaPadrao={novoEm.dia} horaPadrao={novoEm.hora} mutar={mutar} setToast={setToast} onFechar={() => setNovoEm(null)} />}
      {verOcultos && (
        <Modal titulo="Itens ocultados" onFechar={() => setVerOcultos(false)} rodape={<button className="btn" onClick={() => setVerOcultos(false)}>Fechar</button>}>
          {!ocultos.length && <p className="ajuda" style={{ margin: 0 }}>Nada oculto no seu calendário.</p>}
          {ocultos.map((c) => {
            const [tipo, id] = c.split(":");
            const nome = tipo === "evento" ? (db.eventos || []).find((e) => e.id === id)?.titulo : tipo === "meta" ? (db.metas || []).find((m) => m.id === id)?.titulo : (db.planos || []).flatMap((p) => p.etapas).find((e) => e.id === id)?.titulo;
            return <div key={c} className="flex items-center justify-between gap-2" style={{ padding: "8px 0", borderTop: "1px solid var(--line2)" }}><span>{nome || "Item removido"} <span className="ajuda" style={{ margin: 0 }}>({tipo})</span></span><button className="btn btn-sm" onClick={() => mostrar(c)}>Mostrar no meu calendário</button></div>;
          })}
        </Modal>
      )}
    </div>
  );
}

export { PaginaCalendario };
