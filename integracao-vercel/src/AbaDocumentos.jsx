import { INSTRUCAO_RESIDENCIA_SEIS_MESES, avaliarPrazoResidencia } from './prazo-residencia.js';
import { pessoasParaIA, destinoDocumento, pessoasDocumentais } from './documentos-pessoas.js';
import { registrarVerificacaoHumana, documentoMaisRecente } from './documentos-verificacao-humana.js';
import { criarSessaoDocumentosIA, regrasDocumentoCliente, obterConfiguracaoDocumentosIA } from "./documentos-ia-sessao.js";
import { LIMITE_DOCUMENTO_IA, enviarPedidoIA } from "./documentos-ia-envio.js";
import { selecaoInicialSugestoes, podePreMarcarSugestoes, sugestoesSelecionadas } from "./documentos-ia-plausibilidade.js";
import ObservacoesDocumentos from './ObservacoesDocumentos.jsx';
import { TermosCompromissoMunicipais } from './TermosMunicipais.jsx';
import { podeGerarTermosMunicipais } from './termos-municipais.js';
import { Fingerprint, Check, X, Upload, FileText, Loader2, Sparkles, AlertTriangle, AlertCircle, Database } from "lucide-react";
import { podeSimularAnalise } from './interface-regras.js';
import { cpfValido, DOC_TIPOS, temConjuge, docBloqueado, unidadesDe, codigoUnidade } from './requisitos-moradores.js';
import { useState, useRef, useEffect, useContext } from "react";
import { AbasContext } from './AbasInternas.jsx';
import { URL_IA, cabecalhosIA, TIPOS_ACEITOS, EXTENSOES_ACEITAS, DOC_CATEGORIA, CATEGORIAS, uid, fmtCPF, dataBR, impressaoDigital, analisarDocumentoIA, simularAnalise, montarLinhas, PreviaDocumento, baixarDocumentoCliente, municipioDe, nucleoDe, nomeNucleo, Tag, Secao, Modal, ModalMotivo, regrasDoMunicipio, useTimbrado, AMBIENTE } from './App.jsx';

const MAX_LOTE = 12;

function AbaDocumentos({ p, db, usuario, perm, mutar, setToast, rascunho, aplicarIA, cancelado, onEdicaoPendente, recarregar }) {
  const timbradoTermo = useTimbrado(db, p.municipioId);
  const abas = useContext(AbasContext);
  const regrasMun = regrasDoMunicipio(db, p.municipioId);
  const [tipoEsperado, setTipoEsperado] = useState("auto");
  const [pessoaEscolhida, setPessoaEscolhida] = useState("");
  const [arquivos, setArquivos] = useState([]);
  const [fila, setFila] = useState(null);
  const [lote, setLote] = useState([]);
  const [estado, setEstado] = useState("ocioso");
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState(null);
  const [selecao, setSelecao] = useState({});
  const [forcar, setForcar] = useState(null);
  const [verificarHumano, setVerificarHumano] = useState(null);
  const inputRef = useRef(null);
  const sessaoIA = useRef(null);
  if (!sessaoIA.current) sessaoIA.current = criarSessaoDocumentosIA();
  const processandoRef = useRef(false);
  const ativoRef = useRef(true);
  const registradosRef = useRef(new Set());
  useEffect(() => {
    ativoRef.current = true;
    return () => { ativoRef.current = false; sessaoIA.current.limpar(); };
  }, []);
  const regras = regrasMun;
  const podeEnviar = !cancelado && (perm.editarClientes || perm.cadastro || perm.social);
  const podeSecao = (path) => { const s = path.split(".")[0]; return perm.editarClientes || (s === "imovel" ? perm.imovel : s === "social" ? perm.social : perm.cadastro); };
  const qtdRegras = regrasDocumentoCliente(regras, tipoEsperado).length;

  const arquivo = arquivos[0] || null;
  const descartarArquivo = () => { if (processandoRef.current) return; sessaoIA.current.limpar(); setArquivos([]); if (inputRef.current) inputRef.current.value = ""; };
  const escolher = (lista) => {
    if (processandoRef.current) return;
    setErro(""); setResultado(null); setEstado("ocioso");
    const escolhidos = Array.from(lista || []);
    if (!escolhidos.length) { setArquivos([]); return; }
    const recusados = [];
    const aceitos = escolhidos.filter((f) => {
      const extensaoOk = /\.(pdf|jpe?g|png|webp|gif|heic|heif|tiff?|bmp|avif)$/i.test(f.name);
      if (!TIPOS_ACEITOS.includes(f.type) && !extensaoOk) { recusados.push(`${f.name}: formato não aceito`); return false; }
      if (f.size > LIMITE_DOCUMENTO_IA) { recusados.push(`${f.name}: ${(f.size / 1048576).toFixed(1)} MB, acima de 20 MB`); return false; }
      return true;
    }).slice(0, MAX_LOTE);
    if (escolhidos.length > MAX_LOTE) recusados.push(`só os primeiros ${MAX_LOTE} arquivos entram de uma vez`);
    setArquivos(aceitos);
    if (recusados.length) setErro(`${recusados.join(". ")}.`);
    if (inputRef.current) inputRef.current.value = "";
  };
  const tirarDaLista = (k) => { if (!processandoRef.current) setArquivos((x) => x.filter((y, j) => j !== k)); };
  const contextoDoProcesso = () => {
    const enderecoCurto = (e) => [e?.logradouro, e?.numero, e?.bairro].map((x) => String(x || "").trim()).filter(Boolean).join(", ");
    const n = nucleoDe(db, p.nucleoId);
    const m = municipioDe(db, p.municipioId);
    return {
      requerente: rascunho.requerente.nome, conjuge: rascunho.conjuge.nome,
      // IA-C6: o CPF do requerente só vai quando o documento pode ser dele.
      cpf: (!pessoaEscolhida || pessoaEscolhida === "requerente") && cpfValido(rascunho.requerente.cpf) ? fmtCPF(rascunho.requerente.cpf) : "",
      // Residência e imóvel a regularizar vão separados: a conta do imóvel não comprova residência.
      endereco: enderecoCurto(rascunho.endereco),
      enderecoImovel: enderecoCurto(rascunho.enderecoImovel),
      estadoCivil: rascunho.requerente.estadoCivil || "",
      municipio: m ? `${m.nome}/${m.uf}` : "",
      nucleo: n ? nomeNucleo(n) : "",
      pessoaEscolhida,
      pessoas: pessoasParaIA(rascunho, pessoaEscolhida),
      membros: pessoaEscolhida ? "" : (rascunho.social?.membros || []).map((x) => x.nome).filter(Boolean).join(", "),
    };
  };
  const contextoAnalise = contextoDoProcesso();
  const escopoAnalise = { processoId: p.id, municipioId: p.municipioId, usuarioId: usuario.id, podeEnviar, permissoes: perm };
  const contextoCache = { tipoEsperado, regras: regrasDocumentoCliente(regras, tipoEsperado), regrasObrigatorias: regras, pessoas: contextoAnalise, tipos: DOC_TIPOS, data: new Date().toISOString().slice(0, 10) };
  const chaveContexto = JSON.stringify({ escopoAnalise, contextoCache });
  const contextoVigenteRef = useRef(chaveContexto);
  contextoVigenteRef.current = chaveContexto;
  const verificarContexto = () => { if (!ativoRef.current || contextoVigenteRef.current !== chaveContexto) throw new Error("A tela ou o contexto mudou. Analise novamente neste cadastro."); };
  useEffect(() => { sessaoIA.current.limpar(); }, [chaveContexto]);
  const analisarCliente = async (alvo) => {
    verificarContexto();
    const verificar = sessaoIA.current.verificarAtual();
    try {
      const headers = await cabecalhosIA();
      verificar();
      // Confere acesso e modelo no servidor antes de qualquer cache, sem chamada paga.
      const configuracao = await obterConfiguracaoDocumentosIA(URL_IA, headers);
      verificar();
      if (!ativoRef.current || !podeEnviar) throw new Error("A tela ou a permissão mudou. Abra novamente o cadastro.");
      const resposta = await sessaoIA.current.executar({ arquivo: alvo, usuario: usuario.id, autorizacao: headers.Authorization, escopo: escopoAnalise, contexto: contextoCache, configuracao }, ({ paginas, verificar: verificarPedido }) =>
        analisarDocumentoIA(alvo, tipoEsperado, contextoCache.regras, contextoAnalise, { headers, paginas, regrasObrigatorias: regras,
          enviar: (content, maxTokens, stage) => { verificarContexto(); verificarPedido(); return enviarPedidoIA(URL_IA, headers, content, maxTokens, fetch, { stage, configuracao }); },
        }));
      verificarContexto();
      return resposta;
    } catch (e) {
      // Expiração de acesso/configuração não pode deixar uma resposta reutilizável.
      if (/sessão|acesso|configuração|permissão|Entre novamente/i.test(e.message)) sessaoIA.current.limpar();
      throw e;
    }
  };
  const finalizar = (res, simulado, meta) => {
    let tipo = DOC_TIPOS[res.tipo] ? res.tipo : "outro";
    if (tipo === "identidade" && res.pessoa === "conjuge") tipo = "identidade_conjuge";
    const avaliadas = regrasDocumentoCliente(regras, tipo).map((r) => {
      const got = tipo === "comp_residencia" && r.id === "rg_residencia_90" && r.instrucao === INSTRUCAO_RESIDENCIA_SEIS_MESES ? avaliarPrazoResidencia(res.campos) : (res.regras || []).find((x) => x.id === r.id);
      return { id: r.id, nome: r.nome, gravidade: r.gravidade, resultado: got?.resultado || "nao_verificada", observacao: got?.observacao || "" };
    }).filter((x) => x.resultado !== "nao_aplicavel");
    const r2 = { ...res, tipo };
    const destino = destinoDocumento(r2, rascunho, pessoaEscolhida);
    const linhas = montarLinhas(r2, rascunho, pessoaEscolhida);
    const sel = selecaoInicialSugestoes(linhas, (l) => podePreMarcarSugestoes(r2) && podeSecao(l.path) && !pessoaEscolhida && !!destino);
    setSelecao(sel);
    setResultado({ ...r2, simulado, linhas, regrasAvaliadas: avaliadas, meta });
    if (!processandoRef.current) setEstado("resultado");
    const analiseChave = !simulado ? res.metaIA?.chave : null;
    const doc = { ...(analiseChave ? { analiseChave, modeloIA: res.metaIA.model } : {}), id: uid("d"), tipo, pessoaId: destino?.id || "nao_identificada", pessoaNome: destino?.pessoa.nome || "Pessoa não identificada", nomeArquivo: meta.nome, tamanho: meta.tamanho, impressao: meta.impressao, status: "recebido", data: new Date().toISOString(), por: usuario.nome, origem: simulado ? "simulação" : "análise por IA", confianca: res.confianca, legivel: res.legivel !== false, alertas: res.alertas || [], regras: avaliadas, arquivoDescartado: true };
    const falhas = avaliadas.filter((x) => x.resultado === "nao_atende").length;
    if (analiseChave && (registradosRef.current.has(analiseChave) || p.docs.some(d => d.analiseChave === analiseChave))) return;
    mutar((d) => { const docs = d.processos.find((x) => x.id === p.id).docs; if (!analiseChave || !docs.some(x => x.analiseChave === analiseChave)) docs.push(doc); return d; }, "Documento analisado e arquivo descartado", { processoId: p.id, remessaId: p.remessaId, detalhe: `${DOC_TIPOS[tipo]} (${doc.origem}), ${avaliadas.length} regras, ${falhas} não atendidas` });
    if (analiseChave) registradosRef.current.add(analiseChave);
  };
  const analisar = async () => {
    if (!arquivo || processandoRef.current || !podeEnviar) return;
    processandoRef.current = true;
    const alvo = arquivo;
    setEstado("analisando"); setErro("");
    try {
      const res = await analisarCliente(alvo);
      if (!ativoRef.current) return;
      const meta = { nome: alvo.name, tamanho: alvo.size, impressao: res.metaIA.impressao };
      finalizar(res, false, meta);
      setArquivos((x) => x.filter(f => f !== alvo));
      setEstado("resultado");
    } catch (e) {
      if (!ativoRef.current) return;
      setErro(`A análise por IA não terminou: ${e.message}. O arquivo continua só na tela para tentar de novo; nenhum resultado parcial foi aplicado.`);
      setEstado("erro");
    } finally { processandoRef.current = false; }
  };
  // Analisa a fila inteira, um arquivo por vez; falhas ficam disponíveis para nova tentativa.
  const analisarLote = async () => {
    if (!arquivos.length || processandoRef.current || !podeEnviar) return;
    processandoRef.current = true;
    const pendentes = [...arquivos], feitos = [], falhos = [];
    setLote([]); setErro(""); setEstado("analisando");
    try {
      for (let k = 0; k < pendentes.length; k++) {
        if (!ativoRef.current) return;
        if (contextoVigenteRef.current !== chaveContexto) { falhos.push(...pendentes.slice(k)); break; }
        const alvo = pendentes[k];
        setFila({ atual: k + 1, total: pendentes.length, nome: alvo.name });
        try {
          const res = await analisarCliente(alvo); // eslint-disable-line no-await-in-loop
          if (!ativoRef.current) return;
          finalizar(res, false, { nome: alvo.name, tamanho: alvo.size, impressao: res.metaIA.impressao });
          feitos.push({ nome: alvo.name, ok: true, tipo: DOC_TIPOS[res.tipo] || "Documento", vinculo: res.vinculo?.pertenceAoProcesso || "indefinido" });
        } catch (e) {
          falhos.push(alvo); feitos.push({ nome: alvo.name, ok: false, erro: e.message });
        }
        if (!ativoRef.current) return;
        setLote([...feitos]);
      }
      setArquivos(falhos); setFila(null); setEstado(falhos.length ? "erro" : "resultado");
      if (falhos.length) setErro(`${falhos.length} documento(s) continuam na fila. Tente novamente; páginas já lidas podem ser reutilizadas nesta sessão.`);
      if (inputRef.current) inputRef.current.value = "";
      setToast(`${feitos.filter((x) => x.ok).length} de ${pendentes.length} documento(s) analisado(s).`);
    } finally { processandoRef.current = false; }
  };
  const simular = async () => {
    if (processandoRef.current || !podeEnviar || !podeSimularAnalise(AMBIENTE.DEMO)) return;
    const meta = arquivo ? { nome: arquivo.name, tamanho: arquivo.size, impressao: await impressaoDigital(arquivo) } : { nome: "exemplo-simulado.pdf", tamanho: 0, impressao: "" };
    descartarArquivo();
    finalizar(simularAnalise(tipoEsperado, p, regras), true, meta);
  };
  const validar = (doc, status, justificativa) => mutar((d) => {
    const dd = d.processos.find((x) => x.id === p.id).docs.find((x) => x.id === doc.id);
    dd.status = status; dd.validadoPor = usuario.nome; if (justificativa) dd.justificativa = justificativa;
    return d;
  }, status === "validado" ? (justificativa ? "Documento validado com justificativa" : "Documento validado") : "Documento rejeitado", { processoId: p.id, remessaId: p.remessaId, detalhe: justificativa ? `${DOC_TIPOS[doc.tipo]}: ${justificativa}` : DOC_TIPOS[doc.tipo] });

  const verificarSemIA = async (tipo, justificativa) => {
    if (cancelado || !perm.validarDocs) return;
    try {
      await mutar(d => {
        const processo = d.processos.find(x => x.id === p.id);
        const doc = registrarVerificacaoHumana({processo, tipo, justificativa, usuario, perm, id: uid()});
        processo.docs = [...(processo.docs || []), doc];
        return d;
      }, "Documento verificado por pessoa autorizada, sem IA", {processoId: p.id, remessaId: p.remessaId, detalhe: `${DOC_TIPOS[tipo]}: ${justificativa}`});
      setVerificarHumano(null); setToast("Verificação humana registrada.");
    } catch (e) { setToast(e.message); }
  };
  const exigidos = ["identidade", ...(temConjuge(p) ? ["identidade_conjuge"] : []), "comp_residencia", "estado_civil", "comp_renda", "comp_posse"];
  const outros = p.docs.filter((d) => !exigidos.includes(d.tipo) || (d.pessoaId && !["requerente", "conjuge"].includes(d.pessoaId)));
  const qtdSel = resultado ? sugestoesSelecionadas(resultado.linhas, selecao).length : 0;
  const mostrarValor = (l, v) => (l.path.endsWith("nascimento") || l.path.endsWith("dataUniao") ? dataBR(v) : v || "vazio");
  const tagResultado = (r) => r.resultado === "atende" ? <Tag tipo="ok">Atende</Tag> : r.resultado === "nao_atende" ? <Tag tipo={r.gravidade === "bloqueia" ? "bloq" : "pend"}>Não atende</Tag> : <Tag>Não verificada</Tag>;

  const linhaDoc = (tipo, doc) => {
    const status = doc ? doc.status : "faltando";
    const bloqueado = docBloqueado(doc);
    const falhas = doc?.regras?.filter((r) => r.resultado === "nao_atende") || [];
    return (
      <tr key={doc ? doc.id : tipo}>
        <td>
          <strong style={{ fontWeight: 650, color: "var(--titulo)" }}>{DOC_TIPOS[tipo]}{doc?.pessoaNome ? ` — ${doc.pessoaNome}` : ""}</strong>
          {doc && (
            <div className="ajuda" style={{ margin: 0 }}>
              {doc.origem}{doc.confianca ? `, confiança ${Math.round(doc.confianca * 100)}%` : ""}{doc.arquivoDescartado && doc.origem !== "sistema anterior" ? ", arquivo descartado" : ""}
              {doc.impressao && <span className="flex items-center gap-1" title={`Impressão digital SHA-256: ${doc.impressao}`}><Fingerprint size={12} />{doc.impressao.slice(0, 12)}</span>}
            </div>
          )}
          {falhas.map((r) => <div key={r.id} style={{ fontSize: 13, color: r.gravidade === "bloqueia" ? "var(--danger)" : "var(--warning)" }}>{r.nome}{r.observacao ? `: ${r.observacao}` : ""}</div>)}
          {doc?.justificativa && <div className="ajuda" style={{ margin: 0 }}>Validado com justificativa: {doc.justificativa}</div>}
        </td>
        <td>{status === "validado" ? <Tag tipo="ok">Validado</Tag> : status === "recebido" ? (bloqueado ? <Tag tipo="bloq">Regra não atendida</Tag> : <Tag tipo="pend">Aguardando validação</Tag>) : status === "rejeitado" ? <Tag tipo="bloq">Rejeitado</Tag> : <Tag>Não enviado</Tag>}</td>
        <td style={{ whiteSpace: "nowrap" }}>
          {perm.validarDocs && !cancelado && (!doc?.pessoaId || ["requerente", "conjuge"].includes(doc.pessoaId)) && (!bloqueado || perm.forcarValidacao) && status !== "validado" && <button className="btn btn-sm" onClick={() => setVerificarHumano(tipo)}>Verificar sem IA</button>}
          {doc && doc.status === "recebido" && perm.validarDocs && !cancelado && (
            <span className="flex gap-1 flex-wrap">
              {!bloqueado && <button className="btn btn-sm" onClick={() => validar(doc, "validado")}><Check size={13} />Validar</button>}
              {bloqueado && perm.forcarValidacao && <button className="btn btn-sm" onClick={() => setForcar(doc)}>Validar com justificativa</button>}
              <button className="btn btn-sm btn-perigo" onClick={() => validar(doc, "rejeitado")}><X size={13} />Rejeitar</button>
            </span>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="flex flex-col gap-3" data-ia-analisando={estado === "analisando" ? "true" : undefined}>
      <Secao titulo="Analisar documento" nota="A IA lê o documento, confere as regras da Integral e compara com o cadastro. Depois da análise o arquivo é descartado: fica só o resultado.">
        {!podeEnviar ? <p style={{ margin: 0, color: "var(--muted)" }}>Seu perfil não envia documentos.</p> : (
          <>
            <div className="fg">
              <div style={{ gridColumn: "span 2" }}>
                <label className="rot" htmlFor="pessoa-doc">Pessoa do documento</label>
                <select id="pessoa-doc" className="inp" value={pessoaEscolhida} disabled={estado === "analisando"} onChange={e => {setPessoaEscolhida(e.target.value); setResultado(null); setSelecao({}); sessaoIA.current.limpar();}}>
                  <option value="">Identificar pelo CPF ou nome completo, sem ambiguidade</option>
                  {pessoasDocumentais(rascunho).map(x => <option key={x.id} value={x.id}>{x.papel}: {x.pessoa.nome}</option>)}
                </select>
                <div className="ajuda">Confira o destinatário antes de aplicar campos. Nomes repetidos exigem seleção explícita.</div>
                <label className="rot" htmlFor="tipo-doc">Tipo de documento</label>
                <select id="tipo-doc" className="inp" disabled={estado === "analisando"} value={tipoEsperado} onChange={(e) => setTipoEsperado(e.target.value)}>
                  <option value="auto">Deixar a IA identificar</option>
                  {Object.entries(CATEGORIAS).map(([cat, nomeCat]) => (
                    <optgroup key={cat} label={nomeCat}>
                      {Object.entries(DOC_TIPOS).filter(([k]) => DOC_CATEGORIA[k] === cat).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </optgroup>
                  ))}
                </select>
                <div className="ajuda">{qtdRegras} {qtdRegras === 1 ? "regra ativa será verificada" : "regras ativas serão verificadas"}{tipoEsperado === "auto" ? " conforme o tipo identificado" : ""}.</div>
              </div>
              <div style={{ gridColumn: "span 2" }}>
                <span className="rot">Arquivos (PDF, JPG, PNG, WEBP, GIF, HEIC, TIFF ou BMP, até 20 MB cada, {MAX_LOTE} por vez)</span>
                <input ref={inputRef} type="file" disabled={estado === "analisando"} multiple accept={EXTENSOES_ACEITAS} style={{ display: "none" }} onChange={(e) => escolher(e.target.files)} />
                <div className="flex gap-2">
                  <button className="btn" disabled={estado === "analisando"} style={{ flex: 1, justifyContent: "flex-start" }} onClick={() => inputRef.current?.click()}><Upload size={16} />{arquivos.length ? `${arquivos.length} arquivo(s) escolhido(s)` : "Escolher arquivos"}</button>
                  {arquivos.length > 0 && <button className="btn-icone" disabled={estado === "analisando"} style={{ height: 38, width: 38 }} onClick={descartarArquivo} aria-label="Limpar lista"><X size={16} /></button>}
                </div>
                {arquivos.length > 0 && (
                  <div className="lista-arquivos">
                    {arquivos.map((f, i) => (
                      <span key={`${f.name}_${i}`} className="item-arquivo">
                        <FileText size={13} />
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                        <span className="ajuda" style={{ margin: 0 }}>{(f.size / 1024).toFixed(0)} KB</span>
                        <button className="btn-icone" disabled={estado === "analisando"} onClick={() => tirarDaLista(i)} aria-label={`Tirar ${f.name} da lista`}><X size={13} /></button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2" style={{ marginTop: 14 }}>
              <button className="btn btn-primario" disabled={!arquivos.length || estado === "analisando"} onClick={arquivos.length > 1 ? analisarLote : analisar}>
                {estado === "analisando" ? <Loader2 size={16} className="girando" /> : <Sparkles size={16} />}
                {estado === "analisando" ? (fila ? `Analisando ${fila.atual} de ${fila.total}` : "Analisando") : arquivos.length > 1 ? `Analisar os ${arquivos.length} com IA` : "Analisar com IA"}
              </button>
              {podeSimularAnalise(AMBIENTE.DEMO) && <button className="btn" disabled={estado === "analisando"} onClick={simular} title="Mostra o fluxo sem enviar arquivo à IA">Rodar simulação</button>}
            </div>
            {estado === "analisando" && (abas.abrirNova
              ? <div className="ajuda flex flex-wrap items-center gap-2" style={{ marginTop: 8 }}><span>{fila ? `Lendo "${fila.nome}". ` : ""}A leitura continua nesta aba enquanto você trabalha em outra.</span><button type="button" className="btn btn-sm" onClick={() => abas.abrirNova()}>Abrir nova aba</button></div>
              : fila && <div className="ajuda" style={{ marginTop: 8 }}>Lendo "{fila.nome}". Não feche a tela até terminar.</div>)}
            {lote.length > 0 && (
              <div className="resumo-lote">
                <strong style={{ color: "var(--titulo)", fontSize: 13.5 }}>Lote analisado</strong>
                {lote.map((x, k) => (
                  <span key={`${x.nome}_${k}`} className="linha-lote">
                    {x.ok ? <Check size={13} style={{ color: "var(--ok)" }} /> : <AlertTriangle size={13} style={{ color: "var(--danger)" }} />}
                    <span style={{ flex: 1, minWidth: 0 }}><strong style={{ fontWeight: 650 }}>{x.nome}</strong>{x.ok ? `: ${x.tipo}${x.vinculo === "nao" ? ", parece ser de outra pessoa" : ""}` : `: ${x.erro}`}</span>
                  </span>
                ))}
              </div>
            )}
            {erro && <div className="msg-erro" style={{ fontSize: 14, marginTop: 10 }} role="alert">{erro}</div>}
          </>
        )}
      </Secao>

      {resultado && (
        <Secao titulo="Resultado da análise" acao={<button className="btn btn-sm" onClick={() => setResultado(null)}>Fechar</button>}>
          {(resultado.analise || resultado.vinculo) && (
            <section className="bloco-modal" style={{ marginTop: 0, marginBottom: 14 }}>
              <h3 className="titulo-bloco">O que a IA encontrou{resultado.analise?.qualidade && <span className="conta-bloco">imagem {resultado.analise.qualidade}</span>}</h3>
              {resultado.analise?.resumo && <p style={{ margin: "0 0 10px" }}>{resultado.analise.resumo}</p>}
              {resultado.vinculo && (
                <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 10 }}>
                  <Tag tipo={resultado.vinculo.pertenceAoProcesso === "sim" ? "ok" : resultado.vinculo.pertenceAoProcesso === "nao" ? "bloq" : "pend"}>
                    {resultado.vinculo.pertenceAoProcesso === "sim" ? <><Check size={12} />É deste processo</> : resultado.vinculo.pertenceAoProcesso === "nao" ? <><AlertTriangle size={12} />Não parece deste processo</> : "Vínculo a confirmar"}
                  </Tag>
                  {resultado.vinculo.explicacao && <span className="ajuda" style={{ margin: 0 }}>{resultado.vinculo.explicacao}</span>}
                </div>
              )}
              {(resultado.vinculo?.divergencias || []).length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  <span className="rot">Não bate com o cadastro</span>
                  {resultado.vinculo.divergencias.map((d, k) => <div key={k} className="linha-analise" style={{ color: "var(--warning)" }}><AlertTriangle size={13} />{d}</div>)}
                </div>
              )}
              <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
                <div>
                  <span className="rot">Encontrado</span>
                  {(resultado.analise?.encontrado || []).map((x, k) => <div key={k} className="linha-analise"><Check size={13} style={{ color: "var(--ok)" }} />{x}</div>)}
                  {!(resultado.analise?.encontrado || []).length && <p className="ajuda" style={{ margin: 0 }}>A IA não destacou nada.</p>}
                </div>
                <div>
                  <span className="rot">Precisa melhorar</span>
                  {(resultado.analise?.melhorar || []).map((x, k) => <div key={k} className="linha-analise"><AlertCircle size={13} style={{ color: "var(--warning)" }} />{x}</div>)}
                  {!(resultado.analise?.melhorar || []).length && <p className="ajuda" style={{ margin: 0 }}>Nada a corrigir neste documento.</p>}
                </div>
              </div>
            </section>
          )}
          <div className="flex flex-wrap gap-2" style={{ marginBottom: 12 }}>
            <Tag tipo="neutra"><FileText size={12} />{DOC_TIPOS[resultado.tipo]}</Tag>
            {typeof resultado.confianca === "number" && <Tag tipo={resultado.confianca >= 0.8 ? "ok" : "pend"}>Confiança {Math.round(resultado.confianca * 100)}%</Tag>}
            {resultado.simulado && <Tag>Simulação</Tag>}
            {resultado.legivel === false && <Tag tipo="bloq">Ilegível: peça nova digitalização</Tag>}
          </div>
          <div className="flex items-start gap-2" style={{ padding: "10px 12px", background: "var(--soft)", borderRadius: 10, marginBottom: 14, fontSize: 13.5 }}>
            <Database size={16} style={{ color: "var(--primary)", flex: "none", marginTop: 2 }} />
            <span>Arquivo descartado. O sistema guardou só o resultado e a impressão digital do arquivo{resultado.meta.impressao ? ` (${resultado.meta.impressao.slice(0, 16)})` : ""}, um código que prova qual arquivo foi analisado sem guardar o conteúdo. Mantenha o original onde a equipe já arquiva.</span>
          </div>

          <h4 style={{ margin: "0 0 6px", fontSize: 14.5, color: "var(--titulo)" }}>Regras da Integral</h4>
          {!resultado.regrasAvaliadas.length ? <p className="ajuda" style={{ margin: "0 0 12px" }}>Nenhuma regra ativa para este tipo de documento.</p> : (
            <div className="rolagem" style={{ marginBottom: 14 }}>
              <table className="tab">
                <thead><tr><th>Regra</th><th>Resultado</th><th>Se não atender</th><th>Observação da IA</th></tr></thead>
                <tbody>
                  {resultado.regrasAvaliadas.map((r) => (
                    <tr key={r.id}><td>{r.nome}</td><td>{tagResultado(r)}</td><td>{r.gravidade === "bloqueia" ? "Bloqueia validação" : "Só alerta"}</td><td style={{ color: "var(--muted)" }}>{r.observacao || "Sem observação"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resultado.alertas?.length > 0 && <ul style={{ margin: "0 0 12px 18px", padding: 0, color: "var(--warning)" }}>{resultado.alertas.map((a) => <li key={a}>{a}</li>)}</ul>}

          <h4 style={{ margin: "0 0 6px", fontSize: 14.5, color: "var(--titulo)" }}>Dados lidos</h4>
          {!resultado.linhas.length ? (
            <p style={{ margin: 0, color: "var(--muted)" }}>Nenhum dado novo. O que a IA leu confere com o cadastro.</p>
          ) : (
            <>
              {!podePreMarcarSugestoes(resultado) && <p role="status" className="ajuda" style={{ margin: "0 0 8px", color: "var(--warning)" }}>{resultado.legivel === false ? "Documento ilegível" : "Leitura com confiança baixa"}: nenhum campo veio marcado. Confira no documento e marque só o que estiver legível.</p>}
              <div className="rolagem">
                <table className="tab">
                  <thead><tr><th style={{ width: 36 }}><span className="sr-only">Aplicar</span></th><th>Campo</th><th>No cadastro</th><th>No documento</th></tr></thead>
                  <tbody>
                    {resultado.linhas.map((l) => {
                      const permitido = podeSecao(l.path);
                      return (
                        <tr key={l.path} style={l.implausivel ? { background: "var(--danger-bg)" } : l.diverge ? { background: "var(--warning-bg)" } : undefined}>
                          <td><input type="checkbox" aria-label={`Aplicar ${l.rot}`} checked={!!selecao[l.path] && !l.implausivel} disabled={!permitido || !!l.implausivel} onChange={() => setSelecao((s) => ({ ...s, [l.path]: !s[l.path] }))} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }} /></td>
                          <td>{l.rot}{!permitido && <div className="ajuda" style={{ margin: 0 }}>Fora da permissão do seu perfil</div>}</td>
                          <td style={{ color: l.atual ? "var(--text)" : "var(--muted)" }}>{mostrarValor(l, l.atual)}</td>
                          <td><strong style={{ fontWeight: 650 }}>{mostrarValor(l, l.sugerido)}</strong>{l.implausivel && <div role="alert" style={{ fontSize: 12.5, color: "var(--danger)", fontWeight: 650 }}>{l.implausivel} Não pode ser aplicado; confira o documento.</div>}{l.diverge && <div style={{ fontSize: 12.5, color: "var(--warning)" }}>Diferente do cadastro. Confira antes de trocar.</div>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12 }}>
                <button className="btn btn-primario" disabled={!qtdSel} onClick={() => { aplicarIA(sugestoesSelecionadas(resultado.linhas, selecao)); setResultado(null); }}>
                  <Sparkles size={16} />Preencher {qtdSel} {qtdSel === 1 ? "campo" : "campos"} no cadastro
                </button>
                <span className="ajuda" style={{ margin: 0 }}>Os campos ficam destacados para você revisar e salvar.</span>
              </div>
            </>
          )}
        </Secao>
      )}

      <Secao titulo="Documentos do processo" nota="São guardados resultados das análises e registros de verificação humana. Nenhum arquivo é armazenado no sistema.">
        <div className="rolagem">
          <table className="tab">
            <thead><tr><th>Documento</th><th>Situação</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {exigidos.map((t) => linhaDoc(t, documentoMaisRecente(p.docs,t)))}
              {outros.map((d) => linhaDoc(d.tipo, d))}
            </tbody>
          </table>
        </div>
      </Secao>
      <ObservacoesDocumentos key={p.id} processoId={p.id} usuario={usuario} podeCriar={!cancelado && usuario.ativo !== false && perm.setor !== "consulta" && perm.acao("clientes","editar",true)} podeGerenciar={perm.diretor} onEdicaoPendente={onEdicaoPendente} />
      <TermosCompromissoMunicipais key={`termos-${p.id}`} p={p} municipio={municipioDe(db,p.municipioId)} unidades={unidadesDe(p)} identificarUnidade={u=>codigoUnidade(p,unidadesDe(p).findIndex(x=>x.id===u.id))} podeGerar={!cancelado && podeGerarTermosMunicipais(usuario) && perm.acao("clientes","editar",true)} onEmitida={()=>recarregar?.({force:true})} ui={{Secao,Modal,PreviaDocumento}} timbrado={timbradoTermo} onExportar={({html,titulo,nome,formato})=>baixarDocumentoCliente(html,titulo,timbradoTermo,nome,formato)} />
      {verificarHumano && <ModalMotivo titulo="Registrar verificação humana" texto={`Confirme que você conferiu pessoalmente o documento “${DOC_TIPOS[verificarHumano]}” e as exigências aplicáveis. Descreva a conferência e eventual justificativa. Este registro não executa análise por IA.`} rotuloBotao="Confirmar documento verificado" onFechar={() => setVerificarHumano(null)} onConfirmar={m => verificarSemIA(verificarHumano, m)} />}
      {forcar && <ModalMotivo titulo="Validar com justificativa" texto={`Uma regra obrigatória não foi atendida em "${DOC_TIPOS[forcar.tipo]}". Explique por que o documento pode ser aceito.`} rotuloBotao="Validar documento" onFechar={() => setForcar(null)} onConfirmar={(m) => { validar(forcar, "validado", m); setForcar(null); setToast("Documento validado com justificativa."); }} />}
    </div>
  );
}

export { AbaDocumentos };
