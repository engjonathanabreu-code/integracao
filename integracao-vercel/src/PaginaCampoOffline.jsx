import { exigirAcao } from './atribuicoes-api.js';
import { compararTextos } from './ordenacao.js';
import { formatarTelefone } from "./telefone-mascara.js";
import { permissoes } from './permissoes.js';
import { Loader2, Users, ChevronLeft, Wifi, WifiOff, RefreshCw, Search, X, Check, CloudUpload, Trash2, HardDriveDownload, UserPlus, Camera, Plus, Download, Sparkles, Upload } from "lucide-react";
import { contagemMoradoresPorNucleo, nucleosParaCampoOffline } from "./campo-offline-catalogo.js";
import { confrontantesFaltando } from './confrontantes.js';
import { normalizar, itensCampoFaltando, ativo, preenchido, DOC_TIPOS } from './requisitos-moradores.js';
import { useState, useRef } from "react";
import ArmazenamentoAparelho from "./ArmazenamentoAparelho.jsx";
import { ROTULOS, clone, uid, fmtCPF, dataBR, dataHoraBR, armazenamento, comprimirImagem, regrasAplicaveis, analisarDocumentoIA, baixarArquivo, nucleoDe, nomeRemessa, IconeEtapa, Tag, Secao, Modal, ModalConfirmar, Aviso, Miniatura, FormCampo, rotuloNucleo, StatusConexao, camposComercialAtivos, totalFotosComercial, regrasDoMunicipio } from './App.jsx';

// PEND-29: a cópia completa deste aparelho fica sempre ao alcance no Campo
// offline, e uma cópia baixada (deste ou de outro aparelho da mesma conta) pode
// ser importada: as unidades e clientes com trabalho não enviado entram por
// unidade, sem trocar o que este aparelho tem de mais novo.
function CopiaDoAparelho({ copiaCompleta, importarCopiaCampo, setToast }) {
  const [ocupado, setOcupado] = useState("");
  const entrada = useRef(null);
  if (!copiaCompleta && !importarCopiaCampo) return null;
  const baixar = async () => { setOcupado("baixar"); try { if (await copiaCompleta()) setToast("Cópia completa baixada. Guarde o arquivo até tudo ser enviado."); } finally { setOcupado(""); } };
  const importar = async (arquivo) => {
    if (!arquivo) return;
    setOcupado("importar");
    try {
      const r = await importarCopiaCampo(await arquivo.text());
      if (!r.encontrou) setToast("Esta cópia não tem pacote do Campo offline.");
      else setToast([`Cópia importada: ${r.unidades} unidade(s) e ${r.clientes} cliente(s) trazidos`, r.mantidas && `${r.mantidas} mantido(s) como estão neste aparelho`, r.semFoto && `${r.semFoto} foto(s) não estavam na cópia`].filter(Boolean).join(". ") + ".");
    } catch (e) { setToast(e.message || "Não foi possível importar a cópia."); }
    finally { setOcupado(""); }
  };
  return (
    <div className="card flex flex-wrap items-center gap-2" style={{ padding: 12, margin: "12px 0" }} aria-label="Cópia de segurança do aparelho">
      <span className="ajuda" style={{ margin: 0, flex: "1 1 220px" }}>Cópia de segurança: baixe tudo o que está neste aparelho, ou importe uma cópia baixada antes.</span>
      {copiaCompleta && <button className="btn" disabled={!!ocupado} onClick={baixar}>{ocupado === "baixar" ? <Loader2 size={16} className="girando" /> : <Download size={16} />}Baixar cópia completa</button>}
      {importarCopiaCampo && <>
        <input ref={entrada} type="file" accept="application/json,.json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; importar(f); }} />
        <button className="btn" disabled={!!ocupado} onClick={() => entrada.current?.click()}>{ocupado === "importar" ? <Loader2 size={16} className="girando" /> : <Upload size={16} />}Importar cópia</button>
      </>}
    </div>
  );
}

const unidadeCompleta = (pk, un) => (un.campo?.fotos || []).some((f) => f.tipo === "fachada") && itensCampoFaltando(un, pk.checklist || []).length === 0 && !confrontantesFaltando(un).length;

function PaginaCampoOffline({ db, usuario, nucleoId, aba, ir, setToast, offline, conexao, comercial, mutar, copiaCompleta, importarCopiaCampo }) {
  const perm = permissoes(usuario);
  const [aberta, setAberta] = useState(null);
  const [sujo, setSujo] = useState(false);
  const [sair, setSair] = useState(null);
  const [buscaUnidade, setBuscaUnidade] = useState("");
  const [buscaNucleo, setBuscaNucleo] = useState("");
  const [escolha, setEscolha] = useState("");
  const [baixando, setBaixando] = useState(false);
  const [removerPk, setRemoverPk] = useState(null);
  const { pacotes, carregado } = offline;
  const pk = nucleoId ? pacotes[nucleoId] : null;
  const lista = Object.values(pacotes).sort((a, b) => compararTextos(a.nucleo.codigo, b.nucleo.codigo));
  // Guarda a função: passada direto ao setState, o React a executaria na hora e sairia sem perguntar.
  const irCuidado = (destino) => { if (sujo) setSair(() => destino); else destino(); };

  if (!carregado || !comercial.carregado) return <div className="offline"><p><Loader2 size={16} className="girando" /> Lendo o aparelho</p></div>;
  const abaAtual = aba === "comercial" ? "comercial" : "topografia";
  const copia = <CopiaDoAparelho copiaCompleta={copiaCompleta} importarCopiaCampo={importarCopiaCampo} setToast={setToast} />;
  const abas = (
    <div className="flex gap-1" style={{ marginBottom: 14 }} role="tablist" aria-label="Campo offline">
      <button role="tab" aria-selected={abaAtual === "topografia"} className={`btn${abaAtual === "topografia" ? " btn-primario" : ""}`} onClick={() => ir({ pag: "campoOffline", aba: "topografia" })}><IconeEtapa id="topografia" tamanho={18} corCheck="#0F5F5B" />Topografia{offline.pendentes ? ` (${offline.pendentes})` : ""}</button>
      <button role="tab" aria-selected={abaAtual === "comercial"} className={`btn${abaAtual === "comercial" ? " btn-primario" : ""}`} onClick={() => ir({ pag: "campoOffline", aba: "comercial" })}><Users size={18} />Comercial{comercial.pendentes ? ` (${comercial.pendentes})` : ""}</button>
    </div>
  );
  if (abaAtual === "comercial" && !nucleoId) {
    return (
      <div className="offline">
        <div style={{ margin: "4px 0 14px" }}>
          <h1 style={{ fontSize: 26, margin: 0 }}>Campo offline</h1>
          <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>Duas frentes: a Topografia leva o checklist e as medições; o Comercial leva os clientes e fotografa documentos.</p>
        </div>
        {abas}
        <StatusConexao conexao={conexao} offline={offline} compacto />
        {copia}
        <div style={{ marginTop: 16 }}><ComercialOffline db={db} usuario={usuario} comercial={comercial} conexao={conexao} ir={ir} mutar={mutar} setToast={setToast} /></div>
      </div>
    );
  }

  // Formulário de uma unidade
  const un = pk && aberta ? pk.unidades.find((u) => u.id === aberta) : null;
  if (pk && un) {
    const pseudo = { id: un.id, codigo: un.codigo, remessaId: un.remessaId, municipioId: un.municipioId, requerente: un.requerente, endereco: un.endereco, campo: un.campo };
    const proxima = pk.unidades.find((u) => u.id !== un.id && !unidadeCompleta(pk, u));
    return (
      <div className="offline">
        <div className="barra-voltar">
          <button className="btn" onClick={() => irCuidado(() => setAberta(null))}><ChevronLeft size={18} />Unidades do {pk.nucleo.codigo}</button>
          <span className={`tag ${conexao.online ? "tag-ok" : "tag-pend"}`}>{conexao.online ? <Wifi size={13} /> : <WifiOff size={13} />}{conexao.online ? "Com internet" : "Sem internet"}</span>
        </div>
        {un.conflito && <div style={{ marginBottom: 12 }}><Aviso>Esta unidade tem conflito. Resolva na lista de unidades antes de editar de novo.</Aviso></div>}
        <FormCampo key={un.id} db={{ checklistCampo: pk.checklist }} p={pseudo} n={{ id: pk.nucleoId }} usuario={usuario} pode={perm.campoOffline && !un.conflito} mutar={() => {}} setToast={setToast} onSujo={setSujo}
          rotuloSalvar={conexao.online ? "Salvar e enviar" : "Salvar no aparelho"}
          onGravar={(campo) => offline.gravarUnidade(pk.nucleoId, un.id, campo)}
          onProximo={proxima ? () => irCuidado(() => setAberta(proxima.id)) : null}
          onSalvo={(completo) => { setSujo(false); if (completo && proxima) setAberta(proxima.id); }} />
        {sair && <ModalConfirmar titulo="Sair sem salvar?" texto="O que foi preenchido nesta unidade ainda não foi salvo. Fica como rascunho neste aparelho e volta quando você abrir a unidade de novo." rotuloBotao="Sair sem salvar" onFechar={() => setSair(null)} onConfirmar={() => { const f = sair; setSair(null); setSujo(false); f(); }} />}
      </div>
    );
  }

  // Unidades de um núcleo no aparelho
  if (pk) {
    const completas = pk.unidades.filter((u) => unidadeCompleta(pk, u)).length;
    const n = nucleoDe(db, pk.nucleoId);
    return (
      <div className="offline">
        <div className="barra-voltar">
          <button className="btn" onClick={() => ir({ pag: "campoOffline" })}><ChevronLeft size={18} />Núcleos no aparelho</button>
          {conexao.online && n && <button className="btn" disabled={baixando} onClick={async () => { setBaixando(true); await offline.baixar(n); setBaixando(false); }}><RefreshCw size={16} />Atualizar dados</button>}
        </div>
        <StatusConexao conexao={conexao} offline={offline} compacto />
        {copia}
        <div style={{ margin: "16px 0 12px" }}>
          <h1 style={{ fontSize: 24, margin: 0 }}>{pk.nucleo.remessa} {pk.nucleo.codigo}{pk.nucleo.nome ? `, ${pk.nucleo.nome}` : ""}</h1>
          <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>{pk.nucleo.municipio}/{pk.nucleo.uf}. Pré-carregado em {dataHoraBR(pk.baixadoEm)}{pk.ultimaSincronizacao ? `, enviado por último em ${dataHoraBR(pk.ultimaSincronizacao)}` : ""}.</p>
          <div className="barra-progresso" role="progressbar" aria-valuenow={completas} aria-valuemin={0} aria-valuemax={pk.unidades.length} aria-label="Unidades completas"><span style={{ width: `${pk.unidades.length ? (completas / pk.unidades.length) * 100 : 0}%` }} /></div>
          <div className="ajuda">{completas} de {pk.unidades.length} unidades com campo completo</div>
        </div>
        <div className="campo-busca" style={{ marginBottom: 12 }}>
          <Search size={16} />
          <input className="inp" value={buscaUnidade} placeholder="Buscar por código ou nome" aria-label="Buscar unidade" onChange={(e) => setBuscaUnidade(e.target.value)} />
          {buscaUnidade && <button className="btn-icone" onClick={() => setBuscaUnidade("")} aria-label="Limpar busca"><X size={14} /></button>}
        </div>
        <div className="grade-unidades">
          {[...pk.unidades]
            .filter((u) => !buscaUnidade || normalizar(`${u.codigo} ${u.requerente.nome || ""} ${u.endereco.logradouro || ""}`).includes(normalizar(buscaUnidade)))
            .sort((a, b) => (unidadeCompleta(pk, a) ? 1 : 0) - (unidadeCompleta(pk, b) ? 1 : 0) || compararTextos(a.codigo, b.codigo))
            .map((u) => {
            const completa = unidadeCompleta(pk, u);
            return (
              <div key={u.id} className={`cartao-unidade${u.conflito ? " conflito" : ""}`}>
                <button className="cartao-unidade-botao" onClick={() => setAberta(u.id)} disabled={!!u.conflito}>
                  <span className="flex items-center justify-between gap-2"><strong style={{ fontSize: 17, color: "var(--titulo)" }}>{u.codigo}</strong>{completa ? <Tag tipo="ok"><Check size={12} />Completo</Tag> : <Tag tipo="pend">Pendente</Tag>}</span>
                  <span style={{ fontWeight: 600 }}>{u.requerente.nome || "Sem nome"}</span>
                  <span className="ajuda" style={{ margin: 0 }}>{u.endereco.logradouro || "Endereço não informado"}{u.endereco.numero ? `, ${u.endereco.numero}` : ""}</span>
                  {u.alterado && !u.conflito && <span className="tag tag-neutra" style={{ alignSelf: "flex-start" }}><CloudUpload size={12} />Salvo no aparelho, aguardando envio</span>}
                </button>
                {u.conflito && (
                  <div style={{ padding: "0 14px 14px" }}>
                    <div style={{ fontSize: 13.5, color: "var(--danger)", fontWeight: 600, marginBottom: 8 }}>{u.conflito.motivo}</div>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-primario" onClick={() => offline.resolver(pk.nucleoId, u.id, "campo")}>Usar o do campo</button>
                      <button className="btn" onClick={() => offline.resolver(pk.nucleoId, u.id, "sistema")}>Manter o do sistema</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Lista de núcleos no aparelho e pré-carregamento
  const contagensCampo = contagemMoradoresPorNucleo(db);
  const candidatos = nucleosParaCampoOffline(db, offline.municipiosCarregados)
    .sort((a, b) => Number(!!b.remessaId) - Number(!!a.remessaId) || (a.etapa === 1 ? 0 : 1) - (b.etapa === 1 ? 0 : 1) || rotuloNucleo(db, a).localeCompare(rotuloNucleo(db, b)));
  const encontrados = candidatos.filter((n) => normalizar(`${n.nome || ""} ${n.nomeIntegrado || ""} ${n.codigo || ""} ${rotuloNucleo(db, n)}`).includes(normalizar(buscaNucleo)));
  const naoBaixados = candidatos.filter((n) => !pacotes[n.id]);
  return (
    <div className="offline">
      <div style={{ margin: "4px 0 14px" }}>
        <h1 style={{ fontSize: 26, margin: 0 }}>Campo offline</h1>
        <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>Pré-carregue os núcleos antes de sair. Em campo, preencha o checklist e as fotos mesmo sem internet. Quando a conexão voltar, o sistema envia tudo sozinho.</p>
      </div>
      {abas}
      <StatusConexao conexao={conexao} offline={offline} />
      {copia}

      <h2 style={{ fontSize: 18, margin: "20px 0 10px" }}>Núcleos no aparelho</h2>
      {!lista.length && <p className="ajuda">Nenhum núcleo pré-carregado ainda.</p>}
      <div className="grade-unidades">
        {lista.map((p2) => {
          const completas = p2.unidades.filter((u) => unidadeCompleta(p2, u)).length;
          const aguardando = p2.unidades.filter((u) => u.alterado && !u.conflito).length;
          const conf = p2.unidades.filter((u) => u.conflito).length;
          return (
            <div key={p2.nucleoId} className="cartao-unidade">
              <button className="cartao-unidade-botao" onClick={() => ir({ pag: "campoOffline", nucleoId: p2.nucleoId })}>
                <span className="flex items-center gap-3">
                  <span className="acao-icone" style={{ width: 44, height: 44 }}><IconeEtapa id="topografia" tamanho={28} corCheck="#0F5F5B" /></span>
                  <span><strong style={{ fontSize: 17, color: "var(--titulo)", display: "block" }}>{p2.nucleo.remessa} {p2.nucleo.codigo}</strong><span className="ajuda" style={{ margin: 0 }}>{p2.nucleo.municipio}, pré-carregado em {dataBR(p2.baixadoEm)}</span></span>
                </span>
                <span className="flex flex-wrap gap-1">
                  <Tag tipo={completas === p2.unidades.length ? "ok" : "pend"}>{completas} de {p2.unidades.length} completas</Tag>
                  {aguardando > 0 && <Tag tipo="neutra"><CloudUpload size={12} />{aguardando} aguardando envio</Tag>}
                  {conf > 0 && <Tag tipo="bloq">{conf} conflito(s)</Tag>}
                </span>
              </button>
              <div style={{ padding: "0 14px 12px" }}>
                <button className="btn-link" style={{ color: "var(--danger)" }} onClick={() => setRemoverPk(p2)}><Trash2 size={14} />Remover do aparelho</button>
              </div>
            </div>
          );
        })}
      </div>

      {perm.campoOffline && (
        <>
          <ArmazenamentoAparelho />
          <h2 style={{ fontSize: 18, margin: "24px 0 10px" }}>Pré-carregar núcleo</h2>
          <label className="flex items-center gap-2" style={{ marginBottom: 10 }}><Search size={18} /><input className="inp" aria-label="Buscar núcleo por nome ou código" placeholder="Buscar núcleo por nome ou código" value={buscaNucleo} onChange={(e) => { setBuscaNucleo(e.target.value); setEscolha(""); }} /></label>
          {!encontrados.length && <p role="status">Nenhum núcleo encontrado.</p>}
          <div className="card" style={{ padding: 16 }}>
            {!conexao.online ? <p style={{ margin: 0, color: "var(--warning)", fontWeight: 600 }}>Precisa de internet para pré-carregar. Faça isso antes de sair para o campo.</p> : !candidatos.length ? <p className="ajuda" style={{ margin: 0 }}>Nenhum núcleo disponível para pré-carregar. Confira sua conexão e atualize os dados.</p> : !naoBaixados.length ? <p className="ajuda" style={{ margin: 0 }}>Todos os núcleos disponíveis já estão no aparelho.</p> : (
              <div className="flex flex-wrap gap-2">
                <select className="inp" style={{ flex: "1 1 260px", minHeight: 48, fontSize: 16 }} value={escolha} onChange={(e) => setEscolha(e.target.value)} aria-label="Núcleo para pré-carregar">
                  <option value="">Escolha o núcleo que vai visitar</option>
                  {encontrados.map((n) => <option key={n.id} value={n.id} disabled={!!pacotes[n.id]}>{rotuloNucleo(db, n)}{n.nomeIntegrado || n.nome ? `, ${n.nomeIntegrado || n.nome}` : ""}{pacotes[n.id] ? " — já baixado" : n.etapa === 1 ? " (em Topografia)" : ""}{(contagensCampo.get(n.id) || 0) > 0 ? ` · ${(contagensCampo.get(n.id) || 0)} clientes` : ""}</option>)}
                </select>
                <button className="btn btn-primario" style={{ minHeight: 48 }} disabled={!escolha || baixando} onClick={async () => { setBaixando(true); try { const n = nucleoDe(db, escolha); if (await offline.baixar(n)) { setEscolha(""); ir({ pag: "campoOffline", nucleoId: n.id }); } else { setEscolha(""); } } catch(e) { setToast(e.message || "Não foi possível salvar o núcleo no aparelho. Tente novamente."); } finally { setBaixando(false); } }}>
                  {baixando ? <Loader2 size={16} className="girando" /> : <HardDriveDownload size={18} />}Pré-carregar
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {removerPk && <ModalConfirmar titulo="Remover do aparelho?" texto={removerPk.unidades.some((u) => u.alterado || u.conflito) ? "Há alterações que ainda não foram enviadas. Se remover agora, elas serão perdidas." : "Os dados continuam no sistema. Só saem deste aparelho."} rotuloBotao="Remover" onFechar={() => setRemoverPk(null)} onConfirmar={() => { offline.remover(removerPk.nucleoId); setRemoverPk(null); }} />}
    </div>
  );
}

const respostaComercialOk = (c, v) => (c.tipo === "simnao" || c.tipo === "selecao" ? preenchido(v) : String(v || "").trim().length > 0);

const TIPOS_DOC_FOTO = ["identidade", "identidade_conjuge", "comp_residencia", "estado_civil", "comp_renda", "comp_posse", "matricula_origem", "outro"];

function FichaComercialOffline({ db, pk, cliente, usuario, conexao, comercial, mutar, setToast, onVoltar }) {
  const campos = (pk.campos && pk.campos.length ? pk.campos : camposComercialAtivos(db));
  const [f, setF] = useState({ nome: cliente.nome || "", telefone: cliente.telefone || "", cpf: cliente.cpf || "", anotacao: cliente.anotacao || "", respostas: clone(cliente.respostas || {}) });
  const faltando = campos.filter((c) => c.obrigatorio && !respostaComercialOk(c, c.fixo ? f[c.destino] : (f.respostas || {})[c.id]));
  const [tipo, setTipo] = useState("identidade");
  const [erro, setErro] = useState("");
  const [analisando, setAnalisando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const input = useRef(null);
  const [novaPendencia, setNovaPendencia] = useState("");
  const [novoCampo, setNovoCampo] = useState(null);
  const [validando, setValidando] = useState(null);
  const [destino, setDestino] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const pendencias = cliente.pendencias || [];
  const extras = cliente.extras || [];
  const salvarLista = (campo, valor) => comercial.salvarCliente(pk.remessaId, cliente.id, { [campo]: valor });
  const addPendencia = () => { const t = novaPendencia.trim(); if (!t) return; salvarLista("pendencias", [...pendencias, { id: uid("pd"), titulo: t, feito: false }]); setNovaPendencia(""); };
  const camposDestino = [
    ["requerente.nome", "Nome do requerente"], ["requerente.telefone", "Telefone"], ["requerente.email", "E-mail"], ["requerente.rg", "RG"],
    ["requerente.profissao", "Profissão"], ["requerente.estadoCivil", "Estado civil"], ["conjuge.nome", "Nome do cônjuge"],
    ["endereco.logradouro", "Logradouro"], ["endereco.numero", "Número"], ["endereco.bairro", "Bairro"], ["endereco.cep", "CEP"], ["endereco.complemento", "Complemento"],
    ["imovel.area", "Área declarada"], ["imovel.tipoPosse", "Tipo de posse"], ["social.rendaFamiliar", "Renda familiar"], ["extras.observacao_campo", "Observação do campo"],
  ];
  const valorAtual = (caminho) => {
    const p = db.processos.find((x) => x.id === cliente.id);
    if (!p) return "";
    const [sec, campo] = caminho.split(".");
    return (p[sec] || {})[campo] || "";
  };
  const aplicarValidacao = () => {
    const caminho = destino;
    const [sec, campo] = caminho.split(".");
    const antes = valorAtual(caminho);
    mutar((d) => { const q = d.processos.find((x) => x.id === cliente.id); q[sec] = { ...(q[sec] || {}), [campo]: validando.valor }; return d; },
      "Dado do campo aplicado ao cadastro", { processoId: cliente.id, remessaId: pk.remessaId, detalhe: `${cliente.codigo}: ${ROTULOS[campo] || campo} recebeu "${validando.valor}"${antes ? `, no lugar de "${antes}"` : ""}, anotado em campo por ${validando.por || usuario.nome}` });
    salvarLista("extras", extras.map((y) => (y.id === validando.id ? { ...y, validadoEm: new Date().toISOString(), campoDestino: campo } : y)));
    setValidando(null); setDestino(""); setConfirmar(false);
    setToast(`${ROTULOS[campo] || campo} atualizado no cadastro de ${cliente.codigo}.`);
  };
  const sujo = f.nome !== (cliente.nome || "") || f.telefone !== (cliente.telefone || "") || f.cpf !== (cliente.cpf || "") || f.anotacao !== (cliente.anotacao || "") || JSON.stringify(f.respostas || {}) !== JSON.stringify(cliente.respostas || {});
  const naoEnviadas = cliente.fotos.filter((x) => !x.enviada);
  const capturar = async (lista) => {
    setErro("");
    for (const arq of Array.from(lista || [])) {
      if (!arq.type.startsWith("image/")) { setErro("Envie fotos dos documentos (JPG ou PNG)."); continue; }
      try {
        const { dataUrl, largura, altura } = await comprimirImagem(arq, 1600, 0.75);
        await comercial.guardarFoto(pk.remessaId, cliente.id, { id: uid("df"), tipo, nome: arq.name, data: new Date().toISOString(), por: usuario.nome, largura, altura }, dataUrl);
      } catch (e) { setErro(`Não foi possível ler a foto: ${e.message}.`); }
    }
    if (input.current) input.current.value = "";
  };
  const salvar = async () => { await comercial.salvarCliente(pk.remessaId, cliente.id, f); setToast("Dados guardados no aparelho."); };
  const baixarFoto = async (foto) => {
    try{await exigirAcao("clientes","exportar");await exigirAcao("documentos","exportar");}catch(e){setToast(e.message);return false;}
    const dataUrl = await armazenamento.get(foto.chave);
    if (!dataUrl) { setToast("Foto não encontrada no aparelho."); return; }
    baixarArquivo(`${cliente.codigo}-${foto.tipo}-${foto.id.slice(-4)}.jpg`, await (await fetch(dataUrl)).blob(), "image/jpeg");
  };
  const baixarTodas = async () => {
    for (const foto of cliente.fotos) {if(await baixarFoto(foto)===false)return;} // eslint-disable-line no-await-in-loop
    await comercial.marcarBaixadas(pk.remessaId, cliente.id);
    setToast("Arquivos baixados. Guarde-os no servidor interno e depois apague do aparelho.");
  };
  const analisar = async (foto) => {
    setAnalisando(true); setErro(""); setResultado(null);
    try {
      const dataUrl = await armazenamento.get(foto.chave);
      const arquivo = await (await fetch(dataUrl)).blob();
      const res = await analisarDocumentoIA(new File([arquivo], "documento.jpg", { type: "image/jpeg" }), foto.tipo, regrasAplicaveis(regrasDoMunicipio(db, pk.remessa.municipioId), foto.tipo), { requerente: f.nome, conjuge: cliente.conjuge });
      const linhas = Object.entries(res.campos || {}).filter(([, v]) => preenchido(v));
      setResultado({ tipo: DOC_TIPOS[res.tipo] || "Documento", confianca: res.confianca, linhas, alertas: res.alertas || [] });
      if (!cliente.id.startsWith("novo_")) mutar((d) => d, "Documento do comercial analisado pela IA", { processoId: cliente.id, remessaId: pk.remessaId, detalhe: `${cliente.codigo}: ${DOC_TIPOS[res.tipo] || "documento"}` });
    } catch (e) { setErro(`A análise não terminou: ${e.message}`); }
    finally { setAnalisando(false); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="barra-voltar">
        <button className="btn" onClick={onVoltar}><ChevronLeft size={18} />Clientes da remessa</button>
        <span className={`tag ${conexao.online ? "tag-ok" : "tag-pend"}`}>{conexao.online ? <Wifi size={13} /> : <WifiOff size={13} />}{conexao.online ? "Com internet" : "Sem internet"}</span>
      </div>
      <Secao titulo={`${cliente.codigo} ${cliente.nome || "Novo cliente"}`} nota={cliente.endereco || "Endereço ainda não informado"}>
        <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
          {campos.map((c) => {
            const destino = c.fixo ? c.destino : null;
            const valor = destino ? f[destino] : (f.respostas || {})[c.id] || "";
            const mudar = (v) => (destino ? set(destino, v) : set("respostas", { ...(f.respostas || {}), [c.id]: v }));
            if (c.tipo === "simnao" || c.tipo === "selecao") {
              const opcoes = c.tipo === "simnao" ? ["Sim", "Não"] : (c.opcoes || []);
              return (
                <div key={c.id} style={c.tipo === "selecao" && opcoes.length > 2 ? { gridColumn: "1 / -1" } : undefined}>
                  <span className="rot">{c.rotulo}{c.obrigatorio ? " *" : ""}</span>
                  <div className="flex flex-wrap gap-2">
                    {opcoes.map((o) => <button key={o} className={`btn${valor === o ? " btn-primario" : ""}`} style={{ minHeight: 46, flex: 1 }} onClick={() => mudar(valor === o ? "" : o)} aria-pressed={valor === o}>{o}</button>)}
                  </div>
                </div>
              );
            }
            if (c.tipo === "texto_longo") return <div key={c.id} style={{ gridColumn: "1 / -1" }}><label className="rot" htmlFor={`cof_${c.id}`}>{c.rotulo}{c.obrigatorio ? " *" : ""}</label><textarea id={`cof_${c.id}`} className="inp" rows={2} value={valor} onChange={(e) => mudar(e.target.value)} /></div>;
            return (
              <div key={c.id}>
                <label className="rot" htmlFor={`cof_${c.id}`}>{c.rotulo}{c.obrigatorio ? " *" : ""}</label>
                <input id={`cof_${c.id}`} className="inp" style={{ minHeight: 46 }}
                  inputMode={c.tipo === "telefone" ? "tel" : c.tipo === "cpf" || c.tipo === "numero" ? "numeric" : "text"}
                  value={valor} onChange={(e) => mudar(c.tipo === "cpf" ? fmtCPF(e.target.value) : c.tipo === "telefone" ? formatarTelefone(e.target.value) : e.target.value)} />
              </div>
            );
          })}
        </div>
        <label className="rot" htmlFor="cofa" style={{ marginTop: 12 }}>Anotação da visita</label>
        <textarea id="cofa" className="inp" rows={2} value={f.anotacao} onChange={(e) => set("anotacao", e.target.value)} placeholder="O que ficou combinado, o que falta trazer" />
        <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
          <button className="btn btn-primario" style={{ minHeight: 46 }} disabled={!sujo} onClick={salvar}><Check size={16} />Guardar no aparelho</button>
          {faltando.length > 0 && <span className="ajuda" style={{ margin: 0 }}>Falta preencher: {faltando.map((c) => c.rotulo).join(", ")}.</span>}
        </div>
      </Secao>

      <Secao titulo={`Ações pendentes (${pendencias.filter((x) => x.feito).length} de ${pendencias.length})`} nota="O que ficou de fazer depois desta visita.">
        {pendencias.map((x) => (
          <div key={x.id} className="flex items-center gap-2" style={{ padding: "6px 0", borderTop: "1px solid var(--line2)" }}>
            <input type="checkbox" checked={!!x.feito} style={{ width: 18, height: 18, accentColor: "#0F5F5B" }} aria-label={x.titulo} onChange={() => salvarLista("pendencias", pendencias.map((y) => (y.id === x.id ? { ...y, feito: !y.feito, feitoEm: y.feito ? "" : new Date().toISOString() } : y)))} />
            <span style={{ flex: 1, textDecoration: x.feito ? "line-through" : "none", color: x.feito ? "var(--muted)" : "var(--text)" }}>{x.titulo}</span>
            <button className="btn-icone" onClick={() => salvarLista("pendencias", pendencias.filter((y) => y.id !== x.id))} aria-label={`Remover ${x.titulo}`}><Trash2 size={14} /></button>
          </div>
        ))}
        {!pendencias.length && <p className="ajuda" style={{ margin: 0 }}>Nada pendente.</p>}
        <div className="flex gap-2" style={{ marginTop: 10 }}>
          <input className="inp" value={novaPendencia} placeholder="Ex.: trazer certidão de casamento" onChange={(e) => setNovaPendencia(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addPendencia(); }} />
          <button className="btn btn-sm" disabled={!novaPendencia.trim()} onClick={addPendencia}><Plus size={14} />Adicionar</button>
        </div>
      </Secao>

      <Secao titulo={`Campos anotados em campo (${extras.length})`} nota="Anote qualquer informação agora. No escritório, o botão Validar coloca esse dado no cadastro do cliente."
        acao={<button className="btn btn-sm" onClick={() => setNovoCampo({ rotulo: "", valor: "" })}><Plus size={14} />Campo</button>}>
        {!extras.length && <p className="ajuda" style={{ margin: 0 }}>Nenhum campo anotado.</p>}
        {extras.map((x) => (
          <div key={x.id} className="flex flex-wrap items-center gap-2" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
            <span style={{ flex: 1, minWidth: 160 }}>
              <strong style={{ fontWeight: 650 }}>{x.rotulo}</strong>
              <span style={{ display: "block" }}>{x.valor}</span>
              {x.validadoEm && <span className="ajuda" style={{ margin: 0 }}>Aplicado em {ROTULOS[x.campoDestino] || x.campoDestino}, {dataBR(x.validadoEm)}</span>}
            </span>
            {x.validadoEm ? <Tag tipo="ok"><Check size={12} />Validado</Tag> : (
              <span className="flex gap-1">
                {!cliente.id.startsWith("novo_") && conexao.online && <button className="btn btn-sm btn-primario" onClick={() => setValidando(x)}><Check size={14} />Validar</button>}
                <button className="btn-icone" onClick={() => salvarLista("extras", extras.filter((y) => y.id !== x.id))} aria-label={`Remover ${x.rotulo}`}><Trash2 size={14} /></button>
              </span>
            )}
          </div>
        ))}
        {!conexao.online && extras.some((x) => !x.validadoEm) && <p className="ajuda" style={{ marginTop: 8 }}>A validação é feita no escritório, com internet.</p>}
      </Secao>

      <Secao titulo={`Fotos dos documentos (${cliente.fotos.length})`} nota="As fotos ficam disponíveis neste aparelho e são guardadas no Supabase quando há conexão. Acompanhe a confirmação de gravação no topo da tela.">
        <input ref={input} type="file" accept="image/*" capture="environment" multiple style={{ display: "none" }} onChange={(e) => capturar(e.target.files)} />
        <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", marginBottom: 12 }}>
          <div>
            <label className="rot" htmlFor="coftipo">Tipo do documento</label>
            <select id="coftipo" className="inp" value={tipo} onChange={(e) => setTipo(e.target.value)}>{TIPOS_DOC_FOTO.map((t) => <option key={t} value={t}>{DOC_TIPOS[t]}</option>)}</select>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end" }}><button className="btn btn-primario" style={{ width: "100%", minHeight: 46 }} onClick={() => input.current?.click()}><Camera size={18} />Fotografar documento</button></div>
        </div>
        {erro && <div className="msg-erro" role="alert">{erro}</div>}
        <div className="grade-fotos">
          {cliente.fotos.map((foto) => (
            <div key={foto.id}>
              <span className="rot">{DOC_TIPOS[foto.tipo] || "Documento"}{foto.enviada ? " (já baixado)" : ""}</span>
              <Miniatura foto={foto} altura={150} />
              <div className="flex flex-wrap gap-1" style={{ marginTop: 6 }}>
                <button className="btn btn-sm" onClick={() => baixarFoto(foto)}><Download size={13} />Baixar</button>
                {conexao.online && <button className="btn btn-sm" disabled={analisando} onClick={() => analisar(foto)}>{analisando ? <Loader2 size={13} className="girando" /> : <Sparkles size={13} />}Analisar</button>}
                <button className="btn-icone" onClick={() => comercial.apagarFoto(pk.remessaId, cliente.id, foto.id)} aria-label="Apagar foto"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {!cliente.fotos.length && <p className="ajuda">Nenhuma foto ainda.</p>}
        </div>
        {cliente.fotos.length > 0 && (
          <div className="flex flex-wrap gap-2" style={{ marginTop: 12 }}>
            <button className="btn btn-primario" onClick={baixarTodas}><Download size={15} />Baixar todas e marcar como guardadas</button>
            {cliente.fotos.some((x) => x.enviada) && <button className="btn btn-perigo" onClick={() => comercial.descartarBaixadas(pk.remessaId, cliente.id)}><Trash2 size={15} />Apagar do aparelho as já baixadas</button>}
            <span className="ajuda" style={{ margin: 0, alignSelf: "center" }}>{naoEnviadas.length} ainda no aparelho</span>
          </div>
        )}
      </Secao>

      {novoCampo && (
        <Modal titulo="Novo campo anotado" onFechar={() => setNovoCampo(null)}
          rodape={<><button className="btn" onClick={() => setNovoCampo(null)}>Voltar</button><button className="btn btn-primario" disabled={novoCampo.rotulo.trim().length < 2 || !novoCampo.valor.trim()} onClick={() => { salvarLista("extras", [...extras, { id: uid("ex"), rotulo: novoCampo.rotulo.trim(), valor: novoCampo.valor.trim(), por: usuario.nome, data: new Date().toISOString(), validadoEm: "" }]); setNovoCampo(null); }}>Guardar</button></>}>
          <label className="rot" htmlFor="ncr">O que é</label>
          <input id="ncr" className="inp" value={novoCampo.rotulo} placeholder="Ex.: telefone do filho, ponto de referência" onChange={(e) => setNovoCampo((x) => ({ ...x, rotulo: e.target.value }))} />
          <label className="rot" htmlFor="ncv" style={{ marginTop: 12 }}>Informação</label>
          <textarea id="ncv" className="inp" rows={2} value={novoCampo.valor} onChange={(e) => setNovoCampo((x) => ({ ...x, valor: e.target.value }))} />
          <div className="ajuda" style={{ marginTop: 8 }}>Fica guardado no aparelho. No escritório você escolhe em qual campo do cadastro essa informação entra.</div>
        </Modal>
      )}
      {validando && (
        <Modal titulo={`Validar: ${validando.rotulo}`} onFechar={() => { setValidando(null); setDestino(""); setConfirmar(false); }}
          rodape={<><button className="btn" onClick={() => { setValidando(null); setDestino(""); setConfirmar(false); }}>Voltar</button><button className="btn btn-primario" disabled={!destino || (!!valorAtual(destino) && !confirmar)} onClick={aplicarValidacao}><Check size={15} />Aplicar ao cadastro</button></>}>
          <p style={{ margin: "0 0 12px" }}>Anotado em campo: <strong>{validando.valor}</strong></p>
          <label className="rot" htmlFor="vdest">Qual campo do cadastro recebe esta informação</label>
          <select id="vdest" className="inp" value={destino} onChange={(e) => { setDestino(e.target.value); setConfirmar(false); }}>
            <option value="">Escolha o campo</option>
            {camposDestino.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
          {destino && valorAtual(destino) && (
            <label className="tag tag-pend" style={{ marginTop: 12, borderRadius: 10, padding: "10px 12px", whiteSpace: "normal", display: "flex", alignItems: "flex-start", gap: 8 }}>
              <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} style={{ marginTop: 2, accentColor: "#0F5F5B" }} />
              <span>O cadastro já tem <strong>{valorAtual(destino)}</strong> nesse campo. Marque para substituir por <strong>{validando.valor}</strong>.</span>
            </label>
          )}
          {destino && !valorAtual(destino) && <div className="ajuda" style={{ marginTop: 10 }}>O campo está vazio no cadastro, nada será substituído.</div>}
        </Modal>
      )}
      {resultado && (
        <Secao titulo="O que a IA leu" acao={<button className="btn btn-sm" onClick={() => setResultado(null)}>Fechar</button>}
          nota={`${resultado.tipo}${typeof resultado.confianca === "number" ? `, confiança ${Math.round(resultado.confianca * 100)}%` : ""}. Serve de conferência em campo: nada é gravado na ficha automaticamente.`}>
          {resultado.linhas.map(([k, v]) => <div key={k} className="flex justify-between gap-3" style={{ padding: "4px 0", borderTop: "1px solid var(--line2)", fontSize: 14 }}><span style={{ color: "var(--muted)" }}>{ROTULOS[k] || k}</span><strong style={{ fontWeight: 650 }}>{/cpf/i.test(k) ? fmtCPF(v) : String(v)}</strong></div>)}
          {resultado.alertas.map((a) => <div key={a} style={{ color: "var(--warning)", fontSize: 13.5, marginTop: 6 }}>{a}</div>)}
          {!resultado.linhas.length && <p className="ajuda" style={{ margin: 0 }}>A IA não conseguiu ler dados nesta foto.</p>}
        </Secao>
      )}
    </div>
  );
}

function ComercialOffline({ db, usuario, comercial, conexao, ir, mutar, setToast }) {
  const [remessaAberta, setRemessaAberta] = useState(null);
  const [clienteAberto, setClienteAberto] = useState(null);
  const [escolha, setEscolha] = useState("");
  const [novo, setNovo] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");
  const [telefoneNovo, setTelefoneNovo] = useState("");
  const [remover, setRemover] = useState(null);
  const perm = permissoes(usuario);
  const podeComercial = perm.campoOffline;
  const { pacotes } = comercial;
  const lista = Object.values(pacotes);
  const pk = remessaAberta ? pacotes[remessaAberta] : null;
  const todosClientes = pk ? [...(pk.novos || []), ...pk.clientes] : [];
  const cliente = clienteAberto ? todosClientes.find((c) => c.id === clienteAberto) : null;

  if (pk && cliente) return <FichaComercialOffline db={db} pk={pk} cliente={cliente} usuario={usuario} conexao={conexao} comercial={comercial} mutar={mutar} setToast={setToast} onVoltar={() => setClienteAberto(null)} />;

  if (pk) {
    const criar = async () => {
      const id = await comercial.novoCliente(pk.remessaId, { nome: nomeNovo.trim(), telefone: telefoneNovo.trim(), cpf: "", endereco: "" });
      setNovo(false); setNomeNovo(""); setTelefoneNovo(""); setClienteAberto(id);
      setToast("Cliente criado no aparelho. Ele entra no sistema quando a equipe cadastrar no escritório.");
    };
    return (
      <div className="flex flex-col gap-3">
        <div className="barra-voltar">
          <button className="btn" onClick={() => setRemessaAberta(null)}><ChevronLeft size={18} />Remessas no aparelho</button>
          {conexao.online && <button className="btn" onClick={() => comercial.baixar(db.remessas.find((r) => r.id === pk.remessaId))}><RefreshCw size={16} />Atualizar dados</button>}
        </div>
        <div>
          <h1 style={{ fontSize: 23, margin: 0 }}>{pk.remessa.nome}{pk.remessa.titulo ? `, ${pk.remessa.titulo}` : ""}</h1>
          <p style={{ margin: "4px 0 0", color: "var(--muted)" }}>{pk.remessa.municipio}/{pk.remessa.uf}. {todosClientes.length} clientes no aparelho, {totalFotosComercial({ x: pk })} fotos aguardando o escritório.</p>
        </div>
        <button className="btn btn-primario" style={{ alignSelf: "flex-start", minHeight: 46 }} onClick={() => setNovo(true)}><UserPlus size={16} />Novo cliente em campo</button>
        <div className="grade-unidades">
          {todosClientes.map((c) => (
            <div key={c.id} className="cartao-unidade">
              <button className="cartao-unidade-botao" onClick={() => setClienteAberto(c.id)}>
                <span className="flex items-center justify-between gap-2"><strong style={{ fontSize: 16, color: "var(--titulo)" }}>{c.codigo}</strong>{c.fotos.length ? <Tag tipo={c.fotos.every((f) => f.enviada) ? "ok" : "pend"}>{c.fotos.length} foto(s)</Tag> : <Tag>sem fotos</Tag>}</span>
                <span style={{ fontWeight: 600 }}>{c.nome || "Sem nome"}</span>
                <span className="ajuda" style={{ margin: 0 }}>{c.telefone || "Sem telefone"}{c.endereco ? `, ${c.endereco}` : ""}</span>
                <span className="flex flex-wrap gap-1">
                  {(c.pendencias || []).some((x) => !x.feito) && <span className="tag tag-pend">{(c.pendencias || []).filter((x) => !x.feito).length} pendência(s)</span>}
                  {(c.extras || []).some((x) => !x.validadoEm) && <span className="tag tag-pend">{(c.extras || []).filter((x) => !x.validadoEm).length} campo(s) a validar</span>}
                </span>
                {c.id.startsWith("novo_") && <span className="tag tag-neutra" style={{ alignSelf: "flex-start" }}>Criado em campo</span>}
                {c.alterado && !c.id.startsWith("novo_") && <span className="tag tag-neutra" style={{ alignSelf: "flex-start" }}>Alterado no aparelho</span>}
              </button>
            </div>
          ))}
        </div>
        {novo && (
          <Modal titulo="Novo cliente em campo" onFechar={() => setNovo(false)} rodape={<><button className="btn" onClick={() => setNovo(false)}>Voltar</button><button className="btn btn-primario" disabled={nomeNovo.trim().length < 3} onClick={criar}>Criar</button></>}>
            <label className="rot" htmlFor="cnn">Nome</label>
            <input id="cnn" className="inp" value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} />
            <label className="rot" htmlFor="cnt" style={{ marginTop: 12 }}>Telefone</label>
            <input id="cnt" className="inp" inputMode="tel" value={telefoneNovo} onChange={(e) => setTelefoneNovo(formatarTelefone(e.target.value))} />
            <div className="ajuda" style={{ marginTop: 10 }}>O cadastro completo, com CPF e documentos, é feito no escritório. Aqui fica só o contato e as fotos.</div>
          </Modal>
        )}
      </div>
    );
  }

  const semBaixar = db.remessas.filter((r) => !pacotes[r.id] && db.processos.some((p) => p.remessaId === r.id && ativo(p)));
  return (
    <div className="flex flex-col gap-3">
      <p style={{ margin: 0, color: "var(--muted)" }}>Pré-carregue a remessa antes de sair. Em campo, atualize contatos e fotografe documentos mesmo sem internet. No escritório, baixe os arquivos e guarde no servidor interno.</p>
      <h2 style={{ fontSize: 18, margin: "8px 0 0" }}>Remessas no aparelho</h2>
      {!lista.length && <p className="ajuda">Nenhuma remessa pré-carregada ainda.</p>}
      <div className="grade-unidades">
        {lista.map((p2) => {
          const fotos = totalFotosComercial({ x: p2 });
          return (
            <div key={p2.remessaId} className="cartao-unidade">
              <button className="cartao-unidade-botao" onClick={() => setRemessaAberta(p2.remessaId)}>
                <span className="flex items-center gap-3">
                  <span className="acao-icone" style={{ width: 44, height: 44 }}><Users size={22} /></span>
                  <span><strong style={{ fontSize: 16, color: "var(--titulo)", display: "block" }}>{p2.remessa.nome}</strong><span className="ajuda" style={{ margin: 0 }}>{p2.remessa.municipio}, pré-carregada em {dataBR(p2.baixadoEm)}</span></span>
                </span>
                <span className="flex flex-wrap gap-1">
                  <Tag>{p2.clientes.length + (p2.novos || []).length} clientes</Tag>
                  {fotos > 0 && <Tag tipo="pend"><Camera size={12} />{fotos} foto(s) no aparelho</Tag>}
                </span>
              </button>
              <div style={{ padding: "0 14px 12px" }}><button className="btn-link" style={{ color: "var(--danger)" }} onClick={() => setRemover(p2)}><Trash2 size={14} />Remover do aparelho</button></div>
            </div>
          );
        })}
      </div>
      {podeComercial && (
        <>
          <ArmazenamentoAparelho />
          <h2 style={{ fontSize: 18, margin: "12px 0 0" }}>Pré-carregar remessa</h2>
          <div className="card" style={{ padding: 16 }}>
            {!conexao.online ? <p style={{ margin: 0, color: "var(--warning)", fontWeight: 600 }}>Precisa de internet para pré-carregar. Faça isso antes de sair.</p> : !semBaixar.length ? <p className="ajuda" style={{ margin: 0 }}>Todas as remessas com clientes ativos já estão no aparelho.</p> : (
              <div className="flex flex-wrap gap-2">
                <select className="inp" style={{ flex: "1 1 260px", minHeight: 48, fontSize: 16 }} value={escolha} onChange={(e) => setEscolha(e.target.value)} aria-label="Remessa para pré-carregar">
                  <option value="">Escolha a remessa que vai visitar</option>
                  {semBaixar.map((r) => <option key={r.id} value={r.id}>{nomeRemessa(db, r)}{r.titulo ? `, ${r.titulo}` : ""}</option>)}
                </select>
                <button className="btn btn-primario" style={{ minHeight: 48 }} disabled={!escolha} onClick={async () => { const r = db.remessas.find((x) => x.id === escolha); if (await comercial.baixar(r)) { setEscolha(""); setRemessaAberta(r.id); } }}><HardDriveDownload size={18} />Pré-carregar</button>
              </div>
            )}
          </div>
        </>
      )}
      {remover && <ModalConfirmar titulo="Remover do aparelho?" texto={totalFotosComercial({ x: remover }) ? "Há fotos que ainda não foram baixadas. Se remover agora, elas serão perdidas." : "Os dados continuam no sistema. Só saem deste aparelho."} rotuloBotao="Remover" onFechar={() => setRemover(null)} onConfirmar={() => { comercial.remover(remover.remessaId); setRemover(null); }} />}
    </div>
  );
}

export { PaginaCampoOffline };
