import {restricaoDaFalha,orientacaoRestricao,regraDaFalha,orientacaoRegra,pedidoJaUtilizado} from './diagnostico-validacao.js';
import {gruposDasOperacoes,GRUPOS_TEMPO_REAL} from './sincronizacao-regras.js';
import {tabelasModulos} from './persistencia-modulos.js';
import {criarLiberacao} from './liberacao-dependentes.js';
export const terminal=i=>['confirmado','substituido','dispensado'].includes(i.estado);
export const requerRevisaoFila=i=>!terminal(i)&&(i.estado.startsWith('bloqueado')||['persistencia_falhou','legado_revisao'].includes(i.estado)||i.proximaTentativa===Number.MAX_SAFE_INTEGER&&!leituraDivergenteComRecibo(i));
// Network/transport failures carry no server verdict, so they never require review.
const NOMES_TRANSPORTE=['AbortError','TimeoutError','NetworkError'];
const redeTypeError=e=>e?.name==='TypeError'&&/fetch|network|load failed|conex/i.test(String(e.message||''));
// Only string codes are SQLSTATE/PostgREST/application codes. DOMException.code
// is a legacy number (TimeoutError=23, AbortError=20), never a SQLSTATE.
const codigoTexto=e=>typeof e?.code==='string'&&e.code?e.code:undefined;
const REGISTRO_INDISPONIVEL=/registro indispon[ií]vel/i;
// PEND-07 `versao`: a missing column, function or table means that this client
// and the database are at different versions. That is a failure of the system,
// not a verdict on the request: the entry pauses and resumes by itself.
// 42883 is also "operator does not exist" and "could not identify an equality
// operator", which depend on the data sent: it is a version failure only when
// the server text says a function is missing (FUNCAO_AUSENTE).
export const CODIGOS_VERSAO_SISTEMA=Object.freeze(['42703','42P01','PGRST202','PGRST204','PGRST205']);
const FUNCAO_AUSENTE=/\bfunction\b.*\bdoes not exist/i;
export function classificarFalha(e){
 const restricao=restricaoDaFalha(e),regra=regraDaFalha(e)?.regra,pedidoUtilizado=pedidoJaUtilizado(e);
 const vistos=new Set(),nomes=new Set(),mensagens=[];let status,codigo,rede=false;
 while(e&&!vistos.has(e)){
  vistos.add(e);status??=e.status;codigo??=codigoTexto(e);nomes.add(e.name);
  if(NOMES_TRANSPORTE.includes(e.name)||redeTypeError(e))rede=true;
  for(const m of [e.message,e.details])if(typeof m==='string')mensagens.push(m);
  e=e.cause;
 }
 status=Number(status);codigo=String(codigo||'TRANSPORTE').slice(0,60);
 const categoria=status===401||['SESSAO_EXPIRADA','SESSAO_AUSENTE','PGRST301','PGRST302','PGRST303'].includes(codigo)||mensagens.some(m=>/JWT expired/i.test(m))?'sessao'
  // PEND-15: a write already made with this request id and another payload.
  // Unknown result, never a refusal (fila-intencoes, registrarFalha).
  :pedidoUtilizado?'pedido_utilizado'
  :status===403||codigo==='42501'?'permissao'
  :codigo.startsWith('PERSISTENCIA')||['QuotaExceededError','InvalidStateError'].some(n=>nomes.has(n))?'armazenamento'
  :codigo==='LEITURA_DIVERGENTE'?'leitura'
  :CODIGOS_VERSAO_SISTEMA.includes(codigo)||codigo==='42883'&&mensagens.some(m=>FUNCAO_AUSENTE.test(m))?'versao'
  :regra==='registro_indisponivel'||codigo==='P0001'&&mensagens.some(m=>REGISTRO_INDISPONIVEL.test(m))?'registro_indisponivel'
  // PEND-07: integrity violations (class 23) are decided by SQLSTATE before the
  // HTTP status. PostgREST answers 23503/23505 with 409, which is not an edit
  // conflict: there are no fields to choose between.
  :['P0001','INTENCAO_SEM_OPERACOES'].includes(codigo)||/^23/.test(codigo)?'validacao'
  :status===409||codigo==='PT409'?'conflito'
  :rede&&!Number.isFinite(status)?'transitoria'
  :[400,404,422].includes(status)||/^(22|23)/.test(codigo)?'validacao':'transitoria';
 // `regra` is a fixed local key (REGRAS_VALIDACAO); server text is never kept.
 return {status:Number.isFinite(status)?status:null,codigo,categoria,...(restricao?{restricao}:{}),...(regra?{regra}:{})};
}
// Only a 500 that carries a real SQLSTATE outside the transient classes
// (connection 08, transaction 25/40, resources 53, lock 55, operator 57, system
// 58, internal XX) may be treated as deterministic once it repeats unchanged for
// long enough. A 500 without SQLSTATE (gateway, auth, empty body) never is.
export const erroServidorDeterministico=(status,codigo)=>status===500&&/^[0-9A-Z]{5}$/.test(String(codigo||''))&&!/^(08|25|40|53|55|57|58|XX)/.test(String(codigo));
// PEND-07: a database timeout answered by the server (statement 57014, lock
// 55P03). Transient, but the same one repeated on the write gets a ceiling.
export const tempoLimiteBanco=(status,codigo)=>Number.isFinite(status)&&['57014','55P03'].includes(String(codigo||''));
// C1 backoff, based on consecutive failures (also before any send).
export const atrasoRetentativa=(falhas,retryAfterMs=0,aleatorio=Math.random)=>
 Math.max(Number(retryAfterMs)||0,Math.min(300000,1000*2**Math.min(Math.max(falhas||0,0),9))*(.5+aleatorio()*.5));
// UI hint only: a long transient streak is late, never a review requirement.
export const itemAtrasado=i=>!terminal(i)&&!requerRevisaoFila(i)&&(i.falhas||0)>=8;
// PEND-04: a write that has a receipt and both comparison snapshots, and whose
// read-back differs, is "written, still checking". It is never parked and never
// asks for review: only the read is repeated, never the write.
export const leituraDivergenteComRecibo=i=>i?.estado==='confirmado_aguardando_leitura'&&!!i.recibo&&
 Array.isArray(i.payload)&&i.payload.length>0&&i.preparado?.antes!=null&&i.preparado?.depois!=null&&
 i.erro?.fase==='releitura'&&i.erro.categoria==='leitura';
// Wait before the next comparison: the usual doubling up to 30 min, then every 6 h.
export const ESPERA_RELEITURA_TETO_MS=1800000,ESPERA_RELEITURA_LONGA_MS=21600000,PISO_RELEITURA_MS=300000;
export function atrasoReleituraDivergente(falhas,aleatorio=Math.random){
 const n=Math.max(Number(falhas)||0,0),base=1000*2**Math.min(n,11);
 return base<ESPERA_RELEITURA_TETO_MS?base*(.5+aleatorio()*.5):n>11?ESPERA_RELEITURA_LONGA_MS:ESPERA_RELEITURA_TETO_MS;
}
// A signal that the server may now show the written value (realtime notice of
// one of the groups this request wrote to, focus, reconnection) may bring that
// wait forward, never below PISO_RELEITURA_MS after the last comparison. Returns
// the new time, or null when nothing changes. Unknown groups match any notice.
// An entry parked by an older client is left to podeRetomarLeituraAutomaticamente.
export function releituraAntecipada(i,agora,grupo=null){
 if(!leituraDivergenteComRecibo(i)||i.leaseAte>agora||!(i.proximaTentativa>agora)||i.proximaTentativa===Number.MAX_SAFE_INTEGER)return null;
 if(grupo){const grupos=gruposDasOperacoes(i.payload);if(grupos&&!grupos.includes(grupo))return null;}
 const quando=Math.max(agora,(i.falhouEm||0)+PISO_RELEITURA_MS);
 return quando<i.proximaTentativa?quando:null;
}
// Before phase tracking, a receipt failure could be mistaken for rejection.
// A previously sent entry without proof remains uncertain, including old queues.
export const revisaoDeRecusa=i=>['bloqueado_conflito','bloqueado_validacao'].includes(i.estado)&&i.erro?.rejeicaoConfirmada!==false&&i.erro?.categoria!=='sessao'&&!(i.enviadoEm&&i.erro&&!Object.hasOwn(i.erro,'rejeicaoConfirmada'));
// PEND-07: the only bloqueado_validacao without an error is a protocol-1 draft
// imported as rejected (fila-intencoes, `legado.rejeitada`); its old message
// was not carried over. Derived, so the stored entry keeps its format.
export const legadoRecusadoSemErro=i=>i?.estado==='bloqueado_validacao'&&!i.erro;
// C1/C5: a transient or session failure without a server refusal may become
// eligible again. Old clients stored 401 as a "confirmed" rejection; a session
// failure is never a business refusal. Leases, receipts and payloads are kept.
export function retomavelTransitoria(i,agora){
 const categoria=i?.erro?.categoria;
 return !!i&&!terminal(i)&&!(i.leaseAte>agora)&&['transitoria','sessao'].includes(categoria)&&
  !['persistencia_falhou','legado_revisao'].includes(i.estado)&&!revisaoDeRecusa(i)&&
  (categoria==='sessao'||i.erro.rejeicaoConfirmada!==true)&&
  // PEND-07: past the timeout ceiling no signal brings the retry forward.
  !i.erro.tempoLimiteRepetido;
}
// Eligible state for a resumed item: same identity, payload, receipt and phase.
export const estadoRetomado=i=>i.estado.startsWith('bloqueado')?i.recibo?'confirmado_aguardando_leitura':i.payload?'resultado_desconhecido':'pendente_local':i.estado;
// PEND-07: pause after a version failure, 1 min doubling up to 30 min. Focus,
// reconnection and the periodic tick do not shorten it (retomavelTransitoria
// ignores this category); a different client version reopens it at once.
export const atrasoFalhaVersao=falhas=>Math.min(1800000,60000*2**Math.min(Math.max((Number(falhas)||1)-1,0),5));
export const pausaDeVersao=i=>!!i&&!terminal(i)&&i.erro?.categoria==='versao'&&!i.estado.startsWith('bloqueado');
// The pause has a way out: a request without a receipt that kept failing with
// the same version code for this long goes back to review as the refusal it
// would have been before this category (registrarFalha, `versaoEsgotada`), so
// it can be redone or discarded and stops holding the same record for good.
export const LIMITE_PAUSA_VERSAO_MS=259200000;
// When the queue opens: (a) an entry paused by a version failure recorded under
// another client version, (b) one that left the pause through the limit above,
// once per other client version, or (c) the same failure parked for review by a
// client from before this category. Id, payload, receipt, original and counters
// are kept; a sent entry still goes through the request lookup before any resend.
export function podeRetomarFalhaVersao(i,versaoAtual,agora){
 if(!i||terminal(i)||i.leaseAte>agora)return false;
 if(i.erro?.categoria==='versao')return pausaDeVersao(i)&&i.proximaTentativa>agora&&i.erro.versaoCliente!==versaoAtual;
 if(i.erro?.versaoEsgotada)return i.estado==='bloqueado_validacao'&&!i.recibo&&i.erro.versaoCliente!==versaoAtual;
 return i.estado==='bloqueado_validacao'&&!i.recibo&&CODIGOS_VERSAO_SISTEMA.includes(i.erro?.codigo);
}
export function marcarRetomadaVersao(i,versaoAtual,agora){
 i.estado=estadoRetomado(i);i.proximaTentativa=agora;i.atualizadoEm=agora;
 const {versaoEsgotada,...erro}=i.erro;
 i.erro={...erro,categoria:'versao',rejeicaoConfirmada:false,versaoCliente:versaoAtual};return i;
}
// PEND-02: a request the server already applied (it has a receipt) stops
// holding later requests of the same unit and its dependents once its own
// read-back ended as divergent, or has no automatic attempt left. They prepare
// against a fresh read and send with their own compare-and-set; this request
// stays pending and keeps its own read-back. While that read-back can still
// match by itself (not finished yet, transient or session failure) it keeps
// holding: a later write of the same field would make it diverge for good.
// Without a receipt nothing changes.
export const reciboLiberaSeguintes=i=>i?.estado==='confirmado_aguardando_leitura'&&!!i.recibo&&
 (i.erro?.codigo==='LEITURA_DIVERGENTE'||i.proximaTentativa===Number.MAX_SAFE_INTEGER&&!['transitoria','sessao'].includes(i.erro?.categoria));
// PEND-10: one evaluation of which waits no longer hold (liberacao-dependentes.js):
// a dependent goes ahead of an entry that never left this device and only waits
// for proven refusals, when both edit the shared record without crossing fields.
export const liberacaoDependentes=(items,agora=Date.now(),opcoes)=>criarLiberacao(items,agora,reciboLiberaSeguintes,opcoes);
// C5: why a non-terminal item is waiting on another one. Follows replacements,
// explicit dependencies and earlier entries of the same unit down to the root.
export function motivoEspera(item,items=[],agora=Date.now(),opcoes){
 if(!item||terminal(item))return null;
 const liberacao=liberacaoDependentes(items,agora,opcoes);
 const porId=new Map(items.map(i=>[i.id,i]));
 const resolver=id=>{let d=porId.get(id);const vistos=new Set();while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}return d||{id,estado:'ausente'};};
 const bloqueios=i=>{
  const deps=(i.escopoArquivos?.dependencias||i.dependencias||i.original?.dependencias||[]).map(resolver);
  const unidade=i.original?.unidade?items.filter(a=>a.ordem<i.ordem&&a.original?.unidade===i.original.unidade):[];
  // PEND-10: an entry it may go ahead of does not hold it; an entry that went
  // ahead of it and is still in flight does.
  const adiantado=liberacao.retidoPor(i);
  return [...deps,...unidade,...(adiantado?[adiantado]:[])].filter(d=>d.estado==='ausente'||!terminal(d)&&!reciboLiberaSeguintes(d)&&d.id!==i.id&&!liberacao.ultrapassa(i,d));
 };
 const direto=bloqueios(item)[0];
 if(!direto)return null;
 let raiz=direto;const vistos=new Set([item.id]);
 while(!vistos.has(raiz.id)){vistos.add(raiz.id);const prox=raiz.estado==='ausente'?null:bloqueios(raiz).find(d=>!vistos.has(d.id));if(!prox)break;raiz=prox;}
 return {tipo:'dependencia',itemId:direto.id,causaRaiz:{itemId:raiz.id,estado:raiz.estado,categoria:raiz.erro?.categoria??null,codigo:raiz.erro?.codigo??null}};
}
// An explicit confirmation click may reopen only the same exhausted client
// request after a transport failure. Existing leases, cooldowns, receipts,
// definitive failures and all other intents retain their original behavior.
const alteracaoCadastro=(i,auditoriaId=null)=>i.original?.modulo==='processos'&&
 i.original?.intencao?.edicoes?.some(a=>a.colecao==='auditoria'&&typeof a.id==='string'&&!!a.id&&
   (auditoriaId===null||a.id===auditoriaId)&&a.antes?.existe===false&&a.depois?.existe===true&&
   a.depois.valor?.id===a.id&&a.depois.valor?.acao==='Cadastro alterado')===true;
export function podeRearmarCadastro(i, auditoriaId, agora){
 const e=i?.erro;
 return typeof auditoriaId==='string'&&!!auditoriaId&&i?.original?.modulo==='processos'&&
  i.estado==='resultado_desconhecido'&&!i.recibo&&!(i.leaseAte>agora)&&
  i.proximaTentativa===Number.MAX_SAFE_INTEGER&&e?.categoria==='transitoria'&&
  e.codigo==='TRANSPORTE'&&e.rejeicaoConfirmada===false&&
  (e.status===null||[408,500,502,503,504].includes(e.status))&&alteracaoCadastro(i,auditoriaId);
}
// Distinguish a failed preparation from a save with no confirmed outcome.
export function falhaPreparacaoSemEnvio(i){
 const e=i?.erro,o=i?.original;
 return !!(i?.estado==='resultado_desconhecido'&&(!i.fase||i.fase==='preparacao')&&
  e?.fase==='preparacao'&&e.codigo==='TRANSPORTE'&&e.categoria==='transitoria'&&
  e.rejeicaoConfirmada===false&&(e.status===null||[408,500,502,503,504].includes(e.status))&&
  o?.preparar===true&&!o.legado&&Array.isArray(o.operacoes)&&o.operacoes.length===0&&
  i.tentativas===0&&i.tentativasTotais===0&&i.payload==null&&i.preparado==null&&
  i.enviadoEm==null&&i.recibo==null&&i.confirmadoEm==null&&i.lidoEm==null);
}
// Only the diagnosed pre-send Cadastro flow needs a progressively longer
// pause. Other modules retain their existing retry and review timing.
export const ciclosBackoffIntencao=i=>falhaPreparacaoSemEnvio(i)&&alteracaoCadastro(i)?i.falhas:i.tentativas;
export const podeVerificarPreparacaoAoReconectar=(i,agora)=>
 falhaPreparacaoSemEnvio(i)&&!i.verificadaAoReconectar&&
 i.original?.intencao?.edicoes?.some(e=>podeRearmarCadastro(i,e.id,agora))===true;
// PEND-01: the server refused the whole client record when the status mirrored
// to the CRM card was not a funnel stage (23514, integracao_crm_cards_status_check).
// With the tolerant trigger the same frozen request is valid, so it is resumed
// when the queue opens: same id and payload, receipt lookup before any resend.
// The marker spends that attempt, once per version of this rule. It is given
// back only when the server proves, by refusing again with the mirror's own
// rule, that the tolerant trigger is not applied yet (recusaEspelhoStatusCrm):
// the item parks again and the next opening of the queue tries once more. So
// the order of publication (client first or SQL first) does not matter and
// there is at most one resend per opening, never a loop. Any other refusal
// keeps the marker and the item stays in review.
// The same mirror undid the record in two other ways, which the tolerant
// trigger also accepts: an empty status (23502, NOT NULL of the card) and a
// user without CRM access (P0001). They carry no local rule name, so they are
// recognised like the unnamed 23514, by the frozen payload.
export const VERSAO_REGRAS_STATUS_CRM=1;
const REGRA_STATUS_CRM='integracao_crm_cards_status_check',CODIGOS_ESPELHO_STATUS_CRM=['23514','23502','P0001'];
// PEND-15: the same mirror P0001 refusal, now with its DETAIL key.
const REGRA_ESPELHO_SEM_PERMISSAO='status_crm_sem_permissao';
// The tolerant trigger still answers P0001 to someone who has CRM access but
// may not edit that card, so this refusal gives the attempt back only for a
// while after the first rearm; the other two cannot happen once it is applied.
export const JANELA_REARME_P0001_MS=604800000;
// Refusals recorded before the rule had a local name carry only the code; they
// are recognised by the frozen payload changing the CRM status of an existing
// record (the mirror runs on update only).
const mudaStatusCrm=op=>op?.table==='integracao_moradores'&&op.key?.colecao==='processos'&&!op.insert&&!op.remove&&!!op.changes?.dados?.requerente&&
 Object.hasOwn(op.changes.dados.requerente,'statusCRM')&&op.changes.dados.requerente.statusCRM!==op.expected?.dados?.requerente?.statusCRM;
export function podeRearmarStatusCrm(i,agora){
 const e=i?.erro;
 return i?.estado==='bloqueado_validacao'&&!i.recibo&&!(i.leaseAte>agora)&&e?.rejeicaoConfirmada===true&&
  Array.isArray(i.payload)&&i.payload.length>0&&
  (e.codigo==='23514'&&e.regra===REGRA_STATUS_CRM||CODIGOS_ESPELHO_STATUS_CRM.includes(e.codigo)&&(!e.regra||e.codigo==='P0001'&&e.regra===REGRA_ESPELHO_SEM_PERMISSAO)&&!e.restricao&&i.original?.modulo==='processos'&&i.payload.some(mudaStatusCrm))&&
  !(Number.isSafeInteger(i.statusCrmRegrasVersao)&&i.statusCrmRegrasVersao>=VERSAO_REGRAS_STATUS_CRM);
}
export function marcarStatusCrmRearmado(i,agora){
 i.estado=estadoRetomado(i);i.statusCrmRegrasVersao=VERSAO_REGRAS_STATUS_CRM;
 if(Number.isFinite(agora)&&!Number.isFinite(i.statusCrmRearmadoEm))i.statusCrmRearmadoEm=agora;
 return i;
}
// PEND-09 (reenvio por versão): the model above for any refusal proven by the
// server on the send, without a receipt. A new build of the app may come with
// the server-side fix that makes the same request valid, so each new build
// gives it one new attempt: same id and payload, receipt lookup first
// (estadoRetomado: resultado_desconhecido). Durable marker `reenvioVersao`
// {versao, reenvios, em}: `versao` is the build that last refused or resent it
// (registrarFalha writes it on every proven validation refusal), so the same
// build never resends it; `reenvios` counts these attempts up to
// LIMITE_REENVIOS_VERSAO, then only the review. Not reached here: what the two
// rules above resend (version pause, CRM status mirror), a conflict (PT409 is
// merged by PEND-11), a request never sent, a legacy draft or a client record
// in its own link repair. Composition (PEND-09, fila) is preferred over this:
// fila-intencoes checks it with the whole queue.
export const LIMITE_REENVIOS_VERSAO=5;
export const reenviosPorVersao=i=>Number.isSafeInteger(i?.reenvioVersao?.reenvios)&&i.reenvioVersao.reenvios>0?i.reenvioVersao.reenvios:0;
// Recusa gravada pelo aplicativo de antes de 12/11/2026: o erro guardava só
// {status, codigo}, sem a regra, a fase nem a marca de recusa comprovada, e a
// fase do item ficava "preparacao" mesmo depois do envio. O pedido saiu do
// aparelho (enviadoEm, tentativas) e o servidor respondeu 400/422: nada foi
// gravado. Nenhuma regra de retomada reconhecia esse formato, então o item
// ficava parado para sempre, mesmo depois de o servidor ser corrigido (caso do
// aparelho com 23514 em processos desde 10/11/2026). 401, 403 e 404 ficam de
// fora: sessão, permissão e registro indisponível não se resolvem reenviando.
export const recusaFormatoAntigo=i=>{
 const e=i?.erro;
 return !!e&&typeof e==='object'&&i.estado==='bloqueado_validacao'&&!i.recibo&&
  !Object.hasOwn(e,'rejeicaoConfirmada')&&!Object.hasOwn(e,'categoria')&&!Object.hasOwn(e,'fase')&&
  [400,422].includes(e.status)&&typeof e.codigo==='string'&&Number.isFinite(i.enviadoEm)&&i.tentativas>=1;
};
export function podeReenviarPorVersao(i,versaoAtual,agora){
 const e=i?.erro,o=i?.original;
 return typeof versaoAtual==='string'&&!!versaoAtual&&i?.estado==='bloqueado_validacao'&&!i.recibo&&!(i.leaseAte>agora)&&
  (recusaFormatoAntigo(i)||revisaoDeRecusa(i)&&e?.rejeicaoConfirmada===true&&(e.fase??i.fase)==='envio')&&Number.isFinite(i.enviadoEm)&&
  Array.isArray(i.payload)&&i.payload.length>0&&!!o&&!o.legado&&
  !['conflito','versao','sessao','permissao','registro_indisponivel'].includes(e.categoria)&&e.codigo!=='PT409'&&!e.versaoEsgotada&&!CODIGOS_VERSAO_SISTEMA.includes(e.codigo)&&
  e.codigo!=='CLIENTE_SEM_VINCULO_CANONICO'&&!i.vinculoCanonicoReavaliado&&!i.vinculoFixadoReavaliado&&
  i.reenvioVersao?.versao!==versaoAtual&&reenviosPorVersao(i)<LIMITE_REENVIOS_VERSAO&&
  !podeRearmarStatusCrm(i,agora)&&!podeRetomarFalhaVersao(i,versaoAtual,agora);
}
export function marcarReenvioVersao(i,versaoAtual,agora){
 i.estado=estadoRetomado(i);i.reenvioVersao={versao:versaoAtual,reenvios:reenviosPorVersao(i)+1,em:agora};
 i.proximaTentativa=agora;i.atualizadoEm=agora;return i;
}
// The live error (its text is never stored) is the status mirror refusing a
// record save: the card's check named by the server, the card's NOT NULL status
// or, inside the window above, the mirror's own permission message. Only a
// request that writes a client record goes through the mirror.
export function recusaEspelhoStatusCrm(e,i,agora){
 if(!Array.isArray(i?.payload)||!i.payload.some(op=>op?.table==='integracao_moradores'))return false;
 const regra=regraDaFalha(e)?.regra;
 if(regra===REGRA_STATUS_CRM)return true;
 if(regra===REGRA_ESPELHO_SEM_PERMISSAO)return !Number.isFinite(i.statusCrmRearmadoEm)||agora-i.statusCrmRearmadoEm<JANELA_REARME_P0001_MS;
 const vistos=new Set();
 while(e&&!vistos.has(e)){
  vistos.add(e);const m=typeof e.message==='string'?e.message:'';
  if(e.code==='23502'&&/null value in column "status" of relation "integracao_crm_cards"/.test(m))return true;
  if(e.code==='P0001'&&/^Status comercial exige permissão no CRM/.test(m))return !Number.isFinite(i.statusCrmRearmadoEm)||agora-i.statusCrmRearmadoEm<JANELA_REARME_P0001_MS;
  e=e.cause;
 }
 return false;
}
// A bounded repair of exhausted read-back only. It cannot prepare or resend a
// payload, waive dependencies, change the original, or accept a divergent read.
export function podeRetomarReleitura(i,agora){
 return i?.estado==='confirmado_aguardando_leitura'&&!!i.recibo&&
  Array.isArray(i.payload)&&i.payload.length>0&&i.proximaTentativa===Number.MAX_SAFE_INTEGER&&
  !(i.leaseAte>agora)&&!i.releituraTemporariaVerificada&&!i.releituraDivergenteVerificada&&
  i.erro?.fase==='releitura'&&i.erro.categoria==='transitoria'&&
  i.erro.codigo==='TRANSPORTE'&&(i.erro.status==null||[408,429,500,502,503,504].includes(i.erro.status));
}
// Some historical receipts exhausted ordinary read-back while fields were
// eventually consistent or a former projection differed. Give only that
// existing receipt one fresh comparison after this repair, never a replay.
export function podeRetomarReleituraDivergente(i,agora){
 return i?.estado==='confirmado_aguardando_leitura'&&!!i.recibo&&
  Array.isArray(i.payload)&&i.payload.length>0&&
  i.preparado?.antes!=null&&i.preparado?.depois!=null&&
  i.proximaTentativa===Number.MAX_SAFE_INTEGER&&!(i.leaseAte>agora)&&!i.releituraDivergenteVerificada&&
  i.erro?.fase==='releitura'&&i.erro.codigo==='LEITURA_DIVERGENTE'&&i.erro.categoria==='leitura';
}
// Comparison rules (field adapters, confirmation and three-way merge) carry a
// version. Bump it whenever those rules change: an entry that exhausted its
// read-back or was blocked before any send under older rules gets exactly one
// new evaluation per version, never a resend and never an automatic acceptance.
// 4 (03/12): PEND-21 recibo tipado comprova; PEND-23 grafias equivalentes do status do CRM.
export const VERSAO_REGRAS_CONFIRMACAO=4;
const regrasAnteriores=v=>!(Number.isSafeInteger(v)&&v>=VERSAO_REGRAS_CONFIRMACAO);
// Form of podeRetomarReleituraDivergente used by the automatic resumption.
// PEND-04: no longer limited to one comparison per rules version. An entry
// parked by an older client is reopened whenever it is found; a new divergence
// is then scheduled by atrasoReleituraDivergente instead of being parked again.
export function podeRetomarReleituraDivergentePorVersao(i,agora){
 return i?.estado==='confirmado_aguardando_leitura'&&!!i.recibo&&
  Array.isArray(i.payload)&&i.payload.length>0&&
  i.preparado?.antes!=null&&i.preparado?.depois!=null&&
  i.proximaTentativa===Number.MAX_SAFE_INTEGER&&!(i.leaseAte>agora)&&
  i.erro?.fase==='releitura'&&i.erro.codigo==='LEITURA_DIVERGENTE'&&i.erro.categoria==='leitura';
}
export function marcarReleituraDivergente(i){i.releituraDivergenteVerificada=true;i.releituraRegrasVersao=VERSAO_REGRAS_CONFIRMACAO;return i;}
// A conflict found by the client while preparing: nothing was fixed, sent or
// acknowledged. Server verdicts (sent payloads) are never included.
export const conflitoPreEnvio=i=>i?.estado==='bloqueado_conflito'&&i.erro?.codigo==='PT409'&&i.erro.fase==='preparacao'&&
 i.original?.preparar===true&&i.payload==null&&i.preparado==null&&i.recibo==null&&i.enviadoEm==null&&i.confirmadoEm==null&&i.lidoEm==null;
// One new preparation per rules version. A conflict that persists is recorded
// again as bloqueado_conflito with the marker set, so it stays in review.
export const podeReprepararConflito=(i,agora)=>conflitoPreEnvio(i)&&!(i.leaseAte>agora)&&regrasAnteriores(i.conflitoRegrasVersao);
export function marcarConflitoRepreparado(i){i.estado='pendente_local';i.fase='preparacao';i.proximaTentativa=0;i.conflitoRegrasVersao=VERSAO_REGRAS_CONFIRMACAO;return i;}
// PEND-11: besides that repair, a conflict found before any send is prepared
// again when the server may have changed the record: a realtime notice of one
// of the groups its collections are stored in, focus or reconnection (no
// group). Never sooner than the floor after the conflict was last found, which
// doubles at each of these preparations, and at most
// LIMITE_REAVALIACOES_CONFLITO times per entry (durable counter
// `conflitoReavaliacoes`); after that only the review. Nothing was ever sent.
export const LIMITE_REAVALIACOES_CONFLITO=5,PISO_REAVALIACAO_CONFLITO_MS=300000;
// Realtime groups of the tables an intention writes to (the audit line is
// always new and never the conflict). null when a collection has no table of
// its own (tabelasModulos): its rows may live in another group, so any notice counts.
export function gruposDaIntencao(edicoes){
 const colecoes=(Array.isArray(edicoes)?edicoes:[]).map(e=>e?.colecao).filter(c=>c!=='auditoria');
 if(!colecoes.length||colecoes.some(c=>typeof c!=='string'||!Object.hasOwn(tabelasModulos,c)))return null;
 return [...new Set(colecoes.flatMap(c=>Object.keys(GRUPOS_TEMPO_REAL).filter(g=>GRUPOS_TEMPO_REAL[g].includes(tabelasModulos[c]))))];
}
const reavaliacoesFeitas=i=>Number.isSafeInteger(i?.conflitoReavaliacoes)&&i.conflitoReavaliacoes>0?i.conflitoReavaliacoes:0;
export function podeReavaliarConflito(i,agora,grupo=null){
 if(!conflitoPreEnvio(i)||i.leaseAte>agora)return false;
 const feitas=reavaliacoesFeitas(i);
 if(feitas>=LIMITE_REAVALIACOES_CONFLITO||agora-(Number(i.falhouEm)||0)<PISO_REAVALIACAO_CONFLITO_MS*2**feitas)return false;
 if(grupo){const grupos=gruposDaIntencao(i.original.intencao?.edicoes);if(grupos&&!grupos.includes(grupo))return false;}
 return true;
}
export function marcarConflitoReavaliado(i){const feitas=reavaliacoesFeitas(i);marcarConflitoRepreparado(i);i.conflitoReavaliacoes=feitas+1;return i;}
export const podeRetomarLeituraAutomaticamente=(i,agora)=>podeRetomarReleitura(i,agora)||podeRetomarReleituraDivergentePorVersao(i,agora);
export function orientacaoPendencia(i){
 if(pausaDeVersao(i))return 'O servidor e este aparelho estão em versões diferentes do sistema (uma coluna ou função ainda não existe de um dos lados). Esta alteração não foi recusada: continua guardada neste aparelho e será enviada sozinha depois da atualização. Se aparecer um aviso de nova versão, atualize o aplicativo; fora isso, nenhuma ação é necessária.';
 if(i.erro?.versaoEsgotada&&i.estado.startsWith('bloqueado')&&!i.recibo)return 'O servidor e este aparelho continuaram em versões diferentes do sistema por vários dias (uma coluna ou função não existe de um dos lados), e esta alteração não pôde ser gravada. Ela continua guardada neste aparelho e deixou de ser reenviada sozinha; só volta a ser tentada quando o aplicativo for atualizado. Informe o suporte. Se preferir, abra a prévia para refazer ou descartar esta alteração; o original continua preservado.';
 if(legadoRecusadoSemErro(i))return 'Este rascunho antigo foi recusado pelo servidor antes da atualização do sistema, e o motivo da recusa não foi guardado. Ele não será reenviado sozinho: revise esta alteração para enviá-la de novo ou descarte-a. O original continua preservado.';
 if(i.erro?.tempoLimiteRepetido)return 'O banco demorou além do limite várias vezes ao gravar esta alteração. Ela continua guardada neste aparelho e ainda não foi confirmada. O sistema tenta de novo sozinho, cerca de uma vez por hora, e o caso aparece no diagnóstico do suporte. Nenhuma revisão é necessária.';
 if(i.erro?.repetida)return 'O servidor devolveu o mesmo erro interno várias vezes ao gravar esta alteração. Ela continua guardada neste aparelho e não foi confirmada. Tente retomar mais tarde; se o erro persistir, informe o suporte antes de descartar.';
 if(i.erro?.codigo==='CLIENTE_SEM_VINCULO_CANONICO')return 'Este cadastro não tem vínculo confirmado no servidor. A alteração não foi enviada nesta tentativa e continua neste aparelho. Confira o cadastro com a equipe autorizada antes de retomar; não crie outra ficha.';
 if(i.erro?.codigo==='CADASTRO_LOCAL_SEM_VINCULO')return 'Este registro foi criado só neste aparelho e ainda não tem identidade no banco compartilhado. Nada foi enviado; o original continua preservado para revisão.';
 if(i.erro?.codigo==='MUNICIPIO_NAO_ENCONTRADO')return 'O município escolhido não existe mais no cadastro atual. Nada foi enviado; revise o município desta alteração.';
 if(i.erro?.codigo==='INTENCAO_SEM_OPERACOES')return 'A preparação não produziu operações de gravação verificáveis. Não há confirmação do servidor para esta alteração; o original permanece preservado para revisão.';
 // PEND-15: not a refusal; the server already holds a write made with this request id.
 if(!i.recibo&&i.erro?.categoria==='pedido_utilizado')return 'O servidor já tem uma gravação feita com este mesmo pedido, mas com conteúdo diferente do que está neste aparelho (por exemplo, enviada antes por outra versão do aplicativo). Isto não é uma recusa: parte do que você alterou pode já estar gravada, e o pedido não é reenviado para não gravar duas vezes. Abra a prévia, compare com os valores atuais e refaça só o que faltar. O original continua preservado.';
 if(!i.recibo&&i.erro?.categoria==='registro_indisponivel')return 'O registro foi apagado ou não está disponível para esta conta. Recrie o registro ou descarte esta alteração; o original continua preservado.';
 if(!i.recibo&&orientacaoRegra(i.erro?.regra))return orientacaoRegra(i.erro.regra)+' O original continua preservado; corrija e confirme somente nesta alteração.';
 // PEND-07: by code, so entries stored as "conflito" by older clients get the same text.
 if(!i.recibo&&i.estado.startsWith('bloqueado')&&i.erro?.codigo==='23505')return 'O banco recusou esta gravação porque já existe outro registro com o mesmo valor único (por exemplo, o mesmo código). Não é um conflito de edição: revise o cadastro e troque o valor repetido. O original continua preservado.';
 if(!i.recibo&&i.estado.startsWith('bloqueado')&&i.erro?.codigo==='23503')return 'O banco recusou esta gravação porque ela cita um registro que não existe mais ou não está disponível (por exemplo, um responsável ou vínculo removido). Revise os vínculos desta alteração. O original continua preservado.';
 if(!i.recibo&&['23514','23P01','P0001'].includes(i.erro?.codigo)&&!orientacaoRestricao(i.erro?.restricao))return 'Este pedido exige revisão. A recusa '+i.erro.codigo+' não identifica a regra ou o campo exato. O original continua preservado.';
 if(falhaPreparacaoSemEnvio(i))return 'O sistema falhou antes de enviar esta alteração. O rascunho continua preservado neste aparelho.';
 if(i.estado==='legado_revisao')return 'O rascunho antigo precisa de análise. Baixe o original preservado; ele não será reenviado automaticamente.';
 const categoria=i.erro?.categoria||classificarFalha({status:i.erro?.status,code:i.erro?.codigo}).categoria;
 if(categoria==='sessao')return 'Entre novamente na mesma conta e retome este pedido. As alterações continuam preservadas.';
 if(categoria==='permissao')return 'Esta conta não tem permissão. Solicite revisão a um perfil autorizado; a regra de acesso continua válida.';
 if(i.estado.startsWith('bloqueado')&&!revisaoDeRecusa(i))return 'A recusa da gravação não foi comprovada. Retome o pedido original para consultar seu recibo.';
 if(categoria==='armazenamento'||i.estado==='persistencia_falhou')return 'O navegador não guardou a alteração. Baixe uma cópia antes de sair e verifique o armazenamento.';
 if(leituraDivergenteComRecibo(i))return 'Esta alteração já foi gravada no servidor e tem recibo. O sistema continua conferindo a leitura sozinho, sem reenviar nada; nenhuma ação é necessária. Se preferir, abra a prévia para comparar os valores atuais.';
 if(i.recibo)return 'A gravação tem recibo. A retomada fará somente a leitura de confirmação. Se os valores atuais divergirem, confira a prévia antes de reconhecê-los; o original será preservado.';
 if(i.estado==='resultado_desconhecido')return 'O resultado ainda é desconhecido. A retomada consultará o recibo antes de repetir o mesmo pedido.';
 // PEND-11: hoisted function declaration below; still has an automatic merge attempt left.
 if(conciliacaoAutomaticaPendente(i,0))return 'Outra pessoa alterou este registro enquanto a sua alteração era enviada. Nada foi gravado por cima. O sistema vai juntar as duas alterações sozinho em instantes, sem perder nenhuma; se as duas mexeram no mesmo campo, esta pendência continua aqui para você escolher o valor.';
 if(categoria==='conflito')return 'Compare a base original, sua alteração e o valor compartilhado antes de escolher.';
 if(categoria==='validacao')return [orientacaoRestricao(i.erro?.restricao),'Revise os campos e vínculos do cadastro. Confirme a correção somente nesta alteração.'].filter(Boolean).join(' ');
 if(itemAtrasado(i))return 'O envio está atrasado por falhas temporárias de conexão. As alterações continuam preservadas e serão tentadas novamente automaticamente.';
 return 'As alterações continuam preservadas; falhas temporárias são tentadas novamente com intervalos crescentes.';
}
// SYNC-M4: uma recusa de conflito comprovada pelo servidor no ENVIO (HTTP 409 /
// PT409 recebido, sem recibo) significa que o registro mudou depois que o
// pedido foi preparado. A fila relê o registro e junta por campo (a mesma
// conciliação da preparação e da revisão manual). Sem conflito de campo, a
// intenção recusada é substituída por um novo pedido (o mesmo caminho de
// "manter minha versão" da revisão); com conflito, falha ou resultado
// inconclusivo, continua em revisão como antes.
// PEND-11: vale para todos os módulos (a junção por campo é a da preparação,
// que já é a mesma para todos) e por até LIMITE_CONCILIACOES_AUTOMATICAS
// tentativas por cadeia de pedidos, com espera crescente entre elas
// (ESPERAS_CONCILIACAO_MS, contada da tentativa anterior). Sem laço: o
// marcador `conciliacaoAutomatica` {em, tentativas} é gravado antes de cada
// tentativa e nunca é removido; o pedido novo criado pela junção herda a
// contagem (`de` = pedido que ele substituiu) e só por isso pode ser juntado de
// novo. Substituição feita pelo usuário na revisão não herda e nunca é juntada
// sozinha. Marcador antigo, só com `em`, vale uma tentativa gasta.
// Fica fora, em revisão: pedido que leva arquivo ou muda a lista de anexos.
export const LIMITE_CONCILIACOES_AUTOMATICAS=3;
export const ESPERAS_CONCILIACAO_MS=Object.freeze([0,60000,300000]);
export const conciliacoesFeitas=i=>{const c=i?.conciliacaoAutomatica;return !c?0:Number.isSafeInteger(c.tentativas)&&c.tentativas>0?c.tentativas:1;};
// PEND-23: a chain that spent its attempts under older comparison rules gets one
// more attempt, at once, under the current rules (marker `regras`, the version
// of its last attempt; `extras`, attempts granted this way). Never a loop: the
// granted attempt records the current version.
const regrasDaConciliacao=i=>Number.isSafeInteger(i?.conciliacaoAutomatica?.regras)?i.conciliacaoAutomatica.regras:0;
export const limiteConciliacoes=i=>LIMITE_CONCILIACOES_AUTOMATICAS+(Number.isSafeInteger(i?.conciliacaoAutomatica?.extras)?i.conciliacaoAutomatica.extras:0);
export const conciliacaoPorRegras=i=>conciliacoesFeitas(i)>=limiteConciliacoes(i)&&regrasDaConciliacao(i)<VERSAO_REGRAS_CONFIRMACAO;
// Momento a partir do qual a próxima tentativa pode ser feita.
export const proximaConciliacao=i=>{const n=conciliacoesFeitas(i);if(!n||conciliacaoPorRegras(i))return 0;return n>=limiteConciliacoes(i)?Number.MAX_SAFE_INTEGER:(Number(i.conciliacaoAutomatica.em)||0)+(ESPERAS_CONCILIACAO_MS[Math.min(n,ESPERAS_CONCILIACAO_MS.length-1)]);};
// Marker of a new attempt, stamped with the current rules.
export function marcadorConciliacao(i,em){
 const c=i?.conciliacaoAutomatica,extra=conciliacaoPorRegras(i);
 return {...c,em,tentativas:conciliacoesFeitas(i)+1,regras:VERSAO_REGRAS_CONFIRMACAO,...(extra?{extras:(Number.isSafeInteger(c?.extras)?c.extras:0)+1}:{})};
}
const idsAnexos=v=>Array.isArray(v?.arquivos)?v.arquivos.map(a=>a?.id).join('|'):'';
// Ainda tem tentativa automática a fazer (agora ou depois da espera).
export function conciliacaoAutomaticaPendente(i,agora){
 const o=i?.original,edicoes=o?.intencao?.edicoes;
 return !!i&&!!o&&i.estado==='bloqueado_conflito'&&i.erro?.codigo==='PT409'&&i.erro.fase==='envio'&&i.erro.rejeicaoConfirmada===true&&revisaoDeRecusa(i)&&
  !i.recibo&&!(i.leaseAte>agora)&&(conciliacoesFeitas(i)<limiteConciliacoes(i)||conciliacaoPorRegras(i))&&!i.vinculoCanonicoReavaliado&&
  (!o.substitui||i.conciliacaoAutomatica?.de===o.substitui)&&!o.legado&&o.preparar===true&&Array.isArray(i.payload)&&i.payload.length>0&&
  Array.isArray(edicoes)&&edicoes.length>0&&
  edicoes.every(e=>e&&typeof e.colecao==='string'&&!!e.colecao&&(e.id===undefined||typeof e.id==='string'&&!!e.id)&&
   // Anexos têm envio e confirmação próprios; ficam na revisão manual.
   idsAnexos(e.antes?.valor)===idsAnexos(e.depois?.valor))&&
  !Object.keys(o.intencao.arquivos||{}).length&&!Object.keys(i.preparado?.sent||{}).length;
}
export const podeConciliarRecusaAutomaticamente=(i,agora)=>conciliacaoAutomaticaPendente(i,agora)&&agora>=proximaConciliacao(i);
