import { exigirAcao } from './atribuicoes-api.js';
import { metaParaEditar } from './metas-semana.js';
import { requisitosDoMunicipio } from './regras-municipio.js';
import { compararTextos } from './ordenacao.js';
import QualificacoesNucleo from './QualificacoesNucleo.jsx';
import { resolverQualificacaoCadastro } from './qualificacoes-nucleo.js';
import { carregarQualificacoesNucleo } from './qualificacoes-nucleo-api.js';
import { permissoes, SETORES, SETOR_DA_ETAPA } from './permissoes.js';
import { documentoPdf, documentoDocx } from "./geradores-documento.js";
import { condicaoVendaRegistrada, gravarCondicaoVenda } from './condicoes-venda.js';
import { podeAnalisarDevolutiva, podeGerirDevolutivaPosProtocolo } from './metas-identidade.js';
import { Users, Columns3, AlertTriangle, ListTodo, Reply, MapPin, Wallet, ScrollText, FileText, Target, ClipboardList, History, Pencil, UserPlus, CalendarDays, Camera, Link2, Check, Undo2, Eye, Download, Plus, Building2, Sparkles, Paperclip, AlertCircle, Trash2, Search } from "lucide-react";
import DadosNUI from './DadosNUI.jsx';
import { acessoCRM } from './crm-regras.js';
import ImportadorGeoJSON from "../geojson/ImportadorGeoJSON.jsx";
import ImportadorPerimetro from "../geojson/ImportadorPerimetro.jsx";
import { gerarKMLGeografico, poligonosParaMapa, LIMITES_GEOGRAFIA, caminhoPoligonoSVG, poligonosDaGeometria, geometriaDaFeicao } from "../geojson/geometria-geografica.js";
import { CronogramaFisico } from "./FormulariosNucleoPRF.jsx";
import MemoriaisNucleo from "../memoriais/MemoriaisNucleo.jsx";
import { BotaoArquivo, BotaoArquivar } from "./ArquivoCadastros.jsx";
import IntegracaoMemoriais from "../memoriais/IntegracaoMemoriais.jsx";
import { diaCivilEvento } from './calendario-ocorrencias.js';
import { ativo, criterioNucleo, campoCompleto, unidadesDe, codigoUnidade, aplicarAjustesRequisitos } from './requisitos-moradores.js';
import { useState, useRef, useEffect } from "react";
import { ModalMetaERP } from './ModalMetaERP.jsx';
import { ModalAnaliseDevolutiva } from './ModalAnaliseDevolutiva.jsx';
import { ModalDetalheMeta } from './ModalDetalheMeta.jsx';
import { NUCLEO_ETAPAS, TOTAL_NUCLEO, OBJETOS_REURB, INSTRUMENTOS_REURB, moeda, dataBR, dataHoraBR, temValor, armazenamento, escaparHtml, qtdSalarios, progressoNucleo, requisitosPadraoNucleo, prontidaoPRF, PreviaDocumento, baixarArquivo, municipioDe, remessaDe, nucleoDe, nomeRemessa, nomeNucleo, resumoMoradores, IconeEtapa, Tag, Secao, Modal, ModalMotivo, ListaHistorico, caminho, Migalhas, Aviso, useCadastros, TabPendencias, novaNotificacao, Trilha, ListaRequisitos, TabProcessos, TabQuadro, gerarQualificacao, ModalAndamento, VerArquivoMeta, ModalCadastroDevolutiva, ModalRelatorioDevolutiva, resumoEtapa2, resumoCondicoes, montarDocumentoComercial, FormaDeVenda, useTimbrado, coordBR, gerenciaMetas, podeVerMeta, useConfirmacaoEdicao, EstadoConfirmacaoEdicao, CartaoMeta } from './App.jsx';

function requisitosNucleo(db,n,etapaId){return aplicarAjustesRequisitos(requisitosPadraoNucleo(db,n,etapaId),"nucleo:"+etapaId,requisitosDoMunicipio(db,n.municipioId),n);}

const pendenciasNucleo = (db, n) => (n.etapa >= TOTAL_NUCLEO ? [] : requisitosNucleo(db, n, NUCLEO_ETAPAS[n.etapa].id).filter((r) => !r.ok));

async function baixarMemorialNucleo(html,titulo,timbrado,nome,formato="docx") {
  await exigirAcao("nucleos","exportar");
  await exigirAcao("documentos","exportar");
  return formato==="pdf" ? documentoPdf.baixarPdf(html,titulo,timbrado,nome) : documentoDocx.baixarDocx(html,titulo,timbrado,nome);
}

function PainelEtapaNucleo({ db, n, usuario, mutar, setToast, setModal }) {
  const perm = permissoes(usuario);
  const log = { nucleoId: n.id, remessaId: n.remessaId || undefined, municipioId: n.municipioId };
  if (n.etapa >= TOTAL_NUCLEO) return <Secao titulo="Núcleo concluído"><p style={{ margin: 0 }}>CRF registrada, matrículas abertas e títulos entregues. Todas as etapas do {n.codigo} foram cumpridas.</p></Secao>;
  const et = NUCLEO_ETAPAS[n.etapa];
  const reqs = requisitosNucleo(db, n, et.id);
  const ok = reqs.filter((x) => x.ok).length;
  const tudoOk = ok === reqs.length;
  const podeEtapa = perm.etapa(et.id);
  const setorNome = SETORES[SETOR_DA_ETAPA[et.id]].nome;
  const mudarNucleo = (fn, acao, detalhe) => mutar((d) => { const q = d.nucleos.find((x) => x.id === n.id); q.campos = q.campos || {}; q.checks = q.checks || {}; fn(q); return d; }, acao, { ...log, detalhe: `${n.codigo}: ${detalhe}` });
  const alternar = (req) => mudarNucleo((q) => { q.checks[req.id] = !q.checks[req.id]; }, req.ok ? "Requisito do núcleo desmarcado" : "Requisito do núcleo marcado", req.label);
  const salvarCampo = (req, v) => { mudarNucleo((q) => { q.campos[req.id] = v; }, "Informação do núcleo registrada", `${req.label}: ${v}`); setToast(`${req.label} salvo.`); };
  const escolher = (req, v) => mudarNucleo((q) => { q.campos[req.id] = v; if (req.id === "estudoAmbiental" && v === "nao") q.campos.artAmbiental = ""; }, "Informação do núcleo registrada", `${req.label} ${v === "sim" ? "Sim" : "Não"}`);
  const concluir = () => {
    const prox = n.etapa + 1;
    const r = remessaDe(db, n.remessaId);
    const nomeN = `${nomeRemessa(db, r)} ${n.codigo}`.trim();
    const proxNome = prox < TOTAL_NUCLEO ? NUCLEO_ETAPAS[prox].nome : "concluído";
    const setoresDestino = Array.from(new Set([SETOR_DA_ETAPA[et.id], prox < TOTAL_NUCLEO ? SETOR_DA_ETAPA[NUCLEO_ETAPAS[prox].id] : "posprotocolo", "diretoria"]));
    mutar((d) => {
      d.nucleos.find((x) => x.id === n.id).etapa = prox;
      novaNotificacao(d, { titulo: `${nomeN} concluiu ${et.nome}`, texto: prox < TOTAL_NUCLEO ? `Agora está em ${proxNome}. Setor responsável: ${SETORES[SETOR_DA_ETAPA[NUCLEO_ETAPAS[prox].id]].nome}.` : "O núcleo concluiu todas as etapas.", rota: { pag: "nucleo", id: n.id }, setores: setoresDestino, autor: usuario.nome });
      return d;
    }, `Etapa do núcleo concluída: ${et.nome}`, { ...log, detalhe: `${nomeN} seguiu para ${proxNome}. Notificados: ${setoresDestino.map((s) => SETORES[s].nome).join(", ")}` });
    setToast(prox < TOTAL_NUCLEO ? `${n.codigo} seguiu para ${proxNome}. Os setores foram notificados.` : `${n.codigo} concluído.`);
  };
  const retroceder = () => setModal({
    tipo: "motivo", titulo: `Voltar o núcleo para ${NUCLEO_ETAPAS[n.etapa - 1].nome}`, texto: "Os moradores não mudam de etapa. Use quando algo do núcleo precisa ser refeito.", rotuloBotao: "Voltar etapa do núcleo",
    onConfirmar: (motivo) => { mutar((d) => { {const q=d.nucleos.find((x) => x.id === n.id);q.etapa=n.etapa-1;q.reaberturaFluxo={de:n.etapa,para:n.etapa-1,motivo:motivo.trim()};} return d; }, `Etapa do núcleo reaberta: ${NUCLEO_ETAPAS[n.etapa - 1].nome}`, { ...log, detalhe: `${n.codigo}: ${motivo}` }); setModal(null); setToast("Etapa do núcleo reaberta."); },
  });
  return (
    <section className="card" style={{ padding: 18 }}>
      <div className="flex items-center gap-3">
        <span style={{ width: 48, height: 48, borderRadius: 999, background: "var(--primary)", color: "var(--on-primary, #fff)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}><IconeEtapa id={et.icone} tamanho={30} corCheck="#0F5F5B" /></span>
        <div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>Etapa {n.etapa + 1} de {TOTAL_NUCLEO} do núcleo. Setor {setorNome}</div>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: 1.2 }}>{et.completo}</h3>
        </div>
      </div>
      <div style={{ fontSize: 13.5, color: tudoOk ? "var(--ok)" : "var(--warning)", fontWeight: 700, marginTop: 10 }}>{ok} de {reqs.length} requisitos cumpridos</div>
      <ListaRequisitos reqs={reqs} podeMarcar={podeEtapa} onAlternar={alternar} onCampo={salvarCampo} onEscolha={escolher} />
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14, marginTop: 4 }}>
        <button className="btn btn-primario" style={{ width: "100%", justifyContent: "center" }} disabled={!tudoOk || !podeEtapa} onClick={concluir}>
          <Check size={16} />{n.etapa === TOTAL_NUCLEO - 1 ? "Concluir o núcleo" : `Dar o ok e seguir para ${NUCLEO_ETAPAS[n.etapa + 1].nome}`}
        </button>
        <div className="ajuda" style={{ marginTop: 6 }}>{!podeEtapa ? `Somente o setor ${setorNome} ou a Diretoria dá o ok desta etapa.` : !tudoOk ? "O ok libera quando todos os requisitos estiverem cumpridos." : "Ao dar o ok, os setores envolvidos recebem notificação."}</div>
        {n.etapa > 0 && (podeEtapa || perm.diretor) && <button className="btn-link" style={{ marginTop: 8 }} onClick={retroceder}><Undo2 size={14} />Voltar o núcleo para a etapa anterior</button>}
      </div>
    </section>
  );
}

function PaginaNucleo({ db, usuario, nucleoId, semNucleo, aba, ir, mutar, setToast, comercial }) {
  const [cronogramaAberto, setCronogramaAberto] = useState(false);
  const cad = useCadastros({ db, usuario, ir, mutar, setToast });
  const [modal, setModal] = useState(null);
  const n = nucleoId ? nucleoDe(db, nucleoId) : null;
  const r = n ? remessaDe(db, n.remessaId) : remessaDe(db, semNucleo);
  const m = n ? municipioDe(db, n.municipioId) : r ? municipioDe(db, r.municipioId) : null;
  const timbradoMemoriais = useTimbrado(db, m?.id);
  if ((!n && !r) || !m) return <div className="contem"><Migalhas itens={caminho(db, {})} ir={ir} /><p>Núcleo não encontrado.</p></div>;
  const perm = cad.perm;
  const ps = (n ? db.processos.filter((p) => p.nucleoId === n.id) : db.processos.filter((p) => p.remessaId === r.id && !p.nucleoId)).sort((a, b) => compararTextos(a.codigo, b.codigo));
  const at = ps.filter(ativo);
  const x = resumoMoradores(db, ps);
  const { teto, sm } = criterioNucleo(n, db);
  const metasAbertas = n ? (db.metas || []).filter((mt) => (mt.nucleos || []).includes(n.id) && mt.status !== "Concluído").length : 0;
  const ABAS = n
    ? [
      ["moradores", "Moradores", Users, at.length],
      ["quadro", "Quadro", Columns3, 0],
      ["pendencias", "Pendências", AlertTriangle, pendenciasNucleo(db, n).length],
      ["andamentos", "Andamentos", ListTodo, (n.andamentos || []).length],
      ["devolutivas", "Devolutivas", Reply, devolutivasDoNucleo(db, n.id).length],
      ["mapa", "Mapa", MapPin, 0, !(n.geo?.poligonos?.length || n.levantamentoGeoJSON?.feicoes?.length) && "sem área"],
      ["comercial", "Comercial", Wallet, 0, n.comercial ? "" : "a definir", n.comercial ? resumoCondicoes(n.comercial) : ""],
      ["memorial", "Memorial", ScrollText, 0, n.memorial?.texto ? "" : "vazio"],
      ["memoriais", "Memoriais", FileText, 0, n.etapa < 1 && !perm.memorialNucleo ? "libera na Topografia" : ""],
      ["qualificacoes", "Qualificações", ScrollText, 0],
      ["metas", "Metas", Target, metasAbertas],
      ["dadosNui", "Dados NUI", ClipboardList, 0],
      ["historico", "Histórico", History, 0],
    ]
    : [["moradores", "Moradores", Users, 0], ["quadro", "Quadro", Columns3, 0], ["pendencias", "Pendências", AlertTriangle, 0]];
  const temMapa = !!(n?.geo?.poligonos?.length || n?.levantamentoGeoJSON?.feicoes?.length);
  const abaAtual = ABAS.some(([id]) => id === aba) ? aba : temMapa ? "mapa" : "moradores";
  const setAba = (a) => ir(n ? { pag: "nucleo", id: n.id, aba: a } : { pag: "nucleo", semNucleo, aba: a });
  const titulo = n ? nomeNucleo(n) : "Moradores sem núcleo";
  const comCampo = at.filter((p) => campoCompleto(db, p)).length;
  const prontoPRF = n ? prontidaoPRF(db, n) : { ativos: 0, prontos: 0, completo: false };
  const estacoes = n ? NUCLEO_ETAPAS.map((e, i) => {
    const estado = i < n.etapa ? "feita" : i === n.etapa ? "atual" : "futura";
    const pg = i <= 3 ? progressoNucleo(db, n, i) : null;
    const concl = estado === "feita" ? db.auditoria.find((a) => a.nucleoId === n.id && a.acao === `Etapa do núcleo concluída: ${e.nome}`) : null;
    const pend = estado === "atual" ? pendenciasNucleo(db, n).length : 0;
    return { chave: e.id, nome: e.nome, icone: e.icone, titulo: e.completo, estado, pend, sub: estado === "feita" ? (concl ? `Ok em ${dataBR(concl.data)}` : "Concluída") : pg ? `${pg.prontos} de ${pg.ativos} prontos` : estado === "atual" ? `${pend} pendências` : "" };
  }) : [];
  return (
    <div className="contem">
      {cronogramaAberto && n && <CronogramaFisico n={n} perm={perm} mutar={mutar} setToast={setToast} Modal={Modal} onFechar={() => setCronogramaAberto(false)}/>}
      <Migalhas itens={caminho(db, { municipioId: m.id, remessaId: r?.id, nucleoId: n?.id, semNucleo: n ? null : semNucleo })} ir={ir} />
      <div className="cabeca">
        <div>
          <h1>{titulo}</h1>
          <p>{r ? nomeRemessa(db, r) : `${m.nome}, sem remessa`}, {x.ativos} {x.ativos === 1 ? "morador ativo" : "moradores ativos"}{x.ativos ? `, ${x.comPend} com pendência` : ""}{ps.length - at.length ? `, ${ps.length - at.length} fora do processo` : ""}</p>
          {n && (
            <div className="flex flex-wrap gap-2" style={{ marginTop: 8 }}>
              <Tag tipo={teto ? "neutra" : "pend"}>Teto REURB-S: {teto ? `${moeda(teto)}${sm ? ` (${qtdSalarios(teto, sm)} SM)` : ""}` : "não definido"}</Tag>
              {n.responsavel && <Tag>Responsável: {n.responsavel}</Tag>}
              {n.situacao && n.situacao !== "Ativo" && <Tag tipo="bloq">{n.situacao}</Tag>}
              {temValor(n.endereco) && <Tag><MapPin size={12} />{[n.endereco.logradouro, n.endereco.bairro, n.endereco.localidade].filter(Boolean).join(", ") || "Endereço cadastrado"}</Tag>}
              {(n.externo?.erp || n.externo?.crm) && <Tag>No ERP: {n.externo.erp || n.externo.crm}</Tag>}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {n && <BotaoArquivo nucleoId={n.id} />}
          {n && <button className="btn btn-sm" onClick={() => cad.abrir({ tipo: "criterio", municipio: m })}>Critério REURB-S</button>}
          {n && perm.editarEstrutura && <button className="btn btn-sm" onClick={() => cad.abrir({ tipo: "nucleo", municipio: m, inicial: n })}><Pencil size={14} />Editar núcleo</button>}
          {perm.criarMoradores && r && <button className="btn btn-primario" onClick={() => cad.abrir({ tipo: "morador", municipio: m, remessaId: r.id, nucleoId: n?.id || "" })}><UserPlus size={15} />Novo morador</button>}
          {n && <BotaoArquivar colecao="nucleos" registro={n} />}
        </div>
      </div>

      {n && (
        <div className="acoes-nucleo">
          <button className="acao-grande" onClick={() => setCronogramaAberto(true)} disabled={n.etapa < 2}><span className="acao-icone"><CalendarDays size={22}/></span><span><strong>Cronograma Físico</strong><span>{n.etapa < 2 ? "Disponível na etapa Projeto" : "Obras e prazos do PRF"}</span></span></button>
          <button className="acao-grande" onClick={() => ir({ pag: "campo", nucleoId: n.id })} disabled={!at.length}>
            <span className="acao-icone"><Camera size={22} /></span>
            <span><strong>Top. Campo</strong><span>{at.length ? `${comCampo} de ${at.length} unidades com campo completo` : "Sem moradores ativos"}</span></span>
          </button>
          {perm.cadastro && (() => {
            const pkc = (comercial?.pacotes || {})[n?.remessaId] || null;
            const doNuc = pkc ? [...(pkc.novos || []), ...pkc.clientes].filter((c) => c.id.startsWith("novo_") || db.processos.some((p) => p.id === c.id && p.nucleoId === n.id)) : [];
            const abertas = doNuc.reduce((soma, c) => soma + (c.pendencias || []).filter((x) => !x.feito).length, 0);
            return (
              <button className="acao-grande" onClick={() => setAba("comercial")}>
                <span className="acao-icone"><Users size={22} /></span>
                <span><strong>Comercial em campo</strong><span>{pkc ? `${doNuc.length} visita(s) no aparelho${abertas ? `, ${abertas} pendência(s)` : ""}` : "Remessa não pré-carregada"}</span></span>
                {abertas > 0 && <span className="contador-atalho">{abertas}</span>}
              </button>
            );
          })()}
          {perm.prf && (
            <button className="acao-grande" onClick={() => ir({ pag: "prf", nucleoId: n.id })}>
              <span className="acao-icone"><ScrollText size={22} /></span>
              <span><strong>{prontoPRF.completo ? "Gerar PRF completo" : "Gerar prévia do PRF"}</strong><span>{prontoPRF.ativos ? `${prontoPRF.prontos} de ${prontoPRF.ativos} moradores na etapa Projeto` : "Sem moradores ativos"}</span></span>
            </button>
          )}
          <button className="acao-grande" onClick={() => setAba("metas")}>
            <span className="acao-icone"><Target size={22} /></span>
            <span><strong>Metas</strong><span>{metasAbertas ? `${metasAbertas} em aberto` : "Nenhuma em aberto"}</span></span>
          </button>
        </div>
      )}

      {n && !n.remessaId && (
        <div style={{ marginBottom: 14 }}>
          <Aviso tipo="info" acao={perm.estrutura && db.remessas.some((x2) => x2.municipioId === m.id) ? <button className="btn btn-sm" onClick={() => cad.abrir({ tipo: "vincular", nucleo: n })}><Link2 size={13} />Pôr em remessa</button> : null}>
            Este núcleo ainda não está em uma remessa. Para cadastrar moradores, coloque-o em uma remessa{db.remessas.some((x2) => x2.municipioId === m.id) ? "" : " (o município ainda não tem nenhuma)"}.
          </Aviso>
        </div>
      )}
      {!n && <div style={{ marginBottom: 14 }}><Aviso>Moradores sem núcleo não passam do Documental. Defina o núcleo na ficha de cada morador.</Aviso></div>}
      {n && n.situacaoDescricao && <div className="card" style={{ padding: "10px 14px", marginBottom: 14 }}><div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>Situação do núcleo</div><div style={{ whiteSpace: "pre-wrap" }}>{n.situacaoDescricao}</div></div>}

      {n && <div className="card" style={{ padding: "22px 14px 18px", marginBottom: 16 }}><Trilha estacoes={estacoes} rotulo="Etapas do núcleo" /></div>}

      <div className={n ? "layout-proc" : ""}>
        <div>
          <div className="abas abas-destaque" role="tablist">
            {ABAS.map(([id, nome, Icone, contador, nota, detalhe]) => (
              <button key={id} role="tab" className="aba" aria-selected={abaAtual === id} disabled={id === "memoriais" && n?.etapa < 1 && !perm.memorialNucleo} onClick={() => setAba(id)} title={detalhe || (nota ? `${nome}: ${nota}` : nome)}>
                {Icone ? <Icone size={15} /> : null}
                <span>{nome}</span>
                {contador > 0 && <span className="conta-aba">{contador}</span>}
                {nota && <span className="nota-aba">{nota}</span>}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 16 }}>
            {abaAtual === "moradores" && <TabProcessos db={db} ps={ps} ir={ir} mostrarNucleo={false} usuario={usuario} mutar={mutar} setToast={setToast} />}
            {abaAtual === "qualificacoes" && n && <QualificacoesNucleo key={n.id} nucleoId={n.id} carregarPagina={carregarQualificacoesNucleo} resolverQualificacao={p=>resolverQualificacaoCadastro(p,gerarQualificacao,"completa")} identificarUnidades={p=>unidadesDe(p).map((u,i)=>[codigoUnidade(p,i),u.loteQuadra].filter(Boolean).join(" — ")).join("; ")} onAbrir={p=>ir({pag:"processo",id:p.id,aba:"qualificacao"})} />}
            {abaAtual === "quadro" && <TabQuadro db={db} ps={at} ir={ir} nucleoId={n?.id} remessaId={n ? undefined : r?.id} />}
            {abaAtual === "pendencias" && <TabPendencias usuario={usuario} db={db} ps={at} ir={ir} mutar={mutar} setToast={setToast} arquivo={`${r ? nomeRemessa(db, r) : m.nome} ${n ? n.codigo : "sem nucleo"}`} log={{ municipioId: m.id, remessaId: r?.id, nucleoId: n?.id }} />}
            {abaAtual === "andamentos" && n && <AbaAndamentos db={db} n={n} usuario={usuario} mutar={mutar} setToast={setToast} />}
            {abaAtual === "devolutivas" && n && <AbaDevolutivas db={db} n={n} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} />}
            {abaAtual === "comercial" && n && (
              <div className="flex flex-col gap-3">
                <AbaComercialNucleo db={db} n={n} usuario={usuario} mutar={mutar} setToast={setToast} />
                <ComercialEmCampoNucleo db={db} n={n} usuario={usuario} comercial={comercial} ir={ir} setToast={setToast} />
              </div>
            )}
            {abaAtual === "mapa" && n && <AbaMapaNucleo db={db} n={n} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} />}
            {abaAtual === "memoriais" && n && <><MemoriaisNucleo db={db} n={n} municipio={m} perm={perm} mutar={mutar.confirmado} setToast={setToast} Modal={Modal} por={usuario.nome}
              montarDocumento={(dados) => montarDocumentoComercial("memorialNucleoVias", dados, db, dados)}
              baixarDocumento={(item, html) => baixarMemorialNucleo(html, `Memorial descritivo ${item.codigo}`,timbradoMemoriais,`${item.codigo}-memorial.docx`)} />
              <IntegracaoMemoriais por={usuario.nome} key={n.id} db={db} n={n} municipio={m} perm={perm} mutar={mutar} setToast={setToast} Modal={Modal} ListaHistorico={ListaHistorico}
              montarDocumento={(dados) => montarDocumentoComercial("memorialDescritivo", dados, db, dados)}
              baixarDocumento={(unidade, html) => baixarMemorialNucleo(html, `Memorial descritivo ${unidade.codigo}`,timbradoMemoriais,`${unidade.codigo}-memorial-descritivo.docx`)} /></>}
            {abaAtual === "memorial" && n && <AbaMemorialNucleo db={db} n={n} usuario={usuario} mutar={mutar} setToast={setToast} />}
            {abaAtual === "metas" && n && <AbaMetasNucleo db={db} n={n} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} />}
            {abaAtual === "dadosNui" && n && <DadosNUI usuario={usuario} key={n.id} n={n} municipio={m} unidades={ps.flatMap(p=>unidadesDe(p).map(u=>({id:u.id,nome:`${p.codigo} · ${p.requerente.nome} · ${u.loteQuadra || u.codigo || "Unidade"}`})))} perm={perm} mutar={mutar} setToast={setToast} objetos={OBJETOS_REURB} instrumentos={INSTRUMENTOS_REURB}/>}
            {abaAtual === "historico" && n && <Secao titulo="Histórico do núcleo" nota="Inclui as ações nos moradores deste núcleo."><ListaHistorico itens={db.auditoria.filter((a) => a.nucleoId === n.id || ps.some((p) => p.id === a.processoId))} vazio="Nenhuma ação registrada." /></Secao>}
          </div>
        </div>
        {n && <aside className="lateral"><PainelEtapaNucleo db={db} n={n} usuario={usuario} mutar={mutar} setToast={setToast} setModal={setModal} /></aside>}
      </div>
      {modal?.tipo === "motivo" && <ModalMotivo {...modal} onFechar={() => setModal(null)} />}
      {cad.elemento}
    </div>
  );
}

function AbaMemorialNucleo({ db, n, usuario, mutar, setToast }) {
  const perm = permissoes(usuario);
  const pode = perm.memorialNucleo;
  const salvo = n.memorial?.texto || "";
  const [texto,setTexto] = useState(salvo),[salvando,setSalvando] = useState(false),[previa,setPrevia] = useState(false),[erro,setErro] = useState("");
  const base = useRef(salvo), emCurso = useRef(false);
  const tentativaMemorial = useRef(null);
  const [confirmacaoPendente,setConfirmacaoPendente] = useState(false);
  const timbrado = useTimbrado(db,n.municipioId);
  useEffect(()=>{if(!tentativaMemorial.current&&texto===base.current&&texto!==salvo){base.current=salvo;setTexto(salvo);}},[salvo,texto,salvando,confirmacaoPendente]);
  const sujo=confirmacaoPendente||texto!==base.current;
  useEffect(()=>{if(!sujo)return;const avisar=e=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",avisar);return()=>window.removeEventListener("beforeunload",avisar);},[sujo]);
  const salvar=async()=>{
    if(!pode||emCurso.current)return;
    const tentativa=tentativaMemorial.current?.retentar ? tentativaMemorial.current : {texto:texto.trim(),original:texto,anterior:base.current};
    const t=tentativa.texto,anterior=tentativa.anterior;
    tentativaMemorial.current=tentativa;
    emCurso.current=true;setSalvando(true);setErro("");
    try {
      if(tentativa.retentar)await tentativa.retentar();
      else await mutar.confirmado(d=>{
        const q=d.nucleos.find(x=>x.id===n.id);
        if(!q||(q.memorial?.texto||"")!==anterior)throw new Error("O memorial foi alterado por outra pessoa. Confira a versão atual antes de salvar.");
        q.memorial={...q.memorial,texto:t,atualizadoEm:new Date().toISOString(),por:usuario.nome};return d;
      },t?"Memorial descritivo do núcleo atualizado":"Memorial descritivo do núcleo apagado",{nucleoId:n.id,remessaId:n.remessaId||undefined,municipioId:n.municipioId,detalhe:`${n.codigo}: ${t.length} caracteres`});
      base.current=t;tentativaMemorial.current=null;setConfirmacaoPendente(false);
      setTexto(atual=>atual===tentativa.original?t:atual);setToast("Memorial do núcleo salvo.");
    }catch(e){
      const retentar=e.retentarConfirmacao || tentativa.retentar;
      tentativaMemorial.current=retentar ? {...tentativa,retentar} : null;
      setConfirmacaoPendente(!!retentar);setErro(e.message||"Não foi possível confirmar o salvamento. O texto foi preservado.");
    }
    finally{emCurso.current=false;setSalvando(false);}
  };
  const titulo=`Memorial descritivo do núcleo ${n.codigo}`;
  const html=`<h1>${escaparHtml(titulo)}</h1>${salvo.split(/\n\s*\n/).map(p=>`<p>${escaparHtml(p).replace(/\n/g,"<br>")}</p>`).join("")}`;
  const exportar=async formato=>{try{await baixarMemorialNucleo(html,titulo,timbrado,`${n.codigo}-memorial.${formato}`,formato);}catch(e){setErro(e.message);}};
  return <Secao titulo="Memorial descritivo do núcleo" nota="Cole o memorial do perímetro do núcleo. Ele fica guardado aqui e é usado no PRF.">
    <textarea className="inp memorial-texto" rows={16} value={texto} disabled={!pode||salvando} placeholder="Cole aqui o texto do memorial descritivo do núcleo." onChange={e=>setTexto(e.target.value)} aria-label={`Memorial descritivo do ${n.codigo}`} data-edicao-pendente={sujo?"true":undefined}/>
    <div className="flex flex-wrap items-center justify-between gap-2" style={{marginTop:8}}>
      <span className="ajuda" style={{margin:0}}>{texto.trim().length.toLocaleString("pt-BR")} caracteres{confirmacaoPendente||salvando?". Salvamento ainda não confirmado":n.memorial?.atualizadoEm?`. Salvo em ${dataHoraBR(n.memorial.atualizadoEm)} por ${n.memorial.por}`:". Ainda não salvo"}</span>
      <span className="flex flex-wrap gap-2">
        {!!salvo&&!sujo&&<><button className="btn" onClick={()=>setPrevia(true)}><Eye size={15}/>Visualizar</button><button className="btn" onClick={()=>exportar("docx")}><Download size={15}/>DOCX</button><button className="btn" onClick={()=>exportar("pdf")}><Download size={15}/>PDF</button></>}
        {pode&&<>{sujo&&<button className="btn" disabled={salvando||confirmacaoPendente} onClick={()=>{base.current=salvo;setTexto(salvo);setErro("");}}>Descartar</button>}<button className="btn btn-primario" disabled={!sujo||salvando} onClick={salvar}><Check size={16}/>{salvando?"Salvando...":confirmacaoPendente?"Confirmar salvamento":"Salvar memorial"}</button></>}
      </span>
    </div>
    {erro&&<p className="msg-erro" role="alert">{erro}{confirmacaoPendente?" Confirme a tentativa anterior antes de salvar novas alterações.":""}</p>}
    {previa&&<Modal titulo={titulo} largura={900} onFechar={()=>setPrevia(false)}><PreviaDocumento html={html} titulo={titulo} timbrado={timbrado}/></Modal>}
  </Secao>;
}

function AbaAndamentos({ db, n, usuario, mutar, setToast }) {
  const [novo, setNovo] = useState(false);
  const perm = permissoes(usuario);
  const lista = n.andamentos || [];
  return (
    <Secao titulo="Andamentos do processo" nota="Mesmo registro do kanban de processos do ERP: o que foi feito, a situação e o que contar ao morador."
      acao={acessoCRM(usuario).pos && <button className="btn btn-sm btn-primario" onClick={() => setNovo(true)}><Plus size={14} />Novo andamento</button>}>
      {!lista.length && <p className="ajuda" style={{ margin: 0 }}>Nenhum andamento registrado.</p>}
      {lista.map((a, i) => (
        <div key={a.id} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
          <div className="flex flex-wrap items-center gap-2">
            <Tag tipo="neutra">{a.status}</Tag>
            {a.previsao && <span className="ajuda" style={{ margin: 0 }}>Previsão {dataBR(a.previsao)}</span>}
          </div>
          <div style={{ marginTop: 4 }}>{a.descricaoCliente}</div>
          {a.observacao && <div style={{ fontSize: 13.5, color: "var(--warning)" }}>Interno: {a.observacao}</div>}
          <div className="ajuda" style={{ margin: 0 }}>{dataHoraBR(a.data)}, por {a.por}</div>
        </div>
      ))}
      {novo && <ModalAndamento db={db} n={n} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setNovo(false)} />}
    </Secao>
  );
}

const devolutivasDoNucleo = (db, nucleoId) => (db.metas || []).filter((m) => m.devolutiva && (m.associacao_id === nucleoId || (m.nucleos || []).includes(nucleoId)));

function AbaDevolutivas({ db, n, usuario, ir, mutar, setToast }) {
  const lista = devolutivasDoNucleo(db, n.id).sort((a, b) => (b.devolutiva?.chegada || "").localeCompare(a.devolutiva?.chegada || ""));
  const hoje = diaCivilEvento(new Date());
  const [analisando, setAnalisando] = useState(null);
  const [editandoDev, setEditandoDev] = useState(null);
  const [relatorio, setRelatorio] = useState(null);
  const baixar = async (arq) => {
    try {
      await exigirAcao("metas","exportar"); await exigirAcao("documentos","exportar");
      const dataUrl = await armazenamento.get(arq.chave);
      if (!dataUrl) throw new Error("arquivo não encontrado");
      baixarArquivo(arq.nome, await (await fetch(dataUrl)).blob(), arq.tipo);
    } catch (e) { setToast("Não foi possível abrir o arquivo."); }
  };
  return (
    <Secao titulo={`Devolutivas (${lista.length})`} nota="Toda devolutiva da prefeitura ou do cartório registrada como meta aparece aqui, com o arquivo recebido e o relatório da análise de IA.">
      {!lista.length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma devolutiva registrada neste núcleo.</p>}
      {lista.map((m, i) => {
        const d = m.devolutiva;
        const vencida = d.prazo && d.prazo < hoje && m.status !== "Concluído";
        const etapa1 = d.analiseIA?.etapa1;
        const etapa2 = d.analiseIA?.etapa2;
        const { contagem: contagemEtapa2, pendentes, pronto } = resumoEtapa2(etapa2, etapa1);
        return (
          <div key={m.id} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
            <div className="flex flex-wrap items-center gap-2">
              <Tag tipo={d.origem === "ORI" ? "neutra" : "neutra"}><Building2 size={12} />{d.origem}</Tag>
              <strong style={{ color: "var(--titulo)" }}>{m.titulo}</strong>
              <Tag tipo={m.status === "Concluído" ? "ok" : vencida ? "bloq" : "pend"}>{m.status}</Tag>
              {vencida && <Tag tipo="bloq">Prazo vencido</Tag>}
            </div>
            <div className="ajuda" style={{ margin: "3px 0 0" }}>
              Chegou em {dataBR(d.chegada)}{d.prazo ? `, prazo para responder até ${dataBR(d.prazo)}` : ", sem prazo"}.
              {(m.responsaveis || []).length ? ` Responsável: ${(m.responsaveis || []).map((id) => (db.usuarios || []).find((u) => u.id === id)?.nome).filter(Boolean).join(", ")}.` : ""}
            </div>
            {(etapa1 || etapa2) && (
              <div className="flex flex-wrap gap-2" style={{ marginTop: 8 }}>
                {etapa1 && <Tag tipo="neutra"><Sparkles size={12} />{etapa1.itens.length} item(ns) a corrigir</Tag>}
                {etapa2 && (
                  <>
                    {pronto ? <Tag tipo="ok"><Check size={12} />Pronto para responder</Tag> : !!pendentes && <Tag tipo="bloq"><AlertTriangle size={12} />{pendentes} pendência(s)</Tag>}
                    {!!contagemEtapa2.corrigido && <Tag tipo="ok">{contagemEtapa2.corrigido} corrigido(s)</Tag>}
                    {!!contagemEtapa2.nao_corrigido && <Tag tipo="bloq">{contagemEtapa2.nao_corrigido} não corrigido(s)</Tag>}
                    {!!contagemEtapa2.nao_verificavel && <Tag tipo="pend">{contagemEtapa2.nao_verificavel} não verificável(is)</Tag>}
                  </>
                )}
                {(!!etapa1?.naoIdentificado?.length || !!etapa2?.naoIdentificado?.length) && <Tag tipo="bloq">Revisar manualmente</Tag>}
              </div>
            )}
            <div className="flex flex-wrap gap-2" style={{ marginTop: 8 }}>
              {(m.arquivos || []).map((a) => <div key={a.id} className="flex flex-wrap items-center gap-2"><span><Paperclip size={13} /> {a.nome}</span><VerArquivoMeta arquivo={a} /><button className="btn btn-sm" onClick={() => baixar(a)}><Download size={13} />Baixar</button></div>)}
              {!(m.arquivos || []).length && <span className="ajuda" style={{ margin: 0 }}>Sem arquivo anexado.</span>}
              {etapa1 && <button className="btn btn-sm" onClick={() => setRelatorio(m)}><Sparkles size={13} />Ver relatório da IA</button>}
              {podeAnalisarDevolutiva(m,usuario) && <button className="btn btn-sm" onClick={() => setAnalisando(m)}><Sparkles size={13} />{!etapa1 ? "Analisar devolutiva" : etapa2 ? "Conferir de novo" : "Conferir trabalho corrigido"}</button>}
              {podeGerirDevolutivaPosProtocolo(m,usuario) && <button className="btn btn-sm" onClick={() => setEditandoDev(m)}>Editar devolutiva</button>}
              <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => ir({ pag: "metas" })}>Abrir a meta</button>
            </div>
          </div>
        );
      })}
      {analisando && <ModalAnaliseDevolutiva db={db} meta={analisando} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setAnalisando(null)} />}
      {editandoDev && <ModalCadastroDevolutiva db={db} meta={editandoDev} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setEditandoDev(null)} />}
      {relatorio && <ModalRelatorioDevolutiva db={db} usuario={usuario} meta={relatorio} onFechar={() => setRelatorio(null)} />}
    </Secao>
  );
}

function AbaComercialNucleo({ db, n, usuario, mutar, setToast }) {
  const perm = permissoes(usuario);
  const pode = perm.diretor || perm.setor === "comercial";
  const ativos = db.processos.filter((p) => p.nucleoId === n.id && ativo(p));
  const proprios = ativos.filter((p) => condicaoVendaRegistrada(p));
  const envio = useConfirmacaoEdicao(mutar, setToast);
  return (
    <div className="flex flex-col gap-3">
      <FormaDeVenda titulo="Forma de venda do núcleo" pode={pode} bloqueada={envio.bloqueada}
        nota="Vale para todos os moradores deste núcleo. Cada morador pode ter uma condição diferente, e o contrato dele muda junto."
        valor={condicaoVendaRegistrada(n)} onSalvar={(f) => {
          envio.executar((d) => { const q = d.nucleos.find((x) => x.id === n.id); gravarCondicaoVenda(q, f, { atualizadoEm: new Date().toISOString(), por: usuario.nome }); return d; },
            "Forma de venda do núcleo definida", { nucleoId: n.id, remessaId: n.remessaId || undefined, municipioId: n.municipioId, detalhe: `${n.codigo}: ${resumoCondicoes(f)}` },
            "Forma de venda salva. Gravação confirmada. Os contratos passam a sair com ela.");
        }}
        rodape={<><EstadoConfirmacaoEdicao envio={envio} /><p className="ajuda" style={{ marginTop: 10 }}>{condicaoVendaRegistrada(n) ? `Definida por ${condicaoVendaRegistrada(n).por} em ${dataBR(condicaoVendaRegistrada(n).atualizadoEm)}. ${ativos.length - proprios.length} de ${ativos.length} moradores seguem esta regra.` : "Ainda não definida. Sem ela o contrato sai com os campos de pagamento em branco."}</p></>} />
      {proprios.length > 0 && (
        <Secao titulo={`Moradores com condição própria (${proprios.length})`} nota="Estes não seguem a regra do núcleo.">
          {proprios.map((p, i) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2" style={{ padding: "9px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
              <span><strong style={{ color: "var(--titulo)" }}>{p.codigo}</strong> {p.requerente.nome}</span>
              <span className="ajuda" style={{ margin: 0 }}>{resumoCondicoes(condicaoVendaRegistrada(p))}</span>
            </div>
          ))}
        </Secao>
      )}
    </div>
  );
}

function ComercialEmCampoNucleo({ db, n, usuario, comercial, ir, setToast }) {
  const pk = (comercial?.pacotes || {})[n.remessaId] || null;
  const doNucleo = db.processos.filter((p) => p.nucleoId === n.id);
  const clientes = pk ? [...(pk.novos || []), ...pk.clientes].filter((c) => c.id.startsWith("novo_") || doNucleo.some((p) => p.id === c.id)) : [];
  const comAlgo = clientes.filter((c) => (c.pendencias || []).some((x) => !x.feito) || (c.extras || []).some((x) => !x.validadoEm) || (c.fotos || []).some((f) => !f.enviada) || c.alterado);
  const pendentes = clientes.reduce((soma, c) => soma + (c.pendencias || []).filter((x) => !x.feito).length, 0);
  const aValidar = clientes.reduce((soma, c) => soma + (c.extras || []).filter((x) => !x.validadoEm).length, 0);
  const fotos = clientes.reduce((soma, c) => soma + (c.fotos || []).filter((f) => !f.enviada).length, 0);
  const marcar = (c, item) => {
    comercial.salvarCliente(pk.remessaId, c.id, { pendencias: (c.pendencias || []).map((y) => (y.id === item.id ? { ...y, feito: !y.feito, feitoEm: y.feito ? "" : new Date().toISOString() } : y)) });
    if (!item.feito) setToast(`"${item.titulo}" marcado como feito.`);
  };
  return (
    <Secao titulo="Comercial em campo" nota="O que a equipe registrou na visita, neste aparelho. As pendências ficam marcadas até alguém concluir."
      acao={<button className="btn btn-sm" onClick={() => ir({ pag: "campoOffline", aba: "comercial" })}><Users size={13} />Abrir campo offline</button>}>
      {!pk && <p className="ajuda" style={{ margin: 0 }}>A remessa deste núcleo ainda não foi pré-carregada no comercial deste aparelho.</p>}
      {pk && (
        <>
          <div className="flex flex-wrap gap-2" style={{ marginBottom: 12 }}>
            <Tag tipo={pendentes ? "pend" : "ok"}>{pendentes ? <AlertCircle size={12} /> : <Check size={12} />}{pendentes} ação(ões) pendente(s)</Tag>
            <Tag tipo={aValidar ? "pend" : "ok"}>{aValidar} campo(s) a validar</Tag>
            <Tag tipo={fotos ? "pend" : "ok"}>{fotos} foto(s) no aparelho</Tag>
            <span className="ajuda" style={{ margin: 0, alignSelf: "center" }}>{pk.remessa.nome}, pré-carregada em {dataBR(pk.baixadoEm)} por {pk.baixadoPor}</span>
          </div>
          {!comAlgo.length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma visita com pendência neste núcleo.</p>}
          {comAlgo.map((c, i) => {
            const abertos = (c.pendencias || []).filter((x) => !x.feito);
            return (
              <div key={c.id} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
                <div className="flex flex-wrap items-center gap-2">
                  {abertos.length > 0 && <span className="sinal-pendente" title={`${abertos.length} ação(ões) pendente(s)`} aria-label="pendente">!</span>}
                  <strong style={{ color: "var(--titulo)" }}>{c.codigo}</strong>
                  <span>{c.nome || "Sem nome"}</span>
                  {c.id.startsWith("novo_") && <Tag tipo="neutra">Criado em campo</Tag>}
                  {(c.fotos || []).filter((f) => !f.enviada).length > 0 && <Tag tipo="pend"><Camera size={12} />{(c.fotos || []).filter((f) => !f.enviada).length}</Tag>}
                  {(c.extras || []).filter((x) => !x.validadoEm).length > 0 && <Tag tipo="pend">{(c.extras || []).filter((x) => !x.validadoEm).length} a validar</Tag>}
                  <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => ir({ pag: "campoOffline", aba: "comercial" })}>Abrir ficha</button>
                </div>
                {c.anotacao && <p className="obs-modal" style={{ marginTop: 8 }}>{c.anotacao}</p>}
                {(c.pendencias || []).length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    {(c.pendencias || []).map((x) => (
                      <label key={x.id} className="linha-pendencia">
                        <input type="checkbox" checked={!!x.feito} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} onChange={() => marcar(c, x)} />
                        <span style={{ flex: 1, textDecoration: x.feito ? "line-through" : "none", color: x.feito ? "var(--muted)" : "var(--text)" }}>{x.titulo}</span>
                        {x.feito ? <Tag tipo="ok"><Check size={11} />feito</Tag> : <span className="sinal-pendente pequeno" aria-hidden="true">!</span>}
                      </label>
                    ))}
                  </div>
                )}
                {(c.extras || []).filter((x) => !x.validadoEm).length > 0 && (
                  <div className="ajuda" style={{ margin: "6px 0 0" }}>Anotado em campo, aguardando validação: {(c.extras || []).filter((x) => !x.validadoEm).map((x) => `${x.rotulo} (${x.valor})`).join("; ")}</div>
                )}
              </div>
            );
          })}
        </>
      )}
    </Secao>
  );
}

/* ---------------- mapa e geolocalização ---------------- */
// Mapa de satélite montado com blocos de imagem, sem depender de biblioteca externa.
// Fonte das imagens: World Imagery (Esri). Dá para trocar por Google adicionando a chave em CAMADAS.
const CAMADAS = {
  satelite: { nome: "Satélite", url: (x, y, z) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, credito: "Imagens: Esri, Maxar, Earthstar Geographics" },
  ruas: { nome: "Ruas", url: (x, y, z) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, credito: "Mapa: OpenStreetMap" },
};

const TAMANHO_BLOCO = 256;

const ZOOM_MIN = 3;

const ZOOM_MAX = 19;

const lngParaX = (lng, z) => ((lng + 180) / 360) * Math.pow(2, z);

const latParaY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * Math.pow(2, z);
};

const xParaLng = (x, z) => (x / Math.pow(2, z)) * 360 - 180;

const yParaLat = (y, z) => {
  const n = Math.PI - 2 * Math.PI * (y / Math.pow(2, z));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

function lerBytes(arquivo) {
  if (typeof arquivo.arrayBuffer === "function") return arquivo.arrayBuffer();
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error("não foi possível ler o arquivo")); r.readAsArrayBuffer(arquivo); });
}

// KMZ é um arquivo zip com um KML dentro. Lemos o zip sem biblioteca, usando o descompactador do navegador.
async function extrairKMLdoKMZ(arquivo) {
  const limite = LIMITES_GEOGRAFIA.bytes;
  const excedido = () => new Error("O KMZ e o KML descompactado devem ter no máximo 10 MB.");
  if (arquivo.size > limite) throw excedido();
  const buf = new Uint8Array(await lerBytes(arquivo));
  if (buf.byteLength > limite) throw excedido();
  const invalido = () => new Error("O KMZ está incompleto ou tem uma estrutura inválida. Exporte o KML e tente novamente.");
  const ver = (p, n) => { if (!Number.isInteger(p) || p < 0 || p + n > buf.length) throw invalido(); let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + buf[p + i]; return v; };
  let fim = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 65557; i--) { if (ver(i, 4) === 0x06054b50 && i + 22 + ver(i + 20, 2) === buf.length) { fim = i; break; } }
  if (fim < 0) throw new Error("o arquivo não parece um KMZ");
  const total = ver(fim + 10, 2);
  if (ver(fim + 4, 2) || ver(fim + 6, 2) || ver(fim + 8, 2) !== total || total === 0xffff) throw invalido();
  let ponteiro = ver(fim + 16, 4);
  const inicioDiretorio = ponteiro, fimDiretorio = ponteiro + ver(fim + 12, 4);
  if (fimDiretorio > fim) throw invalido();
  for (let k = 0; k < total; k++) {
    if (ponteiro + 46 > fimDiretorio || ver(ponteiro, 4) !== 0x02014b50) throw invalido();
    const nomeTam = ver(ponteiro + 28, 2); const extraTam = ver(ponteiro + 30, 2); const comentTam = ver(ponteiro + 32, 2);
    const metodo = ver(ponteiro + 10, 2), flags = ver(ponteiro + 8, 2);
    const tamComp = ver(ponteiro + 20, 4), tamAberto = ver(ponteiro + 24, 4);
    const inicio = ver(ponteiro + 42, 4);
    if (ponteiro + 46 + nomeTam + extraTam + comentTam > fimDiretorio) throw invalido();
    const nome = new TextDecoder().decode(buf.slice(ponteiro + 46, ponteiro + 46 + nomeTam));
    if (/\.kml$/i.test(nome)) {
      if (tamAberto > limite || tamComp > limite) throw excedido();
      if (flags & 0x41) throw new Error("O KMZ está protegido. Envie uma cópia sem senha ou o KML.");
      if (metodo !== 0 && metodo !== 8) throw new Error("A compactação deste KMZ não é suportada. Envie o KML.");
      if (inicio + 30 > inicioDiretorio || ver(inicio, 4) !== 0x04034b50 || ver(inicio + 8, 2) !== metodo || ver(inicio + 6, 2) !== flags) throw invalido();
      const nomeLocal = ver(inicio + 26, 2); const extraLocal = ver(inicio + 28, 2);
      const dadosInicio = inicio + 30 + nomeLocal + extraLocal;
      if (dadosInicio + tamComp > inicioDiretorio) throw invalido();
      const dados = buf.subarray(dadosInicio, dadosInicio + tamComp);
      if (metodo === 0) {
        if (dados.byteLength !== tamAberto) throw invalido();
        return new TextDecoder().decode(dados);
      }
      if (typeof DecompressionStream === "undefined") throw new Error("este navegador não abre KMZ compactado; envie o KML");
      const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const leitor = fluxo.getReader(), partes = [];
      let tamanho = 0;
      try {
        for (;;) {
          const {value,done} = await leitor.read();
          if (done) break;
          tamanho += value.byteLength;
          if (tamanho > limite) throw excedido();
          partes.push(value);
        }
        if (tamanho !== tamAberto) throw invalido();
      } catch (e) {
        await leitor.cancel().catch(() => {});
        throw e;
      } finally { leitor.releaseLock(); }
      const aberto = new Uint8Array(tamanho);
      let posicao = 0;
      for (const parte of partes) { aberto.set(parte, posicao); posicao += parte.byteLength; }
      return new TextDecoder().decode(aberto);
    }
    ponteiro += 46 + nomeTam + extraTam + comentTam;
  }
  throw new Error("não encontrei um KML dentro do KMZ");
}

function zoomParaLimites(limites, largura, altura) {
  for (let z = ZOOM_MAX; z >= ZOOM_MIN; z--) {
    const px = (lngParaX(limites.leste, z) - lngParaX(limites.oeste, z)) * TAMANHO_BLOCO;
    const py = (latParaY(limites.sul, z) - latParaY(limites.norte, z)) * TAMANHO_BLOCO;
    if (px < largura * 0.85 && py < altura * 0.85) return z;
  }
  return ZOOM_MIN;
}

function Mapa({ centro, zoom, camada = "satelite", poligonos = [], aneis = null, feicoes = [], pinos = [], altura = 460, modoPino = false, onMover, onZoom, onClicarMapa, onClicarPino }) {
  const caixa = useRef(null);
  const [tamanho, setTamanho] = useState({ largura: 800, altura });
  const arrasto = useRef(null);
  useEffect(() => {
    const medir = () => { if (caixa.current) setTamanho({ largura: caixa.current.clientWidth || 800, altura }); };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [altura]);
  const { largura } = tamanho;
  const centroX = lngParaX(centro.lng, zoom) * TAMANHO_BLOCO;
  const centroY = latParaY(centro.lat, zoom) * TAMANHO_BLOCO;
  const paraTela = ([lng, lat]) => [lngParaX(lng, zoom) * TAMANHO_BLOCO - centroX + largura / 2, latParaY(lat, zoom) * TAMANHO_BLOCO - centroY + altura / 2];
  const paraMundo = (px, py) => ({
    lng: xParaLng((centroX + px - largura / 2) / TAMANHO_BLOCO, zoom),
    lat: yParaLat((centroY + py - altura / 2) / TAMANHO_BLOCO, zoom),
  });
  const max = Math.pow(2, zoom);
  const x0 = Math.floor((centroX - largura / 2) / TAMANHO_BLOCO);
  const x1 = Math.floor((centroX + largura / 2) / TAMANHO_BLOCO);
  const y0 = Math.max(0, Math.floor((centroY - altura / 2) / TAMANHO_BLOCO));
  const y1 = Math.min(max - 1, Math.floor((centroY + altura / 2) / TAMANHO_BLOCO));
  const blocos = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const xr = ((x % max) + max) % max;
      blocos.push({ chave: `${zoom}_${x}_${y}`, url: CAMADAS[camada].url(xr, y, zoom), esq: x * TAMANHO_BLOCO - centroX + largura / 2, topo: y * TAMANHO_BLOCO - centroY + altura / 2 });
    }
  }
  const inicio = (e) => {
    if (modoPino) return;
    arrasto.current = { x: e.clientX, y: e.clientY, movido: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const mover = (e) => {
    if (!arrasto.current) return;
    const dx = e.clientX - arrasto.current.x; const dy = e.clientY - arrasto.current.y;
    if (Math.abs(dx) + Math.abs(dy) < 2) return;
    arrasto.current = { x: e.clientX, y: e.clientY, movido: true };
    onMover?.({ lng: xParaLng((centroX - dx) / TAMANHO_BLOCO, zoom), lat: yParaLat((centroY - dy) / TAMANHO_BLOCO, zoom) });
  };
  const soltar = () => { arrasto.current = null; };
  const clicar = (e) => {
    if (!modoPino || !onClicarMapa) return;
    const r = e.currentTarget.getBoundingClientRect();
    onClicarMapa(paraMundo(e.clientX - r.left, e.clientY - r.top));
  };
  return (
    <div className="mapa" style={{ height: altura }}>
      <div ref={caixa} className={`mapa-tela${modoPino ? " colocando" : ""}`} style={{ height: altura }}
        onPointerDown={inicio} onPointerMove={mover} onPointerUp={soltar} onPointerLeave={soltar} onClick={clicar}>
        {blocos.map((b) => <img key={b.chave} src={b.url} alt="" draggable={false} style={{ position: "absolute", left: b.esq, top: b.topo, width: TAMANHO_BLOCO, height: TAMANHO_BLOCO }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />)}
        <svg width={largura} height={altura} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden="true">
          {(aneis || poligonos.map(p=>[p])).map((p,i)=><path key={i} d={caminhoPoligonoSVG(p,paraTela)} fillRule="evenodd" fill="rgba(26,154,146,.22)" stroke="#5FD3BF" strokeWidth="3" strokeLinejoin="round" />)}
          {feicoes.map(f=>{const partes=poligonosDaGeometria(geometriaDaFeicao(f));const pontos=(partes[0]?.[0]||[]).map(paraTela);if(!pontos.length)return null;const x=pontos.reduce((s,p)=>s+p[0],0)/pontos.length,y=pontos.reduce((s,p)=>s+p[1],0)/pontos.length;return <g key={f.id}>{partes.map((p,i)=><path key={i} d={caminhoPoligonoSVG(p,paraTela)} fillRule="evenodd" fill={f.vinculo?'rgba(26,154,146,.25)':'rgba(240,185,60,.18)'} stroke={f.vinculo?'#0F766E':'#947422'} strokeWidth="2"/>)}<text x={x} y={y} textAnchor="middle" fill="#073b37" stroke="white" strokeWidth="3" paintOrder="stroke" fontSize="12" fontWeight="700">{f.codigo}</text>{zoom>=18&&pontos.map(([vx,vy],i)=>f.vertices?.[i]?.nome?<g key={i}><circle cx={vx} cy={vy} r="3" fill="#0f766e"/><text x={vx+5} y={vy-5} fontSize="10" stroke="white" strokeWidth="2" paintOrder="stroke">{f.vertices[i].nome}</text></g>:null)}</g>;})}
        </svg>
        {pinos.map((p) => {
          const [x, y] = paraTela([p.lng, p.lat]);
          if (x < -40 || y < -50 || x > largura + 40 || y > altura + 50) return null;
          return (
            <button key={p.id} className={`pino${p.destacado ? " destacado" : ""}`} style={{ left: x, top: y }} title={p.titulo} aria-label={p.titulo}
              onClick={(e) => { e.stopPropagation(); onClicarPino?.(p); }}>
              <MapPin size={18} />
              <span className="rotulo-pino">{p.rotulo}</span>
            </button>
          );
        })}
      </div>
      <div className="controles-mapa">
        <button className="btn btn-sm" onClick={() => onZoom?.(Math.min(ZOOM_MAX, zoom + 1))} aria-label="Aproximar"><Plus size={15} /></button>
        <button className="btn btn-sm" onClick={() => onZoom?.(Math.max(ZOOM_MIN, zoom - 1))} aria-label="Afastar"><span style={{ fontWeight: 800, lineHeight: 1 }}>−</span></button>
      </div>
      <span className="credito-mapa">{CAMADAS[camada].credito}</span>
    </div>
  );
}

function AbaMapaNucleo({ db, n, usuario, ir, mutar, setToast }) {
  const perm = permissoes(usuario);
  const pode = perm.diretor || perm.campo || perm.estrutura;
  const podeImportar = perm.mapaNucleo;
  const geo = n.geo || null;
  const ativos = db.processos.filter((p) => p.nucleoId === n.id && ativo(p));
  const padrao = geo?.centro || { lat: -27.0575, lng: -49.5178 };
  const [centro, setCentro] = useState(padrao);
  const [zoom, setZoom] = useState(geo ? 16 : 13);
  const [camada, setCamada] = useState("satelite");
  const [modoPino, setModoPino] = useState("");
  const [erro, setErro] = useState("");
  const [removerGeo, setRemoverGeo] = useState(null);
  const [removendoGeo, setRemovendoGeo] = useState(false);
  const removendoGeoRef = useRef(false);
  const caixaRef = useRef(null);
  useEffect(() => { if (geo?.centro) { setCentro(geo.centro); setZoom(zoomParaLimites(geo.limites, caixaRef.current?.clientWidth || 900, 460)); } }, [geo?.importadoEm]); // eslint-disable-line
  useEffect(() => {
    const pontos=n.levantamentoGeoJSON?.feicoes?.flatMap(f=>f.poligono) || [];
    if(!pontos.length)return;
    const limites=pontos.reduce((b,[lng,lat])=>({sul:Math.min(b.sul,lat),norte:Math.max(b.norte,lat),oeste:Math.min(b.oeste,lng),leste:Math.max(b.leste,lng)}),{sul:Infinity,norte:-Infinity,oeste:Infinity,leste:-Infinity});
    setCentro({lat:(limites.sul+limites.norte)/2,lng:(limites.oeste+limites.leste)/2});
    setZoom(zoomParaLimites(limites,caixaRef.current?.clientWidth || 900,460));
  }, [n.levantamentoGeoJSON?.importadoEm]); // eslint-disable-line
  const baixarKML = async () => {
    try {
      await exigirAcao("nucleos","exportar");
      const texto = geo.geojson ? gerarKMLGeografico(geo) : (geo.chave ? await armazenamento.get(geo.chave) : null) || gerarKMLGeografico(geo);
      baixarArquivo(geo.arquivo?.replace(/\.kmz$/i, ".kml") || `${n.codigo}.kml`, texto, "application/vnd.google-earth.kml+xml");
    } catch (e) { setToast(e.message||"O arquivo não está mais guardado neste aparelho."); }
  };
  const dentroDoNucleo = (ponto) => {
    if (!geo) return true;
    const { sul, norte, oeste, leste } = geo.limites;
    const folga = 0.002;
    return ponto.lat >= sul - folga && ponto.lat <= norte + folga && ponto.lng >= oeste - folga && ponto.lng <= leste + folga;
  };
  const colocarPino = (ponto) => {
    const p = ativos.find((x) => x.id === modoPino);
    if (!p) return;
    if (!dentroDoNucleo(ponto)) { setErro("O ponto ficou fora da área do núcleo. Aproxime o mapa e tente de novo."); return; }
    setErro("");
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.geo = { lat: ponto.lat, lng: ponto.lng, por: usuario.nome, data: new Date().toISOString() }; return d; },
      "Pino do morador definido no mapa", { processoId: p.id, nucleoId: n.id, remessaId: p.remessaId, municipioId: p.municipioId, detalhe: `${p.codigo}: ${coordBR(ponto.lat)}, ${coordBR(ponto.lng)}` });
    setModoPino("");
    setToast(`${p.codigo} marcado no mapa.`);
  };
  const tirarPino = (p) => mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.geo = null; return d; }, "Pino do morador removido", { processoId: p.id, nucleoId: n.id, detalhe: p.codigo });
  const fecharRemocao = () => { if (!removendoGeoRef.current) setRemoverGeo(t => t?.retentar ? {...t,aberto:false} : null); };
  const removerDelimitacao = async () => {
    if (!podeImportar || !removerGeo || removendoGeoRef.current) return;
    const tentativa = removerGeo;
    removendoGeoRef.current=true;setRemovendoGeo(true);
    try {
      if (tentativa.retentar) await tentativa.retentar();
      else await mutar.confirmado(d => {
        const q=d.nucleos.find(x=>x.id===n.id);
        if(!q || JSON.stringify(q.geo)!==tentativa.anterior) throw new Error("O perímetro mudou. Reabra a confirmação antes de remover.");
        q.geo=null;return d;
      },"Delimitação do núcleo removida",{nucleoId:n.id,municipioId:n.municipioId,detalhe:n.codigo+": "+tentativa.arquivo});
      setRemoverGeo(null);setErro("");setToast("Delimitação removida.");
    } catch(e) {
      setRemoverGeo({...tentativa,retentar:e.retentarConfirmacao||tentativa.retentar,erro:e.message||"Não foi possível confirmar a remoção. Tente novamente."});
    } finally { removendoGeoRef.current=false;setRemovendoGeo(false); }
  };
  const pinos = ativos.filter((p) => p.geo).map((p) => ({ id: p.id, lat: p.geo.lat, lng: p.geo.lng, rotulo: p.codigo, titulo: `${p.codigo} ${p.requerente.nome || ""}`.trim(), destacado: false, processo: p }));
  const semPino = ativos.filter((p) => !p.geo);
  const alvo = modoPino ? ativos.find((p) => p.id === modoPino) : null;
  return (
    <div className="flex flex-col gap-3" ref={caixaRef}>
      <ImportadorGeoJSON onMemoriais={()=>ir({pag:"nucleo",id:n.id,aba:"memoriais"})} db={db} n={n} perm={perm} mutar={mutar.confirmado} por={usuario.nome} setToast={setToast} onVer={f=>{setCentro({lng:f.poligono.reduce((s,p)=>s+p[0],0)/f.poligono.length,lat:f.poligono.reduce((s,p)=>s+p[1],0)/f.poligono.length});setZoom(19);}} />
      <Secao titulo="Área do núcleo" nota="Importe o perímetro e confira os contornos antes de salvar. Os pinos identificam os moradores no mapa."
        acao={geo&&<button className="btn btn-sm" onClick={baixarKML}><Download size={13} />Baixar KML</button>}>
        {podeImportar&&<ImportadorPerimetro n={n} podeImportar={podeImportar&&!removendoGeo&&!removerGeo?.retentar} mutar={mutar.confirmado} por={usuario.nome} setToast={setToast} extrairKMZ={extrairKMLdoKMZ} />}
        {geo ? (
          <div className="flex flex-wrap items-center gap-2">
            <Tag tipo="ok"><Check size={12} />{geo.arquivo}</Tag>
            <span className="ajuda" style={{ margin: 0 }}>
              {poligonosParaMapa(geo).length} contorno(s){Number.isFinite(geo.area) ? `, área registrada de ${(geo.area / 10000).toFixed(2).replace(".", ",")} ha` : ""}. Centro em {coordBR(geo.centro.lat)}, {coordBR(geo.centro.lng)}. Enviado por {geo.por} em {dataBR(geo.importadoEm)}.
            </span>
            {podeImportar && <button className="btn-link" style={{ color: "var(--danger)", marginLeft: "auto" }} disabled={removendoGeo||!!removerGeo?.retentar} onClick={() => setRemoverGeo({aberto:true,anterior:JSON.stringify(geo),arquivo:geo.arquivo||n.codigo})}><Trash2 size={13} />Remover delimitação</button>}
          </div>
        ) : <p className="ajuda" style={{ margin: 0 }}>Nenhuma delimitação carregada. Sem ela o mapa abre na região do município e os pinos podem ser marcados assim mesmo.</p>}
        {erro && <div className="msg-erro" role="alert">{erro}</div>}
        {removerGeo?.retentar && !removerGeo.aberto && <div className="msg-erro" role="alert">A remoção da delimitação ainda aguarda confirmação. <button className="btn-link" onClick={()=>setRemoverGeo(t=>({...t,aberto:true}))}>Confirmar remoção pendente</button></div>}
      </Secao>

      <div className="flex flex-wrap items-center gap-2">
        <span className="flex gap-1" role="group" aria-label="Tipo de imagem">
          {Object.entries(CAMADAS).map(([k, c]) => <button key={k} className={`btn btn-sm${camada === k ? " btn-primario" : ""}`} onClick={() => setCamada(k)}>{c.nome}</button>)}
        </span>
        {geo && <button className="btn btn-sm" onClick={() => { setCentro(geo.centro); setZoom(zoomParaLimites(geo.limites, caixaRef.current?.clientWidth || 900, 460)); }}><Search size={13} />Enquadrar o núcleo</button>}
        <span className="ajuda" style={{ margin: 0, marginLeft: "auto" }}>{pinos.length} de {ativos.length} moradores marcados</span>
      </div>

      {alvo && <Aviso tipo="info">Clique no mapa para marcar onde fica {alvo.codigo}, {alvo.requerente.nome || "sem nome"}. <button className="btn-link" onClick={() => setModoPino("")}>Cancelar</button></Aviso>}

      <Mapa centro={centro} zoom={zoom} camada={camada} aneis={poligonosParaMapa(geo)} feicoes={n.levantamentoGeoJSON?.feicoes || []} pinos={pinos} modoPino={!!modoPino}
        onMover={setCentro} onZoom={setZoom} onClicarMapa={colocarPino} onClicarPino={(p) => ir({ pag: "processo", id: p.id })} />

      <Secao titulo="Moradores no mapa" nota="Clique em Marcar e depois no ponto onde fica a unidade. O pino abre a ficha do morador.">
        <div className="rolagem">
          <table className="tab">
            <thead><tr><th>Código</th><th>Morador</th><th>Endereço</th><th>Coordenadas</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {ativos.map((p) => (
                <tr key={p.id}>
                  <td><strong style={{ color: "var(--titulo)" }}>{p.codigo}</strong></td>
                  <td>{p.requerente.nome || <span style={{ color: "var(--muted)" }}>Sem nome</span>}</td>
                  <td>{p.endereco.logradouro || <span style={{ color: "var(--muted)" }}>não informado</span>}{p.endereco.numero ? `, ${p.endereco.numero}` : ""}</td>
                  <td>{p.geo ? <span style={{ whiteSpace: "nowrap" }}>{coordBR(p.geo.lat)}, {coordBR(p.geo.lng)}</span> : <Tag tipo="pend">sem pino</Tag>}</td>
                  <td>
                    <span className="flex gap-1">
                      {p.geo && <button className="btn btn-sm" onClick={() => { setCentro({ lat: p.geo.lat, lng: p.geo.lng }); setZoom(18); }}>Ver</button>}
                      {pode && <button className={`btn btn-sm${modoPino === p.id ? " btn-primario" : ""}`} onClick={() => setModoPino(modoPino === p.id ? "" : p.id)}>{p.geo ? "Mover" : "Marcar"}</button>}
                      {pode && p.geo && <button className="btn-icone" onClick={() => tirarPino(p)} aria-label={`Tirar o pino de ${p.codigo}`}><Trash2 size={13} /></button>}
                    </span>
                  </td>
                </tr>
              ))}
              {!ativos.length && <tr><td colSpan={5} style={{ color: "var(--muted)" }}>Nenhum morador ativo neste núcleo.</td></tr>}
            </tbody>
          </table>
        </div>
        {semPino.length > 0 && <p className="ajuda">Faltam marcar: {semPino.slice(0, 8).map((p) => p.codigo).join(", ")}{semPino.length > 8 ? ` e mais ${semPino.length - 8}` : ""}.</p>}
      </Secao>

      {removerGeo?.aberto && <Modal titulo="Remover a delimitação?" onFechar={fecharRemocao}
        rodape={<><button className="btn" disabled={removendoGeo} onClick={fecharRemocao}>Voltar</button><button className="btn btn-perigo" disabled={removendoGeo} onClick={removerDelimitacao}>{removendoGeo?"Confirmando...":removerGeo.retentar?"Confirmar remoção":"Remover"}</button></>}>
        <p style={{margin:0,color:"var(--muted)"}}>O contorno de {removerGeo.arquivo} sai do mapa. Os pinos dos moradores continuam onde estão.</p>
        {removerGeo.erro && <p className="msg-erro" role="alert">{removerGeo.erro}{removerGeo.retentar?" A remoção ainda aguarda confirmação; tentar novamente verifica a mesma solicitação.":""}</p>}
      </Modal>}
    </div>
  );
}

function AbaMetasNucleo({ db, n, usuario, ir, mutar, setToast }) {
  const [detalhe, setDetalhe] = useState(null);
  const [nova, setNova] = useState(false);
  const [editando, setEditando] = useState(null);
  const gerencia = gerenciaMetas(usuario);
  const hoje = diaCivilEvento(new Date());
  const doNucleo = (db.metas || []).filter((m) => (m.associacao_tipo === "nucleo" && m.associacao_id === n.id) || (m.nucleos || []).includes(n.id)).filter((m) => podeVerMeta(m, usuario));
  return (
    <Secao titulo="Metas" nota="Semana, responsáveis, checklist e aprovação."
      acao={gerencia && <button className="btn btn-sm btn-primario" onClick={() => setNova(true)}><Plus size={14} />Nova meta</button>}>
      {!doNucleo.length && <p className="ajuda" style={{ margin: 0 }}>Nenhuma meta ligada a este processo.</p>}
      <div className="grade-metas">{doNucleo.map((m) => <CartaoMeta key={m.id} db={db} m={m} usuario={usuario} onAbrir={(x) => setDetalhe(x.id)} atrasada={m.prazo && m.prazo < hoje && !["Concluído", "Cancelado"].includes(m.status)} />)}</div>
      {detalhe && <ModalDetalheMeta db={db} metaId={detalhe} usuario={usuario} ir={ir} mutar={mutar} setToast={setToast} onEditar={() => { const m = metaParaEditar(db.metas, detalhe); setDetalhe(null); setEditando(m); }} onFechar={() => setDetalhe(null)} />}
      {editando && <ModalMetaERP db={db} meta={editando} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setEditando(null)} />}
      {nova && <ModalMetaERP db={db} meta={null} prefill={{ associacao_tipo: "nucleo", associacao_id: n.id, setor: "", responsaveis: [] }} usuario={usuario} mutar={mutar} setToast={setToast} onFechar={() => setNova(false)} />}
    </Secao>
  );
}

export { PaginaNucleo };
