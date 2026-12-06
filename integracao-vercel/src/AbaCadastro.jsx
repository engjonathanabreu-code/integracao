import { temEnderecoIndividual } from './endereco-requerente.js';
import { menorDeIdade } from './pessoa-menor.js';
import { secaoRecolhida, progressoFichaContrato, cepDoNucleo } from './ficha-progresso.js';
import { normalizarCodigoMorador, erroCodigoMorador } from "./codigo-morador.js";
import { formatarTelefone } from "./telefone-mascara.js";
import { MapPin, AlertTriangle, Lock, Check, ChevronDown, Copy, ChevronRight, Trash2, Plus } from "lucide-react";
import { statusDaFicha } from './crm-regras.js';
import { campoConfrontante, SECAO_CONFRONTANTES, confrontantesDe, CONFRONTANTES } from './confrontantes.js';
import { pessoaTemDados, confirmacaoRemocaoPessoa } from './interface-regras-onda2.js';
import { campoFaltando, MENSAGEM_NOME_FALTANDO } from './interface-regras.js';
import { exigeDocumentoCRM } from './crm-edicao.js';
import { acharDuplicado, ehPJ, COM_CONJUGE, unidadesDe, codigoUnidade, so, cnpjValido, faltantesQualificacao, cpfValido } from './requisitos-moradores.js';
import { telefoneValido, MENSAGEM_TELEFONE, emailValido, MENSAGEM_EMAIL } from './ficha-validacao.js';
import { useState, Fragment } from "react";
import { ESTADOS_CIVIS, POSSE, OBJETOS_REURB, INSTRUMENTOS_REURB, secoesOrdenadas, clone, uid, fmtCPF, fmtCEP, moeda, idade, getPath, setPath, pessoaVazia, enderecoVazio, fmtCNPJ, qtdSalarios, sugerirModalidade, alertasDados, municipioDe, remessaDe, nomeRemessa, nomeNucleo, Tag, Secao, ModalConfirmar, FormConfrontantes } from './App.jsx';

const STATUS_FINANCEIRO = ["Adimplente", "3 atrasado", "6+ atrasado", "Total Atrasado"];

const REGIMES = ["Comunhão parcial de bens", "Comunhão universal de bens", "Separação total de bens", "Participação final nos aquestos"];

// Tipos de requerente, como no Integrado: (1) menor emancipado, (2) normal, (3) menor representado, (4) pessoa jurídica, (5) representado
const TIPOS_REQUERENTE = [
  { v: "normal", t: "Pessoa física" }, { v: "menor", t: "Menor, com representante" }, { v: "emancipado", t: "Menor emancipado" },
  { v: "representado", t: "Representado por procurador ou curador" }, { v: "juridica", t: "Pessoa jurídica" },
];

const PARENTESCOS = ["Cônjuge ou companheiro(a)", "Filho(a)", "Enteado(a)", "Pai ou mãe", "Sogro(a)", "Irmão ou irmã", "Neto(a)", "Sobrinho(a)", "Namorado(a)", "Outro"];

function Campo({ form, rot, path, span = 1, dis, opcoes, tipo = "text", fmt, erro, ph, im, vazio = "Não informado", semVazio = false, ajuda }) {
  const v = getPath(form.rascunho, path) ?? "";
  const ia = form.ia.includes(path);
  const cls = `inp${erro ? " erro" : ""}${ia ? " ia" : ""}`;
  const mudar = (e) => form.set(path, fmt ? fmt(e.target.value) : e.target.value);
  return (
    <div style={{ gridColumn: `span ${span}` }}>
      <label className="rot" htmlFor={path}>{rot}{ia && <span style={{ color: "var(--primary-3)", marginLeft: 6 }}>sugerido pela IA</span>}</label>
      {opcoes ? (
        <select id={path} className={cls} value={v} onChange={mudar} disabled={dis}>
          <option value="" disabled={semVazio}>{vazio}</option>
          {opcoes.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.v} value={o.v} disabled={o.dis}>{o.t}</option>))}
        </select>
      ) : (
        <input id={path} className={cls} type={tipo} value={v} onChange={mudar} disabled={dis} placeholder={ph} inputMode={im} autoComplete="off" />
      )}
      {erro ? <div className="msg-erro">{erro}</div> : ajuda ? <div className="ajuda">{ajuda}</div> : null}
    </div>
  );
}

// PEND-01: o status do requerente da ficha é espelhado no cartão do CRM, que só aceita os cinco status de STATUS_CRM.
// crm = { pode: quem edita tem acesso ao CRM, salvo: status já gravado do requerente da ficha }.
function CampoStatusCRM({ form, path, dis, crm, ajuda }) {
  const s = statusDaFicha({ atual: getPath(form.rascunho, path), salvo: path === "requerente.statusCRM" ? crm?.salvo : "", crm: crm?.pode !== false });
  return <Campo form={form} rot="Status do cliente" path={path} opcoes={s.opcoes} vazio="Não definido" semVazio={s.semVazio} dis={dis || s.bloqueado} ajuda={(dis ? "" : s.ajuda) || ajuda} />;
}

function CampoCPF({ form, rot, path, dis }) {
  const v = getPath(form.rascunho, path) || "";
  const erro = v && !cpfValido(v) ? "CPF inválido. Confira os dígitos." : campoFaltando(form, path, v);
  const ia = form.ia.includes(path);
  return (
    <div>
      <label className="rot" htmlFor={path}>{rot}{ia && <span style={{ color: "var(--primary-3)", marginLeft: 6 }}>sugerido pela IA</span>}</label>
      <div className="flex gap-2">
        <input id={path} className={`inp${erro ? " erro" : ""}${ia ? " ia" : ""}`} value={v} disabled={dis} inputMode="numeric" autoComplete="off" onChange={(e) => form.set(path, fmtCPF(e.target.value))} />
      </div>
      {erro && <div className="msg-erro">{erro}</div>}
    </div>
  );
}

/* ---------------- processo ---------------- */
function CelulaExtra({ form, path, sub, dis }) {
  const v = getPath(form.rascunho, path) ?? "";
  const mudar = (e) => form.set(path, e.target.value);
  if (sub.tipo === "selecao" || sub.tipo === "simnao") {
    const ops = sub.tipo === "simnao" ? [{ v: "sim", t: "Sim" }, { v: "nao", t: "Não" }] : sub.opcoes.map((o) => ({ v: o, t: o }));
    return <select className="inp" value={v} onChange={mudar} disabled={dis} aria-label={sub.rotulo}><option value="">Selecione</option>{ops.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}</select>;
  }
  return <input className="inp" type={sub.tipo === "data" ? "date" : "text"} inputMode={sub.tipo === "numero" ? "decimal" : undefined} value={v} onChange={mudar} disabled={dis} aria-label={sub.rotulo} />;
}

function CampoExtra({ def, form, dis }) {
  const base = `extras.${def.id}`;
  const opcoesDe = (d) => (d.tipo === "selecao" ? d.opcoes : d.tipo === "simnao" ? [{ v: "sim", t: "Sim" }, { v: "nao", t: "Não" }] : null);
  if (def.tipo !== "grupo") {
    return <Campo form={form} rot={def.rotulo} path={base} span={def.tipo === "texto" ? 2 : 1} dis={dis} opcoes={opcoesDe(def)} tipo={def.tipo === "data" ? "date" : "text"} im={def.tipo === "numero" ? "decimal" : undefined} ajuda={def.ajuda} vazio="Selecione" />;
  }
  if (!def.repetir) {
    return (
      <fieldset className="grupo-campo" style={{ gridColumn: "1 / -1" }}>
        <legend>{def.rotulo}</legend>
        {def.ajuda && <div className="ajuda" style={{ marginBottom: 8 }}>{def.ajuda}</div>}
        <div className="fg">{def.subcampos.map((s) => <Campo key={s.id} form={form} rot={s.rotulo} path={`${base}.${s.id}`} dis={dis} opcoes={opcoesDe(s)} tipo={s.tipo === "data" ? "date" : "text"} im={s.tipo === "numero" ? "decimal" : undefined} vazio="Selecione" />)}</div>
      </fieldset>
    );
  }
  const valor = getPath(form.rascunho, base);
  const linhas = Array.isArray(valor) ? valor : [];
  return (
    <fieldset className="grupo-campo" style={{ gridColumn: "1 / -1" }}>
      <legend>{def.rotulo}</legend>
      {def.ajuda && <div className="ajuda" style={{ marginBottom: 8 }}>{def.ajuda}</div>}
      {linhas.length === 0 ? <p className="ajuda" style={{ margin: "0 0 4px" }}>Nenhuma linha preenchida.</p> : (
        <div className="rolagem">
          <table className="tab tab-form">
            <thead><tr>{def.subcampos.map((s) => <th key={s.id}>{s.rotulo}</th>)}<th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {linhas.map((_, i) => (
                <tr key={i}>
                  {def.subcampos.map((s) => <td key={s.id} style={{ minWidth: 140 }}><CelulaExtra form={form} path={`${base}.${i}.${s.id}`} sub={s} dis={dis} /></td>)}
                  <td style={{ width: 44 }}>{!dis && <button className="btn-icone" aria-label={`Remover linha ${i + 1}`} onClick={() => form.set(base, linhas.filter((__, j) => j !== i))}><Trash2 size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!dis && <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => form.set(base, [...linhas, {}])}><Plus size={14} />Adicionar linha</button>}
    </fieldset>
  );
}

function ExtrasSecao({ defs, secaoId, form, dis }) {
  const lista = defs.filter((d) => d.ativo && d.secao === secaoId);
  if (!lista.length) return null;
  return <div className="fg" style={{ marginTop: 14, paddingTop: 14, borderTop: "1px dashed var(--line)" }}>{lista.map((d) => <CampoExtra key={d.id} def={d} form={form} dis={dis} />)}</div>;
}

/* ---------------- blocos de pessoa e endereço (campos do Integrado) ---------------- */
// Ficha de uma pessoa. base = caminho no rascunho ("requerente", "conjuge", "corequerentes.0.pessoa", "ocupantes.2.pessoa").
// papel: "requerente" (todos os campos), "conjuge" (sem PJ e sem status) ou "ocupante" (tudo opcional, só a qualificação conta).
function BlocoPessoa({ form, base, papel = "requerente", dis, perm, crm, permitirPJ = false, representantes = [], campoCodigoMorador = null }) {
  const x = getPath(form.rascunho, base) || pessoaVazia();
  const pj = permitirPJ && ehPJ(x);
  const hojeISO = new Date().toISOString().slice(0, 10);
  const i = idade(x.nascimento);
  const casado = x.estadoCivil === "Casado(a)";
  const P = (k) => `${base}.${k}`;
  return (
    <div className="fg">
      {permitirPJ && <Campo form={form} rot="Tipo de pessoa" path={P("tipoPessoa")} opcoes={[{ v: "fisica", t: "Pessoa física" }, { v: "juridica", t: "Pessoa jurídica" }]} vazio="Pessoa física" dis={dis} />}
      {pj ? (
        <>
          <Campo form={form} rot="Razão social" path={P("nome")} span={2} dis={dis} erro={papel === "requerente" ? campoFaltando(form, P("nome"), x.nome, MENSAGEM_NOME_FALTANDO) : ""} />
          <Campo form={form} rot="CNPJ" path={P("cnpj")} fmt={fmtCNPJ} im="numeric" dis={dis} erro={x.cnpj && !cnpjValido(x.cnpj) ? "CNPJ inválido. Confira os dígitos." : campoFaltando(form, P("cnpj"), x.cnpj)} />
          {campoCodigoMorador}
          <Campo form={form} rot="Representante legal" path={P("representante")} opcoes={representantes.length ? representantes : undefined} vazio="Escolha ou informe abaixo" span={representantes.length ? 1 : 2} dis={dis} ajuda={representantes.length ? "Um dos requerentes cadastrados nesta ficha." : "Nome de quem assina pela empresa. Cadastre a pessoa em Outros requerentes para ter a qualificação completa."} />
          <Campo form={form} rot="Telefone" path={P("telefone")} im="tel" fmt={formatarTelefone} dis={dis} erro={telefoneValido(x.telefone) ? "" : MENSAGEM_TELEFONE} />
          <Campo form={form} rot="E-mail" path={P("email")} tipo="email" dis={dis} erro={emailValido(x.email) ? "" : MENSAGEM_EMAIL} />
          {papel === "requerente" && <CampoStatusCRM form={form} path={P("statusCRM")} dis={dis} crm={crm} />}
          {papel === "requerente" && <Campo form={form} rot="Status financeiro" path={P("statusFinanceiro")} opcoes={STATUS_FINANCEIRO} vazio="Não definido" dis={dis} />}
        </>
      ) : (
        <>
          <Campo form={form} rot="Nome completo" path={P("nome")} span={2} dis={dis} erro={papel === "requerente" ? campoFaltando(form, P("nome"), x.nome, MENSAGEM_NOME_FALTANDO) : ""} />
          {papel === "conjuge" && <Campo form={form} rot="Cônjuge é beneficiário?" path={P("beneficiario")} opcoes={[{ v: "sim", t: "Sim" }, { v: "nao", t: "Não" }]} vazio="Sim (padrão do cadastro)" dis={dis} ajuda="Ao marcar Não, o cônjuge permanece cadastrado, mas sai da qualificação automática de beneficiários e das assinaturas de contrato e procuração. Confira anuência com o Jurídico e revise textos manuais ou modelos personalizados. Documentos já emitidos não são alterados." />}
          <Campo form={form} rot="Sexo" path={P("sexo")} opcoes={["Feminino", "Masculino"]} dis={dis} />
          <Campo form={form} rot="Nacionalidade" path={P("nacionalidade")} dis={dis} />
          <Campo form={form} rot="Naturalidade" path={P("naturalidade")} dis={dis} ph="Cidade/UF" />
          <CampoCPF form={form} rot={menorDeIdade(x) ? "CPF (opcional para menor de idade)" : papel === "requerente" ? (exigeDocumentoCRM(x.statusCRM) ? "CPF (obrigatório)" : "CPF (obrigatório a partir do Contrato)") : "CPF"} path={P("cpf")} dis={dis} />
          <Campo form={form} rot="RG" path={P("rg")} dis={dis} />
          <Campo form={form} rot="Órgão emissor" path={P("rgOrgao")} dis={dis} />
          <Campo form={form} rot="UF do emissor" path={P("rgUf")} fmt={(s) => s.toUpperCase().slice(0, 2)} dis={dis} />
          <Campo form={form} rot="Data de nascimento" path={P("nascimento")} tipo="date" dis={dis} erro={x.nascimento && x.nascimento > hojeISO ? "Data no futuro" : ""} ajuda={i === null ? "" : `${i} anos, calculado pela data`} />
          {campoCodigoMorador}
          <Campo form={form} rot="Nome da mãe" path={P("mae")} span={2} dis={dis} />
          <Campo form={form} rot="Nome do pai" path={P("pai")} span={2} dis={dis} />
          <Campo form={form} rot="Estado civil" path={P("estadoCivil")} opcoes={ESTADOS_CIVIS} dis={dis} />
          {papel !== "conjuge" && <Campo form={form} rot="Regime de bens" path={P("regimeBens")} opcoes={REGIMES} dis={dis || !casado} />}
          {papel !== "conjuge" && <Campo form={form} rot="Data da união" path={P("dataUniao")} tipo="date" dis={dis} erro={x.dataUniao && !x.estadoCivil ? "Informe o estado civil" : ""} />}
          {papel !== "conjuge" && ["Divorciado(a)", "Viúvo(a)"].includes(x.estadoCivil) && <Campo form={form} rot="Data da separação ou óbito" path={P("dataSeparacao")} tipo="date" dis={dis} />}
          <Campo form={form} rot="Profissão" path={P("profissao")} dis={dis} />
          <Campo form={form} rot="Empregador" path={P("empregador")} dis={dis} />
          <Campo form={form} rot="Renda mensal (R$)" path={P("renda")} im="decimal" dis={dis} />
          <Campo form={form} rot="Pessoa com deficiência" path={P("deficiencia")} opcoes={[{ v: "nao", t: "Não" }, { v: "sim", t: "Sim" }]} dis={dis} />
          <Campo form={form} rot="Telefone" path={P("telefone")} im="tel" fmt={formatarTelefone} dis={dis} erro={telefoneValido(x.telefone) ? "" : MENSAGEM_TELEFONE} />
          <Campo form={form} rot="Tem WhatsApp?" path={P("whatsapp")} opcoes={[{ v: "sim", t: "Sim" }, { v: "nao", t: "Não" }]} dis={dis} />
          <Campo form={form} rot="E-mail" path={P("email")} tipo="email" span={2} dis={dis} erro={emailValido(x.email) ? "" : MENSAGEM_EMAIL} />
          {papel === "requerente" && <CampoStatusCRM form={form} path={P("statusCRM")} dis={dis} crm={crm} ajuda="Mesma lista usada no CRM da Integral." />}
          {papel === "requerente" && <Campo form={form} rot="Status financeiro" path={P("statusFinanceiro")} opcoes={STATUS_FINANCEIRO} vazio="Não definido" dis={dis} ajuda="Será ligado à gestão de pagamentos." />}
        </>
      )}
    </div>
  );
}

function BlocoEndereco({ form, base, dis, aoCopiar, rotuloCopiar }) {
  const e = getPath(form.rascunho, base) || enderecoVazio();
  const P = (k) => `${base}.${k}`;
  return (
    <>
      {aoCopiar && !dis && <div style={{ marginBottom: 10 }}><button type="button" className="btn btn-sm" onClick={aoCopiar}><Copy size={13} />{rotuloCopiar}</button></div>}
      <div className="fg">
        <Campo form={form} rot="Logradouro" path={P("logradouro")} span={2} dis={dis} />
        <Campo form={form} rot="Número" path={P("numero")} dis={dis} />
        <Campo form={form} rot="Complemento" path={P("complemento")} dis={dis} />
        <Campo form={form} rot="Bairro" path={P("bairro")} dis={dis} />
        <Campo form={form} rot="Localidade" path={P("localidade")} dis={dis} ph="Loteamento, comunidade ou referência" />
        <Campo form={form} rot="Município" path={P("municipio")} dis={dis} />
        <Campo form={form} rot="UF" path={P("uf")} fmt={(s) => s.toUpperCase().slice(0, 2)} dis={dis} />
        <Campo form={form} rot="CEP" path={P("cep")} fmt={fmtCEP} im="numeric" dis={dis} erro={e.cep && so(e.cep).length !== 8 ? "O CEP tem 8 dígitos" : ""} />
      </div>
    </>
  );
}

function EnderecoIndividual({ form, base, pessoa, dis }) {
  const path = `${base}.enderecoResidencial`;
  const salvoNoRascunho = temEnderecoIndividual(getPath(form.rascunho, base));
  const [aberto, setAberto] = useState(false);
  const proprio = salvoNoRascunho || (!dis && aberto);
  if (dis && !proprio) return null;
  return (
    <fieldset className="grupo-campo" style={{ marginTop: 10 }}>
      <legend>Residência de {pessoa}</legend>
      <label className="flex items-center gap-2" style={{ marginBottom: proprio ? 10 : 0 }}>
        <input type="checkbox" checked={proprio} disabled={dis} onChange={(e) => { setAberto(e.target.checked); if (!e.target.checked && salvoNoRascunho) form.set(path, null); }} />
        Informar endereço diferente do compartilhado
      </label>
      {proprio && <BlocoEndereco form={form} base={path} dis={dis} />}
    </fieldset>
  );
}

// Lista editável de pessoas ligadas ao processo (outros requerentes ou ocupantes)
function ListaPessoas({ form, chave, dis, perm, titulo, vazio, novo, cabecalho }) {
  const lista = getPath(form.rascunho, chave) || [];
  const setLista = (nova) => form.set(chave, nova);
  const [aberto, setAberto] = useState(null);
  const [remocao, setRemocao] = useState(null);
  // Pessoa com dados preenchidos só sai da ficha depois de confirmar (UI-C10).
  const remover = (item) => { const tirar = () => setLista(lista.filter((y) => y.id !== item.id)); if (pessoaTemDados(item, novo.criar())) setRemocao({ ...confirmacaoRemocaoPessoa(titulo, item.pessoa?.nome), onConfirmar: () => { setRemocao(null); tirar(); } }); else tirar(); };
  return (
    <div>
      {lista.length === 0 && <p className="ajuda" style={{ margin: "0 0 10px" }}>{vazio}</p>}
      {lista.map((item, i) => {
        const x = item.pessoa || {};
        const faltas = faltantesQualificacao(x);
        const expandido = aberto === item.id;
        return (
          <div key={item.id} style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="btn-link" style={{ fontWeight: 650, color: "var(--titulo)", textAlign: "left" }} onClick={() => setAberto(expandido ? null : item.id)}>
                {expandido ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{x.nome || `${titulo} ${i + 1}`}{cabecalho ? cabecalho(item) : ""}
              </button>
              <span className="flex items-center gap-2">
                {faltas.length ? <Tag tipo="pend">Falta {faltas.slice(0, 2).join(", ")}{faltas.length > 2 ? ` +${faltas.length - 2}` : ""}</Tag> : <Tag tipo="ok"><Check size={12} />Qualificação completa</Tag>}
                {!dis && <button type="button" className="btn-icone" aria-label={`Remover ${x.nome || titulo}`} onClick={() => remover(item)}><Trash2 size={14} /></button>}
              </span>
            </div>
            {expandido && <div style={{ marginTop: 10 }}>{novo.render(item, i)}</div>}
          </div>
        );
      })}
      {!dis && <button type="button" className="btn btn-sm" onClick={() => { const item = novo.criar(); setLista([...lista, item]); setAberto(item.id); }}><Plus size={14} />{novo.rotulo}</button>}
      {remocao && <ModalConfirmar {...remocao} onFechar={() => setRemocao(null)} />}
    </div>
  );
}

function AbaCadastro({ p, db, rascunho, setRascunho, iaPaths, faltando, perm, cancelado, podeStatusCRM = true }) {
  const municipio = municipioDe(db, p.municipioId);
  const remessasMun = db.remessas.filter((r) => r.municipioId === p.municipioId).sort((a, b) => a.numero - b.numero);
  const defs = (db.campos?.lista || []).filter((c) => !campoConfrontante(c.id));
  const form = { rascunho, ia: iaPaths, faltando, set: (path, v) => setRascunho((r) => { const c = clone(r); setPath(c, path, v); return c; }) };
  const pode = (k) => !cancelado && (perm.editarClientes || !!perm[k]);
  const pd = { ...p, ...rascunho };
  const nucleoDraft = db.nucleos.find((n) => n.id === pd.nucleoId) || null;
  const alertas = alertasDados(pd, { nucleo: nucleoDraft, duplicado: acharDuplicado(db, pd) });
  const req = rascunho.requerente;
  const mostraConj = !ehPJ(req) && (COM_CONJUGE.includes(req.estadoCivil) || !!rascunho.conjuge.nome);
  const sug = sugerirModalidade(pd, nucleoDraft, db);
  const disCad = !pode("cadastro");
  const crm = { pode: podeStatusCRM, salvo: p.requerente?.statusCRM };
  const disImovel = !pode("imovel");
  const copiarEndereco = (de, para) => form.set(para, clone(getPath(rascunho, de) || enderecoVazio()));
  // Quem pode representar uma PJ ou um menor: o requerente principal e os outros requerentes pessoa física
  const representantes = [{ v: "principal", t: `${req.nome || "Requerente principal"} (requerente)` }, ...(rascunho.corequerentes || []).filter((c) => !ehPJ(c.pessoa) && c.tipo !== "menor").map((c) => ({ v: c.id, t: c.pessoa.nome || "Outro requerente sem nome" }))];
  // USO-C6: Social e Imóvel ficam recolhidos enquanto vazios; o indicador usa a régua do contrato.
  const [abertas, setAbertas] = useState([]);
  const recolhida = (secao) => secaoRecolhida({ rascunho, secao, defs, abertas, destacados: [...iaPaths, ...(faltando || [])] });
  const progresso = progressoFichaContrato(pd);
  const resumoRecolhida = { social: "Nada preenchido ainda. Abra quando tiver renda, CadÚnico ou modalidade.", imovel: `${nomeRemessa(db, remessaDe(db, rascunho.remessaId))}, ${nucleoDraft ? nomeNucleo(nucleoDraft) : "sem núcleo"}. Dados do imóvel ainda não preenchidos.` };

  const blocos = {
    [SECAO_CONFRONTANTES.id]: <FormConfrontantes valores={confrontantesDe(pd)} pode={pode("imovel")} onChange={(lado, valor) => form.set(`extras.${CONFRONTANTES.find((c) => c.lado === lado).id}`, valor)}><ExtrasSecao defs={defs} secaoId={SECAO_CONFRONTANTES.id} form={form} dis={disImovel} /></FormConfrontantes>,
    requerente: (
      <Secao titulo="Requerente" nota={ehPJ(req) ? "Pessoa jurídica: o contrato e a procuração saem em nome da empresa, assinados pelo representante legal." : ""}>
        <BlocoPessoa form={form} base="requerente" papel="requerente" dis={disCad} perm={perm} crm={crm} permitirPJ representantes={representantes.slice(1)} campoCodigoMorador={<Campo form={form} rot="Código do cliente" path="codigo" dis={disCad} fmt={normalizarCodigoMorador} erro={rascunho.codigo !== p.codigo ? erroCodigoMorador(rascunho.codigo, (db._baseArquivo || db).processos, p) : ""} ajuda="A alteração será aplicada ao salvar o cadastro." />} />
        <EnderecoIndividual form={form} base="requerente" pessoa={req.nome || "requerente principal"} dis={disCad} />
        <ExtrasSecao defs={defs} secaoId="requerente" form={form} dis={disCad} />
      </Secao>
    ),
    conjuge: mostraConj ? (
      <Secao titulo="Cônjuge ou companheiro(a)">
        <BlocoPessoa form={form} base="conjuge" papel="conjuge" dis={disCad} perm={perm} />
        <EnderecoIndividual form={form} base="conjuge" pessoa={rascunho.conjuge.nome || "cônjuge"} dis={disCad} />
        <ExtrasSecao defs={defs} secaoId="conjuge" form={form} dis={disCad} />
      </Secao>
    ) : null,
    corequerentes: (
      <Secao titulo={`Outros requerentes${(rascunho.corequerentes || []).length ? ` (${rascunho.corequerentes.length})` : ""}`} nota="Herdeiros, coproprietários ou quem mais assina como requerente da mesma unidade. Cada um pode ter cônjuge e tipo próprio, como no Integrado.">
        <ListaPessoas form={form} chave="corequerentes" dis={disCad} perm={perm} titulo="Requerente" vazio="Só o requerente principal nesta unidade."
          cabecalho={(c) => (c.tipo && c.tipo !== "normal" ? ` · ${TIPOS_REQUERENTE.find((t) => t.v === c.tipo)?.t || c.tipo}` : "")}
          novo={{
            rotulo: "Adicionar requerente",
            criar: () => ({ id: uid("cr"), tipo: "normal", representanteId: "", beneficiario: "sim", unidadeId: "", pessoa: pessoaVazia(), conjuge: pessoaVazia() }),
            render: (c, i) => {
              const B = `corequerentes.${i}`;
              const precisaRep = c.tipo === "menor" || c.tipo === "representado";
              const conj = !ehPJ(c.pessoa) && (COM_CONJUGE.includes(c.pessoa.estadoCivil) || !!c.conjuge?.nome);
              return (
                <div className="flex flex-col gap-3">
                  <div className="fg">
                    <Campo form={form} rot="Tipo" path={`${B}.tipo`} opcoes={TIPOS_REQUERENTE} vazio="Pessoa física" dis={disCad} />
                    <Campo form={form} rot="Beneficiário do título?" path={`${B}.beneficiario`} opcoes={[{ v: "sim", t: "Sim" }, { v: "nao", t: "Não" }]} dis={disCad} />
                    {precisaRep && <Campo form={form} rot="Representante" path={`${B}.representanteId`} opcoes={representantes.filter((r) => r.v !== c.id)} vazio="Escolha o representante" span={2} dis={disCad} ajuda="Quem responde por esta pessoa: pai, mãe, tutor, curador ou procurador, cadastrado nesta ficha." />}
                    {unidadesDe(pd).length > 1 && <Campo form={form} rot="Unidade" path={`${B}.unidadeId`} opcoes={unidadesDe(pd).map((u, k) => ({ v: u.id, t: codigoUnidade(pd, k) }))} vazio="Todas as unidades" dis={disCad} />}
                  </div>
                  <BlocoPessoa form={form} base={`${B}.pessoa`} papel="requerente" dis={disCad} perm={perm} crm={crm} permitirPJ={c.tipo === "juridica"} representantes={representantes.filter((r) => r.v !== c.id)} />
                  <EnderecoIndividual form={form} base={`${B}.pessoa`} pessoa={c.pessoa.nome || `requerente ${i + 2}`} dis={disCad} />
                  {conj && (
                    <div style={{ borderTop: "1px dashed var(--line)", paddingTop: 10 }}>
                      <div className="rot" style={{ marginBottom: 8 }}>Cônjuge ou companheiro(a) de {c.pessoa.nome || "requerente"}</div>
                      <BlocoPessoa form={form} base={`${B}.conjuge`} papel="conjuge" dis={disCad} perm={perm} />
                      <EnderecoIndividual form={form} base={`${B}.conjuge`} pessoa={c.conjuge?.nome || "cônjuge"} dis={disCad} />
                    </div>
                  )}
                </div>
              );
            },
          }} />
        <ExtrasSecao defs={defs} secaoId="corequerentes" form={form} dis={disCad} />
      </Secao>
    ),
    ocupantes: (
      <Secao titulo={`Ocupantes do imóvel${(rascunho.ocupantes || []).length ? ` (${rascunho.ocupantes.length})` : ""}`} nota="Quem mora no imóvel além do requerente e do cônjuge. Nenhum campo é obrigatório, mas a qualificação (nome, CPF, RG, nascimento, mãe, estado civil e profissão) conta na etapa Documental.">
        <ListaPessoas form={form} chave="ocupantes" dis={!pode("social")} perm={perm} titulo="Ocupante" vazio="Nenhum ocupante cadastrado."
          cabecalho={(o) => (o.parentesco ? ` · ${o.parentesco}` : "")}
          novo={{
            rotulo: "Adicionar ocupante",
            criar: () => ({ id: uid("oc"), parentesco: "", vinculo: "principal", pessoa: pessoaVazia() }),
            render: (o, i) => (
              <div className="flex flex-col gap-3">
                <div className="fg">
                  <Campo form={form} rot="Parentesco" path={`ocupantes.${i}.parentesco`} opcoes={PARENTESCOS} vazio="Não informado" dis={!pode("social")} />
                  <Campo form={form} rot="Em relação a" path={`ocupantes.${i}.vinculo`} opcoes={representantes} vazio="Requerente principal" dis={!pode("social")} />
                </div>
                <BlocoPessoa form={form} base={`ocupantes.${i}.pessoa`} papel="ocupante" dis={!pode("social")} perm={perm} />
              </div>
            ),
          }} />
        <ExtrasSecao defs={defs} secaoId="ocupantes" form={form} dis={!pode("social")} />
      </Secao>
    ),
    endereco: (
      <Secao titulo="Endereço de residência" nota="Endereço compartilhado por padrão. Para informar outro endereço, abra o cadastro da pessoa. O endereço do imóvel em regularização continua separado.">
        {!disCad && cepDoNucleo(nucleoDraft, rascunho.endereco) && <div style={{ marginBottom: 10 }}><button type="button" className="btn btn-sm" onClick={() => form.set("endereco.cep", cepDoNucleo(nucleoDraft, rascunho.endereco))}><MapPin size={13} />Usar o CEP do núcleo ({cepDoNucleo(nucleoDraft, rascunho.endereco)})</button></div>}
        <BlocoEndereco form={form} base="endereco" dis={disCad} aoCopiar={() => copiarEndereco("enderecoImovel", "endereco")} rotuloCopiar="Usar o endereço do imóvel" />
        <ExtrasSecao defs={defs} secaoId="endereco" form={form} dis={disCad} />
      </Secao>
    ),
    enderecoImovel: (
      <Secao titulo="Endereço do imóvel" nota="Onde fica a unidade em regularização. Pode ser diferente da residência do requerente.">
        {!disImovel && cepDoNucleo(nucleoDraft, rascunho.enderecoImovel) && <div style={{ marginBottom: 10 }}><button type="button" className="btn btn-sm" onClick={() => form.set("enderecoImovel.cep", cepDoNucleo(nucleoDraft, rascunho.enderecoImovel))}><MapPin size={13} />Usar o CEP do núcleo ({cepDoNucleo(nucleoDraft, rascunho.enderecoImovel)})</button></div>}
        <BlocoEndereco form={form} base="enderecoImovel" dis={disImovel} aoCopiar={() => copiarEndereco("endereco", "enderecoImovel")} rotuloCopiar="Usar o endereço de residência" />
        <ExtrasSecao defs={defs} secaoId="enderecoImovel" form={form} dis={disImovel} />
      </Secao>
    ),
    imovel: (
      <Secao titulo="Imóvel, remessa e núcleo">
        <div className="fg">
          <div>
            <span className="rot">Município</span>
            <div className="inp" style={{ background: "var(--hover)", color: "var(--muted)", display: "flex", alignItems: "center" }}>{municipio ? `${municipio.nome}/${municipio.uf}` : "Não encontrado"}</div>
          </div>
          <div>
            <label className="rot" htmlFor="remessaId">Remessa</label>
            <select id="remessaId" className="inp" value={rascunho.remessaId} disabled={!pode("cadastro")} onChange={(e) => { const v = e.target.value; setRascunho((r0) => { const c = clone(r0); c.remessaId = v; const nuc = db.nucleos.find((x) => x.id === c.nucleoId); if (nuc && nuc.remessaId && nuc.remessaId !== v) c.nucleoId = ""; return c; }); }}>
              {remessasMun.map((r) => <option key={r.id} value={r.id}>{nomeRemessa(db, r)}{r.titulo ? `, ${r.titulo}` : ""}</option>)}
            </select>
            <div className="ajuda">Todo cliente precisa de uma remessa.</div>
          </div>
          <Campo form={form} rot="Núcleo" path="nucleoId" opcoes={db.nucleos.filter((n) => n.municipioId === p.municipioId && (n.remessaId === rascunho.remessaId || !n.remessaId)).map((n) => ({ v: n.id, t: `${nomeNucleo(n)}${n.remessaId ? "" : " (sem remessa)"}` }))} vazio="Sem núcleo" span={2} dis={disImovel} ajuda={nucleoDraft && !nucleoDraft.remessaId ? `Ao salvar, o ${nucleoDraft.codigo} será colocado nesta remessa.` : ""} />
          <Campo form={form} rot="Área declarada no documento (m²)" path="imovel.area" im="decimal" dis={disImovel} ajuda="A área medida e o memorial de cada unidade ficam na aba Unidade." />
          <Campo form={form} rot="Comprovante de posse" path="imovel.comprovantePosse" opcoes={POSSE} dis={disImovel} />
          <Campo form={form} rot="Matrícula ou transcrição de origem" path="imovel.matricula" dis={disImovel} />
          <Campo form={form} rot="Data de aquisição da posse" path="imovel.aquisicao" tipo="date" dis={disImovel} />
          <Campo form={form} rot="Objeto" path="imovel.objeto" opcoes={OBJETOS_REURB} vazio="Não definido" dis={disImovel} />
          <Campo form={form} rot="Instrumento" path="imovel.instrumento" opcoes={INSTRUMENTOS_REURB} vazio="Não definido" dis={disImovel} />
          <Campo form={form} rot="Ocupa área pública?" path="imovel.areaPublica" opcoes={[{ v: "nao", t: "Não" }, { v: "sim", t: "Sim" }]} dis={disImovel} />
          <Campo form={form} rot="Imóvel em inventário?" path="imovel.inventario" opcoes={[{ v: "nao", t: "Não" }, { v: "sim", t: "Sim" }]} dis={disImovel} />
        </div>
        <div style={{ marginTop: 12 }}>
          <label className="rot" htmlFor="imovel.historicoPosse">Histórico da posse{iaPaths.includes("imovel.historicoPosse") && <span style={{ color: "var(--primary-3)", marginLeft: 6 }}>sugerido pela IA</span>}</label>
          <textarea id="imovel.historicoPosse" className={`inp${iaPaths.includes("imovel.historicoPosse") ? " ia" : ""}`} rows={4} value={rascunho.imovel?.historicoPosse || ""} disabled={disImovel} onChange={(e) => form.set("imovel.historicoPosse", e.target.value)} placeholder="Como a posse começou, de quem foi adquirida, por qual documento e desde quando. A IA preenche ao analisar o comprovante de posse; o agente pode editar." />
          <div className="ajuda">Entra no requerimento, na declaração de posse e no PRF.</div>
        </div>
        <ExtrasSecao defs={defs} secaoId="imovel" form={form} dis={disImovel} />
      </Secao>
    ),
    social: (
      <Secao titulo="Social e modalidade">
        <div className="fg">
          <Campo form={form} rot="Pessoas no imóvel" path="social.ocupantes" im="numeric" fmt={(s) => so(s).slice(0, 2)} dis={!pode("social")} ajuda={`Cadastradas nesta ficha: ${1 + (rascunho.conjuge?.nome ? 1 : 0) + (rascunho.corequerentes || []).length + (rascunho.ocupantes || []).length}`} />
          <Campo form={form} rot="Renda familiar (R$)" path="social.rendaFamiliar" im="decimal" dis={!pode("social")} />
          <Campo form={form} rot="Possui outro imóvel?" path="social.possuiImovel" opcoes={[{ v: "nao", t: "Não" }, { v: "sim", t: "Sim" }]} dis={!pode("social")} />
          <Campo form={form} rot="Inscrito no CadÚnico?" path="social.cadUnico" opcoes={[{ v: "nao", t: "Não" }, { v: "sim", t: "Sim" }]} dis={!pode("social")} />
          <Campo form={form} rot="Modalidade" path="social.modalidade" opcoes={["REURB-S", "REURB-E"]} vazio="Não definida" dis={!pode("social")} />
        </div>
        {sug.aviso ? (
          <div className="tag tag-pend" style={{ marginTop: 12, borderRadius: 10, padding: "9px 12px", whiteSpace: "normal", width: "100%" }}><AlertTriangle size={14} />{sug.aviso}</div>
        ) : (
          <div style={{ marginTop: 12, padding: "11px 14px", background: "var(--soft)", border: "1px solid var(--line)", borderRadius: 12 }}>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>Teto do {nucleoDraft.codigo} para REURB-S: <strong style={{ color: "var(--titulo)" }}>{moeda(sug.teto)}</strong>{sug.sm ? ` (${qtdSalarios(sug.teto, sug.sm)} salários mínimos de ${moeda(sug.sm)})` : ""}</div>
            {sug.modalidade ? (
              <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginTop: 6 }}>
                <div><strong>Sugestão: {sug.modalidade}.</strong> {sug.motivo}</div>
                {pode("social") && rascunho.social.modalidade !== sug.modalidade && <button className="btn btn-sm" onClick={() => form.set("social.modalidade", sug.modalidade)}>Usar sugestão</button>}
              </div>
            ) : <div className="ajuda">Preencha renda familiar e a declaração sobre outro imóvel para ver a sugestão.</div>}
          </div>
        )}
        <ExtrasSecao defs={defs.filter(d => d.id !== "cp_familia")} secaoId="social" form={form} dis={!pode("social")} />
      </Secao>
    ),
  };
  const blocoPersonalizado = (sec) => {
    const lista = defs.filter((d) => d.ativo && d.secao === sec.id);
        if (!lista.length) return null;
        const dis = cancelado || !(perm.editarClientes || perm.secao(sec.setor));
        return (
          <Secao key={sec.id} titulo={sec.nome} nota="Informações compartilhadas entre os setores.">
            <div className="fg">{lista.map((d) => <CampoExtra key={d.id} def={d} form={form} dis={dis} />)}</div>
          </Secao>
        );
  };
  return (
    <div className="flex flex-col gap-3">
      {alertas.length > 0 && (
        <div className="card" style={{ padding: "12px 16px", borderColor: "#EAD3A2", background: "var(--warning-bg)" }}>
          <div className="flex items-center gap-2" style={{ fontWeight: 700, color: "var(--warning)" }}><AlertTriangle size={16} />Confira estes pontos</div>
          <ul style={{ margin: "6px 0 0 20px", padding: 0 }}>{alertas.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
      {!perm.editarClientes && !perm.cadastro && !perm.imovel && !perm.social && <div className="tag tag-neutra" style={{ borderRadius: 10, padding: "9px 12px", whiteSpace: "normal" }}><Lock size={14} />Seu perfil consulta o cadastro, mas não altera dados.</div>}

      <div className="flex flex-wrap items-center gap-2">{progresso.completa ? <Tag tipo="ok"><Check size={12} />Ficha completa para o contrato</Tag> : <Tag tipo="pend">{progresso.faltando.length === 1 ? "Falta 1 item" : `Faltam ${progresso.faltando.length} itens`} para o contrato</Tag>}</div>
      {!progresso.completa && <div className="ajuda" style={{ margin: 0 }}>Exigido pelo contrato: {progresso.faltando.join("; ")}.</div>}
      {secoesOrdenadas(db.campos).map((sec) => <Fragment key={sec.id}>{recolhida(sec.id) ? <Secao titulo={sec.id === "social" ? "Social e modalidade" : "Imóvel, remessa e núcleo"} nota={resumoRecolhida[sec.id]} acao={<button type="button" className="btn btn-sm" aria-expanded="false" onClick={() => setAbertas((a) => [...a, sec.id])}><ChevronDown size={14} />Preencher</button>} /> : Object.prototype.hasOwnProperty.call(blocos, sec.id) ? blocos[sec.id] : blocoPersonalizado(sec)}</Fragment>)}
    </div>
  );
}

export { AbaCadastro, BlocoEndereco };
