import {COLUNAS_FINANCEIRAS,codificarNumeroFinanceiro,projetarNumeroFinanceiro} from './contrato-financeiro.js';
import {remapearIdentidades as remapear} from './aliases-tipados.js';
import {igualSemantico as igual,igualCampo,adaptadorCampo} from './igualdade-semantica.js';
import {instanteChecklist} from './contrato-checklist.js';
import {validarReciboOperacoes} from './recibo-operacoes.js';
import {mudancaDoRegistro} from './divisao-intencoes.js';
// Observa o pipeline existente; não grava, repete ou concilia mutações.
// A auditoria identifica o snapshot enviado, e os campos alterados são conferidos
// contra a leitura feita depois do recibo. Edições posteriores aguardam outro lote.
const possui = (obj, chave) => Object.prototype.hasOwnProperty.call(obj || {}, chave);
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const listaPorId = v => Array.isArray(v) && v.every(x => objeto(x) && x.id != null) && new Set(v.map(x => String(x.id))).size === v.length;
const copiar = v => v === undefined ? undefined : structuredClone(v);

function diferencas(antes, depois, caminho = [], saida = []) {
  if (igual(antes, depois)) return saida;
  if (listaPorId(antes) && listaPorId(depois)) {
    const a = new Map(antes.map(x => [String(x.id), x])), b = new Map(depois.map(x => [String(x.id), x]));
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const path = [...caminho, { id }];
      if (!b.has(id)) saida.push({ caminho: path, existe: false });
      else if (!a.has(id)) saida.push({ caminho: path, existe: true, valor: copiar(b.get(id)), parcial: true });
      else diferencas(a.get(id), b.get(id), path, saida);
    }
  } else if (objeto(antes) && objeto(depois)) {
    for (const chave of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
      if (!caminho.length && chave === 'auditoria') continue;
      const path = [...caminho, chave];
      if (!possui(depois, chave)) saida.push({ caminho: path, existe: false });
      else if (!possui(antes, chave)) saida.push({ caminho: path, existe: true, valor: copiar(depois[chave]), parcial: objeto(depois[chave]) });
      else diferencas(antes[chave], depois[chave], path, saida);
    }
  } else saida.push({ caminho, existe: true, valor: copiar(depois), parcial: false });
  return saida;
}

function lerCaminho(raiz, caminho, aliases) {
  let valor = raiz;
  for (const [indice,parte] of caminho.entries()) {
    if (typeof parte === 'object') {
      const id = aliases[parte.id] || parte.id;
      if (!Array.isArray(valor)) return { existe: false };
      const achado = valor.find(x => String(x?.id) === String(id));
      if (!achado) return { existe: false };
      valor = achado;
    } else {
      const chave = ['lidaPor','ultimaLeitura','respostas'].includes(caminho[indice-1]) ? aliases[parte] || parte : parte;
      if (!possui(valor, chave)) return { existe: false };
      valor = valor[chave];
    }
  }
  return { existe: true, valor };
}

// C4 adapters (igualdade-semantica.js) apply by collection and record-relative
// path; every other leaf, including lists of child records, stays strict.
function contem(atual, esperado, colecao, campo = []) {
  if (campo.length && adaptadorCampo(colecao, campo)) return igualCampo(colecao, campo, atual, esperado, {confirmacao: true});
  if (objeto(esperado)) return objeto(atual) && Object.keys(esperado).every(k => contem(atual[k], esperado[k], colecao, [...campo, k]));
  return igual(atual, esperado);
}
// Record-relative path of a change: [colecao,{id},...resto] -> resto.
const campoRelativo = caminho => typeof caminho[1] === 'object' ? caminho.slice(2).map(p => typeof p === 'object' ? '*' : p) : null;

function conferir(mudancas, remoto, aliases = {}, operacoes = []) {
  return mudancas.every(mudanca => {
    const relativo=campoRelativo(mudanca.caminho),colecaoCampo=relativo?mudanca.caminho[0]:'';
    // Presence is device-local; it is deliberately not written by prepararEdicao.
    if(relativo?.length&&adaptadorCampo(colecaoCampo,relativo)?.tipo==='gerado_servidor')return true;
    const atual = lerCaminho(remoto, mudanca.caminho, aliases);
    if (!mudanca.existe) {
      // Notification/audit retention is local (the list is trimmed on the device)
      // and the encoder never sends those removals. With the submitted payload
      // in hand and no removal of that record in it, the server row staying
      // there is the expected result; every submitted insert is still checked.
      if (atual.existe && mudanca.caminho.length === 2 && ['notificacoes','auditoria'].includes(mudanca.caminho[0]) && objeto(mudanca.caminho[1]) && operacoes.length) {
        const id = String(aliases[mudanca.caminho[1].id] || mudanca.caminho[1].id);
        return !operacoes.some(o => o?.remove && [o.key?.registro_id, o.key?.id].some(k => k != null && String(aliases[k] || k) === id));
      }
      return !atual.existe;
    }
    const campo=mudanca.caminho.at(-1);
    if(mudanca.caminho[0]==='metas'&&mudanca.caminho.length===5&&mudanca.caminho[2]==='checklist'&&campo==='concluido_em'){
      const id=aliases[mudanca.caminho[3].id]||mudanca.caminho[3].id;
      const op=operacoes.find(o=>o.table==='meta_checklist'&&!o.action&&!o.insert&&!o.remove&&(aliases[o.key?.id]||o.key?.id)===id&&possui(o.changes,campo));
      // Reopening clears the form with '', which this column's encoder sends
      // as NULL. Require the explicit reopen operation and the reopened row.
      if(op&&mudanca.valor===''&&op.changes[campo]===null&&op.changes.concluido===false&&atual.existe&&atual.valor===null&&lerCaminho(remoto,mudanca.caminho.slice(0,4),aliases).valor?.concluido===false)return true;
      const instante=instanteChecklist(mudanca.valor);
      // Only this row's submitted completion time may use the equivalent ISO
      // representation returned by PostgreSQL. Every other field stays exact.
      if(op&&op.changes[campo]===mudanca.valor&&instante!==null)return atual.existe&&instante===instanteChecklist(atual.valor);
    }
    // Only timestamp columns actually submitted to the calendar contract accept
    // equivalent ISO offsets. Dates, text and unrelated paths stay exact.
    if(mudanca.caminho[0]==='eventos'&&mudanca.caminho.length===3&&['inicio','fim'].includes(campo)){
      const id=aliases[mudanca.caminho[1].id]||mudanca.caminho[1].id;
      const op=operacoes.find(o=>o.table==='erp_eventos'&&o.key?.id===id&&possui(o.changes,campo));
      const instante=typeof mudanca.valor==='string'?Date.parse(mudanca.valor):NaN;
      if(op&&Number.isFinite(instante)&&op.changes[campo]===new Date(instante).toISOString())return atual.existe&&instante===Date.parse(atual.valor);
    }
    let esperado = remapear(mudanca.valor, aliases,typeof campo==='string'?campo:'');
    // ISO stamps are covered by the `instante` adapter (igualdade-semantica.js);
    // this keeps the earlier acceptance of any other parseable representation.
    if(mudanca.caminho[0]==='nucleos'&&mudanca.caminho.length===3&&['etapaIniciadaEm','etapaPrefeituraIniciadaEm'].includes(campo)&&typeof esperado==='string'&&typeof atual.valor==='string'){
      const instante=Date.parse(esperado);
      if(Number.isFinite(instante)&&instante===Date.parse(atual.valor))return true;
    }
    // Financial inputs are encoded as numbers and projected back without
    // insignificant decimal zeroes. Confirm only the exact submitted column
    // for this canonical client, never coerce arbitrary fields or other rows.
    if(mudanca.caminho.length===4&&mudanca.caminho[0]==='processos'&&mudanca.caminho[2]==='comercial'){
      const coluna=COLUNAS_FINANCEIRAS[campo],registro=lerCaminho(remoto,mudanca.caminho.slice(0,2),aliases).valor;
      const id=registro?.financeiroRef||registro?.id;
      const op=coluna&&operacoes.find(o=>o.table==='fin_receb_clientes'&&o.key?.id===id&&!o.remove&&possui(o.changes,coluna));
      if(op){
        const numero=codificarNumeroFinanceiro(campo,esperado);
        if((numero===null||Number.isFinite(numero))&&op.changes[coluna]===numero){
          const canonico=projetarNumeroFinanceiro(numero);
          return atual.existe&&atual.valor===canonico;
        }
      }
    }
    // Step comments use the database clock. Only normalize a newly inserted
    // child with an exact operation for this plan, step, identity and text.
    if(mudanca.parcial&&mudanca.caminho.length===6&&mudanca.caminho[0]==='planos'&&mudanca.caminho[2]==='etapas'&&mudanca.caminho[4]==='comentarios'&&typeof campo==='object'){
      const planoId=aliases[mudanca.caminho[1].id]||mudanca.caminho[1].id;
      const etapaId=aliases[mudanca.caminho[3].id]||mudanca.caminho[3].id;
      const op=operacoes.find(o=>o.table==='comentarios_plano'&&!o.action&&o.insert===true&&!o.remove&&(aliases[o.key?.id]||o.key?.id)===esperado?.id&&(aliases[o.changes?.plano_id]||o.changes?.plano_id)===planoId&&(aliases[o.changes?.integracao_etapa_id]||o.changes?.integracao_etapa_id)===etapaId&&o.changes?.texto===esperado?.texto&&!possui(o.changes,'created_at'));
      if(op&&typeof atual.valor?.data==='string'&&Number.isFinite(Date.parse(atual.valor.data))){esperado={...esperado};delete esperado.data;}
    }
    const [colecao,,filhos]=mudanca.caminho;
    if(colecao==='eventos'&&mudanca.parcial&&mudanca.caminho.length===2&&atual.valor?.id===esperado?.id){
      const op=operacoes.find(o=>o.action==='evento'&&(aliases[o.tempId]||o.tempId)===atual.valor.id);
      if(op?.payload){
        esperado={...esperado};
        // The form uses local wall time; the operation and PostgreSQL return
        // canonical instants. Accept only the exact instant in this request.
        for(const k of ['inicio','fim']){
          const enviado=Date.parse(op.payload[k]);
          if(Number.isFinite(enviado)&&Date.parse(esperado[k])===enviado&&Date.parse(atual.valor[k])===enviado)esperado[k]=atual.valor[k];
        }
        // Creation does not transmit the form's default swatch. The ERP
        // assigns that color; custom choices and explicit color writes remain
        // reviewable rather than being silently reported as saved.
        const corExplicita=operacoes.some(o=>o.action==='evento_cor'&&(aliases[o.payload?.id]||o.payload?.id)===atual.valor.id||o.table==='erp_eventos'&&o.key?.id===atual.valor.id&&possui(o.changes||{},'cor'));
        if(esperado.cor==='#0F5F5B'&&!possui(op.payload,'cor')&&!corExplicita&&/^#[0-9a-f]{6}$/i.test(atual.valor.cor))esperado.cor=atual.valor.cor;
        // An empty recurrence end on a one-off form is not a persisted date.
        // Nonempty dates, recurring requests and every business field stay strict.
        if(esperado.recorrencia==='nenhuma'&&esperado.recorrenciaAte===''&&op.payload.recorrencia==='nenhuma'&&op.payload.repetir_ate==null&&atual.valor.recorrencia==='nenhuma')delete esperado.recorrenciaAte;
      }
    }
    if(mudanca.parcial&&mudanca.caminho.length===4&&typeof campo==='object'){
      if(colecao==='metas'&&filhos==='checklist'&&objeto(esperado)&&possui(esperado,'concluido_em')){
        const metaId=aliases[mudanca.caminho[1].id]||mudanca.caminho[1].id;
        const op=operacoes.find(o=>o.table==='meta_checklist'&&o.insert&&!o.remove&&!o.action&&(aliases[o.key?.id]||o.key?.id)===esperado.id&&(aliases[o.changes?.meta_id]||o.changes?.meta_id)===metaId);
        const instante=instanteChecklist(esperado.concluido_em);
        if(op&&op.changes?.concluido_em===esperado.concluido_em&&instante!==null&&instante===instanteChecklist(atual.valor?.concluido_em))esperado={...esperado,concluido_em:atual.valor.concluido_em};
      }
      // Service-order comment inserts omit created_at: the database, not the
      // browser clock, owns this timestamp. Require the exact submitted child
      // and parent, and keep author/text/other fields under the normal checks.
      if(colecao==='ordensServico'&&filhos==='comentarios'){
        const ordemId=aliases[mudanca.caminho[1].id]||mudanca.caminho[1].id;
        const op=operacoes.find(o=>o.table==='ordem_servico_comentarios'&&!o.action&&o.insert===true&&!o.remove&&o.key?.id===esperado?.id&&o.changes?.ordem_servico_id===ordemId&&o.changes?.texto===esperado?.texto&&!possui(o.changes,'created_at'));
        if(op&&typeof atual.valor?.data==='string'&&Number.isFinite(Date.parse(atual.valor.data))){
          esperado={...esperado};delete esperado.data;
        }
      }
      const historicoGerado=(colecao==='nucleos'&&filhos==='historicoEtapas')||(colecao==='metas'&&['historico','comentarios'].includes(filhos));
      // These inserts use created_at DEFAULT now(), not the UI clock. Still
      // require a server timestamp and all submitted business/author fields.
      if(historicoGerado){
        if(!atual.valor?.data||!Number.isFinite(Date.parse(atual.valor.data)))return false;
        esperado={...esperado};delete esperado.data;
      }
      // The ERP column stores only the calendar date; author remains in its complement.
      if(colecao==='nucleos'&&filhos==='andamentos')esperado={...esperado,data:String(esperado.data||'').slice(0,10)};
    }
    if(mudanca.parcial&&mudanca.caminho[0]==='eventos'&&mudanca.caminho.length===2&&objeto(esperado)){
      const op=operacoes.find(o=>o.action==='evento'&&(aliases[o.tempId]||o.tempId)===esperado.id);
      if(op){
        esperado={...esperado};
        for(const coluna of ['inicio','fim']){
          const instante=typeof esperado[coluna]==='string'?Date.parse(esperado[coluna]):NaN;
          if(Number.isFinite(instante)&&op.payload?.[coluna]===new Date(instante).toISOString()&&instante===Date.parse(atual.valor?.[coluna]))esperado[coluna]=atual.valor[coluna];
        }
      }
    }
    // New municipality/remittance/nucleus records acquire this read-only ERP
    // marker after insertion. Only accept the exact known transition; keep all
    // submitted business fields and any nonempty provenance subject to checks.
    if(mudanca.parcial&&mudanca.caminho.length===2&&['municipios','remessas','nucleos'].includes(colecao)&&Array.isArray(esperado?.origem)&&esperado.origem.length===0&&atual.valor?._compartilhado===true&&igual(atual.valor.origem,['ERP']))esperado={...esperado,origem:['ERP']};
    if(mudanca.parcial&&mudanca.caminho.length===4&&colecao==='metas'&&filhos==='arquivos'&&typeof esperado?.chave==='string'&&!esperado.chave.startsWith('erp-storage|')){
      const metaId=aliases[mudanca.caminho[1].id]||mudanca.caminho[1].id;
      const op=operacoes.find(o=>o.table==='meta_arquivos'&&o.insert&&o.key?.id===esperado.id&&o.changes?.meta_id===metaId),d=op?.changes;
      if(!d||d.nome!==esperado.nome||d.mime_type!==esperado.tipo||Number(d.tamanho_bytes)!==Number(esperado.tamanho)||!atual.valor?.data||!Number.isFinite(Date.parse(atual.valor.data)))return false;
      esperado={...esperado,chave:`erp-storage|documentos|${d.caminho_storage}`,data:atual.valor.data};
    }
    // The same child insert rules apply when the parent itself was just created.
    // Match child identities, never positions; preserve all business comparisons.
    if(mudanca.parcial&&mudanca.caminho.length===2&&objeto(esperado)){
      const filhosNovos=colecao==='metas'?['checklist','historico','comentarios','arquivos']:colecao==='nucleos'?['historicoEtapas','andamentos']:[];
      esperado={...esperado};
      for(const filho of filhosNovos)if(listaPorId(esperado[filho])){
        if(!conferir(diferencas([],esperado[filho],[...mudanca.caminho,filho]),remoto,aliases,operacoes))return false;
        delete esperado[filho];
      }
    }
    // New canonical goals receive their ERP binding on projection. Accept only
    // that exact binding; business nulls and any different identity still differ.
    if(mudanca.parcial&&mudanca.caminho[0]==='metas'&&mudanca.caminho.length===2&&esperado?.erpId==null&&atual.valor?.erpId===atual.valor?.id&&atual.valor?.id===esperado?.id){
      esperado={...esperado,erpId:atual.valor.erpId};
      if(esperado._compartilhado===undefined)delete esperado._compartilhado;
    }
    // Membership rows (responsáveis, participantes...) carry no SELECT order;
    // missing/extra members, other values and absent records still diverge.
    return atual.existe && (mudanca.parcial ? contem(atual.valor, esperado, colecaoCampo, relativo || []) : relativo ? igualCampo(colecaoCampo, relativo, atual.valor, esperado, {confirmacao: true}) : igual(atual.valor, esperado));
  });
}

// A lista antiga cortava notificações localmente; o encoder nunca enviava
// essas remoções. Só validar INSERTs realmente gravados, não autorizar envio.
export function estruturaReleituraNotificacoesLegadas(item, conta) {
  const {recibo,payload,preparado,original}=item||{};
  const vazio=v=>v==null||(objeto(v)&&Object.keys(v).length===0);
  const soChaves=(v,chaves)=>objeto(v)&&Object.keys(v).length===chaves.length&&chaves.every(k=>possui(v,k));
  const tipado=recibo?.protocoloRecibo===1;
  if(!conta||item?.conta!==conta||!soChaves(recibo,tipado?['aliases','protocoloRecibo','pedido','confirmadoEm','resultados']:['aliases'])||
    !objeto(recibo.aliases)||!vazio(recibo.aliases)||
    !Array.isArray(payload)||!payload.length||original?.modulo!=='notificacoes'||
    !vazio(original.intencao?.arquivos)||!vazio(preparado?.sent)||!vazio(preparado?.identicos))return false;
  const {antes,depois}=preparado||{};
  if(!objeto(antes)||!objeto(depois)||!listaPorId(antes.notificacoes)||!listaPorId(depois.notificacoes)||
    !igual(antes.auditoria,depois.auditoria))return false;
  const mudancas=diferencas(antes,depois);
  if(!mudancas.some(m=>!m.existe)||mudancas.some(m=>m.caminho.length!==2||m.caminho[0]!=='notificacoes'||!objeto(m.caminho[1])))return false;
  const edicoes=original.intencao?.edicoes;
  if(!Array.isArray(edicoes)||edicoes.length!==mudancas.length||
    new Set(edicoes.map(e=>e?.id)).size!==edicoes.length||
    edicoes.some(e=>e?.colecao!=='notificacoes'||typeof e.antes?.existe!=='boolean'||typeof e.depois?.existe!=='boolean'||
      e.antes.existe===e.depois.existe||!mudancas.some(m=>m.caminho[1].id===e.id&&m.existe===e.depois.existe&&
      igual(e.depois.valor,m.existe?m.valor:undefined))))return false;
  if(tipado){
    // An old UI trim may only be ignored for this proven, dedicated insert.
    if(typeof item.pedido!=='string'||!item.pedido||payload.length!==1||payload[0]?.table!=='integracao_notificacoes'||mudancas.length!==2)return false;
    const corte=edicoes.find(e=>!e.depois.existe);
    if(!objeto(corte?.antes.valor)||corte.antes.valor.id!==corte.id||corte.antes.valor._compartilhado!==true||
      !igual(antes.notificacoes.find(n=>n.id===corte.id),corte.antes.valor))return false;
    try{if(!validarReciboOperacoes(recibo,payload,item.pedido))return false;}catch{return false;}
  }
  const insercoes=new Map(mudancas.filter(m=>m.existe).map(m=>[m.caminho[1].id,m.valor]));
  if(insercoes.size!==payload.length)return false;
  const vistos=new Set();
  return payload.every(op=>{
    if(!soChaves(op,['table','key','insert','changes'])||op.insert!==true||
      !['integracao_notificacoes','integracao_complementos'].includes(op.table)||
      !soChaves(op.key,['colecao','registro_id'])||op.key.colecao!=='notificacoes'||
      !soChaves(op.changes,['dados','criado_por','referencia_tabela','referencia_id']))return false;
    const id=op.key.registro_id,{dados,criado_por,referencia_tabela,referencia_id}=op.changes;
    if(typeof id!=='string'||!insercoes.has(id)||vistos.has(id)||!objeto(dados)||dados.id!==id||
      criado_por!==conta||!igual(dados,insercoes.get(id)))return false;
    vistos.add(id);
    return true;
  });
}

export function releituraNotificacoesLegadas(item, base, conta) {
  if(!estruturaReleituraNotificacoesLegadas(item,conta)||!Array.isArray(base?.integracao_notificacoes)||
    !Array.isArray(base?.integracao_complementos))return false;
  return item.payload.every(op=>{
    const id=op.key.registro_id,{dados,criado_por,referencia_tabela,referencia_id}=op.changes;
    const rows=base.integracao_notificacoes.filter(r=>r.colecao==='notificacoes'&&r.registro_id===id);
    // A row from a historical complement may have moved to the dedicated
    // table. The merged projection may also contain a marked copy of it.
    const velhos=base.integracao_complementos.filter(r=>r.colecao==='notificacoes'&&r.registro_id===id&&(!r._tabela||r._tabela==='integracao_complementos'));
    const achados=op.table==='integracao_notificacoes'?rows:[...rows,...velhos];
    if(achados.length!==1||(op.table==='integracao_notificacoes'&&velhos.length))return false;
    const row=achados[0];
    if(row.criado_por!==criado_por||row.referencia_tabela!==referencia_tabela||row.referencia_id!==referencia_id||!igual(row.dados,dados))return false;
    if(item.recibo.protocoloRecibo!==1)return true;
    const r=item.recibo.resultados[0],atualizado=row.updated_at;
    return r.disponivel===true&&typeof atualizado==='string'&&Number.isFinite(Date.parse(atualizado))&&
      igual(r.canonico,{...op.key,...op.changes,updated_at:atualizado});
  });
}

// Require a fresh authorized lookup for the exact item/payload, in both
// receipt formats, before the existing queue CAS may confirm.
export async function verificarReleituraNotificacoesLegadas(item,base,conta,consultarRecibo){
  if(!releituraNotificacoesLegadas(item,base,conta))return false;
  return igual(await consultarRecibo(item),item.recibo);
}

export function alteracoesConfirmadas(antes, depois, remoto, aliases = {}, operacoes = []) {
  return conferir(diferencas(antes, depois), remoto, aliases, operacoes);
}

// A receipt may be followed by a different authorized read, including the old
// base value or a removed record. Three-way merge conflicts alone miss those
// cases. Reuse the exact confirmation contract, including canonical adapters.
export function divergenciasConfirmacao(antes, depois, remoto, aliases = {}, operacoes = []) {
  return diferencas(antes, depois).filter(m => !conferir([m], remoto, aliases, operacoes)).map(m => ({
    caminho: m.caminho.map(p => typeof p === 'object' ? aliases[p.id] || p.id : p),
    base: lerCaminho(antes, m.caminho, {}).valor,
    local: m.existe ? copiar(m.valor) : undefined,
    remoto: copiar(lerCaminho(remoto, m.caminho, aliases).valor),
  }));
}

export function erroConfirmacao(mensagem, codigo = 'CONFIRMACAO_PENDENTE', causa) {
  const erro = new Error(mensagem, causa ? { cause: causa } : undefined);
  erro.code = codigo;
  erro.rascunhoPreservado = true;
  return erro;
}

export const MENSAGEM_SEGUNDO_PLANO = 'Enviando em segundo plano — você pode continuar; avisaremos se precisar de revisão.';
// A timeout is not a rejection: the intention stays queued and the same
// operation id may still be confirmed later. Never treat it as "Salvo".
export const emSegundoPlano = e => e?.code === 'CONFIRMACAO_SEGUNDO_PLANO' || e?.segundoPlano === true;

const MENSAGEM_REVISAO = 'Esta alteração precisa de revisão. As alterações continuam preservadas; confira Pendências de sincronização.';
// `exigeRevisao(id)` may answer with its own text (a request held behind another
// one that needs review). `conferirEm` (ms, 0 = off) asks it once, early, so a
// request that cannot leave this device is not held for the whole timeout.
export function criarConfirmacoesMutacoes({ timeout = 45000, conferirEm = 0, setTimer = setTimeout, clearTimer = clearTimeout, exigeRevisao = () => false } = {}) {
  const pendentes = new Map(), registros = new Map();
  const concluir = (id, erro, resultado) => {
    const registro = registros.get(id);
    if (registro) {
      registro.erro = erro;
      registro.resultado = resultado;
      if (!erro) registro.mudancas = null;
    }
    const item = pendentes.get(id);
    if (!item) return;
    pendentes.delete(id); clearTimer(item.timer); if (item.cedo != null) clearTimer(item.cedo);
    if (erro) item.reject(erro); else item.resolve(resultado);
  };
  const revisaoAgora = id => {
    let revisar = false;
    try { revisar = exigeRevisao(id); } catch { revisar = false; }
    if (!revisar) return false;
    concluir(id, erroConfirmacao(typeof revisar === 'string' ? revisar : MENSAGEM_REVISAO, 'REVISAO_NECESSARIA'));
    return true;
  };
  const expirou = id => {
    if (revisaoAgora(id)) return;
    const erro = erroConfirmacao(MENSAGEM_SEGUNDO_PLANO, 'CONFIRMACAO_SEGUNDO_PLANO');
    erro.segundoPlano = true;
    concluir(id, erro);
  };
  const esperar = id => {
    if (pendentes.has(id)) return pendentes.get(id).promessa;
    const registro = registros.get(id);
    if (!registro) return Promise.reject(erroConfirmacao('Esta tentativa não está mais disponível. Confira a sincronização e reabra o registro antes de continuar.', 'CONFIRMACAO_EXPIRADA'));
    if (registro.resultado) return Promise.resolve(registro.resultado);
    let resolve, reject;
    const promessa = new Promise((ok, falha) => { resolve = ok; reject = falha; });
    const item = { resolve, reject, promessa };
    pendentes.set(id, item);
    item.timer = setTimer(() => expirou(id), timeout);
    if (conferirEm > 0) item.cedo = setTimer(() => { if (pendentes.get(id) === item) revisaoAgora(id); }, conferirEm);
    return promessa;
  };
  return {
    aguardar(id, antes, depois, { registros: daParte = null } = {}) {
      if (!id) throw new Error('A confirmação precisa de um identificador de operação.');
      // Same operation id = same intention: resume it, never register a second one.
      if (registros.has(id)) return esperar(id);
      // PEND-10: a split recording confirms the records of the request that
      // carries its audit line (G1); the other parts confirm on their own.
      registros.set(id, { mudancas: diferencas(antes, depois).filter(m => mudancaDoRegistro(daParte, m.caminho)) });
      for (const chave of registros.keys()) {
        if (registros.size <= 32) break;
        if (chave !== id && !pendentes.has(chave)) registros.delete(chave);
      }
      return esperar(id);
    },
    retentar: esperar,
    // PEND-12: the queue closed this operation without sending anything (a
    // composition that changed nothing against its base, decisao
    // composicao_sem_mudanca). The form's wait ends at once, saying so, instead
    // of running into the background-send timeout. True when newly concluded.
    concluirSemEnvio(id) {
      const registro = registros.get(id);
      if (!registro || registro.resultado) return false;
      concluir(id, null, { confirmado: true, semAlteracoes: true, semEnvio: true, id });
      return true;
    },
    registrada: id => registros.has(id),
    confirmada: id => !!registros.get(id)?.resultado,
    confirmar(enviado, remoto, recibo = {}) {
      const ids = new Set((enviado?.auditoria || []).map(x => x.id));
      for (const [id, item] of registros) {
        if (!ids.has(id) || item.resultado) continue;
        // PEND-21: a typed receipt already proves the write; the read only refreshes.
        if (!recibo.comprovado && !conferir(item.mudancas, remoto, recibo.aliases || {}, recibo.operacoes || [])) {
          concluir(id, erroConfirmacao('A leitura do servidor não confirmou todos os campos desta alteração. O rascunho foi preservado; confira a sincronização antes de continuar.', 'LEITURA_DIVERGENTE'));
        } else concluir(id, null, { confirmado: true, id, recibo });
      }
    },
    falhar(erro) {
      for (const id of [...pendentes.keys()]) concluir(id, erro);
    },
    get tamanho() { return pendentes.size; },
  };
}
