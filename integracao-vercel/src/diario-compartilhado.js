import {vinculoConfirmadoParaRetomada,limitarOperacoesRetomada} from './retomada-vinculo-ficha.js';
import {conflitoReconciliavelPreferencias,escopoPreferencias,provarPreferenciasNoServidor} from './reconciliacao-preferencias.js';
import {conferirRetomadaCrm,elegivelRetomadaCrm} from './retomada-remota-validacao.js';
import {motivoEspera} from './estado-sincronizacao.js';
import {validarVinculoMoradoresDoEnvio,responsaveisIndisponiveis,semResponsaveisIndisponiveis} from './dados-compartilhados.js';
import {provarMetasNoServidor,conflitoReconciliavelMetas} from './reconciliacao-metas.js';
import {ajustarComparacaoFinanceira} from './contrato-financeiro.js';
import {ajustarComparacaoStatusCrm} from './status-crm-equivalente.js';
import {revisaoDeRecusa,classificarFalha,podeConciliarRecusaAutomaticamente} from './estado-sincronizacao.js';
import {releituraAntecipada,leituraDivergenteComRecibo} from './estado-sincronizacao.js';
import {podeReavaliarConflito} from './estado-sincronizacao.js';
export {motivoEspera} from './estado-sincronizacao.js';
import {edicaoDerivada,preservarDerivadasFixadas} from './projecoes-derivadas.js';
import {abrirFilaIntencoes,processarIntencao,lerIntencaoExistente,reconciliarIntencaoMetas,recusadoComReciboConsultavel,checksumIntencao} from './fila-intencoes.js';
import {extrairIntencao,recursosIntencao,aplicarIntencao,semearOriginais,recortarIntencao} from './intencoes-edicao.js';
import {remapearIdentidades} from './aliases-tipados.js';
import {referenciasDaIntencao} from './retencao-historico.js';
import {igualSemantico} from './igualdade-semantica.js';
import {reciboSemGravacao} from './recibo-operacoes.js';
import {alteracoesConfirmadas} from './confirmacao-mutacoes.js';
import {edicaoSomenteLocal} from './intencoes-locais.js';
import {recursosComAnexosMetas} from './anexos-metas-fila.js';
import {arquivosDaIntencao,arquivoEmConflito,conflitoArquivoReconciliavel} from './arquivos-intencoes.js';
import {arquivoPresenteIdentico,confirmarArquivos} from './arquivos-compartilhados.js';
import {bytesGuardados} from './formato-arquivos.js';
import {revisarLeitura,snapshotLeitura,arquivosAtuais} from './revisao-leitura.js';
import {basesDescartadas,edicoesSemBaseDescartada} from './saidas-pendencias.js';
import {composicoesPendentes} from './composicao-intencoes.js';
import {marcaDoPedido} from './saidas-pendencias.js';
import {dividirIntencao,idDaParte,partesDaRecusa} from './divisao-intencoes.js';
import {validarEdicoes,erroValidacaoLocal,resumoValidacao} from './validadores.js';
const terminal=i=>['confirmado','substituido','dispensado'].includes(i.estado);
// SYNC-M12: refused before sending (no receipt) because a responsável is inactive.
const podeEnviarSemResponsaveis=i=>i?.erro?.codigo==='RESPONSAVEL_INDISPONIVEL'&&!i.recibo&&revisaoDeRecusa(i);
const uuidHash=h=>`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
export function criarDiarioCompartilhado({conta,ativo,carregar,preparar,projetarProvaMetas=r=>r,planejarMetas,confirmarEstado=()=>{},enviar,consultarRecibo,confirmar,aceitarLeitura=async()=>{},atualizou,notificar=()=>{},estadoSessao,conferirArquivo=arquivoPresenteIdentico,concluirArquivos=confirmarArquivos,fila=abrirFilaIntencoes()}){
 const canal=typeof BroadcastChannel==='function'?new BroadcastChannel('integracao-diario-v2:'+conta):null;
 if(canal)canal.onmessage=()=>{if(ativo())notificar();};
 const sinalizar=()=>canal?.postMessage({protocolo:2});
 const dono=crypto.randomUUID();let corrente=Promise.resolve(),capturas=Promise.resolve(),items=[],revisao=null;const volateis=new Map(),avisos=[];
 const conferir=()=>{if(!ativo())throw Object.assign(Error('Sessão encerrada.'),{code:'SESSAO_ALTERADA'});};
 const atualizar=async()=>{const novos=await fila.listar(conta);conferir();items=novos;atualizou([...items,...avisos,...[...volateis.values()].map(p=>({id:p.id,original:{modulo:p.modulo,intencao:p.intencao},estado:'persistencia_falhou',tentativas:0}))]);return items;};
 const aliases=()=>Object.assign({},...items.filter(i=>i.recibo).map(i=>i.recibo.aliases||{}));
 // PEND-12: an edit made on top of a request that was later discarded still
 // has the discarded value as its base. Where that alone makes it conflict with
 // `db`, it is read over the base of the discarded request instead (rules in
 // saidas-pendencias.js). The stored original is never rewritten.
 let basesDe=null,basesItems=null;
 const semBaseDescartada=(item,edicoes,db,preparar=x=>x,opcoes)=>{
  if(basesItems!==items){basesItems=items;basesDe=basesDescartadas(items);}
  const alternativa=basesDe(item,opcoes);
  return alternativa?edicoesSemBaseDescartada(preparar(alternativa),edicoes,db,{aliases:aliases()}):edicoes;
 };
 function materializar(remoto){
  let db=structuredClone(remoto);
  const aplicar=(edicoes,item=null)=>{
   if(item)edicoes=semBaseDescartada(item,edicoes,db);
   const r=aplicarIntencao(db,edicoes,{aliases:aliases()});
   // A pending draft is not evidence that a competing value was saved. Keep
   // compatible local fields visible, but use the current server value for
   // conflicting leaves; every original remains available in the review.
   db=r.conflitos.length?aplicarIntencao(db,edicoes,{aliases:aliases(),escolhas:Object.fromEntries(r.conflitos.map(c=>[c.chave,'remoto']))}).dados:r.dados;
  };
  // C4: an entry with a receipt whose read-back diverged stays visible while it
  // waits. Conflicting leaves still show the server value (see `aplicar`), the
  // entry stays pending and nothing here confirms it. Hiding it made the next
  // edit capture the stale value and conflict with the user's own first edit.
  // PEND-02 with PEND-04: that entry no longer holds later requests and never
  // parks. Once a later request that edits the same record is proven on the
  // server (confirmed, or closed as already present), the server read is the
  // truth for that record: showing this entry's edit again would bring back a
  // value the later write undid (server = this edit's base), for as long as its
  // own read-back keeps diverging. Its other records stay visible as above.
  const chave=e=>JSON.stringify([e.colecao,e.id??null]);
  const provados=items.filter(i=>i.estado==='confirmado'||i.estado==='dispensado'&&i.decisao?.tipo==='ja_presente_no_servidor');
  const visiveis=item=>{
   const edicoes=item.original.intencao.edicoes||[];
   if(!provados.length||!leituraDivergenteComRecibo(item))return edicoes;
   const depois=new Set(provados.filter(p=>p.ordem>item.ordem).flatMap(p=>(p.original?.intencao?.edicoes||[]).map(chave)));
   return depois.size?edicoes.filter(e=>!depois.has(chave(e))):edicoes;
  };
  for(const item of items.filter(i=>!terminal(i)))aplicar(visiveis(item),item);
  for(const p of volateis.values())aplicar(p.intencao.edicoes);
  return db;
 }
 // SYNC-M3: an attachment-only meta edit gets its own unit and runs after
 // (apos) the meta's queued data edits; later data edits do not wait on it.
 function payloadDe(edicoes,arquivos,opcoes,id){
  const meta=recursosComAnexosMetas(edicoes,recursosIntencao(edicoes));
  const recursos=[...meta.recursos,...Object.keys(arquivos).map(k=>'arquivo:'+k)];
  const payload={conta,id,unidade:recursos[0]||'auditoria:'+id,recursos,...(meta.apos.length?{apos:meta.apos}:{}),modulo:edicoes.find(e=>e.colecao!=='auditoria')?.colecao||'arquivos',dependencias:opcoes.dependencias||[],referencias:referenciasDaIntencao(edicoes),criadas:edicoes.filter(e=>e.id&&!e.antes.existe).map(e=>e.id),operacoes:opcoes.legado?.operations||[],preparar:!opcoes.legado,base:{},intencao:{edicoes,arquivos},legado:opcoes.legado||null};
  if(opcoes.substituirId)payload.substituirId=opcoes.substituirId;
  if(opcoes.divisao)payload.divisao=opcoes.divisao;
  return payload;
 }
 function adicionar(antes,depois,arquivos={},opcoes={}){
  // Notification retention is local; the encoder never sends these removals.
  // Do not make a new sync entry or dependency out of unsent changes.
  const edicoes=opcoes.edicoes||extrairIntencao(antes,depois).filter(e=>opcoes.legado||opcoes.substituirId||
   !(e.colecao==='notificacoes'&&e.id&&e.antes?.existe===true&&e.antes.valor?.id===e.id&&e.depois?.existe===false));
  const id=opcoes.id||crypto.randomUUID();
  if(!edicoes.length&&!Object.keys(arquivos).length&&!opcoes.legado)return Promise.resolve(null);
  // PEND-13: a screen recording (`validar`) that the database would refuse is
  // refused here, pointing at the field, before anything is stored or split.
  if(opcoes.validar){const problemas=validarEdicoes(edicoes,opcoes.contexto);if(problemas.length)throw erroValidacaoLocal(problemas);}
  // PEND-10: one request per record, except the atomic groups (divisao-intencoes.js).
  // A frozen attempt, a replacement (one for one) and a remote resume never split.
  const partes=opcoes.legado||opcoes.substituirId||opcoes.retomadaRemota||opcoes.edicoes?null:dividirIntencao(edicoes,arquivos);
  if(partes?.length>1){
   const ids=partes.map(p=>opcoes.id?idDaParte(opcoes.id,p):crypto.randomUUID()),origens=ids.filter((_,k)=>!partes[k].aviso);
   // The notice, and a part that cites a record created by an earlier part
   // (p.depende), wait for those parts and are closed with them (origens).
   return Promise.all(partes.map((p,k)=>{const de=p.aviso?origens:(p.depende||[]).map(n=>ids[n]);return adicionar(antes,depois,p.arquivos,{...opcoes,validar:false,id:ids[k],edicoes:p.edicoes,
    dependencias:[...(opcoes.dependencias||[]),...de],
    divisao:{gravacao:ids[0],parte:k+1,partes:partes.length,...(de.length?{origens:de}:{})}});})).then(r=>r[0]);
  }
  const payload=payloadDe(edicoes,arquivos,opcoes,id);
  volateis.set(id,payload);
  // Serialization stays local to this controller; the database also orders other tabs.
  const trabalho=corrente.catch(()=>{}).then(async()=>{let item;try{item=await fila.enfileirar({...payload,retomadaRemota:opcoes.retomadaRemota,compor:opcoes.compor===true});}catch(e){if(opcoes.retomadaRemota||(opcoes.substituirId&&e.code==='REVISAO_NECESSARIA'))volateis.delete(id);throw e;}volateis.delete(id);sinalizar();if(ativo())await atualizar();return item;});corrente=trabalho;return trabalho;
 }
 function adicionarArquivos(db,arquivos){
  const snapshot=structuredClone(arquivos),dados=structuredClone(db);
  const trabalho=capturas.catch(()=>{}).then(async()=>{
   await corrente.catch(()=>{});conferir();await atualizar();
   // PEND-09: an entry archived by a composition no longer answers for its files;
   // the new request does. A version the new request left out of its scope (an
   // attachment removed by the correction) gets its own file-only entry here.
   const responsaveis=items.filter(i=>i.decisao?.tipo!=='composta_em_pedido_novo');
   for(const [id,arquivo] of Object.entries(snapshot)){
    const existe=[...responsaveis.map(i=>arquivosDaIntencao(i,items)),...[...volateis.values()].map(p=>p.intencao.arquivos)].some(a=>a?.[id]?.version&&a[id].version===arquivo.version);
    if(!existe)await adicionar(dados,dados,{[id]:arquivo});
   }
  });capturas=trabalho;return trabalho;
 }
 async function importarLegado(texto){
  if(!texto)return;await fila.preservarLegado(conta,texto);conferir();
  let draft;try{draft=JSON.parse(texto);}catch{throw Error('O rascunho antigo foi preservado, mas precisa de revisão por estar ilegível.');}
  if(!draft.pending&&!draft.attempt)return;
  if(!draft.baseline||!draft.db)throw Error('Rascunho antigo preservado sem base original; exporte para revisão seletiva.');
  const hash=await checksumIntencao(texto);conferir();
  const importar=async(antes,depois,arquivos,opcoes)=>{
   const existente=(await fila.listar(conta)).find(i=>i.id===opcoes.id);conferir();
   if(existente){
    const o=existente.original;
    const a=opcoes.legado;
    const compativel=a?o.preparar===false&&igualSemantico(o.operacoes,a.operations)&&igualSemantico(existente.preparado?.antes,a.before)&&igualSemantico(existente.preparado?.depois,a.after)&&igualSemantico(existente.preparado?.sent||{},a.sent||{}):o.preparar===true&&igualSemantico((o.intencao.edicoes||[]).filter(e=>!edicaoSomenteLocal(e)&&!edicaoDerivada(e)),extrairIntencao(antes,depois))&&igualSemantico(o.intencao.arquivos||{},arquivos);
    if(!compativel)throw Error('A identidade do rascunho já possui outro conteúdo. Original preservado para revisão.');
    return existente;
   }
   return adicionar(antes,depois,arquivos,opcoes);
  };
  if(draft.attempt){
   const a=draft.attempt;if(!a.id||!a.before||!a.after||!Array.isArray(a.operations))throw Error('Tentativa antiga incompleta; original preservado para revisão.');
   if(!a.operations.length){
    // Preserve the raw original; classify only proven absence of business effects.
    // Do not manufacture a volatile, unsendable files intention for presence.
    if(a.confirmacao||Object.keys(a.sent||{}).length||extrairIntencao(a.before,a.after).length)throw Error('Tentativa antiga sem operações válidas. Original preservado para revisão.');
    await fila.classificarLegadoSemEfeito(conta,hash,a.id);conferir();
    await importar(a.after,draft.db,{}, {id:uuidHash(hash)});conferir();await atualizar();return;
   }
   await importar(a.before,a.after,a.sent||{},{id:a.id,legado:a});conferir();
   await importar(a.after,draft.db,{}, {id:uuidHash(hash),dependencias:[a.id]});
  }else await importar(draft.baseline,draft.db,{}, {id:uuidHash(hash)});
  conferir();await atualizar();
 }
 async function migrar(texto){
  try{return await importarLegado(texto);}catch(e){
   if(e.code==='SESSAO_ALTERADA'||e.name==='QuotaExceededError'||e.code?.startsWith('PERSISTENCIA'))throw e;
   if(!texto)throw e;
   // Keep malformed/incomplete originals quarantined; never import a whole snapshot.
   const original=await fila.preservarLegado(conta,texto);conferir();
   // PEND-12: dismissed after its copy was downloaded; the original stays stored.
   if(original.decisao?.tipo==='legado_dispensado_apos_copia'){await atualizar();return;}
   avisos.push({id:'legado:'+original.checksum,estado:'legado_revisao',original:{modulo:'Rascunho antigo',intencao:{edicoes:[]}},motivo:'O original precisa de revisão antes de ser convertido. Baixe a cópia preservada.',tentativas:0});
   await atualizar();
  }
 }
 async function lerItem(item,opcoes){
  conferir();const ler=originais=>remapearIdentidades(originais,aliases()).filter(e=>preservarDerivadasFixadas(item)||!edicaoDerivada(e));
  const edicoes=ler(item.original.intencao.edicoes||[]);
  const remoto=await carregar(edicoes);conferir();return {remoto,edicoes:semBaseDescartada(item,edicoes,remoto.db,ler,opcoes)};
 }
 async function prepararItem(item){
  const {remoto,edicoes}=await lerItem(item);
  // PEND-13: only noted for the diagnostics (rule and field, no values); an
  // entry already stored on this device is never blocked or changed here.
  const validacaoLocal=resumoValidacao(validarEdicoes(edicoes));
  const vinculo=item.vinculoCanonicoReavaliado?vinculoConfirmadoParaRetomada(item,edicoes,remoto):null;
  if(item.vinculoCanonicoReavaliado&&!vinculo)
   throw Object.assign(Error('O vínculo da ficha ainda não pôde ser confirmado no servidor.'),{code:'CLIENTE_SEM_VINCULO_CANONICO',status:422});
  const r=aplicarIntencao(remoto.db,ajustarComparacaoFinanceira(ajustarComparacaoStatusCrm(edicoes),remoto));
  const prova=planejarMetas&&(r.conflitos.length||igualSemantico(recortarIntencao(r.dados,edicoes),recortarIntencao(remoto.db,edicoes)))&&verificarMetas(item,remoto,edicoes);
  if(prova)return {provaEstado:prova,aposConfirmar:()=>confirmarEstado(item,remoto,prova)};
  if(r.conflitos.length)throw Object.assign(Error('Há valores diferentes no servidor. Revise esta alteração.'),{code:'PT409',status:409});
  let pronto=await preparar(remoto,r.dados,arquivosDaIntencao(item,items));conferir();
  if(vinculo)pronto=limitarOperacoesRetomada(item,pronto,vinculo);
  // Nothing to write and no file involved: if every edited record, after the
  // merge, is what this fresh read already returns (same confirmation contract,
  // no payload), the request is closed as already present instead of parking as
  // "no operations". Any strict difference keeps the previous review path.
  const semArquivos=x=>!Object.keys(x||{}).length;
  if(Array.isArray(pronto?.operacoes)&&!pronto.operacoes.length&&semArquivos(pronto.sent)&&semArquivos(pronto.identicos)&&semArquivos(arquivosDaIntencao(item,items))){
   const gravaveis=edicoes.filter(e=>!edicaoSomenteLocal(e)&&!edicaoDerivada(e));
   if(alteracoesConfirmadas(recortarIntencao(remoto.db,gravaveis),recortarIntencao(r.dados,gravaveis),remoto.db,{},[]))
    return {...pronto,jaPresente:{tipo:'ja_presente_no_servidor',checksum:item.checksum}};
  }
  // Not enumerable: the prepared result is cloned into the journal when fixed.
  return Object.defineProperty({...pronto,antes:recortarIntencao(remoto.db,edicoes),depois:recortarIntencao(r.dados,edicoes),...(validacaoLocal.length?{validacaoLocal}:{})},'aposDispensar',{value:()=>encerrarArquivos(pronto.sent,remoto)});
 }
 // The request is already closed durably. Consuming the same version from the
 // auxiliary file queue revalidates it against this read; a failure only
 // leaves that entry for the normal recovery on the next pass.
 const encerrarArquivos=async(sent,remoto)=>{try{await concluirArquivos(sent||{},remoto.base||{});}catch{/* kept for recovery */}};
 // A refused single-file conflict is closed only when the current row and the
 // stored bytes are exactly what this request tried to write.
 async function provarArquivoPresente(item){
  if(!arquivoEmConflito(item))return null;
  const [id,arquivo]=Object.entries(item.original.intencao.arquivos)[0],dados=item.payload[0].changes.dados;
  const {remoto}=await lerItem(item);
  const guardados=bytesGuardados(dados,arquivo.value);
  if(!guardados||!await conferirArquivo(remoto.base?.integracao_arquivos,id,dados,guardados))return null;
  conferir();
  return {prova:{tipo:'arquivo_ja_presente_no_servidor',id,version:arquivo.version,dados:structuredClone(dados)},aposConfirmar:()=>encerrarArquivos({[id]:arquivo},remoto)};
 }
 function verificarMetas(item,remoto,edicoes){
  try{return provarMetasNoServidor(item,edicoes,projetarProvaMetas(remoto,edicoes),items,planejarMetas);}catch{return null;}
 }
 // SYNC-M4, PEND-11: after a conflict refused by the server on send, reread the
 // record and merge by field. Order of guards: durable marker of the attempt
 // first (it counts the attempts and holds the wait between them); then the
 // receipt lookup of the refused request (only an explicit null proves it wrote
 // nothing); then the same field merge used by preparation, over the base of a
 // discarded request where the preparation used it (PEND-12). A clean merge
 // replaces the refused request through the review path (`substituirId`) and the
 // new request inherits the count; a merge that leaves nothing to write closes
 // it as already on the server; anything else leaves it in review exactly as
 // before. Every pass looks at every refused conflict that still has an attempt
 // due, in any module: the ceiling is the marker, not the pass.
 async function conciliarRecusas(validar,verificar){
  const sessaoUtilizavel=()=>typeof estadoSessao!=='function'||['valida','renovando'].includes(estadoSessao());
  const candidatos=items.filter(i=>podeConciliarRecusaAutomaticamente(i,Date.now())).map(i=>i.id);
  let total=0;
  for(const id of candidatos){
   conferir();if(!sessaoUtilizavel())break;
   try{
    await validar();conferir();verificar();
    const item=await fila.marcarConciliacaoAutomatica?.(conta,id);conferir();verificar();
    if(!item)continue;
    const ausencia=await consultarRecibo(item);
    if(ausencia!==null)continue;
    conferir();verificar();
    const {remoto,edicoes}=await lerItem(item,{recusado:true}),r=aplicarIntencao(remoto.db,ajustarComparacaoFinanceira(ajustarComparacaoStatusCrm(edicoes),remoto));
    if(r.conflitos.length)continue;
    await validar();conferir();verificar();
    if(!extrairIntencao(remoto.db,r.dados).length){
     if(await fila.encerrarConciliadaJaPresente?.(conta,id,{ausencia,em:item.conciliacaoAutomatica.em}))total++;
     conferir();continue;
    }
    const novo=await adicionar(remoto.db,r.dados,{},{substituirId:id});conferir();verificar();
    if(novo)await fila.herdarConciliacaoAutomatica?.(conta,novo.id);
    conferir();total++;
   }catch(e){if(e.code==='SESSAO_ALTERADA')throw e;/* stays in review */}
  }
  if(candidatos.length){await atualizar();if(total)sinalizar();}
  return total;
 }
 // Fase 3 (parte 2): an old refused request that joins several records (from
 // before PEND-10) is split once, by the same rules as a new recording
 // (partesDaRecusa). Only the request lookup's explicit JSON null, asked after
 // the marker of the request was taken, lets the queue split it; the queue
 // checks the marker again inside its transaction. A receipt, a refused lookup
 // or a malformed answer leaves it as it is; each request is asked once per
 // opened journal while it stays the same, and a missing answer (network or
 // session) is asked again on a later pass, at most once a minute.
 // Read-only on the server, and a failure here never fails the pass.
 const recusasNaoDivisiveis=new Set();let divisaoApos=0;
 async function dividirRecusasAntigas(validar,verificar){
  if(typeof fila.dividirRecusada!=='function'||Date.now()<divisaoApos)return;
  const candidatos=items.filter(i=>!recusasNaoDivisiveis.has(i.id+'|'+marcaDoPedido(i))&&partesDaRecusa(i,Date.now()));
  let total=0;
  for(const item of candidatos){
   conferir();if(typeof estadoSessao==='function'&&!['valida','renovando'].includes(estadoSessao()))break;
   const visto=marcaDoPedido(item),chave=item.id+'|'+visto;
   try{
    const partes=partesDaRecusa(item,Date.now());if(!partes)continue;
    await validar();conferir();verificar();
    const ausencia=await consultarRecibo(item);conferir();verificar();
    if(ausencia!==null){recusasNaoDivisiveis.add(chave);continue;}
    const ids=partes.map(p=>idDaParte(item.id,p)),origens=ids.filter((_,k)=>!partes[k].aviso);
    const payloads=partes.map((p,k)=>{const de=p.aviso?origens:(p.depende||[]).map(n=>ids[n]);
     return payloadDe(p.edicoes,p.arquivos,{dependencias:de,divisao:{gravacao:ids[0],parte:k+1,partes:partes.length,dividida:item.id,...(de.length?{origens:de}:{})}},ids[k]);});
    if(await fila.dividirRecusada(conta,item.id,{partes:payloads,ausencia,visto}))total++;
    else recusasNaoDivisiveis.add(chave);
    conferir();
   }catch(e){
    if(e.code==='SESSAO_ALTERADA')throw e;
    if(['transitoria','sessao'].includes(classificarFalha(e).categoria)){divisaoApos=Date.now()+60000;break;}
    recusasNaoDivisiveis.add(chave);
   }
  }
  if(total){await atualizar();sinalizar();}
 }
 // PEND-03: once per opened journal, ask the server about each entry that holds
 // a local receipt for an empty batch (reciboSemGravacao). Only the lookup's
 // explicit JSON null closes it, as dispensed. A receipt found, a refused lookup
 // or no answer leaves the entry exactly as it is; only a missing answer
 // (network/session) is asked again, at most every 2 minutes. Read-only on the
 // server, and a failure here never fails the pass.
 const semGravacaoConsultados=new Set();let semGravacaoApos=0;
 async function encerrarRecibosSemGravacao(validar,verificar){
  const candidatos=items.filter(i=>reciboSemGravacao(i)&&!semGravacaoConsultados.has(i.id));
  if(!candidatos.length||Date.now()<semGravacaoApos||typeof fila.dispensarReciboSemGravacao!=='function')return;
  let total=0;
  for(const item of candidatos){
   conferir();if(typeof estadoSessao==='function'&&!['valida','renovando'].includes(estadoSessao()))break;
   try{
    await validar();conferir();verificar();
    const recibo=await consultarRecibo(item);conferir();verificar();
    if(recibo===null&&await fila.dispensarReciboSemGravacao(conta,item.id,recibo))total++;
    conferir();semGravacaoConsultados.add(item.id);
   }catch(e){
    if(e.code==='SESSAO_ALTERADA')throw e;
    if(['transitoria','sessao'].includes(classificarFalha(e).categoria)){semGravacaoApos=Date.now()+120000;break;}
    semGravacaoConsultados.add(item.id);
   }
  }
  if(total){await atualizar();sinalizar();}
 }
 // PEND-09: a refused request followed by a newer edit of the same record that
 // never left this device is composed with it into one new request (rules in
 // composicao-intencoes.js; the queue decides inside its own transaction). A
 // refused request that reached the server is archived only after the request
 // lookup, asked here, answers its explicit JSON null. Each request is asked
 // once per opened journal while it stays as it is (marcaDoPedido): a receipt,
 // a refused lookup or a malformed answer leaves everything untouched; only a
 // missing answer (network/session) is asked again, at most once a minute (the
 // next 120 s tick, focus or reconnection finds the pause already over).
 // The composed entries become terminal, so the same composition cannot repeat.
 // Read-only on the server, and a failure here never fails the pass.
 const ESPERA_CONSULTA_COMPOSICAO_MS=60000,pedidosSemGravacao=new Map();let composicaoApos=0;
 async function comporRecusas(validar,verificar){
  if(typeof fila.compor!=='function'||Date.now()<composicaoApos)return;
  let total=0,planos=[];
  try{planos=composicoesPendentes(items,Date.now());}catch{/* an unreadable entry never fails the pass */}
  for(const plano of planos){
   conferir();if(typeof estadoSessao==='function'&&!['valida','renovando'].includes(estadoSessao()))break;
   const ausencias={};
   try{
    for(const pedido of plano.consultas){
     const visto=marcaDoPedido(pedido),chave=pedido.id+'|'+visto;
     if(!pedidosSemGravacao.has(chave)){
      let ausente=false;
      try{await validar();conferir();verificar();ausente=await consultarRecibo(pedido)===null;}
      catch(e){if(e.code==='SESSAO_ALTERADA'||['transitoria','sessao'].includes(classificarFalha(e).categoria))throw e;}
      conferir();verificar();pedidosSemGravacao.set(chave,ausente);
     }
     if(pedidosSemGravacao.get(chave))ausencias[pedido.id]={ausencia:null,visto};
    }
    if(plano.consultas.every(p=>ausencias[p.id])&&await fila.compor(conta,plano.alvo.id,{ausencias}))total++;
    conferir();
   }catch(e){
    if(e.code==='SESSAO_ALTERADA')throw e;
    if(['transitoria','sessao'].includes(classificarFalha(e).categoria)){composicaoApos=Date.now()+ESPERA_CONSULTA_COMPOSICAO_MS;break;}
   }
  }
  if(total){await atualizar();sinalizar();}
 }
 async function executar({id=null,validar=async()=>{},verificar=()=>{}}={}){
  await capturas.catch(()=>{});await corrente.catch(()=>{});conferir();await atualizar();
  if(!id)await encerrarRecibosSemGravacao(validar,verificar);
  if(!id)await dividirRecusasAntigas(validar,verificar);
  if(!id)await comporRecusas(validar,verificar);
  // Bound each pass; a later pass resumes independently ready entries.
  const limite=id?1:items.filter(i=>!terminal(i)).length;
  const tentados=[];
  if(!id){
   // Read-only blocked conflicts first, so their dependent requests can then be
   // evaluated in order. No repeated queries for the same item within the pass.
   const lidos=[];
   for(let n=0;n<limite&&items.some(i=>!lidos.includes(i.id)&&(planejarMetas&&conflitoReconciliavelMetas(i,Date.now())||conflitoArquivoReconciliavel(i,Date.now())||conflitoReconciliavelPreferencias(i,Date.now())||recusadoComReciboConsultavel(i,Date.now())));n++){
    const resultado=await reconciliarIntencaoMetas(fila,{conta,dono,estadoSessao,ignorarIds:lidos,aoReservar:id=>lidos.push(id),sessaoAtual:()=>{verificar();return ativo();},consultarRecibo:async item=>{await validar();conferir();verificar();return consultarRecibo(item);},reler:async item=>{
     const {remoto}=await lerItem(item);conferir();verificar();await confirmar(item,remoto);conferir();verificar();
    },provar:async item=>{
     if(escopoPreferencias(item)){
      await validar();conferir();
      const {remoto,edicoes}=await lerItem(item);
      const prova=provarPreferenciasNoServidor(item,edicoes,remoto);
      if(prova)return {prova,aposConfirmar:()=>confirmarEstado(item,remoto,{...prova,depois:recortarIntencao(remoto.db,edicoes),operacoes:item.payload})};
     }
     if(arquivoEmConflito(item))return provarArquivoPresente(item);
     if(!planejarMetas)return null;
     const {remoto,edicoes}=await lerItem(item);
     const prova=verificarMetas(item,remoto,edicoes);
     return prova&&{prova,aposConfirmar:()=>confirmarEstado(item,remoto,prova)};
    }});
    if(resultado===null)break;
    await atualizar();if(resultado)sinalizar();
   }
  }

  for(let n=0;n<limite;n++){
   conferir();let resultado;
   try{resultado=await processarIntencao(fila,{conta,dono,estadoSessao,somenteId:id,ignorarIds:tentados,aoReservar:pedido=>tentados.push(pedido),sessaoAtual:()=>{verificar();return ativo();},preparar:async item=>{await validar();verificar();return prepararItem(item);},consultarRecibo:async item=>{await validar();verificar();return consultarRecibo(item);},provarEstado:planejarMetas?async item=>{
    const {remoto,edicoes}=await lerItem(item);
    const prova=verificarMetas(item,remoto,edicoes);
    return prova&&{prova,aposConfirmar:()=>confirmarEstado(item,remoto,prova)};
   }:undefined,validarEnvio:item=>validarVinculoMoradoresDoEnvio(item.payload,item.preparado?.depois),enviar:async item=>{await validar();verificar();return enviar(item.payload,item.pedido,item.preparado.depois);},reler:async item=>{
    await validar();verificar();
    const {remoto}=await lerItem(item);conferir();await confirmar(item,remoto);conferir();
   }});}catch(e){
    if(e.code==='SESSAO_ALTERADA')throw e;
    // C1/C2: a session failure is not about this item. Abort the pass without
    // reserving or preparing others; it resumes after a valid session.
    if(classificarFalha(e).categoria==='sessao'){await atualizar();break;}
    resultado=true;
   }
   await atualizar();if(!resultado)break;sinalizar();
  }
  if(!id)await conciliarRecusas(validar,verificar);
  return items;
 }
 async function consultarExistente(id,{modo='consulta',validar=async()=>{},verificar=()=>{}}={}){
  await capturas.catch(()=>{});await corrente.catch(()=>{});conferir();verificar();await atualizar();
  try{return await lerIntencaoExistente(fila,{conta,dono,estadoSessao,id,modo,sessaoAtual:()=>{verificar();return ativo();},consultarRecibo:async item=>{await validar();verificar();return consultarRecibo(item);},reler:async item=>{
   await validar();verificar();const {remoto}=await lerItem(item);conferir();verificar();await confirmar(item,remoto);conferir();verificar();
  }});}finally{if(ativo()){await atualizar();sinalizar();}}
 }
 async function previa(id){
  await corrente.catch(()=>{});if(avisos.some(a=>a.id===id)){const a=avisos.find(a=>a.id===id);return {id,item:a,conflitos:[],edicoes:[],dados:{},somenteExportar:true};}if(volateis.has(id)){const p=volateis.get(id);await fila.enfileirar(p);volateis.delete(id);}await atualizar();const item=items.find(i=>i.id===id);if(!item)throw Object.assign(Error('Item não está disponível nesta conta. Atualize a lista de pendências.'),{code:'REVISAO_NECESSARIA'});if(terminal(item)){if(revisao?.id===id)revisao=null;return null;}
  const {remoto,edicoes}=await lerItem(item);
  // Fixed payloads retain their original review, including the explicit option
  // to recognize current values after a receipt. Never rewrite a sent request.
  const r=aplicarIntencao(remoto.db,edicoes,{preservarDerivadas:preservarDerivadasFixadas(item)});
  const leitura=await revisarLeitura(item,remoto);conferir();
  revisao={id,item,remoto:remoto.db,edicoes,conflitos:r.conflitos,leitura,snapshot:snapshotLeitura(item,remoto,edicoes)};
  // SYNC-M12: who blocks this edit, so the review can offer to send without them.
  const indisponiveis=podeEnviarSemResponsaveis(item)&&!r.conflitos.length?responsaveisIndisponiveis(remoto.db,r.dados,remoto):[];
  return {...revisao,dados:r.dados,responsaveisIndisponiveis:indisponiveis};
 }
 async function retomarRecusaCrm({pedido,revisao:revisaoSolicitada,validar,verificar}){
  await capturas;await corrente;conferir();verificar();await atualizar();verificar();
  const item=items.find(i=>i.id===pedido),alvo={conta,pedido,revisao:revisaoSolicitada};
  if(!elegivelRetomadaCrm(item,alvo)||motivoEspera(item,items))return null;
  let leitura=null;
  const resposta=await conferirRetomadaCrm({item,alvo,consultarRecibo,revalidar:validar,verificar,reler:async()=>{
   leitura=await lerItem(item);
   // A remapped ID is a distinct recovery target and must be reviewed locally.
   if(!igualSemantico(leitura.edicoes,item.original.intencao.edicoes))return null;
   const {db}=leitura.remoto;
   const e=leitura.edicoes.find(x=>x.colecao==='processos'),l=leitura.edicoes.find(x=>x.colecao==='auditoria');
   if(!Array.isArray(db.processos)||!Array.isArray(db.auditoria))return null;
   return {cadastro:db.processos.find(x=>x.id===e.id),auditoria:db.auditoria.find(x=>x.id===l.id)??null};
  }});
  if(resposta.codigo!=='PREVIA_VALIDADA')return null;
  const {remoto,edicoes}=leitura;
  const proposta=aplicarIntencao(remoto.db,edicoes);
  if(proposta.conflitos.length||extrairIntencao(remoto.db,proposta.dados).length!==2)return null;
  await validar();verificar();
  if(await consultarRecibo(item)!==null)return null;
  await validar();verificar();conferir();
  return adicionar(remoto.db,proposta.dados,{},{substituirId:pedido,retomadaRemota:{revisao:revisaoSolicitada,verificar}});
 }
 async function reconhecerLeitura(id){
  if(!revisao||revisao.id!==id||!revisao.item.recibo)throw Error('Abra a prévia de uma gravação com recibo antes de reconhecer os valores atuais.');
  const mostrada=revisao;await atualizar();
  const atual=items.find(i=>i.id===id);
  if(!atual||atual.estado!=='confirmado_aguardando_leitura'||!igualSemantico(atual.recibo,mostrada.item.recibo))throw Object.assign(Error('A pendência mudou. Abra novamente a prévia.'),{code:'REVISAO_NECESSARIA'});
  const {remoto,edicoes}=await lerItem(atual),snapshot=snapshotLeitura(atual,remoto,edicoes);
  if(!igualSemantico(snapshot,mostrada.snapshot))throw Error('Os dados ou arquivos mudaram. Abra novamente a prévia e confira os valores.');
  // This is an explicit local decision after a durable receipt, never a new
  // write and never automatic proof that the original value is still current.
  // Archive first. If cache persistence fails, the original file remains queued
  // and can be reconciled on reload from this durable, auditable decision.
  await fila.aceitarLeituraAtual(conta,id,{arquivosAtual:snapshot.arquivos});conferir();
  await aceitarLeitura(atual,remoto);conferir();
  if(revisao===mostrada)revisao=null;sinalizar();await atualizar();
 }
 async function resolver(id,escolhas,{semResponsaveis=false}={}){
  if(!revisao||revisao.id!==id)throw Error('Abra a prévia da pendência antes de confirmar.');
  const mostrada=revisao;
  if(semResponsaveis&&!podeEnviarSemResponsaveis(mostrada.item))throw Object.assign(Error('Esta pendência não foi recusada por responsável inativo. Abra novamente a prévia.'),{code:'REVISAO_NECESSARIA'});
  // Background processing may have finished while this preview remained open.
  // A blocked decision still requires its original checks, never an implicit
  // acceptance of another tab's resolution.
  const retentativa=!revisaoDeRecusa(mostrada.item);
  const encerrarConcluida=async()=>{
   await atualizar();const atual=items.find(i=>i.id===id);
   if(atual&&terminal(atual)){if(revisao===mostrada)revisao=null;return true;}
   return false;
  };
  if(retentativa&&await encerrarConcluida())return;
  if(retentativa&&mostrada.item.estado.startsWith('bloqueado')&&!mostrada.item.recibo){
   await fila.retomar(conta,id);if(revisao===mostrada)revisao=null;await atualizar();return;
  }
  const {remoto}=await lerItem(mostrada.item);
  // The same send can complete while the remote read is in flight. Its own
  // confirmed value must not look like a new conflict in this stale preview.
  if(retentativa&&await encerrarConcluida())return;
  if(!igualSemantico(recortarIntencao(remoto.db,mostrada.edicoes,{preservarDerivadas:preservarDerivadasFixadas(mostrada.item)}),recortarIntencao(mostrada.remoto,mostrada.edicoes,{preservarDerivadas:preservarDerivadasFixadas(mostrada.item)})))throw Error('Os dados mudaram. Abra novamente a prévia e confira os valores.');
  if(mostrada.item.recibo&&!Object.keys(escolhas).length){await fila.retomar(conta,id);if(revisao===mostrada)revisao=null;await atualizar();return;}
  const r=aplicarIntencao(remoto.db,mostrada.edicoes,{escolhas,preservarDerivadas:preservarDerivadasFixadas(mostrada.item)});if(r.conflitos.length)throw Error('Escolha todos os valores em conflito.');
  if(mostrada.item.recibo&&mostrada.conflitos.length){
   if(!igualSemantico(r.dados,remoto.db))throw Error('Esta gravação já tem recibo. Reconheça o valor atual compartilhado e depois abra o registro para fazer uma nova edição.');
   return reconhecerLeitura(id);
  }
  if(!revisaoDeRecusa(mostrada.item)){
   // Unknown writes and receipts are never replaced with a new request.
   await fila.retomar(conta,id);if(revisao===mostrada)revisao=null;await atualizar();return;
  }
  let dados=r.dados;
  if(semResponsaveis){
   // A new request without the inactive assignments; the original stays archived.
   const ajuste=semResponsaveisIndisponiveis(remoto.db,r.dados,remoto);
   if(!ajuste.removidos.length)throw Object.assign(Error('O responsável voltou a ficar ativo. Abra novamente a prévia e confirme a retomada.'),{code:'REVISAO_NECESSARIA'});
   dados=ajuste.dados;
  }
  let edicoes=extrairIntencao(remoto.db,dados);
  const arquivos=arquivosDaIntencao(mostrada.item,items);
  if(mostrada.item.erro?.codigo==='PT409'&&Object.keys(arquivos).length){
   // "Keep my version" after a refused file conflict: the replacement is based
   // on the server pointer shown in the preview, so it can replace exactly that
   // pointer. The server compare-and-set still refuses any later change.
   if(!igualSemantico(arquivosAtuais(mostrada.item,remoto),mostrada.snapshot?.arquivos))throw Error('Os dados ou arquivos mudaram. Abra novamente a prévia e confira os valores.');
   const linhas=remoto.base?.integracao_arquivos||[];
   // Only pointers the preview actually displayed may be rebased; any other
   // file keeps its original base, which the server still refuses if stale.
   const exibidos=mostrada.snapshot?.arquivos||{};
   for(const [arquivoId,arquivo] of Object.entries(arquivos))if(Object.hasOwn(exibidos,arquivoId))arquivo.expected=structuredClone(linhas.find(l=>l.registro_id===arquivoId)?.dados??null);
  }
  // Explicitly accepting the server still leaves an auditable no-op replacement.
  if(!edicoes.length&&!Object.keys(arquivos).length){await fila.aceitarRemoto(conta,id);revisao=null;await atualizar();return;}
  await adicionar(remoto.db,dados,arquivos,{substituirId:id});revisao=null;await atualizar();
 }
 // PEND-12: closes a pending request that provably wrote nothing, as the user's
 // discard or as "Arquivar com cópia" (rules in saidas-pendencias.js; the queue
 // decides, with its own clock and inside its transaction). A request that never
 // left the device is closed without any network call and without an open
 // preview. Any other one is closed only after the request lookup, asked here
 // and now, answers its explicit JSON null; a receipt, no answer or a send made
 // in between leaves the entry untouched. `baixarCopia` runs before anything is
 // closed and must resolve to true (the copy was handed to the user). No server
 // read is made here: the edits of the closed request leave the screen with the
 // next materialization. A request that carries a file never takes this path.
 async function encerrarSemGravar(id,saida,baixarCopia=null){
  await corrente.catch(()=>{});conferir();
  if(typeof fila.provaSemGravacao!=='function')throw Error('Abra a prévia de uma tentativa recusada antes de descartá-la.');
  const {item,prova,visto}=await fila.provaSemGravacao(conta,id,{saida});conferir();
  if(!prova)throw Object.assign(Error(saida==='descarte'?'Esta alteração não pode ser descartada agora: ela pode já ter sido gravada, estar sendo enviada, ter o resultado do envio ainda desconhecido ou levar um arquivo. Nada foi alterado.':'Esta pendência ainda não pode ser arquivada com cópia. Nada foi alterado.'),{code:'REVISAO_NECESSARIA'});
  if(baixarCopia){
   const baixada=await baixarCopia(item);conferir();
   if(baixada!==true)throw Object.assign(Error('A cópia não foi baixada. Nada foi arquivado.'),{code:'REVISAO_NECESSARIA'});
  }
  let ausencia;
  if(prova==='consulta_pedido'){
   try{ausencia=await consultarRecibo(item);}catch(e){
    if(e.code==='SESSAO_ALTERADA')throw e;
    throw Object.assign(Error('Sem resposta do servidor: não foi possível comprovar que nada foi gravado. A alteração continua guardada neste aparelho.',{cause:e}),{code:'RECIBO_INCONCLUSIVO'});
   }
   conferir();
   if(ausencia&&typeof ausencia==='object')throw Object.assign(Error('O servidor informou que esta alteração foi gravada. Ela não foi descartada; retome o pedido para concluir a conferência.'),{code:'REVISAO_NECESSARIA'});
   if(ausencia!==null)throw Object.assign(Error('A consulta do pedido não foi concluída. A alteração continua guardada neste aparelho.'),{code:'RECIBO_INCONCLUSIVO'});
  }
  const encerrado=await fila.encerrarSemGravacao(conta,id,{saida,ausencia,visto,copiaBaixada:!!baixarCopia});conferir();
  if(revisao?.id===id)revisao=null;sinalizar();await atualizar();return encerrado;
 }
 // "Arquivar com cópia", for a request pending for DIAS_ARQUIVAR_COM_COPIA days
 // or more: the copy first, then the same proof, then closed as dispensed.
 async function arquivarComCopia(id,{baixarCopia}={}){
  if(typeof baixarCopia!=='function')throw Error('Baixe a cópia de recuperação antes de arquivar esta pendência.');
  return encerrarSemGravar(id,'arquivar_com_copia',baixarCopia);
 }
 async function descartar(id,{daLista=false}={}){
  // PEND-12: outside the review of a proven refusal (below, unchanged), the
  // discard needs its own proof that nothing was written. The list's button
  // (daLista) always takes this path, even with the preview of this item open:
  // its confirmation promises the request lookup (saidas-lista-pendencias.js).
  if(daLista||!revisao||revisao.id!==id||!revisaoDeRecusa(revisao.item))return encerrarSemGravar(id,'descarte');
  const item=revisao.item,{remoto}=await lerItem(item),arquivos=arquivosDaIntencao(item,items);
  conferir();await fila.aceitarRemoto(conta,id);conferir();
  await aceitarLeitura({...item,preparado:{...item.preparado,sent:arquivos}},remoto);conferir();
  revisao=null;sinalizar();await atualizar();
 }
 // PEND-12: way out of the old-draft notice (`legado_revisao`). `baixarCopia`
 // hands the preserved original to the user and must resolve to true; only then
 // is the decision recorded on that original and the notice removed, here and
 // on the next openings. Nothing is erased and nothing is sent.
 async function dispensarLegado(id,{baixarCopia}={}){
  const aviso=avisos.find(a=>a.id===id&&a.estado==='legado_revisao');
  if(!aviso)throw Object.assign(Error('Este aviso não está mais na lista. Atualize as pendências.'),{code:'REVISAO_NECESSARIA'});
  if(typeof baixarCopia!=='function')throw Error('Baixe o original preservado antes de dispensar este aviso.');
  const baixada=await baixarCopia(aviso);conferir();
  if(baixada!==true)throw Object.assign(Error('A cópia não foi baixada. O aviso continua na lista.'),{code:'REVISAO_NECESSARIA'});
  await fila.dispensarLegado(conta,id.slice('legado:'.length),{copiaBaixada:true});conferir();
  if(avisos.includes(aviso))avisos.splice(avisos.indexOf(aviso),1);
  await atualizar();
 }
 async function rearmarCadastro(auditoriaId){
  await corrente.catch(()=>{});conferir();
  const rearmado=await fila.rearmarCadastro(conta,auditoriaId);conferir();
  if(rearmado){await atualizar();sinalizar();}
  return rearmado;
 }
 // PEND-16: single rearm of edits refused for lack of link, for these files.
 async function rearmarVinculo(fichas){
  await corrente.catch(()=>{});conferir();
  const total=await fila.rearmarVinculo(conta,fichas);conferir();
  if(total){await atualizar();sinalizar();}
  return total;
 }
 async function verificarPreparacoesAoReconectar(){
  await corrente.catch(()=>{});conferir();
  const total=await fila.reabrirPreparacoesAoReconectar(conta);conferir();
  if(total){await atualizar();sinalizar();}
  return total;
 }
 async function verificarReleiturasTemporarias(){
  await corrente.catch(()=>{});conferir();
  const total=await fila.reabrirReleiturasTemporarias(conta);conferir();
  if(total){await atualizar();sinalizar();}
  return total;
 }
 // C5: called on `online`, focus/visibility, a valid `integracao:sessao` and
 // the 120 s tick. Only transient/session items; review stays untouched.
 async function retomarTransitorias(motivo='manual'){
  await corrente.catch(()=>{});conferir();
  // PEND-04: focus and reconnection also bring forward the read-back of
  // writes that already have a receipt. The periodic tick does not.
  const leituras=['online','foco'].includes(motivo)?await fila.anteciparReleituras(conta):0;conferir();
  // PEND-11: the same two signals prepare again a conflict found before any send.
  const conflitos=['online','foco'].includes(motivo)&&fila.reavaliarConflitos?await fila.reavaliarConflitos(conta):0;conferir();
  const total=await fila.retomarTransitorias(conta);conferir();
  if(total||leituras||conflitos){await atualizar();sinalizar();}
  return {motivo,total,leituras,...(conflitos?{conflitos}:{})};
 }
 // PEND-04: realtime notice of `grupo` (null = any). Notices are frequent, so
 // the list in memory is checked first and the queue is not opened for nothing.
 async function anteciparReleituras(grupo=null){
  await corrente.catch(()=>{});conferir();
  // PEND-11: the same notice prepares again a conflict found before any send.
  const conflitos=fila.reavaliarConflitos&&items.some(i=>podeReavaliarConflito(i,Date.now(),grupo))?await fila.reavaliarConflitos(conta,{grupo}):0;conferir();
  if(!items.some(i=>releituraAntecipada(i,Date.now(),grupo)!==null)){if(conflitos){await atualizar();sinalizar();}return conflitos;}
  const total=await fila.anteciparReleituras(conta,{grupo});conferir();
  if(total||conflitos){await atualizar();sinalizar();}
  return total+conflitos;
 }
 async function retomarAutomaticas({id=null}={}){
  await corrente.catch(()=>{});conferir();await atualizar();
  for(const item of items)if((!id||item.id===id)&&!terminal(item)&&!item.estado.startsWith('bloqueado')&&item.proximaTentativa===Number.MAX_SAFE_INTEGER){await fila.retomar(conta,item.id);conferir();}
  await atualizar();
 }
 async function snapshotPendencias(){
  await capturas.catch(()=>{});
  const emCurso=structuredClone([...volateis.values()]);
  const todas=await fila.listar(conta);conferir();
  const ids=new Set(todas.map(i=>i.id));
  return {intencoes:todas.filter(i=>!terminal(i)),naoPersistidas:emCurso.filter(i=>!ids.has(i.id))};
 }
 async function exportar(){
  await capturas.catch(()=>{});
  const emCurso=structuredClone([...volateis.values()]);
  const salvo=await fila.exportar(conta),ids=new Set(salvo.intencoes.map(i=>i.id));
  return {...salvo,naoPersistidas:emCurso.filter(i=>!ids.has(i.id))};
 }
 // PEND-25: closes the requests of old package copies (fila-intencoes.js).
 async function consolidarPacotes(atuais){
  if(!Object.keys(atuais||{}).length)return 0;
  const total=await fila.consolidarPacotesAparelho(conta,atuais);conferir();
  if(total){sinalizar();await atualizar();}
  return total;
 }
 return {consolidarPacotes,fechar:()=>{canal?.close();Promise.allSettled([corrente,capturas]).then(()=>fila.fechar()).catch(()=>{});},adicionar,adicionarArquivos,migrar,atualizar,materializar,executar,consultarExistente,retomarRecusaCrm,previa,resolver,reconhecerLeitura,descartar,arquivarComCopia,dispensarLegado,retomarAutomaticas,retomarTransitorias,anteciparReleituras,rearmarCadastro,rearmarVinculo,verificarPreparacoesAoReconectar,verificarReleiturasTemporarias,esperar:()=>Promise.all([corrente,capturas]),snapshotPendencias,exportar,itens:()=>[...items,...avisos,...[...volateis.values()].map(p=>({id:p.id,original:{modulo:p.modulo,intencao:p.intencao},estado:'persistencia_falhou',tentativas:0,proximaTentativa:Number.MAX_SAFE_INTEGER}))]};
}
