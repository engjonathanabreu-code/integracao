import {chaveCopiaCampo,divergenciasArquivos} from './arquivos-intencoes.js';
import {copy,eq,temSessao,conteudoStorage,requisicao} from './dados-compartilhados.js';
import {PACOTES_APARELHO,ehPacoteAparelho,idPacoteLegado,idPacoteAparelho,instalacaoValida,outraCopiaDoPacote,versaoAntigaParaAdotar} from './pacotes-aparelho.js';
import {instalacaoDiagnostico} from './diagnostico-sincronizacao.js';

let context=null,geracao=0;
const recognized=/^integracao-(prf-modelo-(v4$|mun-v1-)|foto-v4-|timbrado-v1-|kml-v1-|campo-offline-v1$|comercial-offline-v1$|doc-offline-v1-|devolutiva-v1-)/;
const privateKey=k=>/^integracao-(campo-offline|comercial-offline|doc-offline)/.test(k);
const queueKey=owner=>`integracao-fila-arquivos-${owner}`;
const cacheKey=(owner,key)=>`integracao-cache-arquivo-${owner}-${key}`;
// PEND-25 (D1): the Campo and Comercial packages are one copy per installation
// on the server. Without a known installation the old single account file stays.
const recordId=(c,key)=>ehPacoteAparelho(key)&&c.instalacao?idPacoteAparelho(c.owner,c.instalacao,key):privateKey(key)?`${c.owner}|${key}`:key;
const marcaCopiaAntigaKey=(owner,key)=>`integracao-pacote-antigo-juntado-${owner}-${key}`;
const instalacaoAtual=()=>{try{return instalacaoDiagnostico();}catch{return null;}};
const conferirContexto=c=>{if(context!==c)throw Object.assign(new Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});};
const notify=(id,item)=>{const evento=new Event('integracao:arquivo-pendente');evento.detail={arquivos:{[id]:copy(item)}};globalThis.window?.dispatchEvent(evento);};
const serializar=(c,fn)=>{const job=(c.corrente||Promise.resolve()).catch(()=>{}).then(fn);c.corrente=job;return job;};
export async function abrirArquivos(actor,base,storage,{instalacao=instalacaoAtual()}={}) {
  const owner=actor.erpRef,gen=++geracao;
  if(context?.owner===owner){context.rows=base.integracao_arquivos||[];return;}
  const queue=JSON.parse(await storage.get(queueKey(owner))||'{}');
  if(gen!==geracao)throw Object.assign(new Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});
  const c={owner,rows:base.integracao_arquivos||[],queue,storage,copiasConferidas:new Map(),instalacao:instalacaoValida(instalacao)?instalacao:null,pacotesMovidos:[]};
  // PEND-25: the device's single queue entry of a package (saved under the old
  // account file, or under a previous identification of this device) becomes
  // this installation's entry. The queue keeps one entry per file, rewritten
  // by every save, so it already holds the newest version saved here.
  if(c.instalacao){
   let mudou=false;
   for(const chave of PACOTES_APARELHO){
    const atual=recordId(c,chave),antigas=Object.keys(queue).filter(id=>queue[id]?.key===chave&&outraCopiaDoPacote(owner,chave,id,atual));
    if(!antigas.length)continue;
    if(!queue[atual]){
     const origem=antigas.find(id=>id!==idPacoteLegado(owner,chave)&&typeof queue[id].value==='string')||antigas.filter(id=>typeof queue[id].value==='string').at(-1);
     if(origem)queue[atual]={key:chave,value:queue[origem].value,version:queue[origem].version,expected:null};
    }
    for(const id of antigas){c.pacotesMovidos.push({de:id,para:atual,version:queue[id].version});delete queue[id];}
    mudou=true;
   }
   if(mudou){await storage.set(queueKey(owner),JSON.stringify(queue));if(gen!==geracao)throw Object.assign(new Error('Sessão de arquivos alterada.'),{code:'SESSAO_ALTERADA'});}
  }
  context=c;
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
 let gravada;try{gravada=await c.storage.get(queueKey(c.owner));}catch{return false;}
 return context===c&&(gravada||'{}')===JSON.stringify(c.queue);
}
export async function agendarArquivo(key,value) {
  const c=context;if(!c||!recognized.test(key))return;
  return serializar(c,async()=>{
  const id=recordId(c,key),row=c.rows.find(r=>r.registro_id===id);
  const prior=c.queue[id];
  if(prior && prior.value===value)return;
  const esperado=copiaConferida(c,id,prior)?c.copiasConferidas.get(id).dados:prior?prior.expected:row?.dados||null;
  c.queue[id]={key,value,version:crypto.randomUUID(),expected:copy(esperado)};
  await c.storage.set(cacheKey(c.owner,key),JSON.stringify({value}));
  await c.storage.set(queueKey(c.owner),JSON.stringify(c.queue));if(context===c)notify(id,c.queue[id]);
  });
}
export async function obterArquivo(key) {
  const c=context;if(!c||!recognized.test(key))return undefined;
  const id=recordId(c,key),queued=c.queue[id];if(queued)return queued.value;
  const row=c.rows.find(r=>r.registro_id===id);
  const cached=JSON.parse(await c.storage.get(cacheKey(c.owner,key))||'null');conferirContexto(c);
  // PEND-25: this device's own package. Never adopt another installation's copy
  // or the old account file: the last copy kept on this device comes first.
  if(ehPacoteAparelho(key)&&c.instalacao) {
    if(row&&cached?.path===row.dados.path)return cached.value;
    if(typeof cached?.value==='string')return cached.value;
    if(row&&temSessao()&&globalThis.navigator?.onLine!==false){
      const value=await conteudoStorage(row.dados.path);conferirContexto(c);
      await c.storage.set(cacheKey(c.owner,key),JSON.stringify({path:row.dados.path,value}));conferirContexto(c);return value;
    }
  } else if(row) {
    if(cached?.path===row.dados.path)return cached.value;
    if(!temSessao()||globalThis.navigator?.onLine===false){if(cached)return cached.value;throw new Error('Conecte-se para baixar este arquivo neste aparelho.');}
    const value=await conteudoStorage(row.dados.path);conferirContexto(c);
    await c.storage.set(cacheKey(c.owner,key),JSON.stringify({path:row.dados.path,value}));conferirContexto(c);return value;
  }
  if(cached&&!(ehPacoteAparelho(key)&&c.instalacao))return cached.path?null:cached.value;
  // A previous account's private field package must never become this user's draft.
  if(privateKey(key)) {
    const legacyOwner=await c.storage.get('integracao-dono-base-local');conferirContexto(c);
    if(legacyOwner && legacyOwner!==c.owner)return null;
  }
  return undefined;
}
function referencia(key,state,after) {
  if(/^integracao-(prf-modelo|timbrado)/.test(key))return {referencia_tabela:'integracao_config',referencia_id:null};
  if(privateKey(key))return {referencia_tabela:null,referencia_id:null};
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
    const bytes=new TextEncoder().encode(item.value);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const path=`${c.owner}/${hash}`;
    const dados={chave:item.key,path,hash,bytes:bytes.length};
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
    conferirContexto(c);await conteudoStorage(path,bytes);conferirContexto(c);
    if(eq(dados,item.expected)){
      // Same content as the captured base and as the pointer read now; the
      // immutable object was just stored (or already existed) at this path.
      if(atual.length===1&&atual[0].colecao==='arquivos'&&eq(atual[0].dados,dados))identicos[id]={version:item.version,motivo:'conteudo_identico',dados};
      continue;
    }
    operations.push(item.expected?{table:'integracao_arquivos',key,expected:{dados:item.expected},changes:{dados,updated_at:new Date().toISOString()}}:{table:'integracao_arquivos',key,insert:true,changes:{dados,criado_por:c.owner,...referencia(item.key,state,after)}});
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
      await c.storage.set(cacheKey(c.owner,item.key),JSON.stringify({path:row?.dados.path,value:item.value}));
    } else if(next[id]) next[id].expected=copy(row?.dados||null);
    conferirContexto(c);
  }
  await c.storage.set(queueKey(c.owner),JSON.stringify(next));conferirContexto(c);c.queue=next;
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
   delete next[id];
  }
  await c.storage.set(queueKey(c.owner),JSON.stringify(next));conferirContexto(c);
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
  await c.storage.set(cacheKey(c.owner,chave),JSON.stringify({value:valor}));conferirContexto(c);
  await c.storage.set(queueKey(c.owner),JSON.stringify(c.queue));conferirContexto(c);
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
