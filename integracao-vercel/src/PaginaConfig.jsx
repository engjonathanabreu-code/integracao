import DocumentalChatwootConfig, { administradorDocumental } from "./DocumentalChatwootConfig.jsx";
import PermissoesAtuais from './PermissoesAtuais.jsx';
import { lerTabela as lerTabelaCompartilhada } from './dados-compartilhados.js';
import { compararTextos } from './ordenacao.js';
import { podeSupervisionarAgentes } from './agente-memoria-teste.js';
import { ConfigModeloOficio } from './GeradorOficio.jsx';
import { ModelosTermosMunicipais } from './TermosMunicipais.jsx';
import { RestritoTeste } from './AgentePessoalTeste.jsx';
import EstrategiasAgentes from './EstrategiasAgentes.jsx';
import { permissoes, podeUsarAgentes, SETORES, FUNCOES, setorDoPerfilERP } from './permissoes.js';
import FolhaPonto, { JornadaPonto } from './FolhaPonto.jsx';
import { Lock, Users, KeyRound, Clock, Sparkles, DatabaseZap, HardDriveDownload, ScrollText, Image as ImageIcon, ListTodo, SlidersHorizontal, History, Undo2, Database, ChevronDown, AlertTriangle, ChevronRight, RefreshCw, UserPlus, Pencil, Download, Upload, Copy, Loader2, Check, Plus, GripVertical, ArrowUp, ArrowDown, Trash2, FileText } from "lucide-react";
import ControleAcessos from './ControleAcessos.jsx';
import FichasSemVinculo from './FichasSemVinculo.jsx';
import { podeReligarFicha } from './religar-ficha.js';
import { ETAPAS_PROCESSO } from './processo-etapas.js';
import { acessoCRM } from './crm-regras.js';
import { totalRecusasUsuario } from './recusas-metas.js';
import { MARCADORES_MEMORIAL } from "../memoriais/modeloMemorial.js";
import { encontrarLacunas, REGEX_LACUNA } from './modelos-prf.js';
import { ESTILOS_WORD } from './modelos-html.js';
import { campoConfrontante, SECAO_CONFRONTANTES } from './confrontantes.js';
import { normalizar, ETAPAS } from './requisitos-moradores.js';
import SuporteRemoto, { useAcessoSuporte } from './SuporteRemoto.jsx';
import { validarPacote, importarIntegrado } from './importar-integrado.js';
import { validarRegistro, validarEdicaoPerfil } from './validadores.js';
import { useState, useRef, useEffect } from "react";
import { CHAVE_MODELO_PRF, MAX_ARQUIVO, cabecalhosIA, TOTAL_NUCLEO, SECOES_BASE, secoesOrdenadas, pad2, clone, uid, fmtCPF, dataBR, dataHoraBR, temValor, baixarCSV, armazenamento, escaparHtml, limparHtml, MODELO_PRF_EXEMPLO, catalogoPRF, documentoWord, codigoNorm, gerarPrefixo, IconeEtapa, Tag, Secao, Modal, ModalConfirmar, ListaHistorico, Migalhas, OrigemTags, Aviso, UFS, ConfigRegras, ConfigChecklist, camposComercial, MODELOS_DOC, qualificacaoAdvogado, corpoDoModelo, estaOnline, Presenca, AMBIENTE, ERP_SUPABASE, SETOR_POR_TIPO_ERP, FUNCAO_POR_TIPO_ERP, ConfigRequisitos, ConfigTimbrado, URL_IA_TESTE, gerenciaMetas } from './App.jsx';

const TIPOS_CAMPO = { texto: "Texto", numero: "Número", data: "Data", selecao: "Lista de opções", simnao: "Sim ou não", grupo: "Grupo com subcampos" };

const TIPOS_SUBCAMPO = { texto: "Texto", numero: "Número", data: "Data", selecao: "Lista de opções", simnao: "Sim ou não" };

// Leitura de 11/09/2026 da tabela profiles do "ERP INTEGRAL Interno". Só primeiro nome, inicial, tipo, setor e situação.
const LEITURA_USUARIOS_ERP = [
  { ref: "9b974c8a", nome: "Amanda", tipo: "Administrador", setor: "Administrativo", ativo: true },
  { ref: "a57b024d", nome: "Jeizer A.", tipo: "Administrador", setor: "Administrador", ativo: true },
  { ref: "0f5e3976", nome: "Jonathan A.", tipo: "Administrador", setor: "Administrador", ativo: true },
  { ref: "7752d997", nome: "Josimar", tipo: "Comercial", setor: "Comercial", ativo: true },
  { ref: "20f3a45e", nome: "Marcelo M.", tipo: "Comercial", setor: "Comercial", ativo: true },
  { ref: "949b284a", nome: "Francine", tipo: "Diretor de Projetos", setor: "Projetos", ativo: true },
  { ref: "ffd94207", nome: "Camili", tipo: "Financeiro", setor: "Financeiro", ativo: true },
  { ref: "e56028c3", nome: "Marcos", tipo: "Jurídico", setor: "Jurídico", ativo: true },
  { ref: "df40aef7", nome: "Maria E.", tipo: "Marketing", setor: "Marketing", ativo: true },
  { ref: "16a36d3b", nome: "Matheus", tipo: "Pós-protocolo", setor: "Pós-protocolo", ativo: true },
  { ref: "872b9534", nome: "Adangelo", tipo: "Projetos", setor: "Projetos", ativo: true },
  { ref: "d2eb9f11", nome: "Taina", tipo: "Projetos", setor: "Projetos", ativo: true },
  { ref: "48cc1324", nome: "Vanessa", tipo: "Projetos", setor: "Projetos", ativo: true },
  { ref: "de87242e", nome: "Altair", tipo: "Topografia", setor: "Topografia", ativo: true },
  { ref: "606ed01a", nome: "Ana J.", tipo: "Topografia", setor: "Projetos", ativo: true },
  { ref: "55d27d76", nome: "Jonathan T.", tipo: "Topografia", setor: "Topografia", ativo: false },
];

const MAPA_TIPO_ERP = { Administrador: "diretoria", "Diretor de Projetos": "diretoria", Comercial: "comercial", Topografia: "topografia", Projetos: "projeto", "Pós-protocolo": "posprotocolo", Financeiro: "financeiro", Jurídico: "juridico", Marketing: "consulta" };

const FUNCAO_TIPO_ERP = { Administrador: "Diretor", "Diretor de Projetos": "Diretor", Comercial: "Analista", Topografia: "Técnico", Projetos: "Analista", "Pós-protocolo": "Analista", Financeiro: "Assistente", Jurídico: "Advogado", Marketing: "Assistente" };

/* ---------------- importação do ERP ---------------- */
// Leitura feita em 11/09/2026 no banco "ERP INTEGRAL Interno": processos_kanban (núcleos) e fin_receb_municipios (prefixos)
// (processos_kanban e fin_receb_municipios). Amostra de 9 municípios para o protótipo. Nenhum dado pessoal.
const LEITURA_ERP = {
  data: "2026-09-11",
  resumo: { nucleos: 474, municipios: 35, municipiosComPrefixo: 14 },
  municipios: [
    { nome: "Agrolandia", uf: "SC", prefixo: "", fontes: ["ERP"], nucleos: ["Agrolandia 04", "Agrolandia 05 - AGR02_05", "Agrolandia 05 - AGR05_01"] },
    { nome: "Araranguá", uf: "SC", prefixo: "", fontes: ["ERP"], nucleos: ["Araranguá 01 - ARG01_01", "Araranguá 01 - ARG01_02"] },
    { nome: "Aurora", uf: "SC", prefixo: "AUR", fontes: ["ERP"], nucleos: ["Aurora 01 - AUR01_01", "Aurora 01 - AUR01_02", "Aurora 02 - AUR02_01"] },
    { nome: "Benedito Novo", uf: "SC", prefixo: "BDN", fontes: ["ERP"], nucleos: ["Benedito Novo 01"] },
    { nome: "Camboriú", uf: "SC", prefixo: "", fontes: ["ERP"], nucleos: ["Camboriú - CAM01_01"] },
    { nome: "Ibirama", uf: "SC", prefixo: "IBI", fontes: ["ERP"], nucleos: ["Ibirama 1 (Ponto Chic) - NUI01", "Ibirama 10 - NUI10_01", "Ibirama 2 (Dalbérgia) - NUI01", "Ibirama 2 (Dalbérgia) - NUI02", "Ibirama 2 (Dalbérgia) - NUI03", "Ibirama 2 (Dalbérgia) - NUI04", "Ibirama 2 (Dalbérgia) - NUI05", "Ibirama 2 (Dalbérgia) - NUI06", "Ibirama 2 (Dalbérgia) - NUI07", "Ibirama 2 (Dalbérgia) - NUI09", "Ibirama 2 (Dalbérgia) - NUI10", "Ibirama 2 (Dalbérgia) - NUI11", "Ibirama 2 (Dalbérgia) - NUI12", "Ibirama 2 (Dalbérgia) - NUI13", "Ibirama 2 (Dalbérgia) - NUI14", "Ibirama 2 (Dalbérgia) - NUI15", "Ibirama 2 (Dalbérgia) - NUI16", "Ibirama 2 (Dalbérgia) - NUI17", "Ibirama 2 (Dalbérgia) - NUI18", "Ibirama 2 (Dalbérgia) - NUI19", "Ibirama 3 - NUI03_01", "Ibirama 4 - NUI04_01", "Ibirama 4 - NUI04_02", "Ibirama 5 - NUI05_01", "Ibirama 6 - NUI06_01", "Ibirama 6 - NUI06_02", "Ibirama 6 - NUI06_03", "Ibirama 7", "Ibirama 8 - NUI08_01", "Ibirama 8 - NUI08_02", "Ibirama 9 - NUI09_01"] },
    { nome: "Navegantes", uf: "SC", prefixo: "", fontes: ["ERP"], nucleos: ["Navegantes 1 - NNAV01_03", "Navegantes 2 - NNAV01_01", "Navegantes 2 - NNAV01_02", "Navegantes 3 - NNAV03_01", "Navegantes 4 - NUI04_01", "Navegantes 5 - NNAV05_01", "Navegantes 6 - NNAV06_01", "Navegantes 7 - NNAV07_01", "Navegantes 8 - NNAV08_01"] },
    { nome: "Rodeio", uf: "SC", prefixo: "", fontes: ["ERP"], nucleos: ["Rodeio 2"] },
    { nome: "Vitor Meireles", uf: "SC", prefixo: "VIT", fontes: ["ERP"], nucleos: ["Revisão do ETSA e Plano de Contingência - Vitor Meireles", "Vitor Meireles 1 - NUI_001", "Vitor Meireles 2 - NUI_001", "Vitor Meireles 2 - NUI_002", "Vitor Meireles 2 - NUI_004", "Vitor Meireles 2 - NUI_01", "Vitor Meireles 3 - NVIT03_01", "Vitor Meireles 4 - NVIT04_01", "Vitor Meireles 4 - NVIT04_02", "Vitor Meireles 4 - NVIT04_03", "Vitor Meireles 4 - NVIT04_04", "Vitor Meireles 4 - NVIT04_05"] },
  ],
};

function interpretarNomeERP(nomeOriginal, cidade) {
  const texto = String(nomeOriginal).trim();
  const avisos = [];
  if (/\b(etsa|contingencia|revisao|diagnostico)\b/.test(normalizar(texto))) {
    return { numero: null, titulo: "", codigo: "", avisos: [{ texto: "Parece um projeto técnico, não um núcleo", grave: true }], naoNucleo: true };
  }
  const idx = texto.lastIndexOf(" - ");
  const cabeca = idx >= 0 ? texto.slice(0, idx).trim() : texto;
  const codigo = idx >= 0 ? texto.slice(idx + 3).trim() : "";
  let numero = null; let titulo = "";
  const m = cabeca.match(/^(.*?)\s+(\d{1,3})\s*(?:\((.+)\))?$/);
  if (m && normalizar(m[1]) === normalizar(cidade)) { numero = parseInt(m[2], 10); titulo = (m[3] || "").trim(); }
  else if (normalizar(cabeca) !== normalizar(cidade)) avisos.push({ texto: "Nome fora do padrão \"Município nº - código\"", grave: true });
  if (numero === null) avisos.push({ texto: "Sem número de remessa no nome", grave: false });
  const cm = codigo.match(/(\d{2})_\d+$/);
  if (cm && numero !== null && parseInt(cm[1], 10) !== numero) avisos.push({ texto: `Código sugere a remessa ${cm[1]}`, grave: true });
  if (!codigo) avisos.push(numero !== null ? { texto: "Sem código de núcleo: cria só a remessa", grave: false } : { texto: "Sem código de núcleo", grave: true });
  return { numero, titulo, codigo, avisos, naoNucleo: false };
}

function montarPlano(db, leitura, criarRemessas) {
  return leitura.municipios.map((lm) => {
    const chaveM = `${normalizar(lm.nome)}|${lm.uf}`;
    const existente = db.municipios.find((m) => normalizar(m.nome) === normalizar(lm.nome) && m.uf === lm.uf) || null;
    const vistos = {};
    const nucleos = lm.nucleos.map((nomeOriginal) => {
      const it = interpretarNomeERP(nomeOriginal, lm.nome);
      const avisos = [...it.avisos];
      const remessaNumero = criarRemessas ? it.numero : null;
      const remessaExistente = existente && remessaNumero !== null ? db.remessas.find((r) => r.municipioId === existente.id && r.numero === remessaNumero) || null : null;
      const soRemessa = !it.codigo && it.numero !== null && !it.naoNucleo;
      let existenteN = null;
      if (existente && it.codigo) {
        existenteN = db.nucleos.find((n) => n.externo?.erp === nomeOriginal || n.externo?.crm === nomeOriginal)
          || db.nucleos.find((n) => n.municipioId === existente.id && codigoNorm(n.codigo) === codigoNorm(it.codigo) && (n.remessaId || null) === (remessaExistente ? remessaExistente.id : null))
          || null;
      }
      if (it.codigo && !it.naoNucleo) {
        const grupo = `${remessaNumero ?? "sem"}|${codigoNorm(it.codigo)}`;
        if (vistos[grupo]) avisos.push({ texto: `Possível duplicado de ${vistos[grupo]}`, grave: true }); else vistos[grupo] = it.codigo;
      }
      let status;
      if (it.naoNucleo) status = "ignorar";
      else if (soRemessa) status = !criarRemessas ? "ignorar" : remessaExistente ? "existe" : "remessa";
      else if (!it.codigo) status = "ignorar";
      else status = existenteN ? "existe" : "novo";
      return { chave: `${chaveM}|${nomeOriginal}`, nomeOriginal, numero: it.numero, titulo: it.titulo, codigo: it.codigo, naoNucleo: it.naoNucleo, avisos, remessaNumero, remessaExistente, existenteN, soRemessa, status };
    });
    return { chave: chaveM, nome: lm.nome, uf: lm.uf, prefixo: lm.prefixo || "", fontes: lm.fontes, existente, nucleos };
  });
}

const selecionavel = (n) => n.status === "novo" || n.status === "remessa";

const marcadoPorPadrao = (n) => selecionavel(n) && !n.avisos.some((a) => a.grave);

function contarImportacao(plano, selMun, selNuc) {
  let municipios = 0; let nucleos = 0; const remessas = new Set();
  plano.forEach((pm) => {
    const munOk = pm.existente || selMun[pm.chave];
    if (!pm.existente && selMun[pm.chave]) municipios++;
    if (!munOk) return;
    pm.nucleos.forEach((n) => {
      if (!selNuc[n.chave] || !selecionavel(n)) return;
      if (n.status === "novo") nucleos++;
      if (n.remessaNumero !== null && !n.remessaExistente) remessas.add(`${pm.chave}|${n.remessaNumero}`);
    });
  });
  return { municipios, nucleos, remessas: remessas.size };
}

function aplicarImportacao(d, plano, selMun, selNuc) {
  const agora = new Date().toISOString();
  plano.forEach((pm) => {
    let mun = pm.existente ? d.municipios.find((m) => m.id === pm.existente.id) : null;
    if (!mun) {
      if (!selMun[pm.chave]) return;
      mun = { id: uid("m"), nome: pm.nome, uf: pm.uf, prefixo: pm.prefixo || gerarPrefixo(pm.nome, new Set(d.municipios.map((x) => x.prefixo).filter(Boolean))), origem: [...pm.fontes], criado: agora };
      d.municipios.push(mun);
    } else {
      if (!mun.prefixo && pm.prefixo) mun.prefixo = pm.prefixo;
      mun.origem = Array.from(new Set([...(mun.origem || []), ...pm.fontes]));
    }
    pm.nucleos.filter((n) => selNuc[n.chave] && selecionavel(n)).forEach((n) => {
      let r = null;
      if (n.remessaNumero !== null) {
        r = d.remessas.find((x) => x.municipioId === mun.id && x.numero === n.remessaNumero) || null;
        if (!r) { r = { id: uid("r"), municipioId: mun.id, numero: n.remessaNumero, titulo: n.titulo, criada: agora.slice(0, 10), origem: ["ERP"] }; d.remessas.push(r); }
        else if (!r.titulo && n.titulo) r.titulo = n.titulo;
      }
      if (n.status !== "novo") return;
      d.nucleos.push({ id: uid("n"), municipioId: mun.id, remessaId: r ? r.id : null, codigo: n.codigo, nome: "", analiseMatricula: "Pendente", ambiental: "Pendente", risco: "Em análise", responsavel: "", etapa: 0, campos: {}, checks: {}, criterio: { salarioMinimo: "", rendaMaxima: "" }, origem: [...pm.fontes], externo: { erp: n.nomeOriginal } });
    });
  });
  return d;
}

/* ---------------- importação ---------------- */
function PaginaImportar({ db, ir, mutar, setToast, embutido = false }) {
  const [criarRemessas, setCriarRemessas] = useState(true);
  const plano = montarPlano(db, LEITURA_ERP, criarRemessas);
  const [selMun, setSelMun] = useState(() => Object.fromEntries(plano.map((pm) => [pm.chave, !pm.existente])));
  const [selNuc, setSelNuc] = useState(() => Object.fromEntries(plano.flatMap((pm) => pm.nucleos.map((n) => [n.chave, marcadoPorPadrao(n)]))));
  const [abertos, setAbertos] = useState({});
  const [confirmar, setConfirmar] = useState(false);
  const cont = contarImportacao(plano, selMun, selNuc);
  const nadaMarcado = !cont.municipios && !cont.nucleos && !cont.remessas;
  const trocarOpcao = (v) => {
    setCriarRemessas(v);
    const novo = montarPlano(db, LEITURA_ERP, v);
    setSelNuc(Object.fromEntries(novo.flatMap((pm) => pm.nucleos.map((n) => [n.chave, marcadoPorPadrao(n)]))));
  };
  const importar = () => {
    const detalhe = `${cont.municipios} municípios, ${cont.remessas} remessas e ${cont.nucleos} núcleos`;
    mutar((d) => aplicarImportacao(d, plano, selMun, selNuc), "Importação do ERP", { detalhe: `${detalhe} (leitura de ${dataBR(LEITURA_ERP.data)})` });
    setConfirmar(false);
    setToast(`Importado: ${detalhe}.`);
    ir({ pag: "municipios" });
  };
  const situacaoTag = (n) => ({ novo: <Tag tipo="ok">Novo núcleo</Tag>, remessa: <Tag tipo="neutra">Só remessa</Tag>, existe: <Tag>Já cadastrado</Tag>, ignorar: <Tag tipo="bloq">Não importar</Tag> })[n.status];
  return (
    <div className={embutido ? "" : "contem"} style={{ paddingBottom: 130 }}>
      {!embutido && <Migalhas itens={[{ rotulo: "Municípios", rota: { pag: "municipios" } }, { rotulo: "Importar do ERP" }]} ir={ir} />}
      <div className="card flex flex-wrap items-center justify-between gap-3" style={{ padding: "16px 18px", marginBottom: 14 }}>
        <div style={{ maxWidth: "70ch" }}>
          <div className="flex items-center gap-2" style={{ fontWeight: 700, color: "var(--titulo)", fontSize: 16 }}><Database size={17} />Importar do ERP Integral</div>
          <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>Traz os municípios e núcleos que já existem no ERP. É só leitura: nada muda no ERP. Itens já cadastrados aqui são reconhecidos e não duplicam.</p>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: "var(--primary)" }}>{LEITURA_ERP.resumo.nucleos} núcleos</div>
          <div className="ajuda" style={{ margin: 0 }}>em {LEITURA_ERP.resumo.municipios} municípios no kanban de processos; {LEITURA_ERP.resumo.municipiosComPrefixo} com prefixo no financeiro</div>
        </div>
      </div>
      <Aviso tipo="info">Protótipo: amostra de {LEITURA_ERP.municipios.length} municípios lida em {dataBR(LEITURA_ERP.data)}. Na versão final a leitura é feita na hora, com todos os registros.</Aviso>

      <div className="card flex flex-wrap items-center justify-between gap-3" style={{ padding: "14px 18px", margin: "14px 0" }}>
        <label className="flex items-center gap-3" style={{ maxWidth: "75ch" }}>
          <span className="chave"><input type="checkbox" checked={criarRemessas} onChange={(e) => trocarOpcao(e.target.checked)} /><span /></span>
          <span><strong style={{ color: "var(--titulo)" }}>Criar remessas a partir do nome do núcleo</strong><span className="ajuda" style={{ display: "block", margin: 0 }}>"Ibirama 2 (Dalbérgia) - NUI03" vira o núcleo NUI03 dentro de Ibirama 02, Dalbérgia. Desligado, todos os núcleos entram direto no município, sem remessa.</span></span>
        </label>
        <span className="flex gap-2">
          <button className="btn btn-sm" onClick={() => setAbertos(Object.fromEntries(plano.map((pm) => [pm.chave, true])))}><ChevronDown size={14} />Abrir todos</button>
          <button className="btn btn-sm" onClick={() => setAbertos({})}>Fechar todos</button>
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {plano.map((pm) => {
          const novos = pm.nucleos.filter((n) => n.status === "novo").length;
          const existentes = pm.nucleos.filter((n) => n.status === "existe").length;
          const graves = pm.nucleos.filter((n) => n.avisos.some((a) => a.grave)).length;
          const remNovas = new Set(pm.nucleos.filter((n) => selecionavel(n) && n.remessaNumero !== null && !n.remessaExistente).map((n) => n.remessaNumero)).size;
          const munAtivo = pm.existente || selMun[pm.chave];
          const aberto = !!abertos[pm.chave];
          return (
            <div key={pm.chave} className="card" style={{ padding: 0, overflow: "hidden" }}>
              <div className="flex flex-wrap items-center gap-3" style={{ padding: "12px 16px" }}>
                {pm.existente ? <Tag>Já cadastrado</Tag> : (
                  <label className="flex items-center gap-2"><input type="checkbox" checked={!!selMun[pm.chave]} onChange={() => setSelMun((s) => ({ ...s, [pm.chave]: !s[pm.chave] }))} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} /><span className="sr-only">Importar {pm.nome}</span><Tag tipo="ok">Novo município</Tag></label>
                )}
                <div style={{ flex: "1 1 200px" }}>
                  <strong style={{ color: "var(--titulo)", fontSize: 15.5 }}>{pm.nome}/{pm.uf}</strong>
                  {pm.existente && normalizar(pm.existente.nome) === normalizar(pm.nome) && pm.existente.nome !== pm.nome && <span className="ajuda" style={{ margin: "0 0 0 8px" }}>reconhecido como {pm.existente.nome}</span>}
                  <div className="ajuda" style={{ margin: 0 }}>{novos} núcleos novos, {existentes} já cadastrados{criarRemessas ? `, ${remNovas} remessas novas` : ""}{pm.prefixo ? `. Prefixo ${pm.prefixo} (ERP)` : ""}</div>
                </div>
                {graves > 0 && <Tag tipo="pend"><AlertTriangle size={12} />{graves} para revisar</Tag>}
                <OrigemTags origem={pm.fontes} />
                <button className="btn-icone" onClick={() => setAbertos((a) => ({ ...a, [pm.chave]: !a[pm.chave] }))} aria-expanded={aberto} aria-label={`${aberto ? "Fechar" : "Abrir"} núcleos de ${pm.nome}`}>{aberto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
              </div>
              {aberto && (
                <div className="rolagem" style={{ borderTop: "1px solid var(--line)" }}>
                  <table className="tab">
                    <thead><tr><th style={{ width: 36 }}><span className="sr-only">Importar</span></th><th>Nome no ERP</th><th>Vai para</th><th>Código</th><th>Situação</th><th>Avisos</th></tr></thead>
                    <tbody>
                      {pm.nucleos.map((n) => (
                        <tr key={n.chave} style={n.avisos.some((a) => a.grave) && selecionavel(n) ? { background: "var(--warning-bg)" } : undefined}>
                          <td><input type="checkbox" checked={selecionavel(n) && !!selNuc[n.chave]} disabled={!selecionavel(n) || !munAtivo} onChange={() => setSelNuc((s) => ({ ...s, [n.chave]: !s[n.chave] }))} aria-label={`Importar ${n.nomeOriginal}`} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} /></td>
                          <td>{n.nomeOriginal}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{n.naoNucleo ? "—" : n.remessaNumero !== null ? <>{pm.nome} {pad2(n.remessaNumero)}{n.titulo ? `, ${n.titulo}` : ""}{!n.remessaExistente && selecionavel(n) && <span className="ajuda" style={{ margin: "0 0 0 6px" }}>(nova)</span>}</> : <span style={{ color: "var(--muted)" }}>Direto no município</span>}</td>
                          <td>{n.codigo || "—"}</td>
                          <td>{situacaoTag(n)}</td>
                          <td>{n.avisos.map((a) => <div key={a.texto} style={{ fontSize: 13, color: a.grave ? "var(--warning)" : "var(--muted)" }}>{a.texto}</div>)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="barra-salvar">
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ maxWidth: 1320, margin: "0 auto", padding: "12px 26px" }}>
          <span>{nadaMarcado ? "Nada marcado para importar." : `Marcado: ${cont.municipios} municípios, ${cont.remessas} remessas e ${cont.nucleos} núcleos.`} Itens com aviso ficam desmarcados até você revisar.</span>
          <button className="btn btn-primario" style={{ background: "var(--primary-3)", borderColor: "var(--primary-3)" }} disabled={nadaMarcado} onClick={() => setConfirmar(true)}><DatabaseZap size={16} />Importar</button>
        </div>
      </div>
      {confirmar && (
        <Modal titulo="Confirmar importação" onFechar={() => setConfirmar(false)} rodape={<><button className="btn" onClick={() => setConfirmar(false)}>Voltar</button><button className="btn btn-primario" onClick={importar}>Importar agora</button></>}>
          <p style={{ margin: "0 0 8px" }}>Serão criados {cont.municipios} municípios, {cont.remessas} remessas e {cont.nucleos} núcleos.</p>
          <p className="ajuda" style={{ margin: 0 }}>Clientes não são importados nesta etapa. Núcleos importados entram na etapa Documental, sem teto de renda; complete depois em cada núcleo. A importação fica no histórico.</p>
        </Modal>
      )}
    </div>
  );
}

function EditorCampo({ inicial, secoes, emUso, onSalvar, onFechar }) {
  const [c, setC] = useState(() => ({ ...clone(inicial), opcoesTxt: (inicial.opcoes || []).join("\n"), subcampos: (inicial.subcampos || []).map((s) => ({ ...s, opcoesTxt: (s.opcoes || []).join(", ") })) }));
  const set = (k, v) => setC((x) => ({ ...x, [k]: v }));
  const setSub = (i, k, v) => setC((x) => ({ ...x, subcampos: x.subcampos.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));
  const opcoes = c.opcoesTxt.split("\n").map((s) => s.trim()).filter(Boolean);
  const erros = [];
  if (c.rotulo.trim().length < 2) erros.push("Dê um nome ao campo");
  if (c.tipo === "selecao" && opcoes.length < 2) erros.push("A lista precisa de pelo menos 2 opções");
  if (c.tipo === "grupo") {
    if (!c.subcampos.length) erros.push("Adicione pelo menos um subcampo");
    c.subcampos.forEach((s, i) => {
      if (s.rotulo.trim().length < 2) erros.push(`Dê nome ao subcampo ${i + 1}`);
      if (s.tipo === "selecao" && s.opcoesTxt.split(",").map((x) => x.trim()).filter(Boolean).length < 2) erros.push(`Subcampo ${i + 1} precisa de 2 opções separadas por vírgula`);
    });
  }
  const salvar = () => {
    const { opcoesTxt, ...resto } = c;
    onSalvar({
      ...resto, rotulo: c.rotulo.trim(), ajuda: (c.ajuda || "").trim(),
      opcoes: c.tipo === "selecao" ? opcoes : [],
      repetir: c.tipo === "grupo" ? !!c.repetir : false,
      subcampos: c.tipo === "grupo" ? c.subcampos.map(({ opcoesTxt: ot, ...s }) => ({ ...s, rotulo: s.rotulo.trim(), opcoes: s.tipo === "selecao" ? ot.split(",").map((x) => x.trim()).filter(Boolean) : [] })) : [],
    });
  };
  return (
    <Modal titulo={inicial.rotulo ? "Editar campo" : "Novo campo"} largura={640} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={erros.length > 0} onClick={salvar}>Salvar campo</button></>}>
      <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div>
          <label className="rot" htmlFor="cnome">Nome do campo</label>
          <input id="cnome" className="inp" value={c.rotulo} onChange={(e) => set("rotulo", e.target.value)} placeholder="Ex.: Tempo de moradia" />
        </div>
        <div>
          <label className="rot" htmlFor="csecao">Seção do cadastro</label>
          <select id="csecao" className="inp" value={c.secao} onChange={(e) => set("secao", e.target.value)}>{secoes.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
        </div>
        <div>
          <label className="rot" htmlFor="ctipo">Tipo</label>
          <select id="ctipo" className="inp" value={c.tipo} disabled={emUso > 0} onChange={(e) => set("tipo", e.target.value)}>{Object.entries(TIPOS_CAMPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {emUso > 0 && <div className="ajuda">Tipo travado: {emUso} {emUso === 1 ? "processo já tem" : "processos já têm"} valor neste campo.</div>}
        </div>
        <div>
          <label className="rot" htmlFor="cobrig">Obrigatório para concluir a etapa</label>
          <select id="cobrig" className="inp" value={c.obrigatorioEtapa} onChange={(e) => set("obrigatorioEtapa", e.target.value)}>
            <option value="">Não é obrigatório</option>
            {ETAPAS.map((e) => <option key={e.id} value={e.id}>{e.completo}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="rot" htmlFor="cajuda">Texto de ajuda (opcional)</label>
          <input id="cajuda" className="inp" value={c.ajuda || ""} onChange={(e) => set("ajuda", e.target.value)} placeholder="Aparece abaixo do campo" />
        </div>
        {c.tipo === "selecao" && (
          <div style={{ gridColumn: "1 / -1" }}>
            <label className="rot" htmlFor="cops">Opções, uma por linha</label>
            <textarea id="cops" className="inp" rows={4} value={c.opcoesTxt} onChange={(e) => set("opcoesTxt", e.target.value)} />
          </div>
        )}
      </div>
      {c.tipo === "grupo" && (
        <div style={{ marginTop: 16 }}>
          <label className="flex items-center gap-2" style={{ marginBottom: 12 }}><span className="chave"><input type="checkbox" checked={!!c.repetir} onChange={(e) => set("repetir", e.target.checked)} /><span /></span>Permitir várias linhas (ex.: lista de moradores ou edificações)</label>
          <span className="rot">Subcampos</span>
          {c.subcampos.map((s, i) => (
            <div key={s.id} className="flex flex-wrap items-end gap-2" style={{ padding: "10px 0", borderTop: "1px solid var(--line2)" }}>
              <div style={{ flex: "2 1 180px" }}><label className="rot" htmlFor={`sn${i}`}>Nome</label><input id={`sn${i}`} className="inp" value={s.rotulo} onChange={(e) => setSub(i, "rotulo", e.target.value)} /></div>
              <div style={{ flex: "1 1 140px" }}><label className="rot" htmlFor={`st${i}`}>Tipo</label><select id={`st${i}`} className="inp" value={s.tipo} onChange={(e) => setSub(i, "tipo", e.target.value)}>{Object.entries(TIPOS_SUBCAMPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              {s.tipo === "selecao" && <div style={{ flex: "2 1 200px" }}><label className="rot" htmlFor={`so${i}`}>Opções, separadas por vírgula</label><input id={`so${i}`} className="inp" value={s.opcoesTxt} onChange={(e) => setSub(i, "opcoesTxt", e.target.value)} /></div>}
              <div className="flex gap-1">
                <button className="btn-icone" style={{ height: 38, width: 34 }} disabled={i === 0} onClick={() => setC((x) => { const l = [...x.subcampos]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; return { ...x, subcampos: l }; })} aria-label="Subir subcampo"><ArrowUp size={14} /></button>
                <button className="btn-icone" style={{ height: 38, width: 34 }} disabled={i === c.subcampos.length - 1} onClick={() => setC((x) => { const l = [...x.subcampos]; [l[i + 1], l[i]] = [l[i], l[i + 1]]; return { ...x, subcampos: l }; })} aria-label="Descer subcampo"><ArrowDown size={14} /></button>
                <button className="btn-icone" style={{ height: 38, width: 34, color: "var(--danger)" }} onClick={() => setC((x) => ({ ...x, subcampos: x.subcampos.filter((_, j) => j !== i) }))} aria-label="Remover subcampo"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setC((x) => ({ ...x, subcampos: [...x.subcampos, { id: uid("s"), rotulo: "", tipo: "texto", opcoes: [], opcoesTxt: "" }] }))}><Plus size={14} />Adicionar subcampo</button>
        </div>
      )}
      {erros.length > 0 && <div className="msg-erro" style={{ marginTop: 12 }}>{erros.join(". ")}.</div>}
    </Modal>
  );
}

function ConfigCampos({ db, mutar, setToast }) {
  const [editando, setEditando] = useState(null);
  const [secaoEditando, setSecaoEditando] = useState(null);
  const [excluir, setExcluir] = useState(null);
  const campos = db.campos || { secoes: [], lista: [] };
  const secoes = secoesOrdenadas(campos);
  const [arrastando, setArrastandoEstado] = useState(null);
  const [alvo, setAlvoEstado] = useState(null);
  const arrastandoRef = useRef(null);
  const alvoRef = useRef(null);
  const setArrastando = (v) => { arrastandoRef.current = v; setArrastandoEstado(v); };
  const setAlvo = (v) => { alvoRef.current = v; setAlvoEstado(v); };
  const gravarOrdem = (ids) => mutar((d) => { d.campos.ordem = ids; return d; }, "Ordem das seções do cadastro alterada", { detalhe: ids.map((id) => secoes.find((x) => x.id === id)?.nome).join(" > ") });
  const moverSecao = (sec, dir) => {
    const ids = secoes.map((x) => x.id); const i = ids.indexOf(sec.id); const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    gravarOrdem(ids); setToast(`${sec.nome} agora é a seção ${j + 1} do cadastro.`);
  };
  const soltar = () => {
    const origem = arrastandoRef.current; const destino = alvoRef.current;
    if (origem && destino && origem !== destino.id) {
      const atual = secoes.map((x) => x.id);
      const ids = atual.filter((id) => id !== origem);
      let pos = ids.indexOf(destino.id); if (!destino.antes) pos += 1;
      ids.splice(pos, 0, origem);
      if (ids.join() !== atual.join()) { gravarOrdem(ids); setToast("Ordem das seções salva. A aba Cadastro já segue a nova ordem."); }
    }
    setArrastando(null); setAlvo(null);
  };
  const usoDe = (id) => db.processos.filter((p) => temValor(p.extras?.[id])).length;
  const salvarCampo = (c) => {
    const existe = campos.lista.some((x) => x.id === c.id);
    mutar((d) => { d.campos.lista = existe ? d.campos.lista.map((x) => (x.id === c.id ? c : x)) : [...d.campos.lista, c]; return d; }, existe ? "Campo do cadastro alterado" : "Campo do cadastro criado", { detalhe: c.rotulo });
    setEditando(null); setToast("Campo salvo. Ele já aparece na aba Cadastro dos processos.");
  };
  const mover = (c, dir) => mutar((d) => {
    const lista = d.campos.lista;
    const idx = lista.findIndex((x) => x.id === c.id);
    const mesmos = lista.map((x, i) => ({ x, i })).filter((o) => o.x.secao === c.secao);
    const pos = mesmos.findIndex((o) => o.i === idx);
    const alvo = mesmos[pos + dir];
    if (alvo) [lista[idx], lista[alvo.i]] = [lista[alvo.i], lista[idx]];
    return d;
  }, "Ordem dos campos alterada", { detalhe: c.rotulo });
  const alternar = (c) => mutar((d) => { d.campos.lista = d.campos.lista.map((x) => (x.id === c.id ? { ...x, ativo: !x.ativo } : x)); return d; }, c.ativo ? "Campo desativado" : "Campo ativado", { detalhe: c.rotulo });
  const salvarSecao = (s) => {
    const existe = campos.secoes.some((x) => x.id === s.id);
    mutar((d) => { d.campos.secoes = existe ? d.campos.secoes.map((x) => (x.id === s.id ? s : x)) : [...d.campos.secoes, s]; return d; }, existe ? "Seção do cadastro alterada" : "Seção do cadastro criada", { detalhe: s.nome });
    setSecaoEditando(null); setToast("Seção salva.");
  };
  const descricao = (c) => {
    if (c.tipo === "selecao") return `${TIPOS_CAMPO.selecao}: ${c.opcoes.join(", ")}`;
    if (c.tipo === "grupo") return `${c.repetir ? "Grupo com várias linhas" : "Grupo"}: ${c.subcampos.map((s) => s.rotulo).join(", ")}`;
    return TIPOS_CAMPO[c.tipo];
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="card flex flex-wrap items-center justify-between gap-3" style={{ padding: "14px 18px" }}>
        <p style={{ margin: 0, color: "var(--muted)", maxWidth: "70ch" }}>Campos criados aqui aparecem na aba Cadastro de todos os clientes. Arraste as seções pela alça para mudar a ordem: a ordem desta tela é a ordem do cadastro.</p>
        <div className="flex gap-2">
          <button className="btn" onClick={() => setSecaoEditando({ id: uid("sec"), nome: "", setor: "comercial" })}><Plus size={15} />Nova seção</button>
          <button className="btn btn-primario" onClick={() => setEditando({ id: uid("cp"), secao: "requerente", rotulo: "", tipo: "texto", opcoes: [], ajuda: "", obrigatorioEtapa: "", repetir: false, subcampos: [], ativo: true })}><Plus size={15} />Novo campo</button>
        </div>
      </div>
      {secoes.map((sec, idx) => {
        const lista = campos.lista.filter((c) => c.secao === sec.id && !campoConfrontante(c.id));
        const personalizada = !SECOES_BASE.some((b) => b.id === sec.id);
        const classe = `secao-ordenavel${arrastando === sec.id ? " arrastando" : ""}${alvo && alvo.id === sec.id && arrastando && arrastando !== sec.id ? (alvo.antes ? " alvo-antes" : " alvo-depois") : ""}`;
        return (
          <div key={sec.id} className={classe} draggable
            onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", sec.id); } catch (err) { /* navegador sem suporte */ } setArrastando(sec.id); }}
            onDragOver={(e) => { if (!arrastandoRef.current) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; const r = e.currentTarget.getBoundingClientRect(); const antes = e.clientY < r.top + r.height / 2; const atualAlvo = alvoRef.current; if (!atualAlvo || atualAlvo.id !== sec.id || atualAlvo.antes !== antes) setAlvo({ id: sec.id, antes }); }}
            onDrop={(e) => { e.preventDefault(); soltar(); }}
            onDragEnd={() => { setArrastando(null); setAlvo(null); }}>
            <Secao titulo={<span className="flex items-center gap-2"><span className="alca" title="Arraste para mudar a ordem" aria-hidden="true"><GripVertical size={18} /></span><span className="ordem-secao" aria-label={`Posição ${idx + 1}`}>{idx + 1}</span>{sec.nome}</span>}
              nota={personalizada ? `Seção criada. Setor que edita: ${SETORES[sec.setor]?.nome || "Diretoria"}.` : "Seção padrão. Os campos fixos continuam; aqui ficam os campos adicionados."}
              acao={
                <div className="flex gap-1 flex-wrap">
                  <button className="btn-icone" disabled={idx === 0} onClick={() => moverSecao(sec, -1)} aria-label={`Subir a seção ${sec.nome}`} title="Subir seção"><ArrowUp size={14} /></button>
                  <button className="btn-icone" disabled={idx === secoes.length - 1} onClick={() => moverSecao(sec, 1)} aria-label={`Descer a seção ${sec.nome}`} title="Descer seção"><ArrowDown size={14} /></button>
                  {personalizada && <button className="btn btn-sm" onClick={() => setSecaoEditando(clone(sec))}><Pencil size={13} />Editar seção</button>}
                  {personalizada && <button className="btn btn-sm btn-perigo" disabled={lista.length > 0} title={lista.length ? "Mova ou exclua os campos antes" : ""} onClick={() => mutar((d) => { d.campos.secoes = d.campos.secoes.filter((x) => x.id !== sec.id); d.campos.ordem = (d.campos.ordem || []).filter((x) => x !== sec.id); return d; }, "Seção do cadastro excluída", { detalhe: sec.nome })}><Trash2 size={13} />Excluir</button>}
                </div>
              }>
            {sec.id === SECAO_CONFRONTANTES.id && <p className="ajuda">Frente, Fundo, Lado Direito e Lado Esquerdo são campos fixos, obrigatórios na Topografia e disponíveis no Campo offline. Os valores anteriores foram preservados.</p>}
            {!lista.length && sec.id !== SECAO_CONFRONTANTES.id && <p className="ajuda" style={{ margin: 0 }}>Nenhum campo adicionado nesta seção.</p>}
            {lista.map((c, i) => {
              const uso = usoDe(c.id);
              return (
                <div key={c.id} className="flex flex-wrap items-start gap-3" style={{ padding: "11px 0", borderTop: "1px solid var(--line2)", opacity: c.ativo ? 1 : 0.6 }}>
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong style={{ color: "var(--titulo)" }}>{c.rotulo}</strong>
                      {c.obrigatorioEtapa && <Tag tipo="pend">Obrigatório em {ETAPAS.find((e) => e.id === c.obrigatorioEtapa)?.nome}</Tag>}
                      {!c.ativo && <Tag>Desativado</Tag>}
                    </div>
                    <div style={{ color: "var(--muted)", fontSize: 13.5 }}>{descricao(c)}</div>
                    <div className="ajuda" style={{ margin: 0 }}>{uso ? `Preenchido em ${uso} ${uso === 1 ? "processo" : "processos"}` : "Ainda sem valores"}</div>
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    <button className="btn-icone" disabled={i === 0} onClick={() => mover(c, -1)} aria-label={`Subir ${c.rotulo}`}><ArrowUp size={14} /></button>
                    <button className="btn-icone" disabled={i === lista.length - 1} onClick={() => mover(c, 1)} aria-label={`Descer ${c.rotulo}`}><ArrowDown size={14} /></button>
                    <button className="btn btn-sm" onClick={() => setEditando(clone(c))}><Pencil size={13} />Editar</button>
                    <button className="btn btn-sm" onClick={() => alternar(c)}>{c.ativo ? "Desativar" : "Ativar"}</button>
                    <button className="btn btn-sm btn-perigo" disabled={uso > 0} title={uso ? "Há valores preenchidos. Desative em vez de excluir." : ""} onClick={() => setExcluir(c)}><Trash2 size={13} />Excluir</button>
                  </div>
                </div>
              );
            })}
            </Secao>
          </div>
        );
      })}
      {editando && <EditorCampo inicial={editando} secoes={secoes} emUso={campos.lista.some((x) => x.id === editando.id) ? usoDe(editando.id) : 0} onSalvar={salvarCampo} onFechar={() => setEditando(null)} />}
      {secaoEditando && <EditorSecao inicial={secaoEditando} onSalvar={salvarSecao} onFechar={() => setSecaoEditando(null)} />}
      {excluir && <ModalConfirmar titulo="Excluir campo?" texto={`"${excluir.rotulo}" sai da aba Cadastro. Nenhum processo tem valor nele.`} rotuloBotao="Excluir campo" onFechar={() => setExcluir(null)} onConfirmar={() => { mutar((d) => { d.campos.lista = d.campos.lista.filter((x) => x.id !== excluir.id); return d; }, "Campo do cadastro excluído", { detalhe: excluir.rotulo }); setExcluir(null); setToast("Campo excluído."); }} />}
    </div>
  );
}

/* ---------------- usuários ---------------- */
function ModalUsuario({ db, inicial, editor, onSalvar, onFechar }) {
  const [u, setU] = useState(() => (inicial ? { ...clone(inicial), nome: String(inicial.nome || ""), email: String(inicial.email || "") } : { id: uid("u"), nome: "", email: "", setor: "comercial", funcao: "Analista", ativo: true, origem: "manual" }));
  const set = (k, v) => setU((x) => ({ ...x, [k]: v }));
  const dupEmail = u.email && (db.usuarios || []).find((x) => x.id !== u.id && normalizar(x.email) === normalizar(u.email));
  const erros = [];
  if (u.nome.trim().length < 2) erros.push("Informe o nome");
  if (u.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) erros.push("E-mail inválido");
  if (dupEmail) erros.push(`E-mail já usado por ${dupEmail.nome}`);
  // PEND-20: setor e campos do perfil que o banco recusaria ou a releitura não devolveria.
  for (const p of [...validarRegistro("usuarios", u, inicial), ...validarEdicaoPerfil(u, inicial, editor)]) erros.push(p.mensagem.replace(/\.$/, ""));
  return (
    <Modal titulo={inicial ? `Editar ${inicial.nome}` : "Novo usuário"} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={erros.length > 0} onClick={() => onSalvar({ ...u, nome: u.nome.trim(), email: u.email.trim() })}>Salvar usuário</button></>}>
      <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="unome">Nome</label><input id="unome" className="inp" value={u.nome} onChange={(e) => set("nome", e.target.value)} /></div>
        <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="uemail">E-mail</label><input id="uemail" type="email" className="inp" value={u.email} onChange={(e) => set("email", e.target.value)} /></div>
        <div><label className="rot" htmlFor="usetor">Setor</label><select id="usetor" className="inp" value={u.setor} onChange={(e) => set("setor", e.target.value)}>{Object.entries(SETORES).map(([k, s]) => <option key={k} value={k}>{s.nome}</option>)}</select></div>
        <div><label className="rot" htmlFor="umail">Endereço de acesso (e-mail)</label><input id="umail" className="inp" type="email" value={u.email || ""} onChange={(e) => set("email", e.target.value)} autoComplete="off" /></div>
        <div><label className="rot" htmlFor="ufunc">Função</label><select id="ufunc" className="inp" value={u.funcao} onChange={(e) => set("funcao", e.target.value)}>{Array.from(new Set([...FUNCOES, u.funcao])).map((f) => <option key={f}>{f}</option>)}</select></div>
      </div>
      <div className="tag tag-neutra" style={{ marginTop: 12, borderRadius: 10, padding: "8px 12px", whiteSpace: "normal" }}>{SETORES[u.setor]?.nome || "Sem setor"}{SETORES[u.setor] ? `: ${SETORES[u.setor].descricao}.` : ""}</div>
      <label className="flex items-center gap-2" style={{ marginTop: 14 }}><span className="chave"><input type="checkbox" checked={u.ativo} onChange={(e) => set("ativo", e.target.checked)} /><span /></span>Usuário ativo</label>
      {u.origem === "ERP" && <p className="ajuda">Usuário vindo do ERP. Nome e e-mail são atualizados na próxima sincronização.</p>}
      {erros.length > 0 && u.nome && <div className="msg-erro" style={{ marginTop: 10 }}>{erros.join(". ")}.</div>}
    </Modal>
  );
}

function SincronizarUsuariosERP({ db, onImportar, onFechar }) {
  const linhas = LEITURA_USUARIOS_ERP.map((e) => {
    const vinculado = (db.usuarios || []).find((u) => u.erpRef === e.ref) || null;
    const primeiro = normalizar(String(e.nome || "").split(" ")[0]);
    const parecido = !vinculado ? (db.usuarios || []).find((u) => !u.erpRef && normalizar(String(u.nome || "").split(" ")[0]) === primeiro) || null : null;
    const setorSugerido = setorDoPerfilERP(e, MAPA_TIPO_ERP);
    const avisos = [];
    if (e.tipo === "Diretor de Projetos") avisos.push("Confirme se diretor de projetos terá acesso total ou só ao setor Projeto");
    if (normalizar(e.setor) !== normalizar(e.tipo) && !["Administrador", "Diretor de Projetos"].includes(e.tipo)) avisos.push(`No ERP o setor é ${e.setor} e o tipo é ${e.tipo}`);
    if (parecido) avisos.push(`Nome parecido com ${parecido.nome}, já cadastrado aqui`);
    if (!e.ativo) avisos.push("Inativo no ERP");
    return { ...e, vinculado, parecido, setorSugerido, avisos };
  });
  const [sel, setSel] = useState(() => Object.fromEntries(linhas.map((l) => [l.ref, !l.vinculado && !l.parecido && l.ativo])));
  const [setores, setSetores] = useState(() => Object.fromEntries(linhas.map((l) => [l.ref, l.vinculado?.setor || l.setorSugerido])));
  const marcados = linhas.filter((l) => !l.vinculado && sel[l.ref]);
  return (
    <Modal titulo="Sincronizar usuários do ERP" largura={880} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={!marcados.length} onClick={() => onImportar(marcados.map((l) => ({ id: uid("u"), nome: l.nome, email: "", setor: setores[l.ref], funcao: FUNCAO_TIPO_ERP[l.tipo] || "Analista", ativo: l.ativo, origem: "ERP", erpRef: l.ref, tipoERP: l.tipo })))}><Users size={15} />Importar {marcados.length} {marcados.length === 1 ? "usuário" : "usuários"}</button></>}>
      <p style={{ margin: "0 0 10px", color: "var(--muted)" }}>Lidos da tabela de perfis do ERP em {dataBR("2026-09-11")}. O setor sugerido vem do tipo de usuário no ERP e pode ser trocado antes de importar. Quem já foi importado é reconhecido e não duplica.</p>
      <div className="rolagem">
        <table className="tab">
          <thead><tr><th style={{ width: 36 }}><span className="sr-only">Importar</span></th><th>Usuário no ERP</th><th>Tipo e setor no ERP</th><th>Setor no Integração</th><th>Situação</th></tr></thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.ref} style={l.avisos.length && !l.vinculado ? { background: "var(--warning-bg)" } : undefined}>
                <td><input type="checkbox" checked={!l.vinculado && !!sel[l.ref]} disabled={!!l.vinculado} onChange={() => setSel((s) => ({ ...s, [l.ref]: !s[l.ref] }))} aria-label={`Importar ${l.nome}`} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} /></td>
                <td><strong style={{ color: "var(--titulo)" }}>{l.nome}</strong>{l.avisos.map((a) => <div key={a} style={{ fontSize: 12.5, color: "var(--warning)" }}>{a}</div>)}</td>
                <td>{l.tipo}<div className="ajuda" style={{ margin: 0 }}>{l.setor}</div></td>
                <td><select className="inp" value={setores[l.ref]} disabled={!!l.vinculado} onChange={(e) => setSetores((s) => ({ ...s, [l.ref]: e.target.value }))} aria-label={`Setor de ${l.nome}`}>{Object.entries(SETORES).map(([k, s]) => <option key={k} value={k}>{s.nome}</option>)}</select></td>
                <td>{l.vinculado ? <Tag>Já importado</Tag> : l.ativo ? <Tag tipo="ok">Novo</Tag> : <Tag tipo="bloq">Inativo no ERP</Tag>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function ConfigUsuarios({ db, usuario, mutar, setToast }) {
  const [editando, setEditando] = useState(null);
  const [sincronizar, setSincronizar] = useState(false);
  const [senhaDe, setSenhaDe] = useState(null);
  const [filtro, setFiltro] = useState("todos");
  const lista = (db.usuarios || []).filter((u) => filtro === "todos" || u.setor === filtro).sort((a, b) => Number(b.ativo) - Number(a.ativo) || compararTextos(a.nome, b.nome));
  const acoesDe = (u) => db.auditoria.filter((a) => a.usuarioId === u.id).length;
  const salvar = (u) => {
    const existe = db.usuarios.some((x) => x.id === u.id);
    const antes = (db.usuarios || []).find((x) => x.id === u.id);
    if (existe && antes.id === usuario.id && u.setor !== "diretoria" && (db.usuarios || []).filter((x) => x.ativo && x.setor === "diretoria").length <= 1) { setToast("Deixe pelo menos uma pessoa ativa na Diretoria."); return; }
    const mud = existe ? [antes.setor !== u.setor && `setor ${SETORES[u.setor].nome}`, antes.funcao !== u.funcao && `função ${u.funcao}`, antes.ativo !== u.ativo && (u.ativo ? "reativado" : "desativado"), antes.nome !== u.nome && "nome", antes.email !== u.email && "e-mail"].filter(Boolean) : [];
    mutar((d) => { d.usuarios = existe ? d.usuarios.map((x) => (x.id === u.id ? u : x)) : [...d.usuarios, u]; return d; }, existe ? "Usuário alterado" : "Usuário criado", { detalhe: `${u.nome}${mud.length ? `: ${mud.join(", ")}` : `, ${SETORES[u.setor].nome}`}` });
    setEditando(null); setToast("Usuário salvo.");
  };
  const importar = (novos) => {
    mutar((d) => { d.usuarios = [...d.usuarios, ...novos]; return d; }, "Usuários importados do ERP", { detalhe: novos.map((u) => `${u.nome} (${SETORES[u.setor].nome})`).join(", ") });
    setSincronizar(false); setToast(`${novos.length} usuários importados do ERP.`);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="card flex flex-wrap items-center justify-between gap-3" style={{ padding: "14px 18px" }}>
        <p style={{ margin: 0, color: "var(--muted)", maxWidth: "70ch" }}>Cada usuário pertence a um setor e só altera o que é do setor dele. A Diretoria altera tudo. Toda alteração no sistema registra quem fez.</p>
        <span className="flex gap-2">
          <button className="btn" onClick={() => setSincronizar(true)}><RefreshCw size={15} />Sincronizar com o ERP</button>
          <button className="btn btn-primario" onClick={() => setEditando("novo")}><UserPlus size={15} />Novo usuário</button>
        </span>
      </div>
      <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
        {Object.entries(SETORES).map(([k, s]) => (
          <button key={k} className="card" style={{ padding: "12px 14px", textAlign: "left", cursor: "pointer", borderColor: filtro === k ? "var(--primary-3)" : undefined, font: "inherit", color: "inherit" }} onClick={() => setFiltro(filtro === k ? "todos" : k)} aria-pressed={filtro === k}>
            <strong style={{ color: "var(--titulo)" }}>{s.nome}</strong>
            <span style={{ float: "right", fontWeight: 800, color: "var(--primary)" }}>{(db.usuarios || []).filter((u) => u.setor === k && u.ativo).length}</span>
            <div className="ajuda" style={{ margin: "2px 0 0" }}>{s.descricao}</div>
          </button>
        ))}
      </div>
      <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(290px,1fr))" }}>
        {lista.map((u) => (
          <section key={u.id} className="card cartao-usuario" style={!u.ativo ? { opacity: 0.65 } : undefined}>
            <div className="flex items-start gap-3">
              <span className="avatar-usuario">{String(u.nome || "").split(" ").filter(Boolean).map((x) => x[0]).slice(0, 2).join("").toUpperCase() || "?"}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ color: "var(--titulo)", display: "flex", alignItems: "center", gap: 6 }}><Presenca online={estaOnline(u)} />{u.nome || "Usuário sem nome"}{u.id === usuario.id && <span className="ajuda" style={{ margin: 0 }}>você</span>}</strong>
                <span className="ajuda" style={{ margin: 0, wordBreak: "break-all" }}>{u.email || "sem endereço de acesso"}</span>
              </span>
              {u.ativo ? <Tag tipo="ok">Ativo</Tag> : <Tag>Inativo</Tag>}
            </div>
            <div className="flex flex-wrap gap-1" style={{ marginTop: 10 }}>
              <Tag tipo="neutra">{SETORES[u.setor]?.nome || "Sem setor"}</Tag>
              <Tag>{u.funcao}</Tag><Tag tipo="pend">{totalRecusasUsuario(db.metas,u.id,db.usuarios)} recusa(s) de aprovação</Tag>
              {u.origem === "ERP" && <Tag>ERP{u.tipoERP ? `: ${u.tipoERP}` : ""}</Tag>}
            </div>
            <JornadaPonto alvo={u} />
            <div className="ajuda" style={{ margin: "8px 0 0" }}>{estaOnline(u) ? "No sistema agora. " : u.ultimaAtividade ? `Visto por último em ${dataHoraBR(u.ultimaAtividade)}. ` : ""}{acoesDe(u)} ação(ões) registrada(s){u.senhaAlteradaEm ? `. Senha alterada em ${dataBR(u.senhaAlteradaEm)}` : ""}</div>
            <div className="flex flex-wrap gap-2" style={{ marginTop: 10 }}>
              <button className="btn btn-sm" onClick={() => setEditando(u)}><Pencil size={13} />Editar</button>
              <button className="btn btn-sm" onClick={() => setSenhaDe(u)}><KeyRound size={13} />Alterar senha</button>
            </div>
          </section>
        ))}
        {!lista.length && <p className="ajuda">Nenhum usuário neste setor.</p>}
      </div>
      <p className="ajuda">Usuários não são excluídos, só desativados, para o histórico continuar mostrando quem fez cada alteração.</p>
      {editando && <ModalUsuario db={db} inicial={editando === "novo" ? null : editando} editor={usuario} onSalvar={salvar} onFechar={() => setEditando(null)} />}
      {sincronizar && <SincronizarUsuariosERP db={db} onImportar={importar} onFechar={() => setSincronizar(false)} />}
      {senhaDe && <ModalSenha usuarioAlvo={senhaDe} onFechar={() => setSenhaDe(null)} onSalvar={() => {
        mutar((d) => { const q = d.usuarios.find((x) => x.id === senhaDe.id); q.senhaAlteradaEm = new Date().toISOString(); q.senhaAlteradaPor = usuario.nome; return d; }, "Senha alterada", { detalhe: `${senhaDe.nome}, por ${usuario.nome}` });
        setSenhaDe(null); setToast(`Senha de ${senhaDe.nome} alterada.`);
      }} />}
    </div>
  );
}

/* ---------------- seções, checklist de campo e modelo de PRF ---------------- */
function EditorSecao({ inicial, onSalvar, onFechar }) {
  const [s, setS] = useState(() => clone(inicial));
  const valido = s.nome.trim().length >= 3;
  return (
    <Modal titulo={inicial.nome ? "Editar seção" : "Nova seção"} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={!valido} onClick={() => onSalvar({ ...s, nome: s.nome.trim() })}>Salvar seção</button></>}>
      <label className="rot" htmlFor="snome">Nome da seção</label>
      <input id="snome" className="inp" value={s.nome} onChange={(e) => setS((x) => ({ ...x, nome: e.target.value }))} placeholder="Ex.: Situação ambiental do lote" />
      <label className="rot" htmlFor="sset" style={{ marginTop: 12 }}>Setor que edita</label>
      <select id="sset" className="inp" value={s.setor} onChange={(e) => setS((x) => ({ ...x, setor: e.target.value }))}>
        {Object.entries(SETORES).filter(([k]) => !["diretoria", "consulta"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v.nome}</option>)}
      </select>
      <div className="ajuda">A Diretoria sempre pode editar.</div>
    </Modal>
  );
}

function ConfigCamposComercial({ db, usuario, mutar, setToast }) {
  const pode = permissoes(usuario).diretor;
  const [editando, setEditando] = useState(null);
  const [remover, setRemover] = useState(null);
  const itens = camposComercial(db);
  const proprio = !!db.camposComercial?.length;
  const gravar = (lista, acao, detalhe) => mutar((d) => { d.camposComercial = lista; return d; }, acao, { detalhe });
  const salvar = (c) => {
    const existe = itens.some((x) => x.id === c.id);
    gravar(existe ? itens.map((x) => (x.id === c.id ? c : x)) : [...itens, c], existe ? "Campo do comercial alterado" : "Campo do comercial criado", `${c.rotulo}, ${c.tipo}`);
    setEditando(null); setToast("Campo salvo. Já aparece no campo offline do comercial.");
  };
  const alternar = (c) => gravar(itens.map((x) => (x.id === c.id ? { ...x, ativo: c.ativo === false } : x)), c.ativo === false ? "Campo do comercial ativado" : "Campo do comercial desativado", c.rotulo);
  const mover = (c, dir) => {
    const i = itens.findIndex((x) => x.id === c.id); const j = i + dir;
    if (j < 0 || j >= itens.length) return;
    const lista = [...itens]; [lista[i], lista[j]] = [lista[j], lista[i]];
    gravar(lista, "Ordem dos campos do comercial alterada", c.rotulo);
  };
  const rotuloTipo = { texto: "texto", texto_longo: "texto longo", telefone: "telefone", cpf: "CPF", numero: "número", simnao: "sim ou não", selecao: "escolha" };
  return (
    <div className="flex flex-col gap-3">
      <Secao titulo="Campos do comercial em campo" nota="O que a equipe preenche na visita, dentro do Campo offline. Os três primeiros vão direto para o cadastro do cliente; os demais ficam na visita e são validados no escritório."
        acao={pode && <button className="btn btn-sm btn-primario" onClick={() => setEditando({ id: `com_${uid("c")}`, rotulo: "", tipo: "texto", opcoes: [], ativo: true, obrigatorio: false })}><Plus size={14} />Novo campo</button>}>
        {!pode && <Aviso>Só a Diretoria altera estes campos.</Aviso>}
        <div className="flex flex-wrap gap-2" style={{ marginBottom: 4 }}>
          <Tag tipo={proprio ? "ok" : "neutra"}>{proprio ? "Lista ajustada pela equipe" : "Lista padrão"}</Tag>
          <span className="ajuda" style={{ margin: 0 }}>{itens.filter((c) => c.ativo !== false).length} de {itens.length} ativos</span>
        </div>
        {itens.map((c, i) => (
          <div key={c.id} className={`linha-requisito${c.ativo === false ? " desligado" : ""}`}>
            <span style={{ flex: 1, minWidth: 200 }}>
              <strong style={{ fontWeight: 650 }}>{c.rotulo}</strong>
              <span className="ajuda" style={{ margin: 0 }}>{rotuloTipo[c.tipo] || c.tipo}{c.fixo ? ", vai para o cadastro do cliente" : ", fica na visita"}{c.obrigatorio ? ", obrigatório" : ""}{c.opcoes?.length ? `. Opções: ${c.opcoes.join(", ")}` : ""}</span>
            </span>
            {pode && (
              <span className="flex flex-wrap items-center gap-1">
                <button className="btn-icone" disabled={i === 0} onClick={() => mover(c, -1)} aria-label={`Subir ${c.rotulo}`}><ArrowUp size={13} /></button>
                <button className="btn-icone" disabled={i === itens.length - 1} onClick={() => mover(c, 1)} aria-label={`Descer ${c.rotulo}`}><ArrowDown size={13} /></button>
                <label className="flex items-center gap-2" style={{ fontSize: 13.5 }}><span className="chave"><input type="checkbox" checked={c.ativo !== false} onChange={() => alternar(c)} /><span /></span>Ativo</label>
                <button className="btn btn-sm" onClick={() => setEditando({ ...c })}><Pencil size={13} />Editar</button>
                {!c.fixo && <button className="btn-icone" onClick={() => setRemover(c)} aria-label={`Remover ${c.rotulo}`}><Trash2 size={14} /></button>}
              </span>
            )}
          </div>
        ))}
      </Secao>
      {editando && (
        <Modal titulo={itens.some((x) => x.id === editando.id) ? "Editar campo" : "Novo campo do comercial"} onFechar={() => setEditando(null)}
          rodape={<><button className="btn" onClick={() => setEditando(null)}>Voltar</button><button className="btn btn-primario" disabled={editando.rotulo.trim().length < 2} onClick={() => salvar({ ...editando, rotulo: editando.rotulo.trim(), opcoes: (editando.opcoes || []).filter(Boolean) })}>Salvar</button></>}>
          <label className="rot" htmlFor="ccr">Pergunta ou rótulo</label>
          <input id="ccr" className="inp" value={editando.rotulo} placeholder="Ex.: Quem mora na casa hoje" onChange={(e) => setEditando((x) => ({ ...x, rotulo: e.target.value }))} />
          <label className="rot" htmlFor="cct" style={{ marginTop: 12 }}>Tipo de resposta</label>
          <select id="cct" className="inp" value={editando.tipo} disabled={editando.fixo} onChange={(e) => setEditando((x) => ({ ...x, tipo: e.target.value }))}>
            <option value="texto">Texto curto</option><option value="texto_longo">Texto longo</option><option value="numero">Número</option>
            <option value="telefone">Telefone</option><option value="cpf">CPF</option><option value="simnao">Sim ou não</option><option value="selecao">Escolha entre opções</option>
          </select>
          {editando.tipo === "selecao" && (
            <>
              <label className="rot" htmlFor="cco" style={{ marginTop: 12 }}>Opções, separadas por vírgula</label>
              <input id="cco" className="inp" value={(editando.opcoes || []).join(", ")} onChange={(e) => setEditando((x) => ({ ...x, opcoes: e.target.value.split(",").map((o) => o.trim()) }))} />
            </>
          )}
          <label className="flex items-center gap-2" style={{ marginTop: 12 }}><span className="chave"><input type="checkbox" checked={!!editando.obrigatorio} onChange={(e) => setEditando((x) => ({ ...x, obrigatorio: e.target.checked }))} /><span /></span>Obrigatório na visita</label>
          {editando.fixo && <div className="ajuda" style={{ marginTop: 10 }}>Este campo vai direto para o cadastro do cliente, por isso o tipo não muda.</div>}
        </Modal>
      )}
      {remover && <ModalConfirmar titulo={`Remover "${remover.rotulo}"?`} texto="O campo sai das próximas visitas. O que já foi respondido continua guardado nas visitas antigas." rotuloBotao="Remover" onFechar={() => setRemover(null)} onConfirmar={() => {
        gravar(itens.filter((x) => x.id !== remover.id), "Campo do comercial removido", remover.rotulo);
        setRemover(null); setToast("Campo removido.");
      }} />}
    </div>
  );
}

function CadastroEmpresaPRF({ db, usuario, mutar }) {
  const [empresa, setEmpresa] = useState(() => ({ ...db.empresa }));
  const [mensagem, setMensagem] = useState("");
  const pode = permissoes(usuario).estrutura;
  return <Secao titulo="Empresa elaboradora" nota="Cadastro único usado no PRF e na CONTRATADA do contrato padrão.">
    {[['razaoSocial', 'Razão social'], ['cnpj', 'CNPJ'], ['endereco', 'Endereço']].map(([chave, rotulo]) => <label key={chave} className="rot">{rotulo}<input className="inp" value={empresa[chave] || ""} disabled={!pode} onChange={(e) => setEmpresa((v) => ({ ...v, [chave]: e.target.value }))} /></label>)}
    {pode && <button className="btn" onClick={async () => { try { await mutar((d) => { d.empresa = { ...d.empresa, ...empresa }; return d; }, "Empresa elaboradora atualizada"); setMensagem("Empresa salva."); } catch { setMensagem("Não foi possível salvar."); } }}>Salvar empresa</button>}
    <p role="status">{mensagem}</p>
  </Secao>;
}

function ConfigPRF({ db, usuario, mutar, setToast }) {
  const [modelo, setModelo] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState("");
  const [remover, setRemover] = useState(false);
  const input = useRef(null);
  const perm = permissoes(usuario);
  useEffect(() => { let vivo = true; armazenamento.get(CHAVE_MODELO_PRF).then((v) => { if (vivo) { setModelo(v); setCarregando(false); } }); return () => { vivo = false; }; }, []);
  const guardar = async (html, nome) => {
    const limpo = limparHtml(html);
    const lacunas = encontrarLacunas(limpo);
    await armazenamento.set(CHAVE_MODELO_PRF, limpo);
    setModelo(limpo);
    mutar((d) => { d.prf = { nome, lacunas: lacunas.length, explicitas: lacunas.filter((l) => l.explicita).length, enviadoEm: new Date().toISOString(), por: usuario.nome }; return d; }, "Modelo de PRF cadastrado", { detalhe: `${nome}, ${lacunas.length} espaços para preencher` });
    setToast(`Modelo salvo com ${lacunas.length} espaços para preencher.`);
  };
  const enviar = async (arq) => {
    if (!arq) return;
    setErro("");
    if (arq.size > MAX_ARQUIVO) { setErro(`O arquivo passa de ${MAX_ARQUIVO / 1024 / 1024} MB. Reduza as imagens do modelo.`); return; }
    setProcessando(true);
    try {
      let html;
      if (/\.docx$/i.test(arq.name)) {
        // O leitor de Word só é baixado quando alguém envia um modelo
        const mammoth = await import("mammoth/mammoth.browser.js");
        const converter = mammoth.convertToHtml || (mammoth.default && mammoth.default.convertToHtml);
        const res = await converter({ arrayBuffer: await arq.arrayBuffer() }, ESTILOS_WORD);
        html = res.value;
      } else if (/\.html?$/i.test(arq.name)) {
        html = await arq.text();
      } else if (/\.txt$/i.test(arq.name)) {
        html = (await arq.text()).split(/\n{2,}/).map((b) => `<p>${escaparHtml(b).replace(/\n/g, "<br>")}</p>`).join("");
      } else { setErro("Formato não aceito. Envie o modelo em Word (.docx), HTML ou texto."); return; }
      await guardar(html, arq.name);
    } catch (e) { setErro(`Não foi possível ler o modelo: ${e.message}.`); }
    finally { setProcessando(false); if (input.current) input.current.value = ""; }
  };
  const destacado = modelo ? modelo.replace(new RegExp(REGEX_LACUNA.source, "g"), (m) => `<span style="background:#fff3cd;padding:0 2px">${m}</span>`) : "";
  return (
    <div className="flex flex-col gap-3">
      <CadastroEmpresaPRF db={db} usuario={usuario} mutar={mutar} />
      <Secao titulo="Modelo de PRF" nota="Suba o PRF padrão da Integral com os espaços em branco no lugar dos dados. O gerador preenche esses espaços com as informações do núcleo, dos clientes, dos lotes, das fotos e da infraestrutura.">
        {!perm.modeloPRF ? <p className="ajuda" style={{ margin: 0 }}>Só o setor Projeto e a Diretoria alteram o modelo.</p> : (
          <>
            <input ref={input} type="file" accept=".docx,.html,.htm,.txt" style={{ display: "none" }} onChange={(e) => enviar(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primario" disabled={processando} onClick={() => input.current?.click()}>{processando ? <Loader2 size={16} className="girando" /> : <Upload size={16} />}{modelo ? "Trocar modelo" : "Enviar modelo (.docx)"}</button>
              <button className="btn" disabled={processando} onClick={() => guardar(MODELO_PRF_EXEMPLO, "Modelo de exemplo")}>Usar modelo de exemplo</button>
              {modelo && <button className="btn btn-perigo" onClick={() => setRemover(true)}><Trash2 size={15} />Remover modelo</button>}
            </div>
            {erro && <div className="msg-erro" role="alert" style={{ marginTop: 10 }}>{erro}</div>}
          </>
        )}
        <div style={{ marginTop: 14 }}>
          {carregando ? <p className="ajuda">Carregando</p> : db.prf && modelo ? (
            <div className="flex flex-wrap gap-2"><Tag tipo="ok"><FileText size={12} />{db.prf.nome}</Tag><Tag>{db.prf.lacunas} espaços para preencher</Tag>{db.prf.explicitas > 0 && <Tag>{db.prf.explicitas} com chave fixa</Tag>}<span className="ajuda" style={{ margin: 0 }}>Enviado em {dataHoraBR(db.prf.enviadoEm)} por {db.prf.por}</span></div>
          ) : <p className="ajuda" style={{ margin: 0 }}>Nenhum modelo cadastrado.</p>}
        </div>
      </Secao>
      <Secao titulo="Como preparar o modelo">
        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
          <li>No Word, deixe sublinhados (<code>________</code>) em cada lugar onde entra um dado: nome do município, ART, tabela de ocupantes, fotos.</li>
          <li>Escreva o texto ao redor normalmente, como "ART do projeto: ________". É esse texto que indica qual dado vai no espaço.</li>
          <li>Se quiser fixar um dado num lugar exato, use a chave entre chaves duplas, por exemplo <code>{"{{nucleo.art_prf}}"}</code>.</li>
        </ol>
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: "pointer", fontWeight: 650, color: "var(--primary)" }}>Ver as {catalogoPRF().length} chaves disponíveis</summary>
          <div className="rolagem" style={{ marginTop: 8 }}>
            <table className="tab"><thead><tr><th>Chave</th><th>O que entra</th></tr></thead>
              <tbody>{catalogoPRF().map((c) => <tr key={c.chave}><td><code>{`{{${c.chave}}}`}</code></td><td>{c.descricao}</td></tr>)}</tbody></table>
          </div>
        </details>
      </Secao>
      {modelo && (
        <Secao titulo="Modelo atual" nota="Os espaços que serão preenchidos aparecem em amarelo.">
          <iframe title="Modelo de PRF" sandbox="" srcDoc={documentoWord(destacado, "Modelo de PRF")} style={{ width: "100%", height: 560, border: "1px solid var(--line)", borderRadius: 12, background: "#fff" }} />
        </Secao>
      )}
      {remover && <ModalConfirmar titulo="Remover o modelo de PRF?" texto="Os PRFs já baixados não mudam. Para gerar novas prévias será preciso enviar outro modelo." rotuloBotao="Remover modelo" onFechar={() => setRemover(false)} onConfirmar={async () => { await armazenamento.del(CHAVE_MODELO_PRF); setModelo(null); mutar((d) => { d.prf = null; return d; }, "Modelo de PRF removido", {}); setRemover(false); setToast("Modelo removido."); }} />}
    </div>
  );
}

function PaginaCamposConfig({ db, usuario, sub, setSub, mutar, setToast }) {
  const SUBS = [["campos", "Campos do cadastro", SlidersHorizontal], ["checklist", "Campo da topografia", IconeTopografia], ["comercial", "Campo do comercial", Users], ["prf", "Modelo de PRF", ScrollText]];
  const atual = SUBS.some(([k]) => k === sub) ? sub : "campos";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1 flex-wrap" role="tablist" aria-label="Partes da configuração de campos">
        {SUBS.map(([k, t, Ic]) => <button key={k} role="tab" aria-selected={atual === k} className={`btn btn-sm${atual === k ? " btn-primario" : ""}`} onClick={() => setSub(k)}>{Ic ? <Ic size={14} /> : null}{t}</button>)}
      </div>
      {atual === "campos" && <ConfigCampos db={db} mutar={mutar} setToast={setToast} />}
      {atual === "checklist" && <ConfigChecklist db={db} mutar={mutar} setToast={setToast} />}
      {atual === "comercial" && <ConfigCamposComercial db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
      {atual === "prf" && <ConfigPRF db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
    </div>
  );
}

function HistoricoGeral({ db }) {
  const [setor, setSetor] = useState("");
  const [pessoa, setPessoa] = useState("");
  const [busca, setBusca] = useState("");
  const b = normalizar(busca);
  const itens = db.auditoria.filter((a) => (!setor || a.setor === setor) && (!pessoa || a.usuarioId === pessoa) && (!b || normalizar(`${a.acao} ${a.detalhe || ""} ${a.usuario}`).includes(b)));
  const exportar = () => baixarCSV("historico-integracao.csv", [["Data", "Usuário", "Função e setor", "Ação", "Detalhe"], ...itens.map((a) => [dataHoraBR(a.data), a.usuario, a.papel, a.acao, a.detalhe || ""])]);
  return (
    <Secao titulo="Histórico geral" nota="Toda alteração fica registrada com quem fez, função, setor, data e hora. Valores de CPF não são gravados." acao={<button className="btn btn-sm" onClick={exportar} disabled={!itens.length}><Download size={14} />Exportar planilha</button>}>
      <div className="flex flex-wrap gap-2" style={{ marginBottom: 12 }}>
        <input className="inp" style={{ maxWidth: 260 }} placeholder="Buscar ação ou detalhe" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar no histórico" />
        <select className="inp" style={{ maxWidth: 200 }} value={setor} onChange={(e) => setSetor(e.target.value)} aria-label="Filtrar por setor"><option value="">Todos os setores</option>{Object.entries(SETORES).map(([k, s]) => <option key={k} value={k}>{s.nome}</option>)}</select>
        <select className="inp" style={{ maxWidth: 220 }} value={pessoa} onChange={(e) => setPessoa(e.target.value)} aria-label="Filtrar por usuário"><option value="">Todos os usuários</option>{db.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select>
      </div>
      <p className="ajuda" style={{ margin: "0 0 6px" }}>{itens.length} registros{itens.length > 150 ? ", mostrando os 150 mais recentes" : ""}</p>
      <ListaHistorico itens={itens.slice(0, 150)} vazio="Nada registrado com esses filtros." />
    </Secao>
  );
}

// Importa o pacote gerado a partir do banco do Integrado (sistema anterior). Grava pela RPC compartilhada, em lotes, e pode ser repetido.
function ConfigImportarIntegrado({ db, usuario, setToast, recarregar }) {
  const [pacote, setPacote] = useState(null);
  const [resumo, setResumo] = useState(null);
  const [progresso, setProgresso] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState(false);
  const pararRef = useRef(false);
  const inputRef = useRef(null);
  const escolher = async (f) => {
    setErro(""); setResultado(null); setPacote(null); setResumo(null);
    if (!f) return;
    try {
      // O pacote pode vir compactado (.json.gz); o navegador descompacta sozinho
      const texto = /\.gz$/i.test(f.name) && typeof DecompressionStream !== "undefined"
        ? await new Response(f.stream().pipeThrough(new DecompressionStream("gzip"))).text()
        : await f.text();
      const pk = JSON.parse(texto); setResumo(validarPacote(pk)); setPacote(pk);
    } catch (e) { setErro(e.message); }
  };
  const importar = async () => {
    if (!pacote) return;
    setRodando(true); pararRef.current = false; setErro(""); setResultado(null);
    try {
      const r = await importarIntegrado(pacote, { actor: usuario, onProgresso: setProgresso, parar: () => pararRef.current });
      setResultado(r);
      setToast(r.interrompido ? (r.motivo || "Importação interrompida. Rode de novo para continuar de onde parou.") : `Importação concluída: ${r.gravados} registros gravados, ${r.pulados} já existiam.`);
      if (recarregar) await recarregar();
    } catch (e) { setErro(e.message); } finally { setRodando(false); }
  };
  const pct = progresso && progresso.total ? Math.round((progresso.feitos / progresso.total) * 100) : 0;
  return (
    <div className="flex flex-col gap-3">
      <Secao titulo="Importar os dados do Integrado" nota="Traz municípios, remessas, núcleos, clientes (com requerentes, cônjuges, ocupantes, endereços, documentos, qualificações e observações), representantes e o índice dos formulários do sistema anterior. O arquivo é gerado fora do sistema a partir do banco MySQL do Integrado. Registros que já existem são pulados, então pode repetir sem duplicar.">
        <input ref={inputRef} type="file" accept=".json,.gz,application/json,application/gzip" style={{ display: "none" }} onChange={(e) => escolher(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn" disabled={rodando} onClick={() => inputRef.current?.click()}><Upload size={15} />Escolher o pacote (.json ou .json.gz)</button>
          {pacote && !rodando && <button className="btn btn-primario" onClick={importar}><DatabaseZap size={15} />Importar {resumo?.total.toLocaleString("pt-BR")} registros</button>}
          {rodando && <button className="btn btn-perigo" onClick={() => { pararRef.current = true; }}>Parar após o lote atual</button>}
        </div>
        {resumo && (
          <div style={{ marginTop: 12 }}>
            <div className="ajuda" style={{ margin: "0 0 6px" }}>Pacote gerado em {resumo.gerado ? dataHoraBR(resumo.gerado) : "data desconhecida"}{resumo.origem ? `, origem ${resumo.origem}` : ""}.</div>
            <table className="tab"><thead><tr><th>Etapa</th><th>Tabela</th><th style={{ textAlign: "right" }}>Registros</th></tr></thead>
              <tbody>{resumo.fases.map((f) => <tr key={f.nome}><td>{f.nome}</td><td><code>{f.tabela}</code></td><td style={{ textAlign: "right" }}>{f.linhas.toLocaleString("pt-BR")}</td></tr>)}</tbody></table>
          </div>
        )}
        {progresso && (
          <div style={{ marginTop: 14 }}>
            <div className="flex justify-between" style={{ fontSize: 13.5 }}><span>{progresso.mensagem}</span><span>{pct}%</span></div>
            <div style={{ height: 8, background: "var(--pill)", borderRadius: 999, overflow: "hidden", marginTop: 4 }}><div style={{ width: `${pct}%`, height: "100%", background: "var(--primary)", transition: "width .3s" }} /></div>
            <div className="ajuda" style={{ margin: "4px 0 0" }}>Gravados até agora: {(progresso.gravados || 0).toLocaleString("pt-BR")}. Já existiam: {(progresso.pulados || 0).toLocaleString("pt-BR")}.</div>
          </div>
        )}
        {erro && <div className="msg-erro" style={{ marginTop: 12 }}>{erro}</div>}
        {resultado && (
          <div style={{ marginTop: 14 }}>
            <Tag tipo={resultado.erros.length ? "pend" : "ok"}>{resultado.gravados.toLocaleString("pt-BR")} gravados, {resultado.pulados.toLocaleString("pt-BR")} já existiam{resultado.erros.length ? `, ${resultado.erros.length} lote(s) com erro` : ""}</Tag>
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-primario" onClick={() => window.location.reload()}><RefreshCw size={15} />Recarregar o sistema com os dados importados</button>
              <div className="ajuda">O que está na tela foi carregado antes da importação; recarregue para ver códigos, remessas e fichas vindos do Integrado.</div>
            </div>
            {resultado.erros.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <p className="ajuda" style={{ margin: "0 0 6px" }}>Lotes que não entraram (rode a importação de novo depois de corrigir a causa; o que já entrou não se repete):</p>
                {resultado.motivo && <div className="msg-erro" style={{ margin: "2px 0" }}>{resultado.motivo}</div>}
                {resultado.erros.slice(0, 10).map((e, i) => <div key={i} className="msg-erro" style={{ margin: "2px 0" }}>{e.fase}, registros {e.de + 1} a {e.ate}: {e.mensagem}</div>)}
                <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => navigator.clipboard.writeText(JSON.stringify(resultado, null, 1)).then(() => setToast("Relatório copiado.")).catch(() => {})}><Copy size={13} />Copiar relatório completo</button>
              </div>
            )}
          </div>
        )}
      </Secao>
      <Secao titulo="Depois de importar" nota="Passos que ficam por sua conta.">
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
          <li>Confira as etapas dos núcleos marcados como duvidosos na planilha e ajuste pelo Quadro de processos.</li>
          <li>Suba as planilhas dos formulários (pasta <code>integrado/formularios</code>) no bucket <code>integracao</code> do Storage; o índice já vem no pacote.</li>
          <li>Os usuários do Integrado que não têm conta no ERP aparecem só como autores nas observações; crie a conta no ERP se precisarem entrar.</li>
        </ul>
      </Secao>
    </div>
  );
}

function PaginaConfig({ db, usuario, aba, sub, ir, mutar, restaurar, setToast, trocarUsuario, recarregar }) {
  const [confirmar, setConfirmar] = useState(false);
  const acessoSuporte=useAcessoSuporte(usuario);
  const perm = permissoes(usuario);
  const ABAS = [
    acessoSuporte.operador && ["suporteRemoto", "Suporte remoto", Lock],
    perm.usuarios && ["usuarios", "Usuários e setores", Users],
    perm.usuarios && ["permissoes", "Permissões atuais", KeyRound],
    ["ponto", "Folha Ponto", Clock],
    podeSupervisionarAgentes(usuario) && ["restrito", "Restrito", Lock],
    acessoCRM(usuario).admin && ["acessos", "Controle de acessos", Lock],
    administradorDocumental(usuario) && ["documentalChatwoot", "Coleta de documentos", Sparkles],
    perm.config && ["regras", "Regras da IA", Sparkles],
    podeUsarAgentes(usuario) && ["agentes", "Agentes IA", Sparkles],
    perm.importar && ["importar", "Importar do ERP", DatabaseZap],
    perm.importar && ["previa", "Prévia com dados do ERP", Sparkles],
    perm.diretor && ["integrado", "Importar do Integrado", HardDriveDownload],
    podeReligarFicha(usuario) && ["semVinculo", "Fichas sem vínculo", AlertTriangle],
    (perm.config || perm.cadastro) && ["modelos", "Modelos e representantes", ScrollText],
    (perm.config || perm.cadastro) && ["timbrado", "Papel timbrado", ImageIcon],
    ["temas", "Temas", Sparkles],
    perm.config && ["requisitos", "Requisitos das etapas", ListTodo],
    (perm.config || perm.modeloPRF) && ["campos", perm.config ? "Campos, checklist e PRF" : "Modelo de PRF", SlidersHorizontal],
    perm.config && ["historico", "Histórico e dados", History],
  ].filter(Boolean).filter(([id])=>id === "suporteRemoto" || perm.config || perm.modeloPRF || ["ponto", "temas"].includes(id));
  const pedida = aba === "dados" ? "historico" : aba;
  const atual = pedida === "suporteRemoto" ? pedida : ABAS.some(([k]) => k === pedida) ? pedida : ABAS[0]?.[0];
  const setAba = (a2) => ir({ pag: "config", aba: a2 });
  return (
    <div className={`contem${atual === "restrito" ? " largo config-restrito" : ""}`}>
      <div className="abas" role="tablist" aria-label="Configurações">
        {ABAS.map(([id, nome, Icone]) => <button key={id} role="tab" className="aba" aria-selected={atual === id} onClick={() => setAba(id)}><Icone size={15} />{nome}</button>)}
      </div>
      <div style={{ marginTop: 16 }}>
        {atual === "suporteRemoto" && <SuporteRemoto usuario={usuario} acesso={acessoSuporte} />}
        {atual === "restrito" && podeSupervisionarAgentes(usuario) && <RestritoTeste db={db} usuario={usuario} />}
        {atual === "ponto" && <FolhaPonto usuario={usuario} db={db} />}
        {atual === "acessos" && acessoCRM(usuario).admin && <ControleAcessos usuario={usuario} />}
        {atual === "permissoes" && perm.usuarios && <PermissoesAtuais db={db} usuario={usuario} gerenciaMetas={gerenciaMetas}/>}
        {atual === "usuarios" && <ConfigUsuarios db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
        {atual === "regras" && <ConfigRegras db={db} mutar={mutar} setToast={setToast} />}
        {atual === "modelos" && <ConfigModelos db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
        {atual === "timbrado" && <ConfigTimbrado db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
        {atual === "requisitos" && <ConfigRequisitos db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
        {atual === "temas" && <ConfigTemas db={db} usuario={usuario} mutar={mutar} setToast={setToast} />}
        {atual === "previa" && <ConfigPreviaERP db={db} usuario={usuario} mutar={mutar} setToast={setToast} trocarUsuario={trocarUsuario} />}
        {atual === "semVinculo" && podeReligarFicha(usuario) && <FichasSemVinculo db={db} usuario={usuario} setToast={setToast} />}
        {atual === "integrado" && <ConfigImportarIntegrado db={db} usuario={usuario} setToast={setToast} recarregar={recarregar} />}
        {atual === "importar" && <PaginaImportar key={db.municipios.length + db.nucleos.length} db={db} ir={ir} mutar={mutar} setToast={setToast} embutido />}
        {atual === "campos" && (perm.config
          ? <PaginaCamposConfig db={db} usuario={usuario} sub={sub} setSub={(x) => ir({ pag: "config", aba: "campos", sub: x })} mutar={mutar} setToast={setToast} />
          : <ConfigPRF db={db} usuario={usuario} mutar={mutar} setToast={setToast} />)}
        {atual === "documentalChatwoot" && administradorDocumental(usuario) && <DocumentalChatwootConfig usuario={usuario} />}
        {atual === "agentes" && <EstrategiasAgentes usuario={usuario} />}
        {atual === "historico" && (
          <div className="flex flex-col gap-3">
            <HistoricoGeral db={db} />
            <Secao titulo="Dados de teste" nota="Apaga as alterações feitas no protótipo e volta aos dados, usuários, regras e campos de exemplo.">
              <button className="btn btn-perigo" onClick={() => setConfirmar(true)}><Undo2 size={16} />Restaurar dados de exemplo</button>
            </Secao>
          </div>
        )}
      </div>
      {confirmar && <ModalConfirmar titulo="Restaurar dados de exemplo?" texto="Todas as alterações feitas neste protótipo serão perdidas, inclusive usuários, metas, regras e campos criados." rotuloBotao="Restaurar" onConfirmar={() => { setConfirmar(false); restaurar(); }} onFechar={() => setConfirmar(false)} />}
    </div>
  );
}

/* ---------------- senha do usuário ---------------- */
function ModalSenha({ usuarioAlvo, onSalvar, onFechar }) {
  const [senha, setSenha] = useState("");
  const [confirma, setConfirma] = useState("");
  const erros = [];
  if (senha.length < 8) erros.push("A senha precisa ter pelo menos 8 caracteres");
  if (senha && confirma && senha !== confirma) erros.push("As senhas não coincidem");
  return (
    <Modal titulo={`Alterar a senha de ${usuarioAlvo.nome}`} onFechar={onFechar}
      rodape={<><button className="btn" onClick={onFechar}>Voltar</button><button className="btn btn-primario" disabled={erros.length > 0 || !confirma} onClick={() => onSalvar()}>Alterar senha</button></>}>
      <Aviso tipo="info">A senha é guardada pela autenticação do ERP, não por este sistema. Aqui fica registrado apenas quem alterou e quando.</Aviso>
      <label className="rot" htmlFor="sn1" style={{ marginTop: 12 }}>Nova senha</label>
      <input id="sn1" type="password" className="inp" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" />
      <label className="rot" htmlFor="sn2" style={{ marginTop: 12 }}>Repita a nova senha</label>
      <input id="sn2" type="password" className="inp" value={confirma} onChange={(e) => setConfirma(e.target.value)} autoComplete="new-password" />
      {erros.length > 0 && senha && <div className="msg-erro" style={{ marginTop: 10 }}>{erros.join(". ")}.</div>}
    </Modal>
  );
}

const MARCADORES_DOC = [
  ["qualificacao", "Qualificação completa do cliente"], ["nome", "Nome"], ["cpf", "CPF"], ["rg", "RG"],
  ["nacionalidade", "Nacionalidade"], ["estadoCivil", "Estado civil"], ["profissao", "Profissão"], ["telefone", "Telefone"],
  ["conjuge", "Nome do cônjuge"], ["cpfConjuge", "CPF do cônjuge"], ["trecho_conjuge", "Trecho com o cônjuge, quando houver"],
  ["endereco", "Endereço"], ["cep", "CEP"], ["trecho_cep", "Trecho com o CEP, quando houver"], ["municipio", "Município e UF"],
  ["nucleo", "Núcleo"], ["codigo", "Código do cliente"], ["unidades", "Códigos das unidades"], ["area", "Área"],
  ["tipoPosse", "Tipo de posse"], ["tempoPosse", "Tempo de posse"], ["renda", "Renda familiar"], ["modalidade", "Modalidade da REURB"],
  ["remessa", "Remessa do processo"], ["contratada", "Qualificação da empresa"], ["enderecoImovelContrato", "Endereço completo do imóvel"], ["unidadesContrato", "Cláusula 1.2: unidades, áreas e endereço do imóvel"],
  ["precoContrato", "Preço do contrato"], ["reajusteContrato", "Reajuste do contrato"], ["faturamentoContrato", "Faturamento"], ["pagamentoContrato", "Pagamento e ajuste da última parcela"], ["cobrancaContrato", "Itens 5.2 a 5.5: boleto, mora e rescisão por atraso (some no contrato gratuito)"], ["valorAlteracaoContrato", "30% do valor global"], ["assinatura_contrato", "Assinaturas das partes e testemunhas"],
  ["pagamento", "Texto da forma de pagamento"], ["observacoes_pagamento", "Observações do contrato"],
  ["procuradores", "Representantes escolhidos na procuração"], ["dataExtenso", "Cidade e data por extenso"],
  ["assinatura", "Bloco de assinatura do cliente"], ["assinatura_com_conjuge", "Bloco de assinatura com o cônjuge"],
  ["enderecoImovel", "Endereço do imóvel em regularização"], ["historicoPosse", "Histórico da posse"], ["dataContrato", "Data do contrato assinado"],
  ["motivo_distrato", "Motivo do distrato"], ["devolucao", "Texto da devolução de valores do distrato"], ["comarca_distrato", "Comarca do distrato"], ["comarca", "Comarca cadastrada no município"], ["foroContrato", "Foro do contrato: comarca do município ou da própria cidade"],
  ["compromissos", "Lista dos compromissos assumidos, com prazos"], ["observacao_compromisso", "Observação do termo de compromisso"],
  ["requerentes", "Nomes de todos os requerentes da unidade"], ["assinatura_todos", "Bloco de assinatura de todos os requerentes e cônjuges"],
];

const TEMAS = [
  ["claro", "Claro", "Fundo claro, o padrão da Integral"],
  ["escuro", "Escuro", "Turquesa escuro no lugar do branco, texto claro"],
];

const CORES_CHAT_PADRAO = { fundo: "", meu: "", outro: "", textoMeu: "", textoOutro: "" };

const PALETAS_CHAT = [
  { nome: "Padrão", cores: { fundo: "", meu: "", outro: "", textoMeu: "", textoOutro: "" } },
  { nome: "Turquesa", cores: { fundo: "#F2FAF9", meu: "#147A74", outro: "#DDF0EE", textoMeu: "#FFFFFF", textoOutro: "#18302E" } },
  { nome: "Areia", cores: { fundo: "#FAF7F1", meu: "#8A6A2F", outro: "#F0E7D5", textoMeu: "#FFFFFF", textoOutro: "#2C2416" } },
  { nome: "Noite", cores: { fundo: "#0E2523", meu: "#2FB3A8", outro: "#17403C", textoMeu: "#07201E", textoOutro: "#E8F3F1" } },
];

async function lerTabelaERP(tabela, campos, filtro = "") {
  return lerTabelaCompartilhada(tabela, campos, filtro);
}

// Separa "Ibirama 2 (Dalbérgia) - NUI03" em remessa e núcleo
function separarNomeERP(nome, municipio) {
  const bruto = String(nome || "").trim();
  const partes = bruto.split(/\s+[-–]\s+/);
  const cabeca = partes[0] || bruto;
  const cauda = partes.slice(1).join(" - ");
  const numero = /(\d{1,2})\s*(\(|$)/.exec(cabeca.replace(new RegExp(`^${municipio}\\s*`, "i"), ""));
  const apelido = /\(([^)]+)\)/.exec(cabeca);
  return {
    remessaNumero: numero ? parseInt(numero[1], 10) : 1,
    remessaTitulo: apelido ? apelido[1] : "",
    nucleoCodigo: (cauda || cabeca).replace(/\s+/g, " ").trim(),
    original: bruto,
  };
}

async function montarPreviaERP(db, usuario) {
  const [perfis, prefixos, kanban, andamentos, observacoes, historico] = await Promise.all([
    lerTabelaERP("profiles", "id,nome,email,tipo,setor,ativo"),
    lerTabelaERP("fin_receb_municipios", "nome,uf,prefixo"),
    lerTabelaERP("processos_kanban", "id,municipio,estado,nucleo,etapa_atual,ativo,prioridade,pendencia,responsavel_id,etapa_iniciada_em,sla_prazo,excluido_erp,observacao_interna"),
    lerTabelaERP("processos_kanban_andamentos", "processo_id,status,status_operacional,descricao_cliente,observacao_interna,previsao,data_atualizacao,origem,crm_andamento_id,created_at").catch(() => []),
    lerTabelaERP("processos_kanban_observacoes", "processo_id,autor_nome,autor_setor,texto,created_at").catch(() => []),
    lerTabelaERP("processos_kanban_historico", "processo_id,etapa_anterior,etapa_nova,alterado_por,observacao,created_at").catch(() => []),
  ]);
  // Agrupa por processo do kanban: cada núcleo do Integração recebe os seus
  const porProcesso = (lista) => lista.reduce((m, x) => { (m[x.processo_id] = m[x.processo_id] || []).push(x); return m; }, {});
  const andPorProc = porProcesso(andamentos);
  const obsPorProc = porProcesso(observacoes);
  const histPorProc = porProcesso(historico);
  const novo = clone(db);
  const agora = new Date().toISOString();

  // Usuários
  const porPerfil = {};
  novo.usuarios = perfis.filter((p) => p.nome).map((p) => {
    const id = uid("u");
    porPerfil[p.id] = { id, nome: p.nome };
    return {
      id, nome: p.nome, email: p.email || "", setor: setorDoPerfilERP(p, SETOR_POR_TIPO_ERP), setorERP: p.setor || "",
      funcao: FUNCAO_POR_TIPO_ERP[p.tipo] || "Analista", ativo: p.ativo !== false, origem: "ERP", tipoERP: p.tipo,
      erpRef: p.id, online: false, ultimaAtividade: "", agendaPessoal: [], calendarioOculto: [],
    };
  });
  const eu = novo.usuarios.find((u) => normalizar(u.nome).includes(normalizar(usuario.nome).split(" ")[0])) || novo.usuarios.find((u) => u.setor === "diretoria") || novo.usuarios[0];
  if (eu) { eu.online = true; eu.ultimaAtividade = agora; }

  // Municípios, remessas e núcleos
  const prefixoDe = {};
  prefixos.forEach((p) => { if (p.prefixo) prefixoDe[normalizar(p.nome)] = p.prefixo; });
  const usados = new Set(Object.values(prefixoDe));
  const municipios = []; const nucleos = [];
  const mapaMunicipio = {};
  kanban.filter((k) => !k.excluido_erp && k.municipio && k.nucleo).forEach((k) => {
    const chaveM = `${normalizar(k.municipio)}_${k.estado || "SC"}`;
    let m = mapaMunicipio[chaveM];
    if (!m) {
      const prefixo = prefixoDe[normalizar(k.municipio)] || gerarPrefixo(k.municipio, usados);
      usados.add(prefixo);
      m = { id: uid("m"), nome: k.municipio, uf: k.estado || "SC", prefixo, origem: ["ERP"], criado: agora.slice(0, 10) };
      mapaMunicipio[chaveM] = m; municipios.push(m);
    }
    const info = separarNomeERP(k.nucleo, k.municipio);
    const etapaKanban = ETAPAS_PROCESSO.includes(k.etapa_atual) ? k.etapa_atual : "Comercial";
    const etapaReurb = { Comercial: 0, "Coleta Documental": 0, "Análise Documental": 0, Topografia: 1, Projetos: 2, Protocolo: 3, Andamento: 3, "Concluído": TOTAL_NUCLEO }[etapaKanban] ?? 0;
    nucleos.push({
      id: uid("n"), municipioId: m.id, remessaId: null, codigo: info.nucleoCodigo || `NUI${pad2(nucleos.length + 1)}`, nome: info.original !== info.nucleoCodigo ? info.original : "",
      etapa: etapaReurb, campos: {}, checks: {}, analiseMatricula: "", ambiental: "", risco: "",
      responsavel: porPerfil[k.responsavel_id]?.nome || "", criterio: { salarioMinimo: "1518,00", rendaMaxima: "5" },
      origem: ["ERP"], externo: { erp: info.original, kanbanId: k.id },
      prioridade: k.prioridade || "Normal", pendencia: k.pendencia || "", prazoSLA: k.sla_prazo || "",
      etapaProcesso: etapaKanban, etapaIniciadaEm: k.etapa_iniciada_em || "",
      andamentos: (andPorProc[k.id] || [])
        .sort((a, b) => String(b.data_atualizacao || b.created_at || "").localeCompare(String(a.data_atualizacao || a.created_at || "")))
        .map((a) => ({
          id: uid("an"), status: a.status || "", operacional: a.status_operacional || "",
          descricaoCliente: a.descricao_cliente || "", observacao: a.observacao_interna || "",
          previsao: a.previsao || "", data: a.data_atualizacao || a.created_at || agora,
          por: a.origem === "CRM" || a.crm_andamento_id ? "CRM Integral" : "ERP Integral",
          origem: a.crm_andamento_id ? "CRM" : a.origem || "ERP",
        })),
      observacoes: (obsPorProc[k.id] || [])
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .map((o) => ({ id: uid("ob"), texto: o.texto || "", por: o.autor_nome || "ERP", setor: o.autor_setor || "", data: o.created_at || agora })),
      historicoEtapas: (histPorProc[k.id] || [])
        .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))
        .map((h) => ({ id: uid("he"), de: h.etapa_anterior || "", para: h.etapa_nova || "", por: h.alterado_por || "ERP", observacao: h.observacao || "", data: h.created_at || agora })),
      observacaoInterna: k.observacao_interna || "",
      comercial: null, geo: null, memorial: null,
    });
  });
  novo.municipios = municipios.sort((a, b) => compararTextos(a.nome, b.nome));
  novo.remessas = [];
  novo.nucleos = nucleos;
  novo.processos = [];
  novo.metas = []; novo.ordensServico = []; novo.planos = []; novo.conversas = []; novo.eventos = [];
  novo.notificacoes = [];
  novo.auditoria = [{ id: uid("a"), data: agora, usuarioId: eu?.id, usuario: eu?.nome || usuario.nome, papel: "Prévia", setor: eu?.setor || "diretoria", acao: "Prévia carregada com dados do ERP", detalhe: `${municipios.length} municípios e ${nucleos.length} núcleos lidos em ${dataHoraBR(agora)}, ainda sem remessa` }];
  novo.previaERP = { em: agora, municipios: municipios.length, remessas: 0, nucleos: nucleos.length, usuarios: novo.usuarios.length, andamentos: nucleos.reduce((t, x) => t + x.andamentos.length, 0), observacoes: nucleos.reduce((t, x) => t + x.observacoes.length, 0) };
  return { db: novo, entrarComo: eu };
}

function ConfigPreviaERP({ db, usuario, mutar, setToast, trocarUsuario }) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [testando, setTestando] = useState("");
  const [testes, setTestes] = useState({});
  const perm = permissoes(usuario);
  const previa = db.previaERP;
  const testar = async (qual) => {
    setTestando(qual);
    try {
      if (qual === "erp") {
        const linhas = await lerTabelaERP("profiles", "id");
        setTestes((x) => ({ ...x, erp: { ok: true, msg: `respondeu com ${linhas.length} usuário(s).` } }));
      } else {
        const resp = await fetch(URL_IA_TESTE, { method: "POST", headers: await cabecalhosIA(), body: JSON.stringify({ max_tokens: 16, messages: [{ role: "user", content: "Responda apenas: ok" }] }) });
        if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.erro || `código ${resp.status}`); }
        setTestes((x) => ({ ...x, ia: { ok: true, msg: "respondeu normalmente. A análise de documentos está pronta." } }));
      }
    } catch (e) {
      setTestes((x) => ({ ...x, [qual]: { ok: false, msg: `${e.message}.` } }));
    } finally { setTestando(""); }
  };
  const carregar = async () => {
    if (!AMBIENTE.DEMO) { window.dispatchEvent(new Event("focus")); setToast("Atualizando os registros compartilhados, sem substituir dados locais."); setConfirmar(false); return; }
    setErro(""); setCarregando(true);
    try {
      const { db: novo, entrarComo } = await montarPreviaERP(db, usuario);
      mutar(() => novo, "Prévia carregada com dados do ERP", { detalhe: `${novo.previaERP.nucleos} núcleos, ${novo.previaERP.usuarios} usuários` });
      if (entrarComo && trocarUsuario) trocarUsuario(entrarComo.id);
      setToast(`Prévia pronta: ${novo.previaERP.nucleos} núcleos de ${novo.previaERP.municipios} municípios.`);
    } catch (e) { setErro(`Não foi possível ler o ERP: ${e.message}. Confira se há internet e se o Supabase está acessível deste endereço.`); }
    finally { setCarregando(false); setConfirmar(false); }
  };
  return (
    <div className="flex flex-col gap-3">
      <Secao titulo={AMBIENTE.DEMO ? "Prévia com os dados do ERP" : "Dados compartilhados da Integral"} nota="ERP e Integração utilizam os mesmos registros do Supabase. As alterações são gravadas no registro correspondente, respeitando as permissões da sua conta.">
        {previa ? (
          <div className="faixa-especifica">
            <span className="ajuda" style={{ margin: 0 }}>
        Carregada em {dataHoraBR(previa.em)}: {previa.municipios} municípios, {previa.nucleos} núcleos, {previa.usuarios} usuários{previa.andamentos ? `, ${previa.andamentos} andamento(s) do CRM` : ""}{previa.observacoes ? ` e ${previa.observacoes} observação(ões)` : ""}.
            </span>
            {perm.importar && <button className="btn btn-sm" disabled={carregando} onClick={() => setConfirmar(true)}><RefreshCw size={13} />Atualizar</button>}
          </div>
        ) : (
          <p className="ajuda" style={{ margin: 0 }}>Os dados compartilhados são carregados ao entrar e atualizados automaticamente.</p>
        )}
        {erro && <div className="msg-erro" role="alert">{erro}</div>}
        {perm.importar && !previa && (
          <button className="btn btn-primario" style={{ marginTop: 12 }} disabled={carregando} onClick={() => setConfirmar(true)}>
            {carregando ? <Loader2 size={16} className="girando" /> : <DatabaseZap size={16} />}Carregar dados do ERP
          </button>
        )}
      </Secao>
      <Secao titulo="Ligações do sistema" nota="Confira aqui se o Supabase do ERP e o agente de IA estão respondendo neste endereço.">
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm" disabled={testando} onClick={() => testar("erp")}>{testando === "erp" ? <Loader2 size={13} className="girando" /> : <DatabaseZap size={13} />}Testar o Supabase do ERP</button>
          <button className="btn btn-sm" disabled={testando} onClick={() => testar("ia")}>{testando === "ia" ? <Loader2 size={13} className="girando" /> : <Sparkles size={13} />}Testar o agente de IA</button>
        </div>
        {Object.entries(testes).map(([k, r]) => (
          <div key={k} className="linha-analise" style={{ marginTop: 8 }}>
            {r.ok ? <Check size={14} style={{ color: "var(--ok)" }} /> : <AlertTriangle size={14} style={{ color: "var(--danger)" }} />}
            <span><strong style={{ fontWeight: 650 }}>{k === "erp" ? "Supabase do ERP" : "Agente de IA"}:</strong> {r.msg}</span>
          </div>
        ))}
        <div className="ajuda" style={{ marginTop: 8 }}>Lendo de {ERP_SUPABASE.url}.</div>
      </Secao>

      <Secao titulo="Registros compartilhados" nota="A abertura consulta os dados existentes. Somente as edições feitas após entrar geram gravações.">
        <ul className="lista-orientacoes">
          <li><strong>Cadastros:</strong> usuários, municípios, remessas e clientes cadastrados no financeiro, além dos núcleos e seus responsáveis.</li>
          <li><strong>Sem remessa:</strong> os núcleos entram direto no município, porque o ERP não guarda a remessa. Crie as remessas depois e mova cada núcleo para a sua.</li>
          <li><strong>Andamentos:</strong> os registros do CRM, já espelhados no ERP, entram na aba Andamentos de cada núcleo, com status, texto para o cliente, observação interna e previsão. As observações por setor e o histórico de etapas vêm junto.</li>
          <li><strong>Trabalho em equipe:</strong> metas, planos, entregáveis, ordens de serviço, agendas, eventos e conversas são consultados com as permissões da sua conta.</li>
          <li><strong>Campos próprios:</strong> as informações específicas do Integração são guardadas como complementos no Supabase.</li>
          <li><strong>Conflitos:</strong> alterações simultâneas no mesmo campo ficam pendentes para revisão. O rascunho permanece neste aparelho.</li>
        </ul>
      </Secao>
      {confirmar && (
        <ModalConfirmar titulo="Carregar os dados do ERP?" texto={AMBIENTE.DEMO ? "Os dados de demonstração serão substituídos pela prévia." : "Consultar novamente os registros compartilhados, preservando os dados locais e as alterações pendentes?"} rotuloBotao="Carregar" onFechar={() => setConfirmar(false)} onConfirmar={carregar} />
      )}
    </div>
  );
}

function ConfigTemas({ db, usuario, mutar, setToast }) {
  const tema = usuario.tema || { modo: "claro", chat: { ...CORES_CHAT_PADRAO } };
  const salvar = (fn, acao, detalhe) => mutar((d) => {
    const q = d.usuarios.find((x) => x.id === usuario.id);
    q.tema = { modo: "claro", chat: { ...CORES_CHAT_PADRAO }, ...(q.tema || {}) };
    fn(q.tema);
    return d;
  }, acao, { detalhe });
  const cor = (chave, rotulo) => (
    <div key={chave}>
      <label className="rot" htmlFor={`cor-${chave}`}>{rotulo}</label>
      <span className="linha-cor">
        <input id={`cor-${chave}`} type="color" className="entrada-cor" value={(tema.chat || {})[chave] || "#147A74"}
          onChange={(e) => salvar((t) => { t.chat = { ...t.chat, [chave]: e.target.value }; }, "Cor do chat alterada", `${rotulo}: ${e.target.value}`)} />
        <span className="ajuda" style={{ margin: 0 }}>{(tema.chat || {})[chave] || "padrão"}</span>
        {(tema.chat || {})[chave] && <button className="btn-link" onClick={() => salvar((t) => { t.chat = { ...t.chat, [chave]: "" }; }, "Cor do chat restaurada", rotulo)}>limpar</button>}
      </span>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <Secao titulo="Tema do sistema" nota="A escolha vale só para você. Cada pessoa da equipe pode usar o tema que preferir.">
        <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
          {TEMAS.map(([id, nome, desc]) => (
            <button key={id} className={`card cartao-tema${tema.modo === id ? " ativo" : ""}`} onClick={() => { salvar((t) => { t.modo = id; }, "Tema alterado", nome); setToast(`Tema ${nome.toLowerCase()} aplicado.`); }} aria-pressed={tema.modo === id}>
              <span className={`amostra-tema ${id}`}><span className="amostra-menu" /><span className="amostra-corpo"><span /><span /></span></span>
              <strong style={{ color: "var(--titulo)" }}>{nome}</strong>
              <span className="ajuda" style={{ margin: 0 }}>{desc}</span>
              {tema.modo === id && <Tag tipo="ok"><Check size={12} />Em uso</Tag>}
            </button>
          ))}
        </div>
      </Secao>

      <Secao titulo="Cores do chat" nota="Fundo da conversa e cor dos balões. Deixe em branco para seguir o tema.">
        <div className="flex flex-wrap gap-2" style={{ marginBottom: 14 }}>
          {PALETAS_CHAT.map((p) => (
            <button key={p.nome} className="btn btn-sm" onClick={() => { salvar((t) => { t.chat = { ...p.cores }; }, "Paleta do chat aplicada", p.nome); setToast(`Paleta ${p.nome.toLowerCase()} aplicada ao chat.`); }}>{p.nome}</button>
          ))}
        </div>
        <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
          {cor("fundo", "Fundo da conversa")}
          {cor("meu", "Balão das suas mensagens")}
          {cor("textoMeu", "Texto das suas mensagens")}
          {cor("outro", "Balão dos outros")}
          {cor("textoOutro", "Texto dos outros")}
        </div>
        <h3 style={{ fontSize: 14.5, margin: "18px 0 6px" }}>Como fica</h3>
        <div className="mensagens previa-chat" style={{ background: tema.chat?.fundo || undefined, borderRadius: 12, border: "1px solid var(--line)", maxHeight: "none" }}>
          <div className="mensagem" style={{ background: tema.chat?.outro || undefined, color: tema.chat?.textoOutro || undefined }}><span className="ajuda" style={{ margin: 0 }}>Bruno Kraus</span><span>Terminei as três unidades que faltavam.</span><span className="hora-msg">09:12</span></div>
          <div className="mensagem minha" style={{ background: tema.chat?.meu || undefined, color: tema.chat?.textoMeu || undefined }}><span>Perfeito, já sigo com a análise.</span><span className="hora-msg">09:15</span></div>
        </div>
      </Secao>
    </div>
  );
}

function ConfigModelos({ db, usuario, mutar, setToast }) {
  const perm = permissoes(usuario);
  const pode = perm.diretor;
  const [aberto, setAberto] = useState("contrato");
  const [rascunho, setRascunho] = useState(null);
  const [advogado, setAdvogado] = useState(null);
  const [restaurar, setRestaurar] = useState(null);
  const corpo = aberto === "oficio" ? "" : corpoDoModelo(db, aberto);
  const proprio = !!(db.modelosDoc || {})[aberto];
  const texto = rascunho !== null ? rascunho : corpo;
  const sujo = rascunho !== null && rascunho !== corpo;
  const salvarModelo = () => {
    mutar((d) => { d.modelosDoc = { ...(d.modelosDoc || {}), [aberto]: rascunho }; return d; }, "Modelo de documento alterado", { detalhe: `${MODELOS_DOC[aberto].nome}, ${rascunho.length} caracteres` });
    setRascunho(null); setToast("Modelo salvo. Os próximos documentos saem com ele.");
  };
  const salvarAdvogado = (a) => {
    const existe = (db.advogados || []).some((x) => x.id === a.id);
    mutar((d) => { d.advogados = existe ? d.advogados.map((x) => (x.id === a.id ? a : x)) : [...(d.advogados || []), a]; return d; },
      existe ? "Representante alterado" : "Representante cadastrado", { detalhe: `${a.nome}${a.oab ? `, OAB/${a.oabUf || "SC"} ${a.oab}` : ""}` });
    setAdvogado(null); setToast("Representante salvo.");
  };
  return (
    <div className="flex flex-col gap-3">
      <ModelosTermosMunicipais municipios={db.municipios} podeGerenciar={pode} ui={{Secao,Modal}} />
      <Secao titulo="Modelos dos documentos" nota="O texto é preenchido pelo próprio sistema com os dados do cadastro, sem depender de IA. Use os marcadores entre chaves para indicar onde cada informação entra.">
        {!pode && <Aviso>Só a Diretoria altera os modelos. Você pode conferir o texto aqui.</Aviso>}
        <div className="flex flex-wrap gap-1" style={{ marginBottom: 12 }}>
          {Object.entries(MODELOS_DOC).map(([id, m]) => (
            <button key={id} className={`btn btn-sm${aberto === id ? " btn-primario" : ""}`} onClick={() => { setAberto(id); setRascunho(null); }}>
              {m.nome}{(db.modelosDoc || {})[id] ? " ✎" : ""}
            </button>
          ))}
          <button className={`btn btn-sm${aberto === "oficio" ? " btn-primario" : ""}`} onClick={() => { setAberto("oficio"); setRascunho(null); }}>Ofício{db.modelosDoc?.oficio ? " ✎" : ""}</button>
        </div>
        {aberto === "oficio" ? (
      <ConfigModeloOficio modelo={db.modelosDoc?.oficio} pode={pode} salvar={modelo=>{mutar(d=>{d.modelosDoc={...(d.modelosDoc||{}),oficio:modelo};return d;},"Modelo de ofício alterado");setToast("Modelo de ofício salvo.");}}/>
        ) : <>
        <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 8 }}>
          <Tag tipo={proprio ? "ok" : "neutra"}>{proprio ? "Modelo alterado pela equipe" : "Modelo padrão"}</Tag>
          {pode && proprio && <button className="btn btn-sm" onClick={() => setRestaurar(aberto)}><Undo2 size={13} />Voltar ao padrão</button>}
        </div>
        <textarea className="inp memorial-texto" rows={16} value={texto} disabled={!pode} onChange={(e) => setRascunho(e.target.value)} aria-label={`Texto do modelo ${MODELOS_DOC[aberto].nome}`} />
        {pode && (
          <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginTop: 8 }}>
            <span className="ajuda" style={{ margin: 0 }}>{texto.length.toLocaleString("pt-BR")} caracteres</span>
            <span className="flex gap-2">
              {sujo && <button className="btn" onClick={() => setRascunho(null)}>Descartar</button>}
              <button className="btn btn-primario" disabled={!sujo} onClick={salvarModelo}><Check size={15} />Salvar modelo</button>
            </span>
          </div>
        )}
        <h3 style={{ fontSize: 14.5, margin: "18px 0 6px" }}>Marcadores disponíveis</h3>
        <div className="grade-marcadores">
          {[...MARCADORES_DOC, ["levantamento.nome", "Nome do núcleo ou via levantada"], ...MARCADORES_MEMORIAL.map(({ chave, ajuda }) => [chave, ajuda])].map(([chave, desc]) => (
            <span key={chave} className="marcador"><code>{`{{${chave}}}`}</code><span className="ajuda" style={{ margin: 0 }}>{desc}</span></span>
          ))}
        </div>
        <p className="ajuda">Use também {"{{titulo:TEXTO}}"} para o título e {"{{p:TEXTO}}"} para cada parágrafo.</p>
        </>}
      </Secao>

      <Secao titulo={`Representantes da empresa (${(db.advogados || []).length})`} nota="Quem pode receber a procuração dos clientes. Na hora de gerar, o comercial escolhe quem representa a Integral naquele documento."
        acao={pode && <button className="btn btn-sm btn-primario" onClick={() => setAdvogado({ id: uid("adv"), nome: "", nacionalidade: "brasileiro(a)", estadoCivil: "", profissao: "advogado(a)", oab: "", oabUf: "SC", cpf: "", endereco: "", ativo: true })}><Plus size={14} />Novo representante</button>}>
        {!(db.advogados || []).length && <p className="ajuda" style={{ margin: 0 }}>Nenhum representante cadastrado. Sem isso a procuração não pode ser gerada.</p>}
        {(db.advogados || []).map((a, i) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2" style={{ padding: "10px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
            <span style={{ flex: 1, minWidth: 220 }}>
              <strong style={{ color: "var(--titulo)" }}>{a.nome}</strong>{a.ativo === false && <Tag>Inativo</Tag>}
              <span className="ajuda" style={{ display: "block", margin: 0 }}>{qualificacaoAdvogado(a)}</span>
            </span>
            {pode && <button className="btn btn-sm" onClick={() => setAdvogado({ ...a })}><Pencil size={13} />Editar</button>}
          </div>
        ))}
      </Secao>

      {advogado && (
        <Modal titulo={(db.advogados || []).some((x) => x.id === advogado.id) ? "Editar representante" : "Novo representante"} largura={620} onFechar={() => setAdvogado(null)}
          rodape={<><button className="btn" onClick={() => setAdvogado(null)}>Voltar</button><button className="btn btn-primario" disabled={advogado.nome.trim().length < 3} onClick={() => salvarAdvogado({ ...advogado, nome: advogado.nome.trim() })}>Salvar</button></>}>
          <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
            <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="advn">Nome completo</label><input id="advn" className="inp" value={advogado.nome} onChange={(e) => setAdvogado((x) => ({ ...x, nome: e.target.value }))} /></div>
            <div><label className="rot" htmlFor="advsx">Sexo</label><select id="advsx" className="inp" value={advogado.sexo || ""} onChange={(e) => setAdvogado((x) => ({ ...x, sexo: e.target.value }))}><option value="">Não informado</option><option>Feminino</option><option>Masculino</option></select></div>
            <div><label className="rot" htmlFor="advna">Nacionalidade</label><input id="advna" className="inp" value={advogado.nacionalidade} onChange={(e) => setAdvogado((x) => ({ ...x, nacionalidade: e.target.value }))} /></div>
            <div><label className="rot" htmlFor="advec">Estado civil</label><input id="advec" className="inp" value={advogado.estadoCivil} onChange={(e) => setAdvogado((x) => ({ ...x, estadoCivil: e.target.value }))} /></div>
            <div><label className="rot" htmlFor="advpr">Profissão</label><input id="advpr" className="inp" value={advogado.profissao} onChange={(e) => setAdvogado((x) => ({ ...x, profissao: e.target.value }))} /></div>
            <div><label className="rot" htmlFor="advoab">OAB</label><input id="advoab" className="inp" value={advogado.oab} onChange={(e) => setAdvogado((x) => ({ ...x, oab: e.target.value }))} /></div>
            <div><label className="rot" htmlFor="advuf">UF da OAB</label><select id="advuf" className="inp" value={advogado.oabUf} onChange={(e) => setAdvogado((x) => ({ ...x, oabUf: e.target.value }))}>{UFS.map((u) => <option key={u}>{u}</option>)}</select></div>
            <div><label className="rot" htmlFor="advcpf">CPF</label><input id="advcpf" className="inp" inputMode="numeric" value={advogado.cpf} onChange={(e) => setAdvogado((x) => ({ ...x, cpf: fmtCPF(e.target.value) }))} /></div>
            <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="advend">Endereço profissional</label><input id="advend" className="inp" value={advogado.endereco} onChange={(e) => setAdvogado((x) => ({ ...x, endereco: e.target.value }))} /></div>
          </div>
          <label className="flex items-center gap-2" style={{ marginTop: 12 }}><span className="chave"><input type="checkbox" checked={advogado.ativo !== false} onChange={(e) => setAdvogado((x) => ({ ...x, ativo: e.target.checked }))} /><span /></span>Disponível para novas procurações</label>
          <div className="faixa-especifica" style={{ marginTop: 14 }}><span className="ajuda" style={{ margin: 0 }}>Como vai aparecer: {qualificacaoAdvogado(advogado)}</span></div>
        </Modal>
      )}
      {restaurar && <ModalConfirmar titulo="Voltar ao modelo padrão?" texto="O texto alterado pela equipe será descartado. Os documentos já baixados não mudam." rotuloBotao="Voltar ao padrão" onFechar={() => setRestaurar(null)} onConfirmar={() => {
        mutar((d) => { const novo = { ...(d.modelosDoc || {}) }; delete novo[restaurar]; d.modelosDoc = novo; return d; }, "Modelo de documento restaurado", { detalhe: MODELOS_DOC[restaurar].nome });
        setRestaurar(null); setRascunho(null); setToast("Modelo voltou ao padrão.");
      }} />}
    </div>
  );
}

const IconeTopografia = ({ size = 14 }) => <IconeEtapa id="topografia" tamanho={size} cor="currentColor" corCheck="currentColor" />;

export { PaginaConfig };
