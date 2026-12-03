import { INSTRUCAO_RESIDENCIA_SEIS_MESES, avaliarPrazoResidencia } from './prazo-residencia.js';
import { destinoDocumento } from './documentos-pessoas.js';
import { conferirNovoMorador } from './novo-morador.js';
import { erroCodigoMorador, proximoNumeroLivreMorador } from "./codigo-morador.js";
import { reservarCodigoCliente, chamadaReservaCodigo } from "./codigo-cliente-reserva.js";
import { requisicao, temSessao } from "./dados-compartilhados.js";
import { regrasDocumentoCliente } from "./documentos-ia-sessao.js";
import { LIMITE_DOCUMENTO_IA } from "./documentos-ia-envio.js";
import { selecaoInicialSugestoes, sugestoesSelecionadas } from "./documentos-ia-plausibilidade.js";
import { formatarTelefone } from "./telefone-mascara.js";
import { permissoes } from './permissoes.js';
import { ChevronRight, Check, Plus, AlertTriangle, ChevronLeft, UserPlus, Upload, Loader2, Trash2, Sparkles } from "lucide-react";
import { alertaSemContatoMorador, temContatoMorador } from './contato-morador.js';
import { confirmacaoSaidaNovoMorador } from './interface-regras-onda2.js';
import { exigirAnaliseReal, motivosBotaoBloqueado, podeSimularAnalise } from './interface-regras.js';
import { so, cpfValido, DOC_TIPOS, COM_CONJUGE, preenchido, unidadesDe } from './requisitos-moradores.js';
import { descreverCadastros } from './documento-repetido.js';
import { aplicarNovaUnidade, ehOrigemDaNovaUnidade, mesmoCadastro, remessasParaNovaUnidade, textoNovaUnidade } from './nova-unidade.js';
import { useState, useRef, useEffect } from "react";
import { TIPOS_ACEITOS, ROTULOS, clone, uid, fmtCPF, dataBR, setPath, impressaoDigital, processoVazio, extrair, regrasAplicaveis, analisarDocumentoIA, simularAnalise, montarLinhas, municipioDe, nomeRemessa, codigoCliente, Tag, Modal, ModalConfirmar, procurarDocumentoRepetido, ondeCadastro, regrasDoMunicipio, AMBIENTE, DOC_CATEGORIA } from './App.jsx';

function montarMorador(db, municipioId, dados) {
  const numero = proximoNumeroCliente(db, dados.remessaId);
  const m = municipioDe(db, municipioId);
  if (!m?.prefixo) throw new Error("Cadastre o prefixo do município antes de adicionar um cliente.");
  const codigo = codigoCliente(db, dados.remessaId, numero);
  // Mesma regra do banco (proteger_codigo): recusa aqui, antes de enfileirar.
  const erroCodigo = erroCodigoMorador(codigo, (db._baseArquivo || db).processos || [], null);
  if (erroCodigo) throw new Error(`${erroCodigo} Confira o prefixo no cadastro do município.`);
  const np = processoVazio(municipioId, dados.remessaId, codigo);
  np.numeroCliente = numero;
  np.unidades = Array.from({ length: Math.max(1, dados.qtdUnidades || 1) }, () => ({ id: uid("un"), area: "", memorial: "", loteQuadra: "" }));
  np.nucleoId = "";
  np.requerente.nome = dados.nome.trim();
  np.requerente.telefone = dados.telefone.trim();
  np.requerente.cpf = dados.cpf;
  np.requerente.statusCRM = "Cliente novo";
  np.endereco.municipio = m?.nome || ""; np.endereco.uf = m?.uf || "";
  np.enderecoImovel.municipio = m?.nome || ""; np.enderecoImovel.uf = m?.uf || "";
  return np;
}

function proximoNumeroCliente(db, remessaId) { return proximoNumeroLivreMorador((db._baseArquivo || db).processos, remessaId, (n) => codigoCliente(db, remessaId, n)); }

function ModalMorador({ db, usuario, municipio, remessaPadrao, onSalvar, onFechar, onAdicionarUnidade, copiarDe = null }) {
  // Nova unidade do mesmo cliente (Fase 3): o cadastro novo é uma cópia do de origem, em outra remessa.
  const [origem, setOrigem] = useState(copiarDe);
  const todasRemessas = db.remessas.filter((r) => r.municipioId === municipio.id).sort((a, b) => a.numero - b.numero);
  const remessas = origem ? remessasParaNovaUnidade(todasRemessas, origem) : todasRemessas;
  const [passo, setPasso] = useState(1);
  const [remessaId, setRemessaId] = useState(() => (remessas.some((r) => r.id === remessaPadrao) ? remessaPadrao : remessas[0]?.id || ""));
  const [nome, setNome] = useState(copiarDe?.requerente?.nome || "");
  const [telefone, setTelefone] = useState(copiarDe?.requerente?.telefone ? formatarTelefone(copiarDe.requerente.telefone) : "");
  const [cpf, setCpf] = useState(copiarDe?.requerente?.cpf ? fmtCPF(copiarDe.requerente.cpf) : "");
  const [tocouCpf, setTocouCpf] = useState(false);
  const [confirmaDup, setConfirmaDup] = useState(false);
  const [qtdUnidades, setQtdUnidades] = useState(1);
  const prefixoMunicipio = municipioDe(db, municipio.id)?.prefixo || "";
  const codigoGerado = remessaId && prefixoMunicipio ? codigoCliente(db, remessaId, proximoNumeroCliente(db, remessaId)) : "—";
  const [rascunho, setRascunho] = useState(null);
  const rascunhoRef = useRef(null);
  const [fila, setFila] = useState([]);
  const filaRef = useRef([]);
  const arquivosRef = useRef({});
  const [processando, setProcessando] = useState(false);
  const [erroArquivo, setErroArquivo] = useState("");
  const [divergencias, setDivergencias] = useState([]);
  const [selecaoIA, setSelecaoIA] = useState({});
  const [preenchidos, setPreenchidos] = useState(0);
  const [confirmarSaida, setConfirmarSaida] = useState(null);
  // PEND-18: reserva do número no servidor ao concluir (um pedido de reserva por remessa nesta abertura).
  const [reservando, setReservando] = useState(false);
  const pedidosReserva = useRef({}), aberto = useRef(true);
  useEffect(() => { aberto.current = true; return () => { aberto.current = false; }; }, []);
  const inputRef = useRef(null);
  // One client id and one operation id per opening: a repeated "Concluir"
  // (double click, slow render) never registers a second client.
  const idMorador = useRef(null), idOperacaoMorador = useRef(null), concluido = useRef(false);
  if (!idMorador.current) { idMorador.current = uid("p"); idOperacaoMorador.current = uid("a"); }
  const perm = permissoes(usuario);

  // COD-C4: o mesmo CPF em outra remessa ou município (índice completo, consulta pontual no servidor).
  const [docRepetido, setDocRepetido] = useState({ cpf: "", outros: [], conferindo: false });
  const [confirmaDocRepetido, setConfirmaDocRepetido] = useState(false);
  useEffect(() => {
    const d = so(cpf); setConfirmaDocRepetido(false);
    if (!cpfValido(cpf)) { setDocRepetido({ cpf: d, outros: [], conferindo: false }); return undefined; }
    let vivo = true; setDocRepetido({ cpf: d, outros: [], conferindo: true });
    const t = setTimeout(() => { procurarDocumentoRepetido(db, { id: idMorador.current }, d).then((outros) => { if (vivo) setDocRepetido({ cpf: d, outros, conferindo: false }); }); }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [cpf]); // eslint-disable-line react-hooks/exhaustive-deps
  const docAtual = docRepetido.cpf === so(cpf) ? docRepetido : { outros: [], conferindo: cpfValido(cpf) };
  // A origem da nova unidade não conta como CPF repetido: é a mesma pessoa, de propósito.
  const outrosDoc = docAtual.outros.filter((o) => !ehOrigemDaNovaUnidade(o, origem));
  const { cpfOk, cpfDup, nomeDup, codigoDuplicado, erros } = conferirNovoMorador({ remessaId, prefixoMunicipio, codigoGerado, nome, cpf, confirmaDup, documentoRepetido: outrosDoc.length, confirmaDocumentoRepetido: confirmaDocRepetido, conferindoDocumento: docAtual.conferindo }, db.processos, (db._baseArquivo || db).processos);
  const docFora = cpfOk && !cpfDup ? outrosDoc : [];
  // Cadastro do mesmo CPF em outra remessa deste município, já aberto neste aparelho: pode virar a origem da nova unidade.
  const fichaCompleta = (o) => (db.processos || []).find((p) => mesmoCadastro(p, o) && !p._resumo);
  const copiavel = !origem ? docFora.map(fichaCompleta).find((p) => p && p.municipioId === municipio.id && p.remessaId !== remessaId) : null;

  if (!remessas.length) {
    return (
      <Modal titulo={origem ? `Nova unidade de ${origem.codigo}` : "Novo cliente"} onFechar={onFechar} rodape={<button className="btn" onClick={onFechar}>Entendi</button>}>
        <p style={{ margin: 0 }}>{origem ? `${municipio.nome} não tem outra remessa além da de ${origem.codigo}. Crie a remessa da nova unidade primeiro; outra unidade na mesma remessa é adicionada como letra no código do cliente.` : `${municipio.nome} ainda não tem remessa. Todo cliente precisa estar em uma remessa: crie a remessa primeiro.`}</p>
      </Modal>
    );
  }

  const atualizarItem = (id, mud) => { filaRef.current = filaRef.current.map((i) => (i.id === id ? { ...i, ...mud } : i)); setFila(filaRef.current); };
  const definirRascunho = (np) => { rascunhoRef.current = np; setRascunho(np); };
  const avancar = () => {
    const semContato = alertaSemContatoMorador(telefone);
    if (semContato && !window.confirm(semContato)) return;
    const np = montarMorador(db, municipio.id, { remessaId, nome, telefone, cpf, qtdUnidades }); // nasce sem núcleo; ele é escolhido depois, na ficha
    if (origem) Object.assign(np, aplicarNovaUnidade(np, origem, { categorias: DOC_CATEGORIA, manterDoNovo: true })); // nome, CPF e telefone ficam os digitados aqui
    np.id = idMorador.current;
    definirRascunho(np);
    setPasso(2);
  };
  const escolherArquivos = (lista) => {
    setErroArquivo("");
    const novos = [];
    Array.from(lista || []).forEach((f) => {
      if (!TIPOS_ACEITOS.includes(f.type)) { setErroArquivo(`"${f.name}" não foi aceito. Envie PDF, JPG, PNG ou WEBP.`); return; }
      if (f.size > LIMITE_DOCUMENTO_IA) { setErroArquivo(`"${f.name}" passa de 20 MB.`); return; }
      const id = uid("arq");
      arquivosRef.current[id] = f;
      novos.push({ id, nome: f.name, tamanho: f.size, tipoEsperado: "auto", estado: "fila", erro: "", resumo: "" });
    });
    filaRef.current = [...filaRef.current, ...novos];
    setFila(filaRef.current);
    if (inputRef.current) inputRef.current.value = "";
  };
  const aplicarAnalise = (np, res, simulado, meta) => {
    let tipo = DOC_TIPOS[res.tipo] ? res.tipo : "outro";
    if (tipo === "identidade" && res.pessoa === "conjuge") tipo = "identidade_conjuge";
    const r2 = { ...res, tipo };
    const destino = destinoDocumento(r2, extrair(np));
    const linhas = montarLinhas(r2, extrair(np));
    const novo = clone(np);
    // A IA não preenche a ficha sozinha: tudo o que ela leu vira sugestão para aceite campo a campo.
    const avaliadas = regrasAplicaveis(regrasDoMunicipio(db, municipio?.id), tipo).map((r) => {
      const got = tipo === "comp_residencia" && r.id === "rg_residencia_90" && r.instrucao === INSTRUCAO_RESIDENCIA_SEIS_MESES ? avaliarPrazoResidencia(res.campos) : (res.regras || []).find((x) => x.id === r.id);
      return { id: r.id, nome: r.nome, gravidade: r.gravidade, resultado: got?.resultado || "nao_verificada", observacao: got?.observacao || "" };
    }).filter((x) => x.resultado !== "nao_aplicavel");
    novo.docs.push({ id: uid("d"), tipo, pessoaId: destino?.id || "nao_identificada", pessoaNome: destino?.pessoa.nome || "Pessoa não identificada", nomeArquivo: meta.nome, tamanho: meta.tamanho, impressao: meta.impressao, status: "recebido", data: new Date().toISOString(), por: usuario.nome, origem: simulado ? "simulação" : "análise por IA", confianca: res.confianca, legivel: res.legivel !== false, alertas: res.alertas || [], regras: avaliadas, arquivoDescartado: true });
    const falhas = avaliadas.filter((x) => x.resultado === "nao_atende");
    const div = linhas.map((l) => ({ ...l, doc: DOC_TIPOS[tipo] }));
    const conferir = linhas.filter((l) => l.diverge || l.implausivel).length;
    const partes = [`${linhas.length} ${linhas.length === 1 ? "campo sugerido" : "campos sugeridos"}`];
    if (conferir) partes.push(`${conferir} para conferir`);
    if (falhas.length) partes.push(`${falhas.length} ${falhas.length === 1 ? "regra não atendida" : "regras não atendidas"}`);
    if (res.legivel === false) partes.push("documento ilegível");
    return { novo, aplicados: 0, divergencias: div, resumo: `${DOC_TIPOS[tipo]}: ${partes.join(", ")}`, falhas };
  };
  const analisar = async ({ simular = false, soId = null } = {}) => {
    setProcessando(true);
    const alvos = filaRef.current.filter((i) => (soId ? i.id === soId : i.estado === "fila"));
    for (const item of alvos) {
      atualizarItem(item.id, { estado: "analisando", erro: "" });
      const arq = arquivosRef.current[item.id];
      try {
        const meta = arq ? { nome: arq.name, tamanho: arq.size, impressao: await impressaoDigital(arq) } : { nome: item.nome, tamanho: item.tamanho, impressao: "" };
        const np = rascunhoRef.current;
        exigirAnaliseReal({ demo: AMBIENTE.DEMO, simular, temArquivo: !!arq });
        const res = simular || !arq
          ? simularAnalise(item.tipoEsperado, np, db.regrasIA)
          : await analisarDocumentoIA(arq, item.tipoEsperado, regrasDocumentoCliente(regrasDoMunicipio(db, municipio?.id), item.tipoEsperado), { requerente: np.requerente.nome, conjuge: np.conjuge.nome }, { regrasObrigatorias: regrasDoMunicipio(db, municipio?.id) });
        const out = aplicarAnalise(np, res, simular || !arq, meta);
        definirRascunho(out.novo);
        setPreenchidos((x) => x + out.aplicados);
        setDivergencias((ds) => [...ds.filter((d) => !out.divergencias.some((o) => o.path === d.path)), ...out.divergencias]);
        setSelecaoIA((sel) => ({ ...sel, ...selecaoInicialSugestoes(out.divergencias) }));
        delete arquivosRef.current[item.id];
        atualizarItem(item.id, { estado: "ok", resumo: out.resumo, simulado: simular || !arq });
      } catch (e) {
        atualizarItem(item.id, { estado: "erro", erro: e.message });
      }
    }
    setProcessando(false);
  };
  const dispensarSugestoes = () => { setDivergencias([]); setSelecaoIA({}); };
  const aplicarSugestoes = () => {
    const escolhidas = sugestoesSelecionadas(divergencias, selecaoIA);
    if (escolhidas.length) { const c = clone(rascunhoRef.current); escolhidas.forEach((l) => setPath(c, l.path, l.sugerido)); definirRascunho(c); setPreenchidos((x) => x + escolhidas.length); }
    dispensarSugestoes();
  };
  const removerItem = (id) => { delete arquivosRef.current[id]; filaRef.current = filaRef.current.filter((i) => i.id !== id); setFila(filaRef.current); };
  const descartarTudo = () => { arquivosRef.current = {}; };
  const fechar = () => { const saida = confirmacaoSaidaNovoMorador({ passo, nome, telefone, cpf, documentosAnalisados: fila.filter((i) => i.estado === "ok").length }); if (saida) setConfirmarSaida(saida); else { descartarTudo(); onFechar(); } };
  // USO-C9: "Concluir e cadastrar outro" grava pelo mesmo caminho e já reabre o Novo morador.
  // PEND-18: com internet, o número vem de uma reserva no servidor (dois aparelhos na mesma remessa não
  // recebem o mesmo). Sem internet, sem resposta em 8 s ou sem a função no banco, fica o número do aparelho.
  const reservarNumero = async () => {
    const np = rascunhoRef.current;
    if (AMBIENTE.DEMO || !np?.remessaId || !temSessao() || navigator.onLine === false) return;
    const pedido = pedidosReserva.current[np.remessaId] || (pedidosReserva.current[np.remessaId] = uid("res"));
    const reserva = await reservarCodigoCliente({ pedido, remessaId: np.remessaId, montarCodigo: (n) => codigoCliente(db, np.remessaId, n), minimo: proximoNumeroCliente(db, np.remessaId) }, chamadaReservaCodigo(requisicao));
    if (reserva && rascunhoRef.current === np) definirRascunho({ ...np, codigo: reserva.codigo, numeroCliente: reserva.numero });
  };
  const concluir = (proximo) => { if (concluido.current) return; concluido.current = true; const codigoPrevisto = rascunhoRef.current?.codigo; setReservando(true); reservarNumero().catch(() => {}).then(() => { if (!aberto.current) return; setReservando(false); try { descartarTudo(); onSalvar(rascunhoRef.current, { idOperacao: idOperacaoMorador.current, docs: fila.filter((i) => i.estado === "ok").length, campos: preenchidos, simulados: fila.filter((i) => i.simulado).length, codigoPrevisto, proximo: proximo === true }); } catch (e) { concluido.current = false; throw e; } }); };

  const pendentesFila = fila.filter((i) => i.estado === "fila").length;
  const cpfDivergente = divergencias.some((d) => d.cpf);
  const qtdSugestoesIA = sugestoesSelecionadas(divergencias, selecaoIA).length;
  const docsRecebidos = new Set((rascunho?.docs || []).map((d) => d.tipo));
  const sugeridos = ["identidade", "comp_residencia", "estado_civil", "comp_renda", "comp_posse", ...(rascunho && COM_CONJUGE.includes(rascunho.requerente.estadoCivil) ? ["identidade_conjuge"] : [])];
  const mostrarValor = (path, v) => (/cpf$/.test(path) ? fmtCPF(v) : /(nascimento|dataUniao)$/.test(path) ? dataBR(v) : v);
  const resumoFicha = rascunho ? [
    ["Requerente", "requerente", ["nome", "cpf", "rg", "rgOrgao", "nascimento", "mae", "pai", "estadoCivil", "regimeBens", "dataUniao", "profissao", "renda", "telefone"]],
    ["Cônjuge", "conjuge", ["nome", "cpf", "rg", "nascimento", "mae", "profissao", "renda"]],
    ["Endereço", "endereco", ["logradouro", "numero", "bairro", "municipio", "uf", "cep"]],
    ["Imóvel", "imovel", ["area"]],
  ].map(([titulo, sec, campos]) => ({ titulo, itens: campos.map((k) => [k, rascunho[sec][k]]).filter(([, v]) => preenchido(v)).map(([k, v]) => [ROTULOS[k] || k, mostrarValor(`${sec}.${k}`, v)]) })).filter((g) => g.itens.length) : [];

  const etapas = (
    <div className="flex items-center gap-2" style={{ marginBottom: 14, fontSize: 13.5 }} aria-label="Etapas do cadastro">
      {[["1", "Dados básicos"], ["2", "Documentos"]].map(([n, t], i) => (
        <span key={n} className="flex items-center gap-2" style={{ color: passo === i + 1 ? "var(--primary)" : "var(--muted)", fontWeight: passo === i + 1 ? 700 : 600 }}>
          {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
          <span style={{ width: 22, height: 22, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", background: passo > i + 1 ? "var(--ok)" : passo === i + 1 ? "var(--primary)" : "var(--pill)", color: passo >= i + 1 ? "#fff" : "var(--muted)", fontSize: 12 }}>{passo > i + 1 ? <Check size={12} strokeWidth={3} /> : n}</span>{t}
        </span>
      ))}
    </div>
  );

  if (passo === 1) {
    return (
      <>
      <Modal titulo={origem ? `Nova unidade de ${origem.codigo}` : "Novo cliente"} largura={560} onFechar={fechar}
        rodape={<>{erros.length > 0 && <span id="mmotivos" className="ajuda" role="status" style={{ flex: "1 1 100%", margin: 0, textAlign: "right" }}>{motivosBotaoBloqueado(erros)}</span>}<button className="btn" onClick={fechar}>Voltar</button><button className="btn btn-primario" disabled={erros.length > 0} aria-describedby={erros.length > 0 ? "mmotivos" : undefined} onClick={avancar}>Continuar para os documentos<ChevronRight size={15} /></button></>}>
        {etapas}
        {origem && <div className="tag tag-ok" data-nova-unidade={origem.codigo} style={{ marginBottom: 12, borderRadius: 10, padding: "10px 12px", whiteSpace: "normal", display: "block" }}>{textoNovaUnidade(origem)}</div>}
        <div className="fg" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div>
            <span className="rot">Município</span>
            <div className="inp" style={{ background: "var(--hover)", color: "var(--muted)", display: "flex", alignItems: "center" }}>{municipio.nome}/{municipio.uf}</div>
          </div>
          <div>
            <label className="rot" htmlFor="mrem">Remessa</label>
            <select id="mrem" className="inp" value={remessaId} onChange={(e) => { setRemessaId(e.target.value); setConfirmaDup(false); }}>
              {remessas.map((r) => <option key={r.id} value={r.id}>{nomeRemessa(db, r)}{r.titulo ? `, ${r.titulo}` : ""}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <span className="rot">Núcleo</span>
            <p className="ajuda" style={{ margin: 0 }}>O cliente entra sem núcleo. O núcleo é escolhido depois, no campo Núcleo da aba Cadastro da ficha.</p>
          </div>
          <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="mnomer">Nome do cliente</label><input id="mnomer" className="inp" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="off" /></div>
          <div style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor="mtel">WhatsApp ou telefone</label><input id="mtel" className="inp" inputMode="tel" value={telefone} onChange={(e) => setTelefone(formatarTelefone(e.target.value))} autoComplete="off" />{!temContatoMorador(telefone) && <div className="ajuda">Peça o número agora: é por ele que a equipe fala com o cliente.</div>}</div>
          <div>
            <label className="rot" htmlFor="mcpf">CPF (obrigatório)</label>
            <input id="mcpf" className={`inp${tocouCpf && cpf && !cpfOk ? " erro" : ""}`} inputMode="numeric" value={cpf} autoComplete="off" onBlur={() => setTocouCpf(true)} onChange={(e) => { setCpf(fmtCPF(e.target.value)); setConfirmaDup(false); }} aria-required="true" />
            {tocouCpf && !cpf && <div className="msg-erro">O CPF é obrigatório.</div>}
            {tocouCpf && cpf && !cpfOk && <div className="msg-erro">CPF inválido. Confira os dígitos.</div>}
          </div>
          <div>
            <label className="rot" htmlFor="mqtd">Unidades a regularizar</label>
            <select id="mqtd" className="inp" value={qtdUnidades} onChange={(e) => setQtdUnidades(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((q) => <option key={q} value={q}>{q}</option>)}</select>
          </div>
          <div>
            <span className="rot">Prefixo do município</span>
            <div className="inp" style={{ background: "var(--hover)" }}>{prefixoMunicipio || "Não cadastrado"}</div>
            <div className="ajuda">O prefixo pode ser cadastrado ou alterado em Editar município.</div>
            {!prefixoMunicipio && <div className="msg-erro">Cadastre o prefixo no município antes de continuar.</div>}
            {codigoDuplicado && <div className="msg-erro">Este código já existe. Confira o prefixo no cadastro do município.</div>}
            <span className="rot" style={{ marginTop: 8 }}>Código gerado</span>
            <div className="inp" style={{ background: "var(--hover)", display: "flex", alignItems: "center", fontWeight: 700, color: "var(--primary)", letterSpacing: ".02em" }}>{codigoGerado}</div>
            {qtdUnidades > 1 && remessaId && <div className="ajuda">Unidades: {Array.from({ length: qtdUnidades }, (_, i) => `${codigoGerado}${String.fromCharCode(65 + i)}`).join(", ")}</div>}
          </div>
        </div>
        {cpfDup && (
          <div className="tag tag-pend" style={{ marginTop: 12, borderRadius: 10, padding: "10px 12px", whiteSpace: "normal", display: "block" }}>
            <div style={{ marginBottom: 8 }}>Este CPF já é do cliente {cpfDup.codigo} ({cpfDup.requerente.nome}) nesta remessa. Se for outra unidade da mesma pessoa, adicione a unidade ao cliente: ela recebe a próxima letra no código.</div>
            <div className="flex flex-wrap items-center gap-3">
              {onAdicionarUnidade && perm.criarMoradores && <button className="btn btn-sm btn-primario" onClick={() => onAdicionarUnidade(cpfDup)}><Plus size={14} />Adicionar unidade {cpfDup.codigo}{String.fromCharCode(65 + unidadesDe(cpfDup).length)}</button>}
              <label className="flex items-center gap-2" style={{ fontWeight: 500, color: "var(--text)" }}><input type="checkbox" checked={confirmaDup} onChange={(e) => setConfirmaDup(e.target.checked)} style={{ accentColor: "#0F5F5B" }} />Cadastrar como outro cliente mesmo assim</label>
            </div>
          </div>
        )}
        {docFora.length > 0 && (
          <div className="tag tag-pend" style={{ marginTop: 12, borderRadius: 10, padding: "10px 12px", whiteSpace: "normal", display: "block" }}>
            <div style={{ marginBottom: 8 }}>Este CPF já está em {descreverCadastros(docFora, (o) => ondeCadastro(db, o))}. {copiavel ? `Se for outra unidade da mesma pessoa, em outro lote, crie a nova unidade nesta remessa: o cadastro de ${copiavel.codigo} é copiado, com código novo.` : "Se for outra unidade da mesma pessoa, abra o cadastro existente e use Nova unidade em outra remessa."}</div>
            {copiavel && perm.criarMoradores && <button className="btn btn-sm btn-primario" style={{ marginBottom: 8 }} onClick={() => { setOrigem(copiavel); setNome(copiavel.requerente?.nome || nome); if (copiavel.requerente?.telefone && !telefone) setTelefone(formatarTelefone(copiavel.requerente.telefone)); }}><Plus size={14} />Nova unidade: copiar o cadastro de {copiavel.codigo}</button>}
            <label className="flex items-center gap-2" style={{ fontWeight: 500, color: "var(--text)" }}><input type="checkbox" checked={confirmaDocRepetido} onChange={(e) => setConfirmaDocRepetido(e.target.checked)} style={{ accentColor: "#0F5F5B" }} />Cadastrar como outro cliente mesmo assim</label>
          </div>
        )}
        {nomeDup && <div className="tag tag-pend" style={{ marginTop: 12, borderRadius: 10, padding: "8px 12px", whiteSpace: "normal" }}><AlertTriangle size={14} />Já existe {nomeDup.codigo} com o mesmo nome nesta remessa. Confira antes de continuar.</div>}
        <div className="ajuda" style={{ marginTop: 10 }}>Na próxima etapa você adiciona os documentos e a IA sugere o restante da ficha, para você aceitar campo a campo.</div>
      </Modal>
      {confirmarSaida && <ModalConfirmar {...confirmarSaida} onFechar={() => setConfirmarSaida(null)} onConfirmar={() => { setConfirmarSaida(null); descartarTudo(); onFechar(); }} />}
      </>
    );
  }

  return (
    <Modal titulo={`Documentos de ${rascunho.requerente.nome}`} largura={860} onFechar={fechar}
      rodape={<>
        <button className="btn" disabled={processando || fila.some((i) => i.estado === "ok")} onClick={() => { descartarTudo(); filaRef.current = []; setFila([]); setPasso(1); }} title="Só é possível voltar antes de analisar documentos"><ChevronLeft size={15} />Dados básicos</button>
        <button className="btn" disabled={processando || pendentesFila > 0 || divergencias.length > 0} onClick={() => concluir(true)} title="Grava este cliente e abre o próximo cadastro na mesma remessa">Concluir e cadastrar outro</button>
        <button className="btn btn-primario" disabled={processando || pendentesFila > 0 || divergencias.length > 0} onClick={concluir}><UserPlus size={15} />{fila.some((i) => i.estado === "ok") ? "Concluir cadastro" : "Concluir sem documentos"}</button>
      </>}>
      {etapas}
      <p style={{ margin: "0 0 12px", color: "var(--muted)" }}>Adicione os documentos do cliente. A IA lê cada um, sugere os campos da ficha para você aceitar e confere as regras da Integral. Depois da análise os arquivos são descartados; fica só o resultado.</p>

      <div className="flex flex-wrap gap-1" style={{ marginBottom: 12 }}>
        {sugeridos.map((t) => <Tag key={t} tipo={docsRecebidos.has(t) ? "ok" : undefined}>{docsRecebidos.has(t) ? <Check size={12} /> : null}{DOC_TIPOS[t]}</Tag>)}
      </div>

      <input ref={inputRef} type="file" multiple accept=".pdf,image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={(e) => escolherArquivos(e.target.files)} />
      <div className="soltar-docs" role="button" tabIndex={0} onClick={() => !processando && inputRef.current?.click()} onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !processando) { e.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!processando) escolherArquivos(e.dataTransfer.files); }}>
        <Upload size={24} />
        <strong>Adicionar documentos</strong>
        <span className="ajuda" style={{ margin: 0 }}>Clique ou arraste. RG, CNH, certidões, comprovantes e contrato de posse. PDF ou foto, até 20 MB cada.</span>
      </div>
      {erroArquivo && <div className="msg-erro" role="alert">{erroArquivo}</div>}

      {fila.length > 0 && (
        <div className="rolagem" style={{ marginTop: 12 }}>
          <table className="tab">
            <thead><tr><th>Arquivo</th><th>Tipo</th><th>Situação</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {fila.map((i) => (
                <tr key={i.id}>
                  <td style={{ maxWidth: 220, wordBreak: "break-word" }}>{i.nome}{i.resumo && <div className="ajuda" style={{ margin: 0 }}>{i.resumo}</div>}{i.erro && <div className="msg-erro" style={{ margin: 0 }}>A análise não terminou: {i.erro}</div>}</td>
                  <td style={{ minWidth: 190 }}>
                    <select className="inp" value={i.tipoEsperado} disabled={i.estado === "ok" || i.estado === "analisando"} onChange={(e) => atualizarItem(i.id, { tipoEsperado: e.target.value })} aria-label={`Tipo de ${i.nome}`}>
                      <option value="auto">IA identifica</option>
                      {Object.entries(DOC_TIPOS).filter(([k]) => k !== "outro").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td>{i.estado === "fila" ? <Tag>Na fila</Tag> : i.estado === "analisando" ? <Tag tipo="neutra"><Loader2 size={12} className="girando" />Analisando</Tag> : i.estado === "ok" ? <Tag tipo="ok"><Check size={12} />{i.simulado ? "Simulado" : "Analisado"}</Tag> : <Tag tipo="bloq">Erro</Tag>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {i.estado === "erro" && <span className="flex gap-1"><button className="btn btn-sm" disabled={processando} onClick={() => analisar({ soId: i.id })}>Tentar de novo</button>{podeSimularAnalise(AMBIENTE.DEMO) && <button className="btn btn-sm" disabled={processando} onClick={() => analisar({ soId: i.id, simular: true })}>Simular</button>}</span>}
                    {(i.estado === "fila" || i.estado === "erro") && <button className="btn-icone" disabled={processando} onClick={() => removerItem(i.id)} aria-label={`Remover ${i.nome}`} style={{ marginLeft: 4 }}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pendentesFila > 0 && (
        <div className="flex flex-wrap gap-2" style={{ marginTop: 12 }}>
          <button className="btn btn-primario" disabled={processando} onClick={() => analisar()}>{processando ? <Loader2 size={16} className="girando" /> : <Sparkles size={16} />}Analisar {pendentesFila} {pendentesFila === 1 ? "documento" : "documentos"} com IA</button>
          {podeSimularAnalise(AMBIENTE.DEMO) && <button className="btn" disabled={processando} onClick={() => analisar({ simular: true })} title="Mostra o fluxo sem enviar arquivos à IA">Simular análise</button>}
        </div>
      )}

      {divergencias.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Sugestões da IA para a ficha</h3>
          <p className="ajuda" style={{ margin: "0 0 8px" }}>Nada disto foi preenchido ainda. Marque os campos que quer aceitar e confirme; os desmarcados ficam como estão.</p>
          <div className="rolagem">
            <table className="tab">
              <thead><tr><th style={{ width: 36 }}><span className="sr-only">Aplicar</span></th><th>Campo</th><th>Na ficha</th><th>No documento</th></tr></thead>
              <tbody>
                {divergencias.map((d) => (
                  <tr key={d.path} style={d.implausivel || d.cpf ? { background: "var(--danger-bg)" } : d.diverge ? { background: "var(--warning-bg)" } : undefined}>
                    <td><input type="checkbox" aria-label={`Aplicar ${d.rot}`} checked={!!selecaoIA[d.path] && !d.implausivel} disabled={processando || !!d.implausivel} onChange={() => setSelecaoIA((sel) => ({ ...sel, [d.path]: !sel[d.path] }))} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} /></td>
                    <td>{d.rot}<div className="ajuda" style={{ margin: 0 }}>{d.doc}</div></td>
                    <td style={{ color: d.atual ? "var(--text)" : "var(--muted)" }}>{d.atual ? mostrarValor(d.path, d.atual) : "vazio"}</td>
                    <td><strong style={{ fontWeight: 650 }}>{mostrarValor(d.path, d.sugerido)}</strong>
                      {d.implausivel && <div role="alert" style={{ fontSize: 12.5, color: "var(--danger)", fontWeight: 650 }}>{d.implausivel} Não pode ser aplicado; confira o documento.</div>}
                      {d.cpf && !d.implausivel && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>O CPF do documento é diferente do digitado.</div>}
                      {d.diverge && !d.cpf && <div style={{ fontSize: 12.5, color: "var(--warning)" }}>Diferente do digitado. Confira antes de trocar.</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
            <button className="btn btn-primario" disabled={processando || !qtdSugestoesIA} onClick={aplicarSugestoes}><Sparkles size={16} />Preencher {qtdSugestoesIA} {qtdSugestoesIA === 1 ? "campo" : "campos"} na ficha</button>
            <button className="btn" disabled={processando} onClick={dispensarSugestoes}>Dispensar sugestões</button>
          </div>
        </div>
      )}

      {resumoFicha.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Ficha preenchida até agora{preenchidos ? `, ${preenchidos} ${preenchidos === 1 ? "campo" : "campos"} pela IA` : ""}</h3>
          <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
            {resumoFicha.map((g) => (
              <div key={g.titulo} style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "10px 12px" }}>
                <strong style={{ color: "var(--titulo)", fontSize: 14 }}>{g.titulo}</strong>
                {g.itens.map(([rot, v]) => <div key={rot} className="flex justify-between gap-2" style={{ fontSize: 13, padding: "2px 0" }}><span style={{ color: "var(--muted)" }}>{rot}</span><span style={{ textAlign: "right", fontWeight: 600 }}>{v}</span></div>)}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="ajuda" style={{ marginTop: 12 }}>
        {reservando ? "Reservando o número do cliente no servidor…" : cpfDivergente ? "Resolva a diferença de CPF para concluir." : divergencias.length > 0 ? "Preencha os campos escolhidos ou dispense as sugestões da IA para concluir." : pendentesFila > 0 ? "Analise os documentos da fila ou remova-os para concluir." : "Documentos que faltarem podem ser adicionados depois, na aba Documentos e IA da ficha."}
      </div>
      {confirmarSaida && <ModalConfirmar {...confirmarSaida} onFechar={() => setConfirmarSaida(null)} onConfirmar={() => { setConfirmarSaida(null); descartarTudo(); onFechar(); }} />}
    </Modal>
  );
}

export { ModalMorador };
