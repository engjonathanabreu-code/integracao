import {chaveCopiaCampo,divergenciasArquivos} from './arquivos-intencoes.js';
import {copy,eq,temSessao,conteudoStorage,requisicao} from './dados-compartilhados.js';
import {PACOTES_APARELHO,ehPacoteAparelho,idPacoteLegado,idPacoteAparelho,instalacaoValida,outraCopiaDoPacote,versaoAntigaParaAdotar} from './pacotes-aparelho.js';
import {instalacaoDiagnostico} from './diagnostico-sincronizacao.js';
import {guardarConteudo,lerConteudo,marcarIndice,podarConfirmados,resumoLocal} from './arquivos-locais.js';
import {metadadosDoArquivo,valorDoObjeto} from './formato-arquivos.js';

let context=null,geracao=0;
// PEND-30: devolutiva attachments (`integracao-devolutiva-v1-`) are no longer
// uploaded here: they go once, as binary, to the `documentos` bucket with the
// meta (prepararArquivos), which is what every reader uses after confirmation.
// Entries already queued in the old way still finish (the queue is not filtered).
const recognized=/^integracao-(prf-modelo-(v4$|mun-v1-)|foto-v4-|timbrado-v1-|kml-v1-|campo-offline-v1$|comercial-offline-v1$|doc-offline-v1-)/;
const privateKey=k=>/^integracao-(campo-offline|comercial-offline|doc-offline)/.test(k);
// PEND-28: the stored queue keeps only references (`ref:{hash,tamanho}`) to one
// local record per content (arquivos-locais.js), under a new key. The old key
// (values inline) is still read: entries an older build writes there after the
// migration are imported, and the migration empties it only after the new copy
// and every content record are stored. In memory the queue keeps the values,
// so capturarArquivos/obterArquivo and the journal see the same entries as before.
const queueKey=owner=>`integracao-fila-arquivos-${owner}`;
const queueKeyV2=owner=>`integracao-fila-arquivos-v2-${owner}`;
const cacheKey=(owner,key)=>`integracao-cache-arquivo-${owner}-${key}`;
// PEND-25 (D1): the Campo and Comercial packages are one copy per installation
// on the server. Without a known installation the old single account file stays.
const recordId=(c,key)=>ehPacoteAparelho(key)&&c.instalacao?idPacoteAparelho(c.owner,c.instalacao,key):privateKey(key)?`${c.owner}|${key}`:key;
const marcaCopiaAntigaKey=(owner,key)=>`integracao-pacote-antigo-juntado-${owner}-${key}`;
const instalacaoAtual=()=>{try{return instalacaoDiagnostico();}catch{return null;}};
const sessaoAlterada=()=>Object.assign(new Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});
const conferirContexto=c=>{if(context!==c)throw sessaoAlterada();};
const notify=(id,item)=>{const evento=new Event('integracao:arquivo-pendente');evento.detail={arquivos:{[id]:copy(item)}};globalThis.window?.dispatchEvent(evento);};
const serializar=(c,fn)=>{const job=(c.corrente||Promise.resolve()).catch(()=>{}).then(fn);c.corrente=job;return job;};
const lerJSON=v=>{if(v==null||v==='')return null;return typeof v==='string'?JSON.parse(v):v;};
// Stored form of the queue: a reference per string value; null (a removal) as is.
// Null when some value has no stored record yet (the stored copy proves nothing).
function filaGravavel(c,queue=c.queue){
 const out=copy(c.ilegiveis);
 for(const [id,item] of Object.entries(queue)){
  if(typeof item.value!=='string'){out[id]=copy(item);continue;}
  const ref=c.refs.get(id);
  if(ref?.version!==item.version)return null;
  const {value,...resto}=item;out[id]={...copy(resto),ref:{hash:ref.hash,tamanho:ref.tamanho}};
 }
 return out;
}
async function referenciar(c,id,item){
 if(typeof item.value!=='string')return;
 const ref=await guardarConteudo(c.storage,c.owner,item.value);
 await marcarIndice(c.storage,c.owner,ref.hash,{tamanho:ref.tamanho,criadoEm:Date.now()});
 c.refs.set(id,{version:item.version,...ref});
}
async function persistirFila(c,queue=c.queue){
 for(const [id,item] of Object.entries(queue))if(typeof item.value==='string'&&c.refs.get(id)?.version!==item.version)await referenciar(c,id,item);
 await c.storage.set(queueKeyV2(c.owner),JSON.stringify(filaGravavel(c,queue)));
}
// A confirmed (or decided) version leaves the queue: its content record is
// marked with the date, which starts the D6 count. Bytes stay until then.
async function encerrarReferencia(c,id,item,campos){
 const ref=c.refs.get(id);
 if(ref?.version===item.version){await marcarIndice(c.storage,c.owner,ref.hash,campos);c.refs.delete(id);}
}
export async function abrirArquivos(actor,base,storage,{instalacao=instalacaoAtual()}={}) {
  const owner=actor.erpRef,gen=++geracao;
  if(context?.owner===owner){context.rows=base.integracao_arquivos||[];return;}
  const gravada=lerJSON(await storage.get(queueKeyV2(owner)))||{};
  if(gen!==geracao)throw sessaoAlterada();
  const legado=lerJSON(await storage.get(queueKey(owner)))||{};
  if(gen!==geracao)throw sessaoAlterada();
  const queue={},refs=new Map(),ilegiveis={};
  for(const [id,item] of Object.entries(gravada)){
   if(!item?.ref){queue[id]=item;continue;}
   const {ref,...resto}=item;
   const value=await lerConteudo(storage,owner,ref.hash).catch(()=>null);
   // A missing record never becomes an empty or removed file: the stored entry
   // is kept as is (and rewritten as is) until a newer version replaces it.
   if(value===null)ilegiveis[id]=item;
   else{queue[id]={...resto,value};refs.set(id,{version:item.version,hash:ref.hash,tamanho:ref.tamanho});}
  }
  // Old format: values inline. Anything there that the new copy does not have
  // in that version was written later (by an older build) and wins.
  const importadas=Object.entries(legado).filter(([id,item])=>item&&typeof item==='object'&&(!Object.hasOwn(queue,id)||queue[id].version!==item.version));
  for(const [id,item] of importadas){queue[id]=item;delete ilegiveis[id];refs.delete(id);}
  if(gen!==geracao)throw sessaoAlterada();
  const c={owner,rows:base.integracao_arquivos||[],queue,refs,ilegiveis,storage,copiasConferidas:new Map(),preEnviados:new Set(),
   instalacao:instalacaoValida(instalacao)?instalacao:null,pacotesMovidos:[]};
  // PEND-25: the device's single queue entry of a package (saved under the old
  // account file, or under a previous identification of this device) becomes
  // this installation's entry. The queue keeps one entry per file, rewritten
  // by every save, so it already holds the newest version saved here. Runs on
  // the queue read from both stored copies (PEND-28 v2 and the old key); the
  // content reference moves with the entry (same value, same version).
  let mudou=false;
  if(c.instalacao){
   for(const chave of PACOTES_APARELHO){
    const atual=recordId(c,chave),antigas=Object.keys(queue).filter(id=>queue[id]?.key===chave&&outraCopiaDoPacote(owner,chave,id,atual));
    if(!antigas.length)continue;
    if(!queue[atual]){
     const origem=antigas.find(id=>id!==idPacoteLegado(owner,chave)&&typeof queue[id].value==='string')||antigas.filter(id=>typeof queue[id].value==='string').at(-1);
     if(origem){
      queue[atual]={key:chave,value:queue[origem].value,version:queue[origem].version,expected:null};delete ilegiveis[atual];
      const ref=refs.get(origem);if(ref?.version===queue[origem].version)refs.set(atual,{...ref});
     }
    }
    for(const id of antigas){c.pacotesMovidos.push({de:id,para:atual,version:queue[id].version});delete queue[id];refs.delete(id);}
    mudou=true;
   }
  }
  context=c;
  if(Object.keys(legado).length||mudou){
   // Migration: content records and the new copy first, then empty the old key.
   // Any failure keeps the old key untouched (nothing is lost; retried next open).
   await serializar(c,async()=>{
    try{await persistirFila(c);conferirContexto(c);if(Object.keys(legado).length)await storage.set(queueKey(owner),'{}');}catch{/* old key kept */}
   });
  }
}
export function fecharArquivos(){geracao++;context=null;}
const copiaConferida=(c,id,arquivo)=>!!arquivo&&c.copiasConferidas.get(id)?.version===arquivo.version&&c.copiasConferidas.get(id)?.value===arquivo.value;
export const arquivosPendentes=()=>!!context&&Object.entries(context.queue).some(([id,a])=>!copiaConferida(context,id,a));
// PEND-05: every file still awaiting upload is in this device's stored file
// queue, the copy that is read back when the app opens again. Waits for a write
// in progress; a failed write or a different stored copy is not proof.
export async function arquivosPendentesGravados(){
 const c=context;if(!c)return true;
 await (c.corrente||Promise.resolve()).catch(()=>{});
 let gravada,legado;try{gravada=await c.storage.get(queueKeyV2(c.owner));legado=await c.storage.get(queueKey(c.owner));}catch{return false;}
 if(context!==c)return false;
 // Before the migration finished the old key is the stored copy.
 if(gravada==null&&legado!=null&&legado!=='{}')return legado===JSON.stringify(c.queue);
 const esperada=filaGravavel(c);
 return !!esperada&&(gravada||'{}')===JSON.stringify(esperada);
}
// PEND-27: `ficha` is the id of the record (processos) that will cite this file,
// known at capture time. Upload may run before that record is saved; the hint
// lets the insert carry the record's reference so other readers see the file.
export async function agendarArquivo(key,value,{ficha=null}={}) {
  const c=context;if(!c||!recognized.test(key))return;
  return serializar(c,async()=>{
  const id=recordId(c,key),row=c.rows.find(r=>r.registro_id===id);
  const prior=c.queue[id];
  if(prior && prior.value===value)return;
  const esperado=copiaConferida(c,id,prior)?c.copiasConferidas.get(id).dados:prior?prior.expected:row?.dados||null;
  c.queue[id]={key,value,version:crypto.randomUUID(),expected:copy(esperado),...(typeof ficha==='string'&&ficha&&!privateKey(key)?{ficha}:{})};
  delete c.ilegiveis[id];
  await referenciar(c,id,c.queue[id]);
  const ref=c.refs.get(id);
  await c.storage.set(cacheKey(c.owner,key),JSON.stringify(typeof value==='string'?{ref:{hash:ref.hash,tamanho:ref.tamanho}}:{value}));
  await persistirFila(c);if(context===c)notify(id,c.queue[id]);
  });
}
// Cached text of a file: the content record, or the old inline value.
async function valorDoCache(c,cached){
 if(!cached)return null;
 if(cached.ref?.hash){const v=await lerConteudo(c.storage,c.owner,cached.ref.hash).catch(()=>null);conferirContexto(c);return v;}
 return cached.value??null;
}
async function guardarCache(c,key,path,value){
 if(typeof value!=='string'){await c.storage.set(cacheKey(c.owner,key),JSON.stringify({path,value}));return null;}
 const ref=await guardarConteudo(c.storage,c.owner,value);conferirContexto(c);
 await c.storage.set(cacheKey(c.owner,key),JSON.stringify({path,ref:{hash:ref.hash,tamanho:ref.tamanho}}));
 return ref;
}
export async function obterArquivo(key) {
  const c=context;if(!c||!recognized.test(key))return undefined;
  const id=recordId(c,key),queued=c.queue[id];if(queued)return queued.value;
  const row=c.rows.find(r=>r.registro_id===id);
  const cached=lerJSON(await c.storage.get(cacheKey(c.owner,key)));conferirContexto(c);
  const local=await valorDoCache(c,cached);
  // PEND-30: a binary row (photo) is rebuilt into the same data URL; text as before.
  const baixar=async()=>{
    const binario=row.dados.formato==='binario';
    const value=valorDoObjeto(row.dados,await conteudoStorage(row.dados.path,undefined,{bruto:binario}));conferirContexto(c);
    await guardarCache(c,key,row.dados.path,value);conferirContexto(c);return value;
  };
  const pacoteProprio=ehPacoteAparelho(key)&&!!c.instalacao;
  // PEND-25: this device's own package. Never adopt another installation's copy
  // or the old account file: the last copy kept on this device comes first.
  // Pruned bytes (PEND-28 D6) read as "not on this device" (the package cache
  // is kept out of the D6 pruning, see podarArquivosLocais).
  if(pacoteProprio) {
    if(row&&cached?.path===row.dados.path&&local!==null)return local;
    if(typeof local==='string')return local;
    if(row&&temSessao()&&globalThis.navigator?.onLine!==false)return baixar();
  } else if(row) {
    // Pruned bytes (D6) read as "not on this device": downloaded again when online.
    if(cached?.path===row.dados.path&&local!==null)return local;
    if(!temSessao()||globalThis.navigator?.onLine===false){if(local!==null)return local;throw new Error('Conecte-se para baixar este arquivo neste aparelho.');}
    return baixar();
  }
  if(cached&&!pacoteProprio)return cached.path?null:local;
  // A previous account's private field package must never become this user's draft.
  if(privateKey(key)) {
    const legacyOwner=await c.storage.get('integracao-dono-base-local');conferirContexto(c);
    if(legacyOwner && legacyOwner!==c.owner)return null;
  }
  return undefined;
}
// PEND-28 (D6): drops the local bytes of files confirmed at least 30 days ago
// that no queued version still uses. Records, receipts and decisions stay.
export async function podarArquivosLocais(opcoes={}){
 const c=context;if(!c)return [];
 return serializar(c,async()=>{
  conferirContexto(c);
  // Live: every queued version (also a stored entry not read back this time)
  // and the cached copy of this device's Campo/Comercial packages (PEND-25):
  // the package is this device's working copy, never "only on the server".
  const vivos=new Set([...c.refs.values()].map(r=>r.hash));
  for(const item of Object.values(c.ilegiveis))if(item?.ref?.hash)vivos.add(item.ref.hash);
  for(const chave of PACOTES_APARELHO){
   // A cache that cannot be read now could still point at the package: no pruning this time.
   let cached=null;try{cached=lerJSON(await c.storage.get(cacheKey(c.owner,chave)));}catch{return [];}
   conferirContexto(c);
   if(cached?.ref?.hash)vivos.add(cached.ref.hash);
  }
  return podarConfirmados(c.storage,c.owner,vivos,opcoes);
 });
}
export async function resumoArquivosLocais(){const c=context;if(!c)return null;return resumoLocal(c.storage,c.owner);}
function referencia(key,state,after,ficha=null) {
  if(/^integracao-(prf-modelo|timbrado)/.test(key))return {referencia_tabela:'integracao_config',referencia_id:null};
  if(privateKey(key))return {referencia_tabela:null,referencia_id:null};
  if(ficha){
    const b=(state.bindings||[]).find(x=>!x.parent&&x.collection==='processos'&&x.id===ficha);
    if(b?.table&&b.row?.id)return {referencia_tabela:b.table,referencia_id:b.row.id};
  }
  const nucleus=key.startsWith('integracao-kml-v1-')?key.slice('integracao-kml-v1-'.length):null;
  const contains=v=>v && typeof v==='object' && Object.values(v).some(x=>x===key||contains(x));
  for(const collection of ['nucleos','processos','metas','planos','ordensServico']) {
    const entity=(after[collection]||[]).find(x=>collection==='nucleos'&&x.id===nucleus||contains(x));
    if(!entity)continue;
    const b=state.bindings.find(x=>!x.parent&&x.collection===collection&&x.id===entity.id);
    if(b)return {referencia_tabela:b.table,referencia_id:b.row.id};
  }
  return {referencia_tabela:null,referencia_id:null};
}
export const capturarArquivos=(ids=null)=>context?copy(ids===null?context.queue:Object.fromEntries(ids.filter(id=>Object.hasOwn(context.queue,id)).map(id=>[id,context.queue[id]]))):{};
// Only the private Campo replica may skip an upload here. Metadata alone is
// not proof: read the immutable object with the current authenticated session.
function linhaCampoIdentica(rows,owner,id,item,dados){
 if(item.key!==chaveCopiaCampo||id!==idPacoteLegado(owner,chaveCopiaCampo))return false;
 const candidatas=(Array.isArray(rows)?rows:[]).filter(r=>r.registro_id===id);
 if(candidatas.length!==1)return false;
 const [linha]=candidatas;
 return linha.colecao==='arquivos'&&linha.criado_por===owner&&linha.referencia_tabela===null&&linha.referencia_id===null&&eq(linha.dados,dados);
}
export async function arquivoCampoIdentico(rows,owner,id,item,dados,bytes,ler=conteudoStorage,verificar=()=>{}){
 if(!linhaCampoIdentica(rows,owner,id,item,dados))return false;
 try{
  verificar();
  const atual=new Uint8Array(await ler(dados.path,undefined,{bruto:true}));
  verificar();
  return atual.length===bytes.length&&atual.every((byte,i)=>byte===bytes[i]);
 }catch(e){
  verificar();
  if(e.code==='SESSAO_ALTERADA'||e.code==='SESSAO_EXPIRADA'||e.status===401||e.status===403)throw e;
  return false;
 }
}
// Any single file: the current row points at exactly these metadata and the
// stored object has exactly these bytes. Unreadable or different is not proof.
export async function arquivoPresenteIdentico(rows,id,dados,bytes,ler=conteudoStorage){
 const candidatas=(Array.isArray(rows)?rows:[]).filter(r=>r.registro_id===id);
 if(candidatas.length!==1||candidatas[0].colecao!=='arquivos'||!eq(candidatas[0].dados,dados))return false;
 try{
  const atual=new Uint8Array(await ler(dados.path,undefined,{bruto:true}));
  return atual.length===bytes.length&&atual.every((byte,i)=>byte===bytes[i]);
 }catch(e){
  if(e.code==='SESSAO_ALTERADA'||e.code==='SESSAO_EXPIRADA'||e.status===401||e.status===403)throw e;
  return false;
 }
}
export async function prepararArmazenamento(state,after,selecionados=null) {
  const c=context;if(!c)return {operations:[],sent:{}};
  const sent=copy(selecionados||c.queue),operations=[],identicos={};
  for(const [id,item] of Object.entries(sent)) {
    conferirContexto(c);
    const key={colecao:'arquivos',registro_id:id};
    const atual=(state.base?.integracao_arquivos||[]).filter(r=>r.registro_id===id);
    // PEND-25: this installation's package copy. The last save wins over what
    // this installation wrote before, read now; no other device writes it.
    if(ehPacoteAparelho(item.key)&&c.instalacao&&id===recordId(c,item.key)&&Array.isArray(state.base?.integracao_arquivos))
      item.expected=atual.length===1?copy(atual[0].dados):null;
    if(item.value===null) {
      if(item.expected)operations.push({table:'integracao_arquivos',key,expected:{dados:item.expected},remove:true});
      // Removing a file that never reached the server: this read has no row.
      else if(Array.isArray(state.base?.integracao_arquivos)&&!atual.length)identicos[id]={version:item.version,motivo:'remocao_sem_registro'};
      continue;
    }
    // PEND-30: photos go as binary; everything else keeps the text format.
    const {dados,corpo}=await metadadosDoArquivo(c.owner,item.key,item.value),bytes=corpo.bytes,path=dados.path;
    if(linhaCampoIdentica(state.base?.integracao_arquivos,c.owner,id,item,dados)){
      const igual=await arquivoCampoIdentico(state.base.integracao_arquivos,c.owner,id,item,dados,bytes,conteudoStorage,()=>conferirContexto(c));
      conferirContexto(c);
      const hoje=igual?await requisicao('integracao_arquivos?select=colecao,registro_id,criado_por,referencia_tabela,referencia_id,dados,updated_at&colecao=eq.arquivos&registro_id=eq.'+encodeURIComponent(id)+'&limit=2'):null;
      conferirContexto(c);
      const daLeitura=state.base.integracao_arquivos.find(r=>r.registro_id===id);
      if(!linhaCampoIdentica(hoje,c.owner,id,item,dados)||typeof daLeitura.updated_at!=='string'||!Number.isFinite(Date.parse(daLeitura.updated_at))||hoje[0].updated_at!==daLeitura.updated_at)
        throw Object.assign(Error('Não foi possível comprovar a versão atual da cópia de Campo. O rascunho foi preservado.'),{code:'CAMPO_COPIA_LEITURA_INCONCLUSIVA'});
      identicos[id]={version:item.version,dados};continue;
    }
    conferirContexto(c);
    // Already stored this session by the parallel pre-upload: same path, same bytes.
    if(!c.preEnviados.delete(path))await conteudoStorage(path,bytes,{tipo:corpo.tipo});
    conferirContexto(c);
    if(eq(dados,item.expected)){
      // Same content as the captured base and as the pointer read now; the
      // immutable object was just stored (or already existed) at this path.
      if(atual.length===1&&atual[0].colecao==='arquivos'&&eq(atual[0].dados,dados))identicos[id]={version:item.version,motivo:'conteudo_identico',dados};
      continue;
    }
    operations.push(item.expected?{table:'integracao_arquivos',key,expected:{dados:item.expected},changes:{dados,updated_at:new Date().toISOString()}}:{table:'integracao_arquivos',key,insert:true,changes:{dados,criado_por:c.owner,...referencia(item.key,state,after,item.ficha)}});
  }
  return {operations,sent,identicos};
}
export async function confirmarArquivos(sent,base) {
  const c=context;if(!c){if(Object.keys(sent||{}).length)throw Object.assign(Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});return;}
  return serializar(c,async()=>{
  conferirContexto(c);const rows=base.integracao_arquivos||[];
  // A receipt is not proof that this read contains the uploaded bytes. Validate
  // every selected file before consuming any queue entry or updating its base.
  const divergencias=await divergenciasArquivos(sent,base,c.owner);conferirContexto(c);
  if(divergencias.length)throw Object.assign(Error('A leitura não confirmou o arquivo enviado. A cópia local foi preservada.'),{code:'LEITURA_DIVERGENTE',status:409});
  const next=copy(c.queue);c.rows=rows;
  for(const [id,item] of Object.entries(sent||{})) {
    const row=c.rows.find(r=>r.registro_id===id);
    if(next[id]?.version===item.version) {
      delete next[id];
      await guardarCache(c,item.key,row?.dados.path,item.value);conferirContexto(c);
      await encerrarReferencia(c,id,item,{confirmadoEm:Date.now()});
    } else if(next[id]) next[id].expected=copy(row?.dados||null);
    conferirContexto(c);
  }
  await persistirFila(c,next);conferirContexto(c);c.queue=next;
  });
}

// Only called after a receipt and an explicit, durable local review decision
// (or to recover that completed decision after a cache write was interrupted).
// The journal retains the original bytes. A newer unsent version is never
// consumed or rebased onto a competing remote file by this acknowledgement.
export async function reconhecerArquivos(sent,base) {
 const c=context;if(!c){if(Object.keys(sent||{}).length)throw Object.assign(Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});return;}
 return serializar(c,async()=>{
  conferirContexto(c);const rows=base.integracao_arquivos||[],next=copy(c.queue);
  for(const [id,item] of Object.entries(sent||{})){
   if(next[id]?.version!==item.version)continue;
   // Invalidate bytes instead of associating the submitted local value with a
   // different remote path. obterArquivo will fetch the authorized current file.
   await c.storage.set(cacheKey(c.owner,item.key),JSON.stringify({value:null}));conferirContexto(c);
   await encerrarReferencia(c,id,item,{confirmadoEm:Date.now(),decisao:true});
   delete next[id];
  }
  await persistirFila(c,next);conferirContexto(c);
  c.rows=rows;c.queue=next;
 });
}

// Keep the shared persistent slot unchanged. Another tab may already own a
// different version; this tab may only recognize the exact journal proof it read.
export function visualizarCopiaCampoConferida(prova,arquivo){
 const c=context;
 if(!c||!prova||prova.id!==idPacoteLegado(c.owner,chaveCopiaCampo)||arquivo?.key!==chaveCopiaCampo||
    arquivo.version!==prova.version||typeof arquivo.value!=='string'||prova.dados?.chave!==arquivo.key)return;
 const atual=c.queue[prova.id];
 if(atual?.version===prova.version&&atual.value===arquivo.value)c.copiasConferidas.set(prova.id,{version:prova.version,value:arquivo.value,dados:copy(prova.dados)});
}

// PEND-25 (D1) ------------------------------------------------------------
// Ids of this installation's package copies, or {} while the installation is
// unknown (then the old single account file keeps working as before).
export const idsPacotesAparelho=()=>context?.instalacao?Object.fromEntries(PACOTES_APARELHO.map(k=>[k,recordId(context,k)])):{};
// A save of a package only rewrites its single queue entry. The request that
// sends it is created by the next pass with a connection, never one per save.
export const semPacotesAparelho=arquivos=>context?.instalacao?Object.fromEntries(Object.entries(arquivos||{}).filter(([,a])=>!ehPacoteAparelho(a?.key))):{...(arquivos||{})};
async function adotarVersaoAntiga(chave,valor){
 const c=context;if(!c?.instalacao||typeof valor!=='string')return false;
 return serializar(c,async()=>{
  conferirContexto(c);const id=recordId(c,chave);
  if(c.queue[id])return false;
  c.queue[id]={key:chave,value:valor,version:crypto.randomUUID(),expected:null};
  delete c.ilegiveis[id];
  // PEND-28: same stored form as agendarArquivo (content record + reference).
  await referenciar(c,id,c.queue[id]);conferirContexto(c);
  const ref=c.refs.get(id);
  await c.storage.set(cacheKey(c.owner,chave),JSON.stringify({ref:{hash:ref.hash,tamanho:ref.tamanho}}));conferirContexto(c);
  await persistirFila(c);conferirContexto(c);
  return true;
 });
}
// Local migration of a device that saved the package under the old design:
// the newest version saved here that was never sent becomes this
// installation's single dirty entry (when that entry does not exist yet), and
// every request of the old copies is closed with proof in the journal. Their
// bytes stay in the journal and in the full recovery copy.
export async function consolidarPacotesAparelho(diario){
 const c=context;if(!c?.instalacao||typeof diario?.consolidarPacotes!=='function')return 0;
 const atuais=idsPacotesAparelho(),itens=diario.itens();
 for(const [chave,id] of Object.entries(atuais)){
  if(itens.some(i=>Object.hasOwn(i?.original?.intencao?.arquivos||{},id)))continue;
  const valor=versaoAntigaParaAdotar(itens,c.owner,chave,id);
  if(valor!==undefined)await adotarVersaoAntiga(chave,valor);
  conferirContexto(c);
 }
 return diario.consolidarPacotes(atuais);
}
// The old single account copy on the server, once per stored version, so the
// screen can bring the units with unsent work it carries (joined per unit).
// `undefined`: not known yet (files not opened, no session or no connection).
export async function lerCopiaAntigaDoPacote(chave){
 const c=context;if(!c)return undefined;
 if(!c.instalacao||!ehPacoteAparelho(chave))return null;
 const path=c.rows.find(r=>r.registro_id===idPacoteLegado(c.owner,chave))?.dados?.path;
 if(typeof path!=='string'||!path)return null;
 const marca=await c.storage.get(marcaCopiaAntigaKey(c.owner,chave));conferirContexto(c);
 if(marca===path)return null;
 if(!temSessao()||globalThis.navigator?.onLine===false)return undefined;
 const value=await conteudoStorage(path);conferirContexto(c);
 return {marca:path,value};
}
export async function marcarCopiaAntigaJuntada(chave,marca){
 const c=context;if(!c)return;
 await c.storage.set(marcaCopiaAntigaKey(c.owner,chave),marca);conferirContexto(c);
}

// PEND-27: a file of this account that reached the server without a reference
// (uploaded before its record cited it, or the record was created offline) is
// linked once its record is on the server. The server accepts only a null
// reference set by the author (integracao_arquivo_referenciar); before that SQL
// exists the call fails as a missing function and this stays off for the session.
// Idempotent metadata, never a business edit: a failure is retried next pass.
const tentadasReferencia=new Set();let referenciaIndisponivel=false;
export async function ligarArquivosSemReferencia(state,{limite=20,chamar=null}={}){
 const c=context;if(!c||referenciaIndisponivel||!state?.db||!Array.isArray(state.base?.integracao_arquivos))return 0;
 const enviar=chamar||(corpo=>requisicao('rpc/integracao_arquivo_referenciar',{method:'POST',body:JSON.stringify(corpo)}));
 let ligadas=0;
 for(const row of state.base.integracao_arquivos){
  if(limite<=0)break;
  const id=row?.registro_id;
  if(typeof id!=='string'||row.criado_por!==c.owner||row.referencia_tabela!=null||row.referencia_id!=null||
     privateKey(id)||id.includes('|')||!recognized.test(id)||tentadasReferencia.has(c.owner+'|'+id))continue;
  const r=referencia(id,state,state.db);
  if(!r.referencia_tabela||r.referencia_tabela==='integracao_config'||!r.referencia_id)continue;
  tentadasReferencia.add(c.owner+'|'+id);limite--;
  try{
   const ok=await enviar({p_registro_id:id,p_tabela:r.referencia_tabela,p_referencia:r.referencia_id});
   conferirContexto(c);
   if(ok===true){ligadas++;Object.assign(row,r);}
  }catch(e){
   if(e.code==='SESSAO_ALTERADA')throw e;
   if(e.code==='PGRST202'||e.code==='42883'||e.status===404){referenciaIndisponivel=true;break;}
   if(e.code==='SESSAO_EXPIRADA'||e.status===401){tentadasReferencia.delete(c.owner+'|'+id);break;}
  }
 }
 return ligadas;
}
export function reiniciarLigacaoReferencias(){tentadasReferencia.clear();referenciaIndisponivel=false;}

// PEND-30: up to `limite` uploads at the same time for files of independent
// requests still waiting in the journal. Only the immutable object goes ahead
// (same content, same path; repeating is harmless); the metadata write keeps
// the journal's order. A failure here is ignored: the request uploads again
// when its turn comes, with the normal error handling.
const ESPERANDO=new Set(['pendente_local','falha_transitoria']);
export async function preEnviarArquivos(itens,{limite=3,maximo=12,agora=Date.now(),enviar=conteudoStorage}={}){
 const c=context;if(!c)return 0;
 const vistos=new Set(),tarefas=[];
 for(const item of itens||[]){
  if(tarefas.length>=maximo)break;
  if(!ESPERANDO.has(item?.estado)||item.conta!==c.owner||item.payload||item.preparado||item.leaseAte>agora||item.proximaTentativa>agora)continue;
  for(const a of Object.values(item.original?.intencao?.arquivos||{})){
   if(typeof a?.value!=='string'||typeof a.key!=='string'||tarefas.length>=maximo)continue;
   tarefas.push(a);
  }
 }
 let enviados=0,i=0;
 const trabalhador=async()=>{
  while(i<tarefas.length){
   const a=tarefas[i++];
   try{
    const {dados,corpo}=await metadadosDoArquivo(c.owner,a.key,a.value);conferirContexto(c);
    if(vistos.has(dados.path)||c.preEnviados.has(dados.path))continue;
    vistos.add(dados.path);
    await enviar(dados.path,corpo.bytes,{tipo:corpo.tipo});conferirContexto(c);
    c.preEnviados.add(dados.path);enviados++;
   }catch(e){if(e.code==='SESSAO_ALTERADA'||context!==c)return;}
  }
 };
 await Promise.all(Array.from({length:Math.max(1,Math.min(limite,tarefas.length))},trabalhador));
 return enviados;
}
