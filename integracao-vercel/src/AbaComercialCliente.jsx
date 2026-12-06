import { enderecoResidencialDe, temEnderecoIndividual } from './endereco-requerente.js';
import { acaoPermitida } from './permissoes-contrato.js';
import { empresaDoMunicipio } from './empresa-municipio.js';
import { opcoesDeclaracao, documentoPorDeclarante, modeloRendaRotulaValorComoFamiliar } from './declarantes-comerciais.js';
import { documentoComBloqueio, unirPendencias, pendenciasDocumento, assinantesDocumento } from './documentos-bloqueio.js';
import { cpfDispensado } from './pessoa-menor.js';
import { permissoes } from './permissoes.js';
import { reaisPorExtenso } from './contrato-dados.js';
import { numeroDinheiro } from './leitor-dinheiro.js';
import { condicaoVendaRegistrada, gravarCondicaoVenda, erroRestricoesCondicoes, ENTRADA_PARCELADA, validarCondicoesVenda } from './condicoes-venda.js';
import { identificacaoDocumento, textoIdentificacao } from './documento-registro.js';
import { flexionarGenero } from './genero.js';
import { validarDistrato, tipoDistrato, textoAcertoDistrato } from './distrato.js';
import { Pencil, Undo2, Check, FileText, Download, AlertTriangle } from "lucide-react";
import { lacunasDoDocumento } from './modelos-html.js';
import { ativo, normalizar, preenchido, ehPJ, so, unidadesDe, temConjuge, parseNum } from './requisitos-moradores.js';
import { useState, useEffect } from "react";
import { uid, fmtCPF, idade, dataBR, dataHoraBR, temValor, fmtCNPJ, PreviaDocumento, baixarDocumentoCliente, municipioDe, remessaDe, nucleoDe, nomeNucleo, codigosUnidades, Tag, Secao, Modal, ModalConfirmar, Aviso, gerarQualificacao, condicoesVazias, reais, resumoCondicoes, textoPagamento, MODELOS_DOC, qualificacaoAdvogado, corpoDoModelo, montarDocumentoComercial, FormaDeVenda, useTimbrado, useConfirmacaoEdicao, EstadoConfirmacaoEdicao, MESES } from './App.jsx';

const condicoesDoCliente = (db, p) => {
  const n = nucleoDe(db, p.nucleoId);
  if (condicaoVendaRegistrada(p)) return { ...condicaoVendaRegistrada(p), origem: "cliente" };
  if (condicaoVendaRegistrada(n)) return { ...condicaoVendaRegistrada(n), origem: "nucleo" };
  return null;
};

const porExtensoReais = (v) => {
  const n = numeroDinheiro(v);
  return Number.isFinite(n) ? reaisPorExtenso(n) || `${n.toFixed(2).replace(".", ",")} reais` : "";
};

const DOCS_COMERCIAIS = [
  { id: "contrato", nome: "Contrato de prestação de serviços", precisa: ["nome", "cpf", "endereco", "condicoes"] },
  { id: "procuracao", nome: "Procuração", precisa: ["nome", "cpf", "endereco", "procurador"] },
  { id: "requerimento", nome: "Requerimento de REURB", precisa: ["nome", "cpf", "endereco", "nucleo"] },
  { id: "dec_estado_civil", nome: "Declaração de estado civil", precisa: ["nome", "cpf"] },
  { id: "dec_renda", nome: "Declaração de renda", precisa: ["nome", "cpf", "renda"] },
  { id: "termo_veracidade", nome: "Termo de responsabilidade pela veracidade das informações", precisa: ["nome", "cpf", "nucleo"] },
  { id: "dec_endereco", nome: "Declaração de residência", precisa: ["nome", "cpf", "endereco"] },
  { id: "dec_posse", nome: "Declaração de posse mansa e pacífica", precisa: ["nome", "cpf", "endereco"] },
  { id: "distrato", nome: "Distrato do contrato", precisa: ["nome", "cpf", "distrato"] },
];

// Itens do termo de compromisso (Integrado: comp_energia, comp_ligacaoenergia, comp_agua, comp_ligacaoagua, comp_esgoto, comp_drenagem, comp_risco, comp_app)
const ITENS_COMPROMISSO = [
  { id: "energia", nome: "Instalação da rede de energia elétrica" }, { id: "ligacaoEnergia", nome: "Ligação de energia na unidade" },
  { id: "agua", nome: "Instalação da rede de água" }, { id: "ligacaoAgua", nome: "Ligação de água na unidade" },
  { id: "esgoto", nome: "Esgotamento sanitário" }, { id: "drenagem", nome: "Drenagem pluvial" },
  { id: "risco", nome: "Eliminação ou mitigação da área de risco" }, { id: "app", nome: "Recuperação da área de preservação permanente" },
];

const compromissoVazio = () => ({ itens: {}, prazos: {}, observacao: "", atualizadoEm: "", por: "" });

const distratoVazio = () => ({ tipo: "devolucao", dataContrato: "", valorMulta: "", vencimentoMulta: "", formaMulta: "", data: new Date().toISOString().slice(0, 10), motivo: "", valorDevolucao: "", parcelas: "", valorParcela: "", diaVencimento: "10", formaDevolucao: "pix", pixTipo: "", pixChave: "", comarca: "", por: "", registradoEm: "" });

function textoDevolucao(dt) { return textoAcertoDistrato(dt,reais,porExtensoReais,numeroDinheiro); }

function textoCompromissos(c, remessaPrazos) {
  const itens = ITENS_COMPROMISSO.filter((i) => c?.itens?.[i.id]);
  if (!itens.length) return "Nenhum compromisso de infraestrutura assumido para esta unidade.";
  return itens.map((i) => { const prazo = c.prazos?.[i.id] || remessaPrazos?.[i.id]; return `${i.nome}${prazo ? `, no prazo de ${prazo} dias` : ""}`; }).join("; ") + ".";
}

// Declarações sugeridas conforme a situação de cada morador
function documentosSugeridos(db, p) {
  const sugestoes = { contrato: "Base do serviço com o cliente", procuracao: "Para a Integral representar o cliente na prefeitura e no cartório", requerimento: "Pedido formal de regularização" };
  if (["Casado(a)", "União estável", "Separado(a)", "Divorciado(a)", "Viúvo(a)"].includes(p.social?.estadoCivil || p.requerente?.estadoCivil)) sugestoes.dec_estado_civil = "O estado civil declarado precisa de comprovação";
  if (p.social?.modalidade === "REURB-S") sugestoes.dec_renda = "Auxilia na comprovação dos rendimentos para REURB-S";
  if (!p.docs?.some((d) => d.tipo === "comp_residencia" && d.status === "validado")) sugestoes.dec_endereco = "Sem comprovante de residência validado";
  if (!p.docs?.some((d) => d.tipo === "comp_posse" && d.status === "validado")) sugestoes.dec_posse = "Sem documento de posse validado";
  return sugestoes;
}

const enderecoLinha = (e) => `${e?.logradouro || "____________"}${e?.numero ? `, nº ${e.numero}` : ""}${e?.complemento ? `, ${e.complemento}` : ""}${e?.bairro ? `, bairro ${e.bairro}` : ""}${e?.localidade ? `, ${e.localidade}` : ""}`;

function tempoDesde(iso) {
  if (!iso) return "";
  const a = idade(iso);
  if (a === null) return "";
  if (a >= 1) return `${a} ${a === 1 ? "ano" : "anos"}`;
  const meses = Math.max(1, Math.round((Date.now() - new Date(`${iso}T12:00:00`).getTime()) / (30 * 864e5)));
  return `${meses} ${meses === 1 ? "mês" : "meses"}`;
}

function dadosDocumento(db, p, usuario) {
  const n = nucleoDe(db, p.nucleoId);
  const m = municipioDe(db, p.municipioId);
  const c = condicoesDoCliente(db, p);
  const un = unidadesDe(p);
  const hoje = new Date();
  const residencia = enderecoResidencialDe(p, p.requerente);
  return {
    elaboracao: empresaDoMunicipio(db, p.municipioId),
    remessa: remessaDe(db,p.remessaId)?.titulo || (remessaDe(db,p.remessaId) ? `Remessa ${remessaDe(db,p.remessaId).numero}` : "____________"),
    enderecoImovelContrato: `${enderecoLinha(temValor(p.enderecoImovel) ? p.enderecoImovel : p.endereco)}, ${m ? `${m.nome}/${m.uf}` : "____________"}${(p.enderecoImovel?.cep || p.endereco?.cep) ? `, CEP ${p.enderecoImovel?.cep || p.endereco?.cep}` : ""}`,
    nome: p.requerente.nome || "____________", cpf: (ehPJ(p.requerente) ? fmtCNPJ(p.requerente.cnpj) : fmtCPF(p.requerente.cpf)) || "____________",
    tipoDocumento: ehPJ(p.requerente) ? "CNPJ" : "CPF",
    rg: p.requerente.rg || "____________", nacionalidade: p.requerente.nacionalidade || "brasileiro(a)", sexo: p.requerente.sexo || "",
    estadoCivil: flexionarGenero(p.social?.estadoCivil || p.requerente?.estadoCivil || "____________", p.requerente.sexo),
    profissao: p.requerente.profissao || "____________", telefone: p.requerente.telefone || "____________",
    conjugeBeneficiario: p.conjuge?.beneficiario !== "nao",
    conjuge: temConjuge(p) ? p.conjuge?.nome || "" : "", cpfConjuge: temConjuge(p) ? fmtCPF(p.conjuge?.cpf || "") || "" : "", // mesma conferência da qualificação: cônjuge de cadastro antigo não entra
    endereco: enderecoLinha(residencia),
    municipioResidencia: temEnderecoIndividual(p.requerente) ? [residencia.municipio, residencia.uf].filter(Boolean).join("/") : undefined,
    enderecoImovel: temValor(p.enderecoImovel) ? enderecoLinha(p.enderecoImovel) : enderecoLinha(p.endereco),
    historicoPosse: p.imovel?.historicoPosse || "____________",
    qualificacaoCompleta: gerarQualificacao(p, "completa", true).texto,
    requerentes: [p.requerente.nome, ...(p.corequerentes || []).filter((c) => c.beneficiario !== "nao").map((c) => c.pessoa?.nome)].filter(Boolean).join(", ") || "____________",
    assinantes: assinantesDocumento(p, { fmtCPF, fmtCNPJ }),
    dataContrato: p.distrato?.dataContrato ? dataBR(p.distrato.dataContrato) : "____________", // informada no distrato; o último download do contrato não é a data de assinatura
    motivo_distrato: p.distrato?.motivo || "____________", devolucao: textoDevolucao(p.distrato), comarca_distrato: p.distrato?.comarca || m?.comarca?.trim() || (m ? m.nome : "____________"), comarca: m?.comarca?.trim() || "",
    qualificacaoCompromisso: p.qualificacaoRequerente?.quali_compromisso || "",
    compromissos: textoCompromissos(p.compromisso, n?.prazosCompromisso), observacao_compromisso: p.compromisso?.observacao || "",
    municipio: m ? `${m.nome}/${m.uf}` : "____________", cep: residencia.cep || "",
    nucleo: n ? nomeNucleo(n) : "____________", codigo: p.codigo, unidades: codigosUnidades(p).join(", "),
    area: un[0]?.area || p.imovel?.area || "____________", listaUnidades: un.map((u, i) => ({ codigo: codigosUnidades(p)[i], area: u.area || "", ...(u.enderecoImovel ? { enderecoImovel:u.enderecoImovel } : {}) })), tipoPosse: p.imovel?.tipoPosse || "posse",
    tempoPosse: p.imovel?.tempoPosse || p.extras?.tempo_posse || tempoDesde(p.imovel?.aquisicao) || "____________",
    renda: preenchido(p.social?.rendaFamiliar) ? reais(p.social.rendaFamiliar, parseNum) : "____________",
    modalidade: p.social?.modalidade || "REURB-S",
    condicoes: c, pagamento: textoPagamento(c),
    dataExtenso: `${m ? m.nome : "____________"}, ${hoje.getDate()} de ${MESES[hoje.getMonth()]} de ${hoje.getFullYear()}`,
    emitidoPor: usuario.nome,
  };
}

function dadosDeclaranteComercial(d, op, p, tipo) {
  const x=op.pessoa, pj=ehPJ(x), cpf=pj?fmtCNPJ(x.cnpj):fmtCPF(x.cpf);
  const tipoDocumento=pj?"CNPJ":"CPF";
  const rep=op.representante;
  const firma=rep ? {nome:rep.nome,cpf:fmtCPF(rep.cpf),tipoDocumento:"CPF",papel:"Representante"} : {nome:x.nome,cpf,tipoDocumento};
  const identificacao=cpf?`${tipoDocumento} nº ${cpf}`:"sem CPF informado";
  const qual=[x.nome,pj?"pessoa jurídica":x.nacionalidade,op.estadoCivil,x.profissao,identificacao,x.rg?`RG nº ${x.rg}`:"",
    rep?.nome?`neste ato representado(a) por ${rep.nome}${firma.cpf?`, CPF nº ${firma.cpf}`:""}`:""].filter(Boolean).join(", ");
  // Em ambas as declarações, nome, endereço e assinatura vêm da mesma pessoa.
  // Só a declaração de renda troca o valor pelo rendimento da pessoa escolhida.
  const declaraEndereco = tipo === "dec_endereco" || tipo === "dec_renda";
  const residencia = declaraEndereco ? enderecoResidencialDe(p, x) : null;
  const municipioResidencia = residencia
    ? [residencia.municipio, residencia.uf].filter(preenchido).join("/") || d.municipio
    : "";
  const dadosResidencia = residencia ? {
    endereco: enderecoLinha(residencia), cep: residencia.cep || "",
    municipioResidencia, municipio: municipioResidencia,
    ...(preenchido(residencia.logradouro) ? { residenciaDeclarante: [enderecoLinha(residencia), municipioResidencia, residencia.cep ? `CEP ${residencia.cep}` : ""].filter(Boolean).join(", ") } : {}),
  } : {};
  return {...d,...dadosResidencia,...(tipo === "dec_renda" ? { renda: reais(x.renda) } : {}),nome:x.nome,cpf,tipoDocumento,rg:x.rg||"",nacionalidade:x.nacionalidade||"",sexo:x.sexo||"",estadoCivil:flexionarGenero(op.estadoCivil,x.sexo),
    profissao:x.profissao||"",telefone:x.telefone||"",qualificacaoCompleta:qual,conjuge:"",cpfConjuge:"",conjugeBeneficiario:false,
    requerentes:x.nome,assinantes:[[firma.nome,firma.cpf]],firmaDeclarante:firma};
}

function faltandoPara(doc, d, p, declarante, modeloRenda = "") {
  const falta = [];
  if(documentoPorDeclarante(doc.id)){
    if(!declarante)falta.push("declarante no cadastro");
    else falta.push(...declarante.falta);
  }else{
    if (doc.precisa.includes("nome") && !preenchido(p.requerente.nome)) falta.push("nome do requerente");
    if (doc.precisa.includes("cpf") && !(!ehPJ(p.requerente) && cpfDispensado(p.requerente)) && !preenchido(ehPJ(p.requerente) ? p.requerente.cnpj : p.requerente.cpf)) falta.push(ehPJ(p.requerente) ? "CNPJ" : "CPF");
  }
  const individual = doc.id === "dec_endereco" || doc.id === "dec_renda";
  const pessoaEndereco = individual ? declarante?.pessoa : p.requerente;
  const residencia = enderecoResidencialDe(p, pessoaEndereco);
  if ((!individual || declarante) && doc.precisa.includes("endereco") && !preenchido(residencia.logradouro)) falta.push("endereço");
  if (individual && declarante && temEnderecoIndividual(pessoaEndereco)) {
    if (doc.id === "dec_renda" && !preenchido(residencia.logradouro)) falta.push("endereço do declarante");
    if (!preenchido(residencia.municipio) || !preenchido(residencia.uf)) falta.push("município e UF da residência");
  }
  if (doc.precisa.includes("nucleo") && !p.nucleoId) falta.push("núcleo");
  if (doc.precisa.includes("condicoes") && (!d.condicoes || (d.condicoes.modalidade === ENTRADA_PARCELADA && validarCondicoesVenda(d.condicoes)))) falta.push("forma de pagamento");
  if (doc.id === "dec_renda" && modeloRenda && modeloRendaRotulaValorComoFamiliar(modeloRenda)) falta.push("revisar o modelo personalizado em Configurações: o valor agora é de renda individual, não familiar");
  if (doc.precisa.includes("renda") && declarante) {
    const renda = numeroDinheiro(declarante.pessoa.renda);
    if (!Number.isFinite(renda) || renda < 0) falta.push("renda mensal individual válida no cadastro do declarante");
  }
  if (doc.precisa.includes("procurador") && !(d.advogados || []).length) falta.push("representante cadastrado em Configurações");
  if (doc.precisa.includes("distrato") && !p.distrato?.registradoEm) falta.push("distrato registrado na seção acima");
  else if (doc.precisa.includes("distrato") && !p.distrato?.dataContrato) falta.push("data de assinatura do contrato no distrato");
  if (documentoComBloqueio(doc.id)) return unirPendencias(pendenciasDocumento(doc.id, p, { condicoes: d.condicoes, qualificacao: d.qualificacaoCompleta }), falta);
  return falta;
}

// Distrato: quando o morador desiste ou a Integral precisa encerrar o contrato. Fica no comercial e gera o documento pelo modelo.
function SecaoDistrato({ db, p, usuario, pode, mutar, setToast, onGerar }) {
  const [f, setF] = useState(() => ({ ...distratoVazio(), ...(p.distrato || {}) }));
  const [abrir, setAbrir] = useState(!!p.distrato?.registradoEm);
  useEffect(() => { setF({ ...distratoVazio(), ...(p.distrato || {}) }); }, [JSON.stringify(p.distrato)]); // eslint-disable-line
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const registrado = !!p.distrato?.registradoEm;
  const sujo = JSON.stringify(f) !== JSON.stringify({ ...distratoVazio(), ...(p.distrato || {}) });
  const log = { processoId: p.id, nucleoId: p.nucleoId || undefined, remessaId: p.remessaId, municipioId: p.municipioId };
  const calcular = () => { const total = numeroDinheiro(f.valorDevolucao) || 0; const qtd = parseInt(f.parcelas, 10) || 0; if (qtd > 0) set("valorParcela", (total / qtd).toFixed(2).replace(".", ",")); };
  const salvar = () => {
    const erroDistrato=validarDistrato(f,numeroDinheiro);if(erroDistrato){setToast(erroDistrato);return;}
    const novo = { ...f, motivo: f.motivo.trim(), por: usuario.nome, registradoEm: p.distrato?.registradoEm || new Date().toISOString() };
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.distrato = novo; return d; }, registrado ? "Distrato alterado" : "Distrato registrado", { ...log, detalhe: `${p.codigo}: ${novo.motivo.slice(0, 60)}${tipoDistrato(novo)==="multa" ? `, multa de ${reais(novo.valorMulta)} a pagar à empresa` : tipoDistrato(novo)==="sem_acerto" ? ", sem multa e sem devolução" : numeroDinheiro(novo.valorDevolucao) > 0 ? `, devolução de ${reais(novo.valorDevolucao)}` : ""}` });
    setToast("Distrato guardado neste aparelho e aguardando sincronização. Após confirmar o envio, gere o documento.");
  };
  const desfazer = () => {
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.distrato = null; return d; }, "Distrato desfeito", { ...log, detalhe: p.codigo });
    setAbrir(false); setToast("Distrato removido.");
  };
  const gerado = (p.documentosGerados || []).filter((g) => g.tipo === "distrato").slice(-1)[0];
  if (!abrir) {
    return (
      <Secao titulo="Distrato" nota="Use quando o cliente quiser sair ou quando a Integral precisar encerrar o contrato. O sistema gera o distrato pelo modelo de Configurações." acao={pode && ativo(p) ? <button className="btn btn-sm" onClick={() => setAbrir(true)}><FileText size={13} />Registrar distrato</button> : null}>
        <p className="ajuda" style={{ margin: 0 }}>Nenhum distrato registrado para {p.codigo}.</p>
      </Secao>
    );
  }
  return (
    <Secao titulo="Distrato" nota="Data de assinatura do contrato, motivo, tipo de acerto e comarca entram no documento. Depois de assinado, altere a situação do cliente para Cancelado com o mesmo motivo."
      acao={registrado ? <Tag tipo="bloq">Registrado em {dataBR(p.distrato.registradoEm)} por {p.distrato.por}</Tag> : <Tag tipo="pend">Em preenchimento</Tag>}>
      <div data-edicao-pendente={sujo} className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
        <div><label className="rot" htmlFor="dt-data-contrato">Data de assinatura do contrato</label><input id="dt-data-contrato" type="date" className="inp" value={f.dataContrato} disabled={!pode} onChange={(e) => set("dataContrato", e.target.value)} /></div>
        <div><label className="rot" htmlFor="dt-data">Data</label><input id="dt-data" type="date" className="inp" value={f.data} disabled={!pode} onChange={(e) => set("data", e.target.value)} /></div>
        <div><label className="rot" htmlFor="dt-com">Comarca</label><input id="dt-com" className="inp" value={f.comarca} disabled={!pode} onChange={(e) => set("comarca", e.target.value)} placeholder={municipioDe(db, p.municipioId)?.comarca?.trim() || municipioDe(db, p.municipioId)?.nome || "Comarca do foro"} /></div>
        <div><label className="rot" htmlFor="dt-tipo">Tipo de distrato</label><select id="dt-tipo" className="inp" value={tipoDistrato(f)} disabled={!pode} onChange={e=>set("tipo",e.target.value)}><option value="devolucao">Distrato com devolução</option><option value="multa">Distrato com multa</option><option value="sem_acerto">Distrato sem multa e sem devolução</option></select></div>
        {tipoDistrato(f)==="multa"&&<><div><label className="rot" htmlFor="dt-multa">Multa a pagar à empresa (R$)</label><input id="dt-multa" className="inp" inputMode="decimal" value={f.valorMulta} disabled={!pode} onChange={e=>set("valorMulta",e.target.value)}/></div><div><label className="rot" htmlFor="dt-venc-multa">Vencimento da multa</label><input id="dt-venc-multa" className="inp" type="date" value={f.vencimentoMulta} disabled={!pode} onChange={e=>set("vencimentoMulta",e.target.value)}/></div><div><label className="rot" htmlFor="dt-forma-multa">Forma de pagamento da multa</label><input id="dt-forma-multa" className="inp" value={f.formaMulta} disabled={!pode} onChange={e=>set("formaMulta",e.target.value)} placeholder="Ex.: PIX à empresa"/></div></>}
        {tipoDistrato(f)==="devolucao"&&<><div><label className="rot" htmlFor="dt-val">Valor a devolver (R$)</label><input id="dt-val" className="inp" inputMode="decimal" value={f.valorDevolucao} disabled={!pode} onChange={(e) => set("valorDevolucao", e.target.value)} onBlur={calcular} /></div>
        <div><label className="rot" htmlFor="dt-par">Parcelas</label><input id="dt-par" className="inp" inputMode="numeric" value={f.parcelas} disabled={!pode} onChange={(e) => set("parcelas", e.target.value)} onBlur={calcular} /></div>
        <div><label className="rot" htmlFor="dt-vp">Valor da parcela (R$)</label><input id="dt-vp" className="inp" inputMode="decimal" value={f.valorParcela} disabled={!pode} onChange={(e) => set("valorParcela", e.target.value)} /></div>
        <div><label className="rot" htmlFor="dt-dia">Dia de vencimento</label><input id="dt-dia" className="inp" inputMode="numeric" value={f.diaVencimento} disabled={!pode} onChange={(e) => set("diaVencimento", e.target.value)} /></div>
        <div><label className="rot" htmlFor="dt-forma">Forma de devolução</label><select id="dt-forma" className="inp" value={f.formaDevolucao} disabled={!pode} onChange={(e) => set("formaDevolucao", e.target.value)}><option value="pix">PIX</option><option value="carne">Carnê</option></select></div>
        {f.formaDevolucao === "pix" && <div><label className="rot" htmlFor="dt-pt">Tipo da chave PIX</label><select id="dt-pt" className="inp" value={f.pixTipo} disabled={!pode} onChange={(e) => set("pixTipo", e.target.value)}><option value="">Escolha</option>{["CPF", "CNPJ", "E-mail", "Telefone", "Aleatória"].map((x) => <option key={x}>{x}</option>)}</select></div>}
        {f.formaDevolucao === "pix" && <div><label className="rot" htmlFor="dt-pk">Chave PIX</label><input id="dt-pk" className="inp" value={f.pixChave} disabled={!pode} onChange={(e) => set("pixChave", e.target.value)} /></div>}</>}

      </div>
      <label className="rot" htmlFor="dt-mot" style={{ marginTop: 12 }}>Motivo do distrato</label>
      <textarea id="dt-mot" className="inp" rows={3} value={f.motivo} disabled={!pode} onChange={(e) => set("motivo", e.target.value)} placeholder="Por que o contrato está sendo encerrado. Entra no documento." />
      <div className="faixa-especifica" style={{ marginTop: 12 }}>
        <span className="ajuda" style={{ margin: 0 }}>{textoDevolucao(f)}</span>
        <span className="flex flex-wrap gap-2">
          {pode && <button className="btn btn-primario" disabled={!sujo && registrado} onClick={salvar}><Check size={15} />{registrado ? "Salvar alterações" : "Registrar distrato"}</button>}
          {registrado && <button className="btn" onClick={onGerar}><FileText size={15} />Gerar documento</button>}
          {pode && registrado && <button className="btn btn-perigo" onClick={desfazer}>Desfazer distrato</button>}
          {!registrado && <button className="btn" onClick={() => setAbrir(false)}>Cancelar</button>}
        </span>
      </div>
      {gerado && <div className="ajuda" style={{ marginTop: 8 }}>Documento gerado em {dataHoraBR(gerado.data)} por {gerado.por}.</div>}
    </Secao>
  );
}

// Termo de compromisso: fica na etapa Projeto do morador. Marca os compromissos de infraestrutura e gera o termo pelo modelo, sem depender de IA.
function TermoCompromisso({ db, p, usuario, podeEditar, mutar, setToast }) {
  const bloqueio = p.etapa < 4 ? "Disponível quando o cliente chegar à etapa Projeto." : !p.qualificacaoRequerente?.quali_compromisso?.trim() ? "Preencha a qualificação de compromisso no cadastro do cliente." : "";
  const [f, setF] = useState(() => ({ ...compromissoVazio(), ...(p.compromisso || {}) }));
  const [previa, setPrevia] = useState(null);
  const [gerandoArquivo,setGerandoArquivo]=useState(false);
  useEffect(() => { setF({ ...compromissoVazio(), ...(p.compromisso || {}) }); }, [JSON.stringify(p.compromisso)]); // eslint-disable-line
  const timbrado = useTimbrado(db, p.municipioId);
  const n = nucleoDe(db, p.nucleoId);
  const sujo = JSON.stringify(f) !== JSON.stringify({ ...compromissoVazio(), ...(p.compromisso || {}) });
  const log = { processoId: p.id, nucleoId: p.nucleoId || undefined, remessaId: p.remessaId, municipioId: p.municipioId };
  const alternar = (id) => setF((x) => ({ ...x, itens: { ...x.itens, [id]: !x.itens?.[id] } }));
  const prazo = (id, v) => setF((x) => ({ ...x, prazos: { ...x.prazos, [id]: so(v).slice(0, 4) } }));
  const salvar = () => {
    const novo = { ...f, atualizadoEm: new Date().toISOString(), por: usuario.nome };
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); q.compromisso = novo; return d; }, "Compromissos da unidade definidos", { ...log, detalhe: `${p.codigo}: ${ITENS_COMPROMISSO.filter((i) => novo.itens[i.id]).map((i) => i.nome).join(", ") || "nenhum"}` });
    setToast("Compromissos salvos.");
  };
  const gerar = () => {
    if (bloqueio) { setToast(bloqueio); return; }
    const dados = dadosDocumento(db, { ...p, compromisso: f }, usuario);
    const html = montarDocumentoComercial("termo_compromisso", dados, db, {});
    setPrevia(html);
  };
  const baixar = async (formato) => {
    if(gerandoArquivo)return;
    setGerandoArquivo(true);
    try {
    const doc = MODELOS_DOC.termo_compromisso;
    await baixarDocumentoCliente(previa,`${doc.nome} ${p.codigo}`,timbrado,`${p.codigo}-termo-compromisso`,formato);
    const ident = await identificacaoDocumento({ html: previa, modelo: corpoDoModelo(db, "termo_compromisso"), proprio: !!db.modelosDoc?.termo_compromisso });
    mutar((d) => { const q = d.processos.find((x) => x.id === p.id); if (sujo) q.compromisso = { ...f, atualizadoEm: new Date().toISOString(), por: usuario.nome }; q.documentosGerados = [...(q.documentosGerados || []), { id: uid("dg"), tipo: "termo_compromisso", formato: formato === "pdf" ? "pdf" : "docx", nome: doc.nome, por: usuario.nome, data: new Date().toISOString(), timbrado: timbrado.temTimbre, condicoes: ITENS_COMPROMISSO.filter((i) => f.itens?.[i.id]).length + " compromisso(s)", ...ident }]; return d; },
      "Termo de compromisso gerado", { ...log, detalhe: `${p.codigo}` });
    setToast("Termo de compromisso baixado.");
    } catch(e){setToast(`Não foi possível gerar o documento: ${e.message}`);} finally{setGerandoArquivo(false);}
  };
  const marcados = ITENS_COMPROMISSO.filter((i) => f.itens?.[i.id]).length;
  return (
    <div style={{ borderTop: "1px solid var(--line)", marginTop: 10, paddingTop: 12 }}>
      <div className="flex items-center justify-between gap-2"><strong style={{ color: "var(--titulo)" }}>Termo de compromisso</strong><Tag tipo={marcados ? "neutra" : "pend"}>{marcados ? `${marcados} compromisso(s)` : "nenhum marcado"}</Tag></div>
      <p className="ajuda" style={{ margin: "2px 0 8px" }}>Marque o que o beneficiário se compromete a fazer e o prazo em dias. O termo sai com a qualificação de todos os requerentes.{n?.prazosCompromisso ? " Prazos em branco usam os padrões do núcleo." : ""}</p>
      {ITENS_COMPROMISSO.map((i) => (
        <div key={i.id} className="flex items-center gap-2" style={{ padding: "4px 0" }}>
          <input type="checkbox" id={`tc-${i.id}`} checked={!!f.itens?.[i.id]} disabled={!podeEditar} onChange={() => alternar(i.id)} style={{ width: 16, height: 16, accentColor: "#0F5F5B", flex: "none" }} />
          <label htmlFor={`tc-${i.id}`} style={{ flex: 1, fontSize: 13.5 }}>{i.nome}</label>
          {f.itens?.[i.id] && <input className="inp" style={{ width: 82, padding: "4px 8px" }} inputMode="numeric" placeholder="dias" value={f.prazos?.[i.id] || ""} disabled={!podeEditar} onChange={(e) => prazo(i.id, e.target.value)} aria-label={`Prazo em dias para ${i.nome}`} />}
        </div>
      ))}
      <textarea className="inp" rows={2} style={{ marginTop: 8 }} value={f.observacao} disabled={!podeEditar} onChange={(e) => setF((x) => ({ ...x, observacao: e.target.value }))} placeholder="Observação que entra no termo (opcional)" aria-label="Observação do termo" />
      <div className="flex flex-wrap gap-2" style={{ marginTop: 8 }}>
        {podeEditar && <button className="btn btn-sm" disabled={!sujo} onClick={salvar}><Check size={14} />Salvar</button>}
        <button className="btn btn-sm btn-primario" disabled={!!bloqueio} onClick={gerar}><FileText size={14} />Gerar termo</button>
      </div>
      {bloqueio && <p role="status" className="ajuda">{bloqueio}</p>}
      {previa && (
        <Modal titulo="Termo de compromisso" largura={920} onFechar={() => setPrevia(null)}
          rodape={<><button className="btn" onClick={() => setPrevia(null)}>Fechar</button><button className="btn" disabled={gerandoArquivo || !acaoPermitida(usuario,"documentos","exportar")} onClick={() => baixar("docx")}><Download size={15} />Baixar Word</button><button className="btn btn-primario" disabled={gerandoArquivo || !acaoPermitida(usuario,"documentos","exportar")} onClick={() => baixar("pdf")}><Download size={15} />{gerandoArquivo ? "Gerando…" : "Baixar PDF"}</button></>}>
          {lacunasDoDocumento(previa).tracos > 0 && <div style={{ marginBottom: 10 }}><Tag tipo="pend"><AlertTriangle size={12} />{lacunasDoDocumento(previa).tracos} campo(s) em branco no texto</Tag></div>}
          <PreviaDocumento html={previa} titulo="Termo de compromisso" timbrado={timbrado} />
        </Modal>
      )}
    </div>
  );
}

function AbaComercialCliente({ db, p, usuario, ir, mutar, setToast }) {
  const perm = permissoes(usuario);
  const pode = (perm.diretor || perm.setor === "comercial") && ativo(p);
  const n = nucleoDe(db, p.nucleoId);
  const condicoes = condicoesDoCliente(db, p);
  const dados = { ...dadosDocumento(db, p, usuario), advogados: (db.advogados || []).filter((a) => a.ativo !== false) };
  const sugeridos = documentosSugeridos(db, p);
  const [previa, setPrevia] = useState(null);
  const [gerandoArquivo,setGerandoArquivo]=useState(false);
  const [confirmarProprio, setConfirmarProprio] = useState(false);
  const envioForma = useConfirmacaoEdicao(mutar, setToast);
  const [escolherProc, setEscolherProc] = useState(null);
  const [escolhaDeclarante,setEscolhaDeclarante] = useState({});
  const timbrado = useTimbrado(db, p.municipioId);
  const declarantes = doc=>opcoesDeclaracao(p,doc.id);
  const declaranteAtual = (doc, lista=declarantes(doc)) => {
    const escolhido=escolhaDeclarante[p.id]?.[doc.id];
    return lista.find(x=>x.id===(escolhido||"requerente"));
  };
  const gerar = (doc, procuradoresEscolhidos, declarante) => {
    const lista = (procuradoresEscolhidos || []).map((id) => (db.advogados || []).find((a) => a.id === id)).filter(Boolean);
    const texto = lista.length ? lista.map(qualificacaoAdvogado).join("; ") : "";
    const falta=faltandoPara(doc,dados,p,declarante,db.modelosDoc?.dec_renda);
    if(falta.length){setToast(`Falta preencher: ${falta.join(", ")}.`);return;}
    const dadosGerados = declarante ? dadosDeclaranteComercial(dados,declarante,p,doc.id) : dados;
    const html = montarDocumentoComercial(doc.id, dadosGerados, db, { procuradores: texto });
    setPrevia({ doc, html, processoId:p.id, declarante:declarante?.pessoa?.nome, procuradores: lista.map((a) => a.nome) });
  };
  const abrirDoc = (doc, declarante) => {
    if (doc.id === "procuracao") { setEscolherProc({ doc, ids: (db.advogados || []).filter((a) => a.ativo !== false).map((a) => a.id).slice(0, 1) }); return; }
    gerar(doc,undefined,declarante);
  };
  const baixar = async (doc, html, formato) => {
    if(gerandoArquivo||previa?.processoId!==p.id)return;
    setGerandoArquivo(true);
    try {
    const sufixo=previa.declarante?`-${normalizar(previa.declarante).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,55)}`:"";
    const nomeArq = `${p.codigo}-${doc.id}${sufixo}`;
    await baixarDocumentoCliente(html,`${doc.nome} ${p.codigo}`,timbrado,nomeArq,formato);
    const ident = await identificacaoDocumento({ html, modelo: corpoDoModelo(db, doc.id), proprio: !!db.modelosDoc?.[doc.id] });
    mutar((d) => {
      const q = d.processos.find((x) => x.id === p.id);
      q.documentosGerados = [...(q.documentosGerados || []), { id: uid("dg"), tipo: doc.id, formato: formato === "pdf" ? "pdf" : "docx", nome: doc.nome, por: usuario.nome, data: new Date().toISOString(), timbrado: timbrado.temTimbre, condicoes: doc.id === "contrato" ? resumoCondicoes(condicoes) : doc.id === "procuracao" && previa?.procuradores?.length ? `para ${previa.procuradores.join(", ")}` : previa?.declarante ? `Declarante: ${previa.declarante}` : "", ...ident }];
      return d;
    }, "Documento comercial gerado", { processoId: p.id, nucleoId: p.nucleoId || undefined, remessaId: p.remessaId, municipioId: p.municipioId, detalhe: `${p.codigo}: ${doc.nome}${doc.id === "contrato" ? `, ${resumoCondicoes(condicoes)}` : ""}` });
    setToast(`${doc.nome} baixado.`);
    } catch(e){setToast(`Não foi possível gerar o documento: ${e.message}`);} finally{setGerandoArquivo(false);}
  };
  const gerados = p.documentosGerados || [];
  return (
    <div className="flex flex-col gap-3">
      <FormaDeVenda titulo={condicaoVendaRegistrada(p) ? "Forma de pagamento deste cliente" : "Forma de pagamento"} pode={pode && !!condicaoVendaRegistrada(p)} bloqueada={envioForma.bloqueada}
        nota={condicaoVendaRegistrada(p) ? "Esta condição vale só para este cliente. O contrato é gerado com ela." : condicaoVendaRegistrada(n) ? `Seguindo a regra do núcleo ${n.codigo}. O contrato sai com esta condição.` : "Nenhuma condição definida no núcleo. Defina no núcleo ou crie uma só para este cliente."}
        valor={condicoes} onSalvar={(f) => {
          envioForma.executar((d) => { const q = d.processos.find((x) => x.id === p.id); gravarCondicaoVenda(q, f, { atualizadoEm: new Date().toISOString(), por: usuario.nome }); return d; },
            "Forma de pagamento do morador alterada", { processoId: p.id, nucleoId: p.nucleoId || undefined, remessaId: p.remessaId, municipioId: p.municipioId, detalhe: `${p.codigo}: ${resumoCondicoes(f)}` },
            "Forma de pagamento salva. Gravação confirmada. O contrato já sai com ela.");
        }}
        rodape={(<>
          <EstadoConfirmacaoEdicao envio={envioForma} />
          <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
            {condicaoVendaRegistrada(p) ? <Tag tipo="ok">Condição própria</Tag> : <Tag>Regra do núcleo</Tag>}
            {pode && !condicaoVendaRegistrada(p) && <button className="btn btn-sm" onClick={() => { const restricao = erroRestricoesCondicoes(condicoes || condicoesVazias()); if (restricao) { setToast(`${restricao} Corrija a forma de pagamento do núcleo antes de copiá-la.`); return; } mutar((d) => { const q = d.processos.find((x) => x.id === p.id); gravarCondicaoVenda(q, condicoes || condicoesVazias(), { atualizadoEm: new Date().toISOString(), por: usuario.nome }); return d; }, "Forma de pagamento própria criada", { processoId: p.id, nucleoId: p.nucleoId || undefined, detalhe: `${p.codigo}: passou a ter condição própria` }); setToast("Agora dá para alterar só para este cliente."); }}><Pencil size={13} />Alterar só para este cliente</button>}
            {pode && condicaoVendaRegistrada(p) && <button className="btn btn-sm" onClick={() => setConfirmarProprio(true)}><Undo2 size={13} />{p.planoEntradaParcelada && p.comercial ? "Remover entrada parcelada" : "Voltar à regra do núcleo"}</button>}
            {n && <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => ir({ pag: "nucleo", id: n.id, aba: "comercial" })}>Ver a regra do núcleo</button>}
          </div>
        </>)} />

      <Secao titulo="Termo de compromisso"><TermoCompromisso db={db} p={p} usuario={usuario} podeEditar={(perm.diretor || perm.setor === "projeto") && ativo(p) && p.etapa >= 4} mutar={mutar} setToast={setToast} /></Secao>
      <SecaoDistrato db={db} p={p} usuario={usuario} pode={perm.diretor || perm.setor === "comercial"} mutar={mutar} setToast={setToast} onGerar={() => abrirDoc(DOCS_COMERCIAIS.find((d) => d.id === "distrato"))} />
      <Secao titulo="Documentos" nota="Baixe em Word ou PDF, com os dados do cadastro e a forma de pagamento em vigor. Se a condição mudar, o documento sai atualizado."
        acao={<Tag tipo={timbrado.temTimbre ? "ok" : "pend"}>{timbrado.temTimbre ? <><Check size={12} />Com papel timbrado</> : "Sem papel timbrado"}</Tag>}>
        <div className="fg" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))" }}>
          {DOCS_COMERCIAIS.map((doc) => {
            const opcoes=declarantes(doc), declarante=declaranteAtual(doc,opcoes);
            const falta = faltandoPara(doc, dados, p,declarante,db.modelosDoc?.dec_renda);
            const sugerido = sugeridos[doc.id];
            const jaGerado = gerados.filter((g) => g.tipo === doc.id).slice(-1)[0];
            return (
              <div key={doc.id} className="card" style={{ padding: 14 }}>
                <div className="flex items-start justify-between gap-2">
                  <strong style={{ color: "var(--titulo)" }}>{doc.nome}</strong>
                  {sugerido ? <Tag tipo="pend">Sugerido</Tag> : <Tag>Opcional</Tag>}
                </div>
                <div className="ajuda" style={{ margin: "3px 0 8px" }}>{sugerido || "Gere quando for necessário."}</div>
                {opcoes.length>0 && <label className="rot" style={{display:"block",marginBottom:8}}>Declarante
                  <select className="inp" aria-label={`Declarante para ${doc.nome}`} value={declarante?.id||""}
                    onChange={e=>{const id=e.target.value;setEscolhaDeclarante(x=>({...x,[p.id]:{...x[p.id],[doc.id]:id}}));}}>
                    <option value="" disabled>Selecione o declarante</option>
                    {opcoes.map(x=><option key={x.id} value={x.id}>{x.rotulo}: {x.pessoa.nome}</option>)}
                  </select>
                </label>}
                {falta.length > 0 ? <div style={{ fontSize: 13, color: "var(--warning)" }}>Falta preencher: {falta.join(", ")}.</div> : (
                  <button className="btn btn-sm btn-primario" onClick={() => abrirDoc(doc,declarante)}><FileText size={13} />Ver e baixar</button>
                )}
                {jaGerado && <div className="ajuda" style={{ margin: "8px 0 0" }}>Último: {dataBR(jaGerado.data)}, por {jaGerado.por}{jaGerado.condicoes ? `, ${jaGerado.condicoes}` : ""}</div>}
              </div>
            );
          })}
        </div>
      </Secao>

      {gerados.length > 0 && (
        <Secao titulo={`Histórico de documentos (${gerados.length})`}>
          {[...gerados].reverse().map((g, i) => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-2" style={{ padding: "8px 0", borderTop: i ? "1px solid var(--line2)" : "none" }}>
              <span><strong style={{ fontWeight: 650 }}>{g.nome}</strong>{g.condicoes ? <span className="ajuda" style={{ display: "block", margin: 0 }}>{g.condicoes}</span> : null}{g.codigo ? <span className="ajuda" style={{ display: "block", margin: 0 }}>{textoIdentificacao(g)}</span> : null}</span>
              <span className="ajuda" style={{ margin: 0 }}>{dataHoraBR(g.data)}, por {g.por}</span>
            </div>
          ))}
        </Secao>
      )}

      {escolherProc && (
        <Modal titulo="Quem representa a Integral nesta procuração" onFechar={() => setEscolherProc(null)}
          rodape={<><button className="btn" onClick={() => setEscolherProc(null)}>Voltar</button><button className="btn btn-primario" disabled={!escolherProc.ids.length} onClick={() => { gerar(escolherProc.doc, escolherProc.ids); setEscolherProc(null); }}>Gerar procuração</button></>}>
          <p style={{ margin: "0 0 12px", color: "var(--muted)" }}>A qualificação de quem você escolher entra no texto. Dá para marcar mais de um.</p>
          {!(db.advogados || []).filter((a) => a.ativo !== false).length && <Aviso>Nenhum representante cadastrado. Peça à Diretoria para cadastrar em Configurações, aba Modelos e representantes.</Aviso>}
          <div className="flex flex-col gap-2">
            {(db.advogados || []).filter((a) => a.ativo !== false).map((a) => (
              <label key={a.id} className="opcao-representante">
                <input type="checkbox" checked={escolherProc.ids.includes(a.id)} style={{ width: 17, height: 17, accentColor: "#0F5F5B" }}
                  onChange={() => setEscolherProc((x) => ({ ...x, ids: x.ids.includes(a.id) ? x.ids.filter((y) => y !== a.id) : [...x.ids, a.id] }))} />
                <span><strong style={{ color: "var(--titulo)" }}>{a.nome}</strong><span className="ajuda" style={{ display: "block", margin: 0 }}>{qualificacaoAdvogado(a)}</span></span>
              </label>
            ))}
          </div>
        </Modal>
      )}
      {previa?.processoId===p.id && (
        <Modal titulo={previa.doc.nome} largura={920} onFechar={() => setPrevia(null)}
          rodape={<><button className="btn" onClick={() => setPrevia(null)}>Fechar</button><button className="btn" disabled={gerandoArquivo || !acaoPermitida(usuario,"documentos","exportar")} onClick={() => baixar(previa.doc, previa.html, "docx")}><Download size={15} />Baixar Word</button><button className="btn btn-primario" disabled={gerandoArquivo || !acaoPermitida(usuario,"documentos","exportar")} onClick={() => baixar(previa.doc, previa.html, "pdf")}><Download size={15} />{gerandoArquivo ? "Gerando…" : "Baixar PDF"}</button></>}>
          {previa.doc.id === "procuracao" && previa.procuradores?.length > 0 && <div style={{ marginBottom: 10 }}><Tag tipo="neutra">Representantes: {previa.procuradores.join(", ")}</Tag></div>}
          {previa.declarante && <div style={{ marginBottom: 10 }}><Tag tipo="neutra">Declarante: {previa.declarante}</Tag></div>}
          {lacunasDoDocumento(previa.html).tracos > 0 && <div style={{ marginBottom: 10 }}><Tag tipo="pend"><AlertTriangle size={12} />{lacunasDoDocumento(previa.html).tracos} campo(s) em branco no texto</Tag></div>}
          {previa.doc.id === "contrato" && <div style={{ marginBottom: 10 }}><Tag tipo="neutra">{resumoCondicoes(condicoes)}</Tag> <span className="ajuda" style={{ margin: 0 }}>{condicaoVendaRegistrada(p) ? "condição própria deste cliente" : `regra do núcleo ${n?.codigo || ""}`}</span></div>}
          <PreviaDocumento html={previa.html} titulo={previa.doc.nome} timbrado={timbrado} />
        </Modal>
      )}
      {confirmarProprio && <ModalConfirmar titulo={p.planoEntradaParcelada && p.comercial ? "Remover entrada parcelada?" : "Voltar à regra do núcleo?"} texto={p.planoEntradaParcelada && p.comercial ? "O contrato volta a usar a condição anterior do cliente. Não altera os dados do Financeiro." : `A condição própria deste cliente será apagada e ele volta a seguir ${n ? `a regra do ${n.codigo}` : "a regra do núcleo"}. O contrato muda junto.`} rotuloBotao={p.planoEntradaParcelada && p.comercial ? "Remover entrada parcelada" : "Voltar à regra"} onFechar={() => setConfirmarProprio(false)} onConfirmar={() => {
        mutar((d) => { const q = d.processos.find((x) => x.id === p.id); if(q.planoEntradaParcelada)q.planoEntradaParcelada=null;else q.comercial=null; return d; }, "Morador voltou à forma de pagamento do núcleo", { processoId: p.id, nucleoId: p.nucleoId || undefined, detalhe: p.codigo });
        setConfirmarProprio(false); setToast(p.planoEntradaParcelada && p.comercial ? "Voltou à condição anterior, sem mudar o Financeiro." : "Voltou a seguir a regra do núcleo.");
      }} />}
    </div>
  );
}

export { AbaComercialCliente };
