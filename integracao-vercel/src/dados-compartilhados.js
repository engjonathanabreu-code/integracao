import {numeroDoCodigoMorador} from './codigo-morador.js';
import {lerCargaMunicipio} from './carga-municipio.js';
import {COLUNAS_FINANCEIRAS,codificarNumeroFinanceiro,projetarNumeroFinanceiro} from './contrato-financeiro.js';
import {colecaoDerivada} from './projecoes-derivadas.js';
import {remapearIdentidades} from './aliases-tipados.js';
import {igualSemantico} from './igualdade-semantica.js';
import {registrarContrato,limparContratos} from './permissoes-contrato.js';
import {ideiaPlanejamento} from './planejamento-metas.js';
import {buscarREST} from './transporte-rest.js';
import {horarioNovoChecklist} from './contrato-checklist.js';
import {setorDoPerfilERP,SETOR_POR_TIPO_PERFIL,rotuloPerfilDoSetor} from './permissoes.js';
import {expandirResumo} from './resumo-transporte.js';
import {falhaTransitoria} from './sincronizacao-regras.js';
import {LEITURA_INCREMENTAL,filtroIncremental,marcaDaLeitura,avancarMarca,paisNovos} from './leitura-incremental.js';
import {FILTRO_HISTORICO_RESUMO,juntarHistoricoMetas} from './historico-metas.js';
import {tabelasProprias,destinoComplemento,unirCampos,reunirComplementos} from './persistencia-modulos.js';
import {tempoLimiteEnvioMs,anexoJaEnviado,registrarAnexoEnviado} from './envio-anexos.js';
import {esperadoNaExclusao,esperadoComplementoNaExclusao} from './exclusao-sem-disputa.js';
// PEND-23 (C-confirmacao #14): one encoder of the ficha's situação for both
// creation and edit. Only "Ativo" is active; the projection (situacao===
// 'Ativo')===ativo then reads back the same situação that was saved.
export const situacaoAtiva=v=>v==='Ativo';
// Canonical ERP rows are read in place. Only explicit user edits produce writes.
// PEND-24 (decisão D7, 03/12): the device keeps the session (sessao-aparelho
// below) so it renews by itself after a reload; leaving the system, or 2 hours
// without use, forgets it. Other local storage holds drafts, never credentials.
export const configERP = {
  url: import.meta.env?.VITE_ERP_SUPABASE_URL || 'https://ycdsyilyvaxslkwbkxyo.supabase.co',
  chave: import.meta.env?.VITE_ERP_SUPABASE_KEY || 'sb_publishable_A7fw5Et4_bfUnqohpGajCw_nfhT-3a4',
};
let session = null, refreshing = null, sessaoEpoch=0, sessaoAbort=new AbortController();
// C2: 'valida'|'renovando'|'invalida'|'ausente'. Uma sessão invalidada mantém o usuário
// (para relogin na mesma conta), mas nunca é usada para enviar requisições.
let estadoAtual='ausente';
const MARGEM_RENOVACAO_MS=120000;
// Somente RPCs STABLE (sem escrita no banco), conferidas nas migrations, são repetidas como leitura.
const RPC_LEITURA=new Set(['integracao_moradores_carga','integracao_consultar_pedido','integracao_atribuicoes_contrato_ler','integracao_contagens_clientes','integracao_eventos','integracao_crm_candidatos_conversao']);
const expiracaoSessao=dados=>{
  // Relativa ao recebimento: tolera relógio do aparelho adiantado ou atrasado.
  const s=Number(dados?.expires_in);
  if(Number.isFinite(s))return Date.now()+s*1000;
  const absoluto=Number(dados?.expires_at);
  return Number.isFinite(absoluto)?absoluto*1000:Date.now();
};
function mudarEstadoSessao(estado,motivo,forcar=false){
  if(estadoAtual===estado&&!forcar)return;
  estadoAtual=estado;
  if(typeof window==='undefined'||typeof window.dispatchEvent!=='function')return;
  const detail=motivo?{estado,motivo}:{estado};
  try{window.dispatchEvent(typeof CustomEvent==='function'?new CustomEvent('integracao:sessao',{detail}):Object.assign(new Event('integracao:sessao'),{detail}));}catch{/* Evento informativo; a sessão já mudou. */}
}
const erroSessaoExpirada=()=>Object.assign(new Error('Sua sessão expirou. Entre novamente; suas alterações locais foram preservadas.'),{status:401,code:'SESSAO_EXPIRADA'});
const erroAutenticacao=e=>e?.status===401||/^PGRST30[123]$/.test(e?.code||'')||([401,403].includes(e?.status)&&/JWT expired/i.test(e?.message||''));
export const estadoSessao=()=>estadoAtual;
export function invalidarSessao(motivo){
  if(!session){mudarEstadoSessao('ausente');return;}
  // Aborta requisições em voo; uma gravação interrompida fica com resultado desconhecido (consulta de pedido).
  sessaoAbort.abort();sessaoAbort=new AbortController();refreshing=null;
  mudarEstadoSessao('invalida',typeof motivo==='string'?motivo:undefined);
}
export function capturarSessao(){
 const epoch=sessaoEpoch,owner=session?.user?.id,signal=sessaoAbort.signal;
 const conferir=()=>{if(epoch!==sessaoEpoch||!session||session.user?.id!==owner){const e=new Error('A sessão mudou. Reabra o registro nesta conta.');e.code='SESSAO_ALTERADA';throw e;}};
 return {conferir,signal,owner};
}
let indiceClientes = null, indiceJob = null, indiceGeracao = 0, indiceCarregadoEm = 0, indiceSessao = 0;
// VIZ-C9: last complete index of this session, shown while a fresh one loads.
let indiceAnterior = null;
const VALIDADE_INDICE_MS = 5 * 60 * 1000;
const ouvintesIndice = new Set();
export const versaoIndiceClientes = () => indiceGeracao;
export const sessaoIndiceClientes = () => indiceSessao;
export function observarIndiceClientes(ouvinte) {
  ouvintesIndice.add(ouvinte);
  return () => ouvintesIndice.delete(ouvinte);
}
export function invalidarIndiceClientes() {
  indiceGeracao++; indiceClientes = null; indiceCarregadoEm = 0;
  ouvintesIndice.forEach(ouvinte => ouvinte());
}
export function obterIndiceClientes() { return session ? indiceClientes || indiceAnterior : null; }
export function definirSessao(dados) {
  sessaoEpoch++;sessaoAbort.abort();sessaoAbort=new AbortController();refreshing=null;
  if (!dados || dados.user?.id !== session?.user?.id) limparContratos();
  if (!dados || !session || !dados.user?.id || dados.user.id !== session.user?.id) { indiceSessao++; indiceJob = null; indiceAnterior = null; invalidarIndiceClientes(); }
  session = dados ? { ...dados, expires_at: expiracaoSessao(dados) } : null;
  mudarEstadoSessao(dados?'valida':'ausente',undefined,!!dados); }
// PEND-24 (D7): the session kept on this device, shared by its tabs. One
// refresh at a time across tabs (Web Locks): a tab whose refresh token was
// already rotated by another adopts the newer session instead of reusing the
// old token, which the server could treat as reuse and end every session.
const CHAVE_SESSAO_APARELHO='integracao-sessao-aparelho';
const TRAVA_SESSAO='integracao-sessao-renovacao';
export function lerSessaoGuardada(){
  try{
    const g=JSON.parse(globalThis.localStorage?.getItem(CHAVE_SESSAO_APARELHO)||'null');
    return g&&typeof g.conta==='string'&&typeof g.refresh_token==='string'&&g.refresh_token&&typeof g.access_token==='string'&&Number.isFinite(g.expires_at)?g:null;
  }catch{return null;}
}
function gravarSessaoGuardada(s){
  try{globalThis.localStorage?.setItem(CHAVE_SESSAO_APARELHO,JSON.stringify({conta:s.user.id,access_token:s.access_token,refresh_token:s.refresh_token,expires_at:s.expires_at,em:Date.now()}));}catch{/* Sem armazenamento: a sessão continua só nesta aba. */}
}
export function esquecerSessaoGuardada(){try{globalThis.localStorage?.removeItem(CHAVE_SESSAO_APARELHO);}catch{/* Nada guardado para apagar. */}}
// Called once the account was confirmed (active profile): keep this session on the device.
export function guardarSessaoAtual(){if(session?.user?.id&&session.refresh_token)gravarSessaoGuardada(session);}
const comTravaSessao=fn=>{const travas=globalThis.navigator?.locks;return travas?.request?travas.request(TRAVA_SESSAO,fn):fn();};
const pedirRenovacao=(refresh_token,signal)=>fetch(`${configERP.url}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{apikey:configERP.chave,'Content-Type':'application/json'},body:JSON.stringify({refresh_token}),signal});
// Opening the app, or a session refused while the screen stays open: reuse the
// session kept on this device for the same account (conta = profile id). Null
// when there is none, it belongs to another account or the server refused it
// (then it is forgotten). A network failure throws and keeps it.
export function restaurarSessaoGuardada({conta=null}={}){
  return comTravaSessao(async()=>{
    const g=lerSessaoGuardada();
    if(!g||conta&&g.conta!==conta)return null;
    let dados;
    if(g.expires_at>Date.now()+MARGEM_RENOVACAO_MS)dados={access_token:g.access_token,refresh_token:g.refresh_token,expires_in:(g.expires_at-Date.now())/1000,user:{id:g.conta}};
    else{
      const r=await pedirRenovacao(g.refresh_token,AbortSignal.timeout(25000));
      if(!r.ok){if([400,401,403].includes(r.status)&&lerSessaoGuardada()?.refresh_token===g.refresh_token)esquecerSessaoGuardada();if([400,401,403].includes(r.status))return null;throw Object.assign(new Error('Não foi possível reabrir a sessão agora.'),{status:r.status});}
      dados=await r.json();
      if(dados.user?.id!==g.conta){esquecerSessaoGuardada();return null;}
    }
    definirSessao(dados);gravarSessaoGuardada(session);
    return dados;
  });
}
export function temSessao() { return !!session&&(estadoAtual==='valida'||estadoAtual==='renovando'); }
async function renovarSessao(scope){
  if (!refreshing) {
    const original=session,epoch=sessaoEpoch;
    mudarEstadoSessao('renovando');
    const job=(async()=>{
      try{await comTravaSessao(async()=>{
        scope.conferir();
        // PEND-24: another tab of this device may have renewed already.
        const g=lerSessaoGuardada(),daConta=g?.conta===scope.owner;
        if(daConta&&g.refresh_token!==original.refresh_token&&g.expires_at>Date.now()+MARGEM_RENOVACAO_MS){
          session={...session,access_token:g.access_token,refresh_token:g.refresh_token,expires_at:g.expires_at};
          mudarEstadoSessao('valida');return;
        }
        const token=daConta?g.refresh_token:original.refresh_token;
        const r=await pedirRenovacao(token,AbortSignal.any([scope.signal,AbortSignal.timeout(25000)]));
        scope.conferir();
        if(!r.ok){if([400,401,403].includes(r.status)){if(daConta&&lerSessaoGuardada()?.refresh_token===token)esquecerSessaoGuardada();invalidarSessao('renovacao_recusada');throw erroSessaoExpirada();}throw Object.assign(new Error('Não foi possível renovar a sessão agora. Tente novamente; suas alterações locais foram preservadas.'),{status:r.status});}
        const dados=await r.json();scope.conferir();
        if(dados.user?.id!==scope.owner)throw new Error('Resposta de sessão incompatível. Entre novamente.');
        session={...dados,expires_at:expiracaoSessao(dados)};
        if(daConta)gravarSessaoGuardada(session);
        mudarEstadoSessao('valida');
      });
      }catch(e){
        // Falha transitória da renovação: a sessão continua utilizável para nova tentativa.
        // Sem evento: nada foi restaurado, e um aviso de sessão válida faria a fila tentar de novo em laço.
        if(epoch===sessaoEpoch&&estadoAtual==='renovando')estadoAtual='valida';
        throw e;
      }
    })();
    refreshing=job;
    job.finally(()=>{if(refreshing===job)refreshing=null;}).catch(()=>{});
  }
  try{await refreshing;}catch(e){scope.conferir();throw e;}
}
export async function requisicao(path, options = {}) {
  if (!session) throw Object.assign(new Error('Entre novamente com sua conta para acessar os dados compartilhados.'),{status:401,code:'SESSAO_AUSENTE'});
  if (estadoAtual==='invalida') throw erroSessaoExpirada();
  const scope=capturarSessao();
  if (session.expires_at < Date.now() + MARGEM_RENOVACAO_MS) await renovarSessao(scope);
  const rpc=/^rpc\/([a-z0-9_]+)/i.exec(path)?.[1];
  const leitura=options.leitura??(rpc&&RPC_LEITURA.has(rpc)?true:undefined);
  // 401/PGRST301–303 vêm antes da execução no servidor: renova uma vez e repete uma vez.
  for (let repetida=false; ; repetida=true) {
    scope.conferir();
    const token=session.access_token;
    try{
      const result=await buscarREST(`${configERP.url}/rest/v1/${path}`,{...options,leitura,signal:options.signal?AbortSignal.any([scope.signal,options.signal]):scope.signal,headers:{apikey:configERP.chave,Authorization:`Bearer ${token}`,'Content-Type':'application/json',...options.headers}});
      scope.conferir();return result;
    }catch(e){
      scope.conferir();
      if(!erroAutenticacao(e)||options.signal?.aborted)throw e;
      if(repetida){invalidarSessao('token_recusado');throw erroSessaoExpirada();}
      if(estadoAtual==='invalida')throw erroSessaoExpirada();
      // Outra requisição pode já ter renovado o token; nesse caso só repete.
      if(session.access_token===token)await renovarSessao(scope);
    }
  }
}
export async function lerTabela(tabela, campos = '*', filtro = '') {
  const scope=capturarSessao();
  const all = [];
  for (let offset = 0; ; offset += 500) {
    const ordem = compositeOrder[tabela] || (tabelasProprias.includes(tabela)||tabela==='integracao_arquivos'?'colecao,registro_id':'id');
    const page = await requisicao(`${tabela}?select=${encodeURIComponent(campos)}${filtro}&order=${ordem}&limit=500&offset=${offset}`);
    scope.conferir();all.push(...page); if (page.length < 500) return all;
  }
}
export async function enviarArquivoSemanal(semana, arquivo) {
  const scope=capturarSessao();scope.conferir();
  if(!arquivo||arquivo.size>25*1024*1024)throw new Error('Escolha um arquivo de até 25 MB.');
  await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
  const caminho=`${semana}/${crypto.randomUUID()}/${arquivo.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
  scope.conferir();const r=await fetch(`${configERP.url}/storage/v1/object/integracao-semanal/${caminho}`,{method:'POST',headers:{apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`,'Content-Type':arquivo.type||'application/octet-stream','x-upsert':'false'},body:arquivo});
  scope.conferir();if(!r.ok)throw new Error('Não foi possível enviar o arquivo.');
  return caminho;
}
export async function abrirArquivoSemanal(caminho) {
  const scope=capturarSessao();scope.conferir();
  await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
  scope.conferir();const r=await fetch(`${configERP.url}/storage/v1/object/sign/integracao-semanal/${caminho}`,{method:'POST',headers:{apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({expiresIn:60})});
  scope.conferir();if(!r.ok)throw new Error('Sem acesso ao arquivo.');
  const body=await r.json();scope.conferir();return `${configERP.url}/storage/v1${body.signedURL}`;
}
const TABLES = ['profiles','fin_receb_municipios','fin_receb_remessas','fin_receb_clientes','processos_kanban','processos_kanban_andamentos','processos_kanban_observacoes','processos_kanban_historico','meta_setores','metas','meta_responsaveis','meta_checklist','meta_comentarios','meta_historico','ordens_servico','ordem_servico_comentarios','planos_trabalho','etapas_plano','etapa_responsaveis','entregaveis','comentarios_plano','projetos','erp_agendas','erp_eventos','erp_evento_respostas','erp_conversas','erp_mensagens','integracao_complementos'];
const compositeOrder = { integracao_agente_estrategias: 'agente', integracao_crm_chatwoot_resumo: 'card_id', meta_responsaveis: 'meta_id,usuario_id', etapa_responsaveis: 'etapa_id,usuario_id', erp_evento_respostas: 'evento_id,usuario_id', integracao_complementos: 'colecao,registro_id' };
export async function tokenTempoReal(){if(!temSessao())return null;const scope=capturarSessao();if(session.expires_at<Date.now()+MARGEM_RENOVACAO_MS)await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});scope.conferir();return session.access_token;}
const TABELAS_BASE=[...TABLES,...tabelasProprias,'integracao_arquivos','meta_arquivos','erp_exclusoes_chat','documentos'].filter(t=>!['fin_receb_clientes','integracao_moradores'].includes(t));
const ordemTabela=table=>compositeOrder[table] || (tabelasProprias.includes(table)||table==='integracao_arquivos'?'colecao,registro_id':'id');
const LEITURAS_SIMULTANEAS=6, REPETICOES_TABELA=1, LOTE_IDS=100;
const esperar=ms=>new Promise(r=>setTimeout(r,ms));
// Run at most `limite` reads at once; the first failure rejects the whole load.
async function emParalelo(tarefas,limite=LEITURAS_SIMULTANEAS){
  const resultados=new Array(tarefas.length);let proxima=0;
  const trabalhador=async()=>{while(proxima<tarefas.length){const i=proxima++;resultados[i]=await tarefas[i]();}};
  await Promise.all(Array.from({length:Math.min(limite,tarefas.length)},trabalhador));
  return resultados;
}
// Only a transient failure of this table's page is repeated. Session,
// permission and validation errors propagate: nothing is confirmed unread.
async function comRepeticao(ler,scope){
  for(let tentativa=0;;tentativa++){
    try{return await ler();}
    catch(e){scope.conferir();if(tentativa>=REPETICOES_TABELA||!falhaTransitoria(e)||e?.retryAfterMs>5000||e?.cause?.retryAfterMs>5000)throw e;await esperar(Math.max(60*2**tentativa,Number(e?.retryAfterMs??e?.cause?.retryAfterMs)||0));scope.conferir();}
  }
}
// PostgREST: quote only values with reserved characters inside in.(...).
const valorFiltro=v=>/^[A-Za-z0-9_-]+$/.test(String(v))?String(v):`"${String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"')}"`;
async function lerPaginas(table,filtro,{semCache,scope}){
  const rows=[];
  for (let offset = 0; ; offset += 500) {
    const fields = table === 'profiles' ? 'id,nome,email,tipo,setor,ativo' : '*';
    const path = `${table==='erp_eventos'?'rpc/integracao_eventos':table}?select=${fields}${filtro}&order=${ordemTabela(table)}&limit=500&offset=${offset}`;
    const page = await comRepeticao(()=>requisicao(path,table==='erp_eventos'?{method:'POST',body:'{}'}:semCache?{cache:'no-store'}:{}),scope);
    scope.conferir();rows.push(...page); if (page.length < 500) break;
  }
  return rows;
}
async function lerFiltrado(table,coluna,ids,opcoes){
  const lotes=[];for(let i=0;i<ids.length;i+=LOTE_IDS)lotes.push(ids.slice(i,i+LOTE_IDS));
  return (await emParalelo(lotes.map(lote=>()=>lerPaginas(table,`&${coluna}=in.(${lote.map(v=>encodeURIComponent(valorFiltro(v))).join(',')})`,opcoes)))).flat();
}
const compararOrdem=table=>{const cols=ordemTabela(table).split(',');return (a,b)=>{for(const c of cols){const x=String(a[c]??''),y=String(b[c]??'');if(x!==y)return x<y?-1:1;}return 0;};};
// Replace the scoped keys: a row absent from an authorized read is absent
// (deleted or hidden by RLS), exactly as in a complete read. Rows outside the
// scope keep their previous order; fresh rows are placed by the read order.
export function substituirEscopo(table,anteriores,coluna,ids,novas){
  const chaves=new Set(ids.map(String)),cmp=compararOrdem(table);
  const resto=(anteriores||[]).filter(r=>!chaves.has(String(r[coluna])));
  for(const row of novas){const i=resto.findIndex(r=>cmp(r,row)>0);if(i<0)resto.push(row);else resto.splice(i,0,row);}
  return resto;
}
export const baseCompleta=anterior=>!!anterior&&[...TABELAS_BASE,'fin_receb_clientes','integracao_moradores'].every(t=>Array.isArray(anterior[t]));
// USO-M4: with historicoSobDemanda, meta_historico is never read whole. Only
// the completion rows (refusal counters) plus the whole history of the metas in
// historicoMetas/anterior._historicoMetas (opened here or checked by the queue).
async function lerHistoricoResumido(ids,opcoes){
  const resumo=await lerPaginas('meta_historico',FILTRO_HISTORICO_RESUMO,opcoes);
  return ids.length?substituirEscopo('meta_historico',resumo,'meta_id',ids,await lerFiltrado('meta_historico','meta_id',ids,opcoes)):resumo;
}
export async function lerHistoricoMetas(ids){
  const scope=capturarSessao(),rows=await lerFiltrado('meta_historico','meta_id',ids.map(String),{semCache:true,scope});
  scope.conferir();return rows;
}
export async function lerBase({municipios=[],tabelas=null,anterior=null,semCache=false,escopo=null,historicoSobDemanda=false,historicoMetas=[]}={}) {
  const scope=capturarSessao();
  // A scope is applied only over a complete previous server base; without one
  // the companion tables are not enough, so the whole base is read.
  if(escopo&&!baseCompleta(anterior)){escopo=null;tabelas=null;anterior=null;}
  if(escopo)tabelas=tabelas||[];
  const opcoes={semCache,scope},perfis=!tabelas||tabelas.includes('profiles'),contagens=!tabelas||tabelas.includes('fin_receb_clientes');
  const inteiros=historicoSobDemanda?juntarHistoricoMetas(anterior?._historicoMetas,historicoMetas):[];
  const completas=TABELAS_BASE.filter(t=>!tabelas||tabelas.includes(t));
  const filtradas=escopo?Object.entries(escopo).filter(([t,e])=>TABELAS_BASE.includes(t)&&!completas.includes(t)&&typeof e?.coluna==='string'&&Array.isArray(e.ids)):[];
  // One bounded pool: contract/directory RPCs, complete tables and scoped tables.
  const rpc=nome=>requisicao(`rpc/${nome}`,{method:'POST',body:'{}'});
  const lerEscopo=(t,e,ids)=>async()=>['escopo',[t,e,ids,ids.length?await lerFiltrado(t,e.coluna,ids,opcoes):[]]];
  const lidas=await emParalelo([
    ...(perfis?[async()=>['contrato',await rpc('integracao_atribuicoes_contrato_ler')],async()=>['diretorio',await rpc('erp_collab_directory')]]:[]),
    ...(contagens?[async()=>['contagens',await rpc('integracao_contagens_clientes')]]:[]),
    ...completas.map(table=>async()=>{const filtro=tabelas&&!escopo?filtroIncremental(table,anterior):null;return filtro?['incremental',[table,await lerPaginas(table,filtro,opcoes)]]:['tabela',[table,table==='meta_historico'&&historicoSobDemanda?await lerHistoricoResumido(inteiros,opcoes):await lerPaginas(table,'',opcoes)]];}),
    ...filtradas.map(([t,e])=>lerEscopo(t,e,e.ids)),
  ]);
  scope.conferir();
  const de=tipo=>lidas.filter(([k])=>k===tipo).map(([,v])=>v);
  if(perfis)registrarContrato(scope.owner,de('contrato')[0]);
  const result = {...(anterior||{}),...Object.fromEntries(de('tabela'))};
  // BD-M8: auditoria e histórico de metas lidos inteiros renovam a marca; numa
  // leitura por grupo chegam só as linhas desde a marca, unidas pela chave.
  const marcas={...(anterior?._leituraIncremental||{})};
  for(const [t,rows] of de('tabela'))if(LEITURA_INCREMENTAL[t]){const m=marcaDaLeitura(t,rows);if(m)marcas[t]=m;else delete marcas[t];}
  for(const [t,rows] of de('incremental')){const {chave}=LEITURA_INCREMENTAL[t];result[t]=substituirEscopo(t,result[t],chave,rows.map(r=>r[chave]),rows);marcas[t]=avancarMarca(t,marcas[t],rows);}
  result._leituraIncremental=marcas;
  for(const [t] of de('incremental')){const ids=paisNovos(t,anterior,result);if(!ids.length)continue;const {pai}=LEITURA_INCREMENTAL[t];result[t]=substituirEscopo(t,result[t],pai.coluna,ids,await lerFiltrado(t,pai.coluna,ids,opcoes));scope.conferir();}
  // USO-M4: metas whose whole history is in this base. A whole-mode read keeps
  // exactly `inteiros`; scoped reads add their metas; incremental keeps them.
  if(historicoSobDemanda){
    const escopoHistorico=filtradas.some(([t,e])=>t==='meta_historico'&&e.coluna==='meta_id')?escopo.meta_historico.ids:[];
    result._historicoMetas=juntarHistoricoMetas(de('tabela').some(([t])=>t==='meta_historico')?inteiros:anterior?._historicoMetas,escopoHistorico);
  }
  if(contagens)result._contagensClientes=de('contagens')[0];
  // projetar reúne complementos; não reutilize cópias de tabelas próprias removidas.
  if(tabelas&&!tabelas.includes('integracao_complementos'))result.integracao_complementos=(result.integracao_complementos||[]).filter(e=>!e._tabela||e._tabela==='integracao_complementos');
  const aplicar=lista=>{for(const [t,e,ids,rows] of lista)result[t]=substituirEscopo(t,result[t],e.coluna,ids,rows);};
  aplicar(de('escopo'));
  if(escopo){
    // Child ids read just now (e.g. a checklist item added elsewhere) also
    // select their complements, so the projection matches a complete read.
    const filhosLidos=([origem,campo])=>{const o=escopo[origem];if(!o)return [];const chaves=new Set(o.ids.map(String));return (result[origem]||[]).filter(r=>chaves.has(String(r[o.coluna]))).map(r=>r[campo]).filter(v=>v!=null).map(String);};
    const extras=filtradas.filter(([,e])=>e.incluirDe).map(([t,e])=>{const ja=new Set(e.ids.map(String));return [t,e,[...new Set(e.incluirDe.flatMap(filhosLidos))].filter(id=>!ja.has(id))];}).filter(([,,ids])=>ids.length);
    if(extras.length){aplicar((await emParalelo(extras.map(([t,e,ids])=>lerEscopo(t,e,ids)))).map(([,v])=>v));scope.conferir();}
  }
  // The existing ERP directory exposes names/roles without exposing personal fields.
  if(perfis)result.profiles = de('diretorio')[0].map(p => ({ ...p, ativo: true, ...(result.profiles.find(x => x.id === p.id) || {}) }));
  if(!tabelas||tabelas.some(t=>['fin_receb_clientes','integracao_moradores'].includes(t))){
  result.fin_receb_clientes=[];result.integracao_moradores=[];
  for(const municipio of municipios){const carga=await lerMoradoresMunicipio(municipio);result.fin_receb_clientes.push(...carga.clientes);result.integracao_moradores.push(...carga.complementos);}
  }
  scope.conferir();return result;
}
// BD-C2 and SYNC-C10 protections live in carga-municipio.js (shared with the
// server export of contacts, USO-C5): pages of 500 clients, fallback to the old
// call (PGRST202), revision/count/repetition checks and up to 3 full retries.
export async function lerMoradoresMunicipio(municipio) {
  const scope=capturarSessao();
  return lerCargaMunicipio({
    pagina:(inicio,paginado)=>requisicao('rpc/integracao_moradores_carga',{method:'POST',body:JSON.stringify(paginado?{municipio,resumo:false,inicio,clientes_paginados:true}:{municipio,resumo:false,inicio})}),
    semParametro:e=>e?.code==='PGRST202',conferir:()=>scope.conferir(),
    alterada:()=>Object.assign(new Error('Os clientes do município mudaram durante a leitura. Abra o município novamente.'),{code:'CARGA_ALTERADA'}),
  });
}
// agrupado: só as contagens por município, remessa e núcleo (VIZ-C7), sem uma linha por morador.
export async function lerResumoMoradores(db,{agrupado=false}={}) {
  const scope=capturarSessao();scope.conferir();
  // Refresh the caller's session if needed, without exposing it to application state.
  await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
  const contexto=Object.fromEntries(['nucleos','campos','checklistCampo','ajustesRequisitos','ajustesMunicipio'].map(k=>[k,db[k]]));
  contexto.nucleos=(db.nucleos||[]).map(({id,codigo,criterio,municipioId})=>({id,codigo,criterio,municipioId}));
  scope.conferir();const response=await fetch('/api/resumo-moradores',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`},body:JSON.stringify(agrupado?{contexto,agrupado:true}:{contexto}),signal:AbortSignal.timeout(90000)});
  const body=await response.json();scope.conferir();
  if(!response.ok)throw Object.assign(new Error(body.message||'Não foi possível carregar as pendências.'),{status:response.status,code:body.code});
  if(agrupado){if(!Array.isArray(body.grupos))throw new Error('Resumo das pendências incompleto.');return body.grupos;}
  return expandirResumo(body.resumo);
}
export const copy = x => structuredClone(x);
export const eq = igualSemantico;
const text = x => x ?? '';
const normalize = x => text(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const userId = id => id ? `erp_${id}` : '';
const rawUser = id => id?.startsWith('erp_') ? id.slice(4) : id || null;
const nullText = x => x === '' || x === undefined ? null : x;
const uuid = id => /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id || '');
const fieldValue=(value,path)=>path.split('.').reduce((v,k)=>v?.[k],value);
const decimal=v=>Number(typeof v==='string' && v.includes(',')?v.replace(/\./g,'').replace(',','.'):v||0);
const vazio=v=>v==null || (typeof v==='string' && !v.trim());
const numeroComercial=codificarNumeroFinanceiro;
const group = (rows, key, id) => (rows || []).filter(r => r[key] === id);
const nestedFields={nucleos:['andamentos','observacoes','historicoEtapas'],metas:['responsaveis','checklist','comentarios','historico','arquivos','associacao_tipo','associacao_id'],planos:['etapas','comentarios','documentos'],etapas:['responsaveis','entregaveis','comentarios'],ordensServico:['comentarios'],eventos:['respostas','participantes','entidade','agendaId','serieERP'],conversas:['mensagens','participantes','entidade','criadoPor','exclusaoSolicitada']};
const sectors = SETOR_POR_TIPO_PERFIL;

// Metadata is kept separately from each rendered entity, so it never becomes app data.
export function projetar(base, local) {
  base={...base,integracao_complementos:reunirComplementos(base)};
  const perfis=new Set(base.profiles.map(p=>p.id));
  // Canonicalize only users explicitly linked to a real profile, never by name/email.
  const usuariosExtras=base.integracao_complementos.filter(e=>e.colecao==='usuarios'&&perfis.has(e.dados?.erpRef)&&(!e.referencia_id||e.referencia_id===e.dados.erpRef));
  const aliases=Object.fromEntries([...usuariosExtras.map(e=>({id:e.registro_id,erpRef:e.dados.erpRef})),...(local.usuarios||[])].filter(u=>uuid(u.erpRef)&&perfis.has(u.erpRef)).map(u=>[u.id,userId(u.erpRef)]));
  const extrasProjetados=base.integracao_complementos.map(e=>e.colecao==='usuarios'&&aliases[e.registro_id]?{...e,registro_id:aliases[e.registro_id],dados:remapearIdentidades(e.dados,aliases)}:e);
  const relink=value=>remapearIdentidades(value,aliases);
  const db = relink(copy(local)), bindings = [];
  db._contagensClientes=base._contagensClientes??null;
  if(base._moradoresResumo){
    const loaded=new Set((base.fin_receb_clientes||[]).map(r=>r.id));
    const own=new Set((base.integracao_moradores||[]).map(r=>r.registro_id));
    const keep=(db.processos||[]).filter(p=>!p._resumo&&(!p._compartilhado||loaded.has(p.financeiroRef||p.id)||own.has(p.id)));
    const ids=new Set(keep.map(p=>p.id));
    db.processos=[...keep,...base._moradoresResumo.filter(p=>!ids.has(p.id))];
  }
  for(const c of ['auditoria','notificacoes','regrasIA','tiposDocumento','advogados','camposComercial'])if(Array.isArray(db[c]))db[c]=db[c].filter(r=>!r._compartilhado);
  const names = Object.fromEntries(base.profiles.map(p => [p.id,p.nome]));
  // PEND-20: a linha erp_<id> é a que recebe as gravações; uma linha antiga religada a ela (id local) não a substitui.
  // Decide pelo registro_id de origem (a linha erp_<id> também vira objeto novo quando o alias existe), não pela ordem.
  // A chave é única por linha de origem: só a canônica (registro_id já igual à chave) substitui o que estiver no Map.
  const extra = new Map();
  extrasProjetados.forEach((r,i)=>{const k=`${r.colecao}:${r.registro_id}`,canonica=base.integracao_complementos[i].registro_id===r.registro_id;
    if(!canonica&&extra.has(k))return;extra.set(k,r);});
  const bind = (collection, row, view, map, table, parent = null) => {
    const p=parent?(db[parent.collection]||[]).find(x=>x.id===parent.id):null;
    const siblings=parent ? (parent.childId?p?.[parent.field]?.find(x=>x.id===parent.childId)?.[parent.childField]:p?.[parent.field]) : db[collection];
    const existing = (siblings || []).find(x => x.id === view.id || x.erpId === row.id || x.erpRef === row.id || x.externo?.kanbanId === row.id);
    if (existing) view.id = existing.id;
    const extension = extra.get(`${collection}:${view.id}`);
    const saved=unirCampos(existing?._resumo?{}:existing||{},extension?.dados||{});
    const value = { ...saved, ...view };
    // Version metadata is read-only and participates in automatic reconciliation.
    if(row.updated_at)value._atualizadoEm=row.updated_at;
    const canonical=new Set(['id','erpId','erpRef','financeiroRef','tipoERP','setorERP',...(collection==='usuarios'?['setor']:[]),'origem','externo','criadoPor','criadoEm','_atualizadoEm',...Object.keys(map).map(p=>p.split('.')[0]),...(nestedFields[collection]||[])]);
    for(const [field,v] of Object.entries(extension?.dados||{}))if(!canonical.has(field))value[field]=copy(v);
    const ownFields={usuarios:['tema','agendaPessoal','calendarioOculto','online','ultimaAtividade'],nucleos:['remessaId','etapa','campos','checks','criterio','codigo'],processos:['nucleoId','etapa','motivoSituacao','conjuge','endereco','imovel','social','extras','docs','checks','campos','campo','unidades'],planos:['municipioId','municipioNome','uf','remessaId'],conversas:['lidaPor']};
    for(const field of ownFields[collection]||[]) if(saved[field]!==undefined) value[field]=saved[field];
    if(collection==='conversas' && !row.entidade_id && saved.entidade)value.entidade=saved.entidade;
    if(collection==='processos') {
      // Pessoa jurídica (campo do Integrado): o documento canônico cpf_cnpj vale como CNPJ e o CPF fica vazio.
      const pj=saved.requerente?.tipoPessoa==='juridica';
      value.requerente={...view.requerente,...saved.requerente,nome:row.nome,cpf:pj?'':(row.cpf_cnpj||''),cnpj:pj?(row.cpf_cnpj||''):(saved.requerente?.cnpj||'')};
      if(pj){delete map['requerente.cpf'];map['requerente.cnpj']='cpf_cnpj';}
      if(saved.situacao && (saved.situacao==='Ativo')===row.ativo)value.situacao=saved.situacao;
      const amounts=COLUNAS_FINANCEIRAS;
      value.comercial={modalidade:Number(row.valor_entrada)>0?'Entrada e parcelas':'Parcelado sem entrada',reajuste:'Sem reajuste',observacoes:'',...saved.comercial,primeiroVencimento:row.primeiro_vencimento||''};
      for(const [field,column] of Object.entries(amounts)) {value.comercial[field]=projetarNumeroFinanceiro(row[column]);map[`comercial.${field}`]={column,encode:v=>numeroComercial(field,v)};}
      map['comercial.primeiroVencimento']='primeiro_vencimento';
    }
    bindings.push({ collection, id: value.id, table, key: {id:row.id}, row, map, parent, view: value });
    return value;
  };
  const merge = (collection, rows) => {
    const ids = new Set(rows.map(x => x.id));
    // Keep unmatched local records. No import replaces a collection or deletes a record.
    db[collection] = [...rows, ...(db[collection] || []).filter(x => !ids.has(x.id) && (!x._compartilhado || (collection==='processos'&&x._resumo)))];
    rows.forEach(x => { x._compartilhado = true; });
  };
  const direct = fields => Object.fromEntries(fields.split(',').map(x => [x,x]));
  merge('usuarios', base.profiles.map(p => bind('usuarios',p,{id:userId(p.id),erpRef:p.id,nome:p.nome,email:p.email || '',tipoERP:p.tipo,setorERP:p.setor,setor:setorDoPerfilERP(p, sectors),funcao:p.tipo?.startsWith('Diretor') || p.tipo === 'Administrador' ? 'Diretor' : 'Analista',ativo:p.ativo !== false,origem:'ERP',online:false,agendaPessoal:[],calendarioOculto:[]},{nome:'nome',email:'email',ativo:'ativo',setor:{column:'setor',encode:rotuloPerfilDoSetor}},'profiles')));
  const uid = id => db.usuarios.find(x=>x.erpRef===id)?.id || userId(id);
  merge('municipios',base.fin_receb_municipios.map(m=>bind('municipios',m,{id:m.id,nome:m.nome,uf:m.uf,prefixo:m.prefixo,origem:['ERP'],criado:text(m.created_at).slice(0,10)},direct('nome,uf,prefixo'),'fin_receb_municipios')));
  merge('remessas',(base.fin_receb_remessas||[]).map(r=>bind('remessas',r,{id:r.id,municipioId:r.municipio_id,numero:Number(text(r.codigo).match(/\d+$/)?.[0])||1,titulo:r.nome||r.codigo,criada:text(r.created_at).slice(0,10),origem:['ERP'],externo:{financeiro:r.id}}, {titulo:'nome',municipioId:'municipio_id'},'fin_receb_remessas')));
  const pessoa=()=>({nome:'',statusCRM:'',statusFinanceiro:'',sexo:'',nacionalidade:'Brasileira',rg:'',rgOrgao:'',cpf:'',nascimento:'',mae:'',pai:'',estadoCivil:'',regimeBens:'',dataUniao:'',profissao:'',renda:'',telefone:'',email:''});
  const residentsByReference=new Map(base.integracao_complementos.filter(e=>e.colecao==='processos'&&e.referencia_id).map(e=>[e.referencia_id,e.registro_id]));
  const residentRows=new Map(base.integracao_complementos.filter(e=>e.colecao==='processos').map(e=>[e.registro_id,e]));
  merge('processos',(base.fin_receb_clientes||[]).map(r=>{
    let found=(db.processos||[]).find(p=>p.id===r.id || p.financeiroRef===r.id);
    // PEND-16: a referência gravada no servidor vale mais que a ligação da base local
    // anterior. Depois de uma religação, não fica com o cliente a ficha cuja linha aponta
    // para outro cliente, nem, quando outra ficha aponta para ele, a ficha automática
    // (id = cliente, sem linha própria) ou a ficha com linha sem referência.
    const ref=residentsByReference.get(r.id);
    if(found&&found.id!==ref){
      const linha=residentRows.get(found.id);
      if(linha?linha.referencia_id!==r.id&&(ref||linha.referencia_id):ref&&found.id===r.id)found=ref?(db.processos||[]).find(p=>p.id===ref)||null:null;
    }
    const old=found?._resumo?{id:found.id}:found||{id:ref||r.id};
    return bind('processos',r,{id:old?.id||r.id,financeiroRef:r.id,municipioId:r.municipio_id,remessaId:r.remessa_id,codigo:r.codigo,nucleoId:old?.nucleoId||'',etapa:old?.etapa||0,situacao:r.ativo?'Ativo':'Inativo',motivoSituacao:old?.motivoSituacao||'',requerente:{...pessoa(),...old?.requerente,nome:r.nome,cpf:r.cpf_cnpj||''},conjuge:old?.conjuge||pessoa(),endereco:old?.endereco||{logradouro:'',numero:'',complemento:'',bairro:'',municipio:'',uf:'',cep:''},imovel:old?.imovel||{area:'',comprovantePosse:''},social:old?.social||{ocupantes:'',rendaFamiliar:'',possuiImovel:'',modalidade:''},extras:old?.extras||{},docs:old?.docs||[],checks:old?.checks||{},campos:old?.campos||{},campo:old?.campo||{respostas:{},fotos:[],data:'',por:'',geo:null},numeroCliente:numeroDoCodigoMorador(r.codigo),unidades:old?.unidades||[{id:`unidade_${r.id}`,area:'',memorial:'',loteQuadra:''}]}, {codigo:'codigo',municipioId:'municipio_id',remessaId:'remessa_id','requerente.nome':'nome','requerente.cpf':'cpf_cnpj',situacao:{column:'ativo',encode:situacaoAtiva}},'fin_receb_clientes');
  }));
  // Municípios sintéticos (criados só a partir do nome no kanban, id "municipio_...") são substituídos pelo registro real
  // do financeiro quando ele passa a existir, e tudo que apontava para o sintético é religado ao id real.
  {
    const reais=db.municipios.filter(m=>uuid(m.id)); const troca={};
    db.municipios=db.municipios.filter(m=>{ if(uuid(m.id))return true; const real=reais.find(r=>normalize(r.nome)===normalize(m.nome)&&(r.uf||'SC')===(m.uf||'SC')); if(real){troca[m.id]=real.id;return false;} return true; });
    if(Object.keys(troca).length) for(const col of ['remessas','nucleos','processos','planos']) (db[col]||[]).forEach(x=>{ if(troca[x.municipioId]) x.municipioId=troca[x.municipioId]; });
  }
  const municipality = (name,uf) => {
    let m = db.municipios.find(x=>normalize(x.nome)===normalize(name) && (x.uf||'SC')===(uf||'SC'));
    if (!m) { m={id:`municipio_${normalize(name)}_${uf||'SC'}`,nome:name,uf:uf||'SC',prefixo:'',origem:['ERP'],criado:''}; db.municipios.push(m); }
    return m;
  };
  const comment = r=>({id:r.id,autor:names[r.autor_id]||r.autor_nome||'Equipe',por:names[r.autor_id]||r.autor_nome||'Equipe',texto:r.texto,data:r.created_at,setor:r.autor_setor||''});
  merge('nucleos',base.processos_kanban.filter(k=>!k.excluido_erp).map(k=>{
    const m=municipality(k.municipio,k.estado);
    const old=(db.nucleos||[]).find(x=>x.externo?.kanbanId===k.id || x.id===k.id);
    const id=old?.id||k.id;
    const nested=(table, collection, map, make)=>group(base[table],'processo_id',k.id).map(r=>bind(collection,r,make(r),map,table,{collection:'nucleos',id,field:collection}));
    return bind('nucleos',k,{id,ativo:k.ativo!==false,municipioId:m.id,remessaId:old?.remessaId||null,codigo:old?.codigo||k.nucleo,nome:k.nucleo,etapa:old?.etapa||0,campos:old?.campos||{},checks:old?.checks||{},criterio:old?.criterio||{salarioMinimo:'1518,00',rendaMaxima:'5'},responsavel:names[k.responsavel_id]||'',origem:['ERP'],externo:{...old?.externo,kanbanId:k.id,erp:k.nucleo},prioridade:k.prioridade||'Normal',pendencia:text(k.pendencia),prazoSLA:text(k.sla_prazo),etapaProcesso:k.etapa_atual,etapaPrefeitura:text(k.etapa_prefeitura),etapaPrefeituraIniciadaEm:text(k.etapa_prefeitura_iniciada_em),etapaIniciadaEm:text(k.etapa_iniciada_em),observacaoInterna:text(k.observacao_interna),
      andamentos:nested('processos_kanban_andamentos','andamentos',{status:'status',operacional:'status_operacional',descricaoCliente:'descricao_cliente',observacao:'observacao_interna',previsao:'previsao',data:'data_atualizacao',visivelIA:'visivel_ia',orientacaoIA:'orientacao_ia'},r=>({id:r.id,status:text(r.status),operacional:text(r.status_operacional),descricaoCliente:text(r.descricao_cliente),observacao:text(r.observacao_interna),visivelIA:r.visivel_ia===true,orientacaoIA:text(r.orientacao_ia),previsao:text(r.previsao),data:r.data_atualizacao||r.created_at,por:r.origem||'ERP',origem:r.origem,criadoEm:r.created_at||''})).sort((a,b)=>String(b.data||'').localeCompare(String(a.data||''))||String(b.criadoEm).localeCompare(String(a.criadoEm))),
      observacoes:nested('processos_kanban_observacoes','observacoes',{texto:'texto'},comment),
      historicoEtapas:group(base.processos_kanban_historico,'processo_id',k.id).map(r=>({id:r.id,de:r.etapa_anterior,para:r.etapa_nova,fluxo:r.fluxo||'interno',por:names[r.alterado_por]||'Equipe',observacao:text(r.observacao),data:r.created_at})),
    },{nome:'nucleo',prioridade:'prioridade',pendencia:'pendencia',prazoSLA:'sla_prazo',etapaProcesso:'etapa_atual',etapaPrefeitura:'etapa_prefeitura',etapaPrefeituraIniciadaEm:'etapa_prefeitura_iniciada_em',etapaIniciadaEm:'etapa_iniciada_em',observacaoInterna:'observacao_interna',responsavel:{column:'responsavel_id',encode:v=>base.profiles.find(p=>p.nome===v)?.id||null}},'processos_kanban');
  }));
  merge('setoresMeta',base.meta_setores.map(r=>bind('setoresMeta',r,{id:r.id,nome:r.nome,ativo:r.ativo},direct('nome,ativo'),'meta_setores')));
  merge('ordensServico',base.ordens_servico.map(r=>bind('ordensServico',r,{id:r.id,nome:r.nome,nucleoReferente:text(r.nucleo_referente),etapaAtual:text(r.etapa_atual),municipio:text(r.municipio),estado:text(r.estado),observacoes:text(r.observacoes),criadoEm:r.created_at,comentarios:group(base.ordem_servico_comentarios,'ordem_servico_id',r.id).map(comment)}, {nome:'nome',nucleoReferente:'nucleo_referente',etapaAtual:'etapa_atual',municipio:'municipio',estado:'estado',observacoes:'observacoes'},'ordens_servico')));
  const association = (type,id) => type === 'processo' ? {tipo:'nucleo',id:db.nucleos.find(n=>n.externo?.kanbanId===id)?.id||id} : {tipo:type,id};
  merge('metas',base.metas.map(r=>{
    const a=r.integracao_nucleo_id ? association('processo',r.integracao_nucleo_id) : association(r.associacao_tipo,r.associacao_id);
    return bind('metas',r,{id:r.id,erpId:r.id,titulo:r.titulo,observacoes:text(r.observacoes),semana_inicio:text(r.semana_inicio),prazo:text(r.prazo),status:r.status,setor:base.meta_setores.find(s=>s.id===r.setor_id)?.nome||'',associacao_tipo:a.tipo,associacao_id:a.id||'',nucleos:a.tipo==='nucleo'?[a.id]:[],criadoPor:uid(r.created_by),icone:text(r.icone),responsaveis:group(base.meta_responsaveis,'meta_id',r.id).map(x=>uid(x.usuario_id)),
      checklist:group(base.meta_checklist,'meta_id',r.id).map(x=>bind('checklist',x,{...x,concluido_por:names[x.concluido_por]||''},{titulo:'titulo',concluido:'concluido',concluido_em:'concluido_em'},'meta_checklist',{collection:'metas',id:r.id,field:'checklist'})),
      arquivos:[...group(base.meta_arquivos,'meta_id',r.id).map(x=>bind('arquivos',x,{id:x.id,nome:x.nome,tipo:x.mime_type,tamanho:Number(x.tamanho_bytes),chave:`erp-storage|documentos|${x.caminho_storage}`,por:names[x.enviado_por]||'Equipe',data:x.created_at},{},'meta_arquivos',{collection:'metas',id:r.id,field:'arquivos'})),...((db.metas||[]).find(m=>m.id===r.id)?.arquivos||[]).filter(a=>!a.chave?.startsWith('erp-storage|')&&!group(base.meta_arquivos,'meta_id',r.id).some(f=>f.id===a.id))],
      comentarios:group(base.meta_comentarios,'meta_id',r.id).map(x=>bind('comentarios',x,{...comment(x),autorId:uid(x.autor_id)},{texto:'texto'},'meta_comentarios',{collection:'metas',id:r.id,field:'comentarios'})),historico:group(base.meta_historico,'meta_id',r.id).map(x=>({id:x.id,acao:x.acao,descricao:text(x.descricao),autor:names[x.autor_id]||'Equipe',autorId:uid(x.autor_id),data:x.created_at})),
    },{...direct('titulo,observacoes,semana_inicio,prazo,status,icone'),setor:{column:'setor_id',encode:v=>base.meta_setores.find(s=>s.nome===v)?.id||null},},'metas');
  }));
  merge('planos',base.planos_trabalho.map(r=>{
    const project=base.projetos.find(p=>p.id===r.projeto_id);
    const m=db.municipios.find(m=>normalize(project?.nome||r.titulo).includes(normalize(m.nome)));
    return bind('planos',r,{id:r.id,projetoId:r.projeto_id||null,titulo:r.titulo,descricao:text(r.descricao),status:r.status,icone:text(r.icone),municipioId:m?.id||null,municipioNome:project?.nome||r.titulo,uf:m?.uf||'',criadoEm:r.created_at,documentos:(base.documentos||[]).filter(d=>(r.projeto_id && d.projeto_id===r.projeto_id)||group(base.etapas_plano,'plano_id',r.id).some(e=>e.id===d.etapa_plano_id)).map(d=>({id:d.id,nome:d.nome,tipo:d.mime_type,chave:`erp-storage|documentos|${d.caminho_storage}`})),
      etapas:group(base.etapas_plano,'plano_id',r.id).sort((a,b)=>a.ordem-b.ordem).map(e=>bind('etapas',e,{id:e.id,titulo:e.titulo,descricao:text(e.descricao),ordem:e.ordem,status:e.status,prioridade:e.prioridade,inicio:text(e.inicio_prazo),prazo:text(e.prazo),icone:text(e.icone),responsaveis:group(base.etapa_responsaveis,'etapa_id',e.id).map(x=>uid(x.usuario_id)),
        entregaveis:group(base.entregaveis,'etapa_id',e.id).map(x=>bind('entregaveis',x,{id:x.id,titulo:x.titulo,concluido:x.concluido,por:names[x.concluido_por]||'',em:text(x.concluido_em)},{titulo:'titulo',concluido:'concluido',em:'concluido_em'},'entregaveis',{collection:'planos',id:r.id,field:'etapas',childId:e.id,childField:'entregaveis'})),comentarios:group(base.comentarios_plano,'integracao_etapa_id',e.id).map(comment),
      },{...direct('titulo,descricao,ordem,prioridade,prazo,icone'),inicio:'inicio_prazo',status:'status'},'etapas_plano',{collection:'planos',id:r.id,field:'etapas'})),comentarios:group(base.comentarios_plano,'plano_id',r.id).map(comment),
    },{...direct('titulo,descricao,status,icone'),projetoId:'projeto_id'},'planos_trabalho');
  }));
  merge('agendas',base.erp_agendas.map(r=>bind('agendas',r,{id:r.id,nome:r.nome,cor:r.cor},direct('nome,cor'),'erp_agendas')));
  merge('eventos',base.erp_eventos.map(r=>bind('eventos',r,{id:r.id,titulo:r.titulo,descricao:r.descricao,inicio:r.inicio,fim:r.fim,agendaId:r.agenda_id||'',entidade:r.entidade_id?association(r.entidade_tipo,r.entidade_id):null,participantes:r.participantes.map(uid),publico:r.publico,cor:r.cor,status:r.status,criadoPor:uid(r.created_by),recorrencia:'nenhuma',serieERP:r.serie_id,respostas:Object.fromEntries(group(base.erp_evento_respostas,'evento_id',r.id).map(x=>[uid(x.usuario_id),x.resposta]))},{...direct('titulo,descricao,publico,cor,status'),inicio:{column:'inicio',encode:v=>new Date(v).toISOString()},fim:{column:'fim',encode:v=>new Date(v).toISOString()},agendaId:'agenda_id',participantes:{column:'participantes',encode:v=>v.map(rawUser)}},'erp_eventos')));
  merge('conversas',base.erp_conversas.filter(r=>!r.excluido_em).map(r=>bind('conversas',r,{id:r.id,tipo:r.tipo,titulo:r.titulo,entidade:r.entidade_id?association(r.entidade_tipo,r.entidade_id):null,participantes:r.participantes.map(uid),criadoPor:uid(r.created_by),exclusaoSolicitada:(()=>{const req=(base.erp_exclusoes_chat||[]).find(x=>x.conversa_id===r.id && x.status==='pendente');return req?{id:req.id,por:uid(req.solicitado_por),motivo:req.motivo,data:req.created_at}:null;})(),lidaPor:{},mensagens:group(base.erp_mensagens,'conversa_id',r.id).sort((a,b)=>a.created_at.localeCompare(b.created_at)).map(x=>bind('mensagens',x,{id:x.id,autorId:uid(x.autor_id),texto:x.texto,data:x.created_at,eventoId:x.evento_id,respostaId:x.resposta_id||null,arquivoERP:x.arquivo_path?{caminho:x.arquivo_path,nome:x.arquivo_nome}:null},{texto:'texto',autorId:'autor_id',data:'created_at',eventoId:'evento_id',respostaId:'resposta_id',arquivoERP:'arquivo_path'},'erp_mensagens',{collection:'conversas',id:r.id,field:'mensagens'}))},direct('titulo,tipo'),'erp_conversas')));
  // Additional Integração data is additive and does not replace canonical columns.
  for (const e of extrasProjetados) {
    if (e.colecao==='config') { db[e.registro_id]=copy(e.dados.valor); continue; }
    if (!Array.isArray(db[e.colecao])) {if(tabelasProprias.includes(e._tabela)&& !['etapas','entregaveis','mensagens','checklist','arquivos'].includes(e.colecao))db[e.colecao]=[];else continue;}
    const current=db[e.colecao].find(x=>x.id===e.registro_id);
    if (!current) db[e.colecao].push({...copy(e.dados),id:e.registro_id,_compartilhado:true});
    else if(!bindings.some(b=>!b.parent && b.collection===e.colecao && b.id===e.registro_id)) {Object.assign(current,unirCampos(current,e.dados),{_compartilhado:true});if(e.colecao==='processos'){delete current._resumo;delete current._pendencias;delete current._campoCompleto;}}
  }
  return {db,bindings,base};
}

const at = (db,b) => {
  if (!b.parent) return (db[b.collection]||[]).find(x=>x.id===b.id);
  const p=(db[b.parent.collection]||[]).find(x=>x.id===b.parent.id);
  const list=b.parent.childId ? p?.[b.parent.field]?.find(x=>x.id===b.parent.childId)?.[b.parent.childField] : p?.[b.parent.field];
  return (list||[]).find(x=>x.id===b.id);
};
// Deterministic local refusals while encoding an edit: nothing was sent and a
// retry cannot change the outcome, so they are validation (422), not transport.
const erroLocal=(mensagem,code='EDICAO_LOCAL_INVALIDA')=>Object.assign(new Error(mensagem),{code,status:422});
// Documento oficial (cpf_cnpj) quando a ficha troca entre pessoa física e jurídica.
// undefined = não houve troca, ou o documento do novo tipo ainda não foi informado
// (nesse caso a coluna não é apagada por conta própria).
export function documentoAoTrocarTipoPessoa(antes,depois) {
  const pj=x=>x?.requerente?.tipoPessoa==='juridica';
  if(pj(antes)===pj(depois)) return undefined;
  const documento=String((pj(depois)?depois?.requerente?.cnpj:depois?.requerente?.cpf)??'').trim();
  return documento||undefined;
}
const perfilDoResponsavel=(id,before,after,state)=>{
  const direto=rawUser(id);
  if((state.base.profiles||[]).some(p=>p.id===direto))return direto;
  const refs=new Set([...(before.usuarios||[]),...(after.usuarios||[]),...(state.base.integracao_complementos||[]).filter(e=>e.colecao==='usuarios'&&e.registro_id===id&&(!e.referencia_id||e.referencia_id===e.dados?.erpRef)).map(e=>({...e.dados,id:e.registro_id}))].filter(u=>u.id===id&&uuid(u.erpRef)).map(u=>u.erpRef));
  return refs.size===1?[...refs][0]:direto;
};
// SYNC-M12: the same rule as RESPONSAVEL_INDISPONIVEL below. Only a newly
// assigned responsável without an active ERP profile is listed; existing
// assignments are never touched.
export function responsaveisIndisponiveis(before,after,state){
  const lista=[];
  if(!state?.base||!before)return lista;
  for(const m of after?.metas||[]){
    if(ideiaPlanejamento(m)||!uuid(m.id))continue;
    const anterior=(before.metas||[]).find(x=>x.id===m.id);
    const prev=ideiaPlanejamento(anterior) && !(state.base.metas||[]).some(x=>x.id===m.id) ? null : anterior;
    const anteriores=new Set((prev?.responsaveis||[]).map(id=>perfilDoResponsavel(id,before,after,state)));
    for(const responsavel of m.responsaveis||[]){
      const u=perfilDoResponsavel(responsavel,before,after,state),perfil=(state.base.profiles||[]).find(p=>p.id===u);
      if(anteriores.has(u)||perfil?.ativo===true)continue;
      const usuario=[...(after.usuarios||[]),...(before.usuarios||[])].find(x=>x.id===responsavel);
      lista.push({metaId:m.id,meta:m.titulo||'',responsavel,nome:perfil?.nome||usuario?.nome||''});
    }
  }
  return lista;
}
// Removes only those responsáveis; the rest of the edit is kept as it is.
export function semResponsaveisIndisponiveis(before,after,state){
  const removidos=responsaveisIndisponiveis(before,after,state);
  if(!removidos.length)return {dados:after,removidos};
  const dados=copy(after);
  for(const m of dados.metas){const fora=new Set(removidos.filter(x=>x.metaId===m.id).map(x=>x.responsavel));if(fora.size)m.responsaveis=m.responsaveis.filter(r=>!fora.has(r));}
  return {dados,removidos};
}
export function alteracoesCompartilhadas(before,after,state,actor) {
  const ops=[];
  for (const b of state.bindings) {
    if(b.parent && !(after[b.parent.collection]||[]).some(x=>x.id===b.parent.id)) continue;
    const old=at(before,b), next=at(after,b);
    if (!old || !next) {
      if(old && !next) {
        if(b.table==='erp_mensagens')throw erroLocal('Mensagens existentes são preservadas no histórico do ERP.');
        if(b.table==='erp_conversas') {if(!old.exclusaoSolicitada?.id)throw erroLocal('Solicite a exclusão da conversa antes de aprová-la.');ops.push({action:'decidir_exclusao',payload:{id:old.exclusaoSolicitada.id,status:'aprovado'}});}
        else if(b.table==='erp_eventos') ops.push({action:'evento_status',payload:{id:b.row.id,status:'cancelado'},expected:{status:b.row.status},table:b.table,key:b.key});
        else if(b.table==='processos_kanban') ops.push({table:b.table,key:b.key,expected:esperadoNaExclusao(b.table,b.row),changes:{excluido_erp:true}});
        else ops.push({table:b.table,key:b.key,expected:esperadoNaExclusao(b.table,b.row),remove:true});
      }
      continue;
    }
    const changes={}, expected={};
    for (const [field,descriptor] of Object.entries(b.map)) {
      if(eq(fieldValue(old,field),fieldValue(next,field))) continue;
      const column=typeof descriptor==='string'?descriptor:descriptor.column;
      const val=typeof descriptor==='string'?nullText(fieldValue(next,field)):descriptor.encode(fieldValue(next,field));
      changes[column]=val; expected[column]=b.row[column]??null;
    }
    if(b.table==='metas' && (!eq(old.associacao_tipo,next.associacao_tipo)||!eq(old.associacao_id,next.associacao_id))) {
      Object.assign(changes,{associacao_tipo:next.associacao_tipo==='nucleo'?'avulsa':next.associacao_tipo,associacao_id:next.associacao_tipo==='nucleo'?null:nullText(next.associacao_id),integracao_nucleo_id:next.associacao_tipo==='nucleo'?(after.nucleos.find(n=>n.id===next.associacao_id)?.externo?.kanbanId||next.associacao_id):null});
      for(const k of ['associacao_tipo','associacao_id','integracao_nucleo_id']) expected[k]=b.row[k]??null;
    }
    if(b.table==='processos_kanban' && old.municipioId!==next.municipioId) {
      const m=after.municipios.find(x=>x.id===next.municipioId);
      if(!m)throw erroLocal('Município não encontrado.','MUNICIPIO_NAO_ENCONTRADO');
      Object.assign(changes,{municipio:m.nome,estado:m.uf});Object.assign(expected,{municipio:b.row.municipio,estado:b.row.estado});
    }
    if(b.table==='fin_receb_clientes' && !b.parent) {
      // EDI-C2: o mapa foi montado com o tipo de pessoa anterior; o documento do novo tipo segue na mesma gravação.
      const documento=documentoAoTrocarTipoPessoa(old,next);
      if(documento!==undefined) {
        if(eq(documento,b.row.cpf_cnpj??null)) {delete changes.cpf_cnpj;delete expected.cpf_cnpj;}
        else {changes.cpf_cnpj=documento;expected.cpf_cnpj=b.row.cpf_cnpj??null;}
      }
    }
    if(Object.keys(changes).length) {
      if(b.table==='erp_agendas') ops.push({table:b.table,key:b.key,expected,changes});
      else if(b.table==='erp_eventos') {
        const rest={...changes};
        if('status' in rest && rest.status!=='ativo') { ops.push({action:'evento_status',payload:{id:b.row.id,status:rest.status},expected:{status:expected.status},table:b.table,key:b.key}); delete rest.status; }
        if('cor' in rest) { ops.push({action:'evento_cor',payload:{id:b.row.id,cor:rest.cor},expected:{cor:expected.cor},table:b.table,key:b.key}); delete rest.cor; }
        if(Object.keys(rest).length) ops.push({table:b.table,key:b.key,expected:Object.fromEntries(Object.keys(rest).map(k=>[k,expected[k]])),changes:rest});
      }
      else if(['erp_conversas','erp_mensagens'].includes(b.table)) throw erroLocal('O ERP não permite editar os dados desta conversa. A alteração local foi preservada para revisão.');
      else ops.push({table:b.table,key:b.key,expected,changes});
    }
  }
  const insert=(table,id,changes)=>ops.push({table,key:{id},insert:true,changes});
  const newItems=(a,b)=>(b||[]).filter(x=>!(a||[]).some(y=>y.id===x.id));
  const who=actor.erpRef||rawUser(actor.id), name=actor.nome;
  const perfilResponsavel=id=>perfilDoResponsavel(id,before,after,state);
  const link=e=> e ? {entidade_tipo:e.tipo==='nucleo'?'processo':e.tipo,entidade_id:after.nucleos.find(n=>n.id===e.id)?.externo?.kanbanId||e.id} : {};
  const requireUuid=id=> {if(!uuid(id)) throw erroLocal('Este cadastro local precisa ser vinculado antes de ser gravado no banco compartilhado. Os dados locais foram preservados.','CADASTRO_LOCAL_SEM_VINCULO');return id;};
  // Um município sintético (só do kanban) vira o registro real do financeiro quando ele existe com o mesmo nome e UF.
  const municipioReal=id=>{ if(uuid(id))return id; const m=after.municipios.find(x=>x.id===id); const real=m&&after.municipios.find(x=>uuid(x.id)&&normalize(x.nome)===normalize(m.nome)&&(x.uf||'SC')===(m.uf||'SC')); return real?real.id:id; };
  // These are creations requested after loading, never an import of old local rows.
  for(const m of newItems(before.municipios,after.municipios).filter(m=>!String(m.id).startsWith('municipio_'))) insert('fin_receb_municipios',requireUuid(m.id),{nome:m.nome,uf:m.uf||'SC',prefixo:nullText(m.prefixo)});
  for(const r of newItems(before.remessas,after.remessas)) {
    const m=after.municipios.find(x=>x.id===r.municipioId);
    insert('fin_receb_remessas',requireUuid(r.id),{municipio_id:requireUuid(municipioReal(r.municipioId)),codigo:r.codigo||`${m?.prefixo||''}${String(r.numero).padStart(2,'0')}`,nome:r.titulo||'',data_emissao:nullText(r.criada)});
  }
  for(const r of newItems(before.processos,after.processos)) insert('fin_receb_clientes',requireUuid(r.id),{municipio_id:requireUuid(municipioReal(r.municipioId)),remessa_id:r.remessaId?requireUuid(r.remessaId):null,codigo:r.codigo||null,nome:r.requerente?.nome||'',cpf_cnpj:nullText(r.requerente?.tipoPessoa==='juridica'?r.requerente?.cnpj:r.requerente?.cpf),ativo:situacaoAtiva(r.situacao||'Ativo'),...Object.fromEntries(Object.entries(COLUNAS_FINANCEIRAS).filter(([k])=>r.comercial?.[k]!==undefined).map(([k,v])=>[v,numeroComercial(k,r.comercial[k])])),primeiro_vencimento:nullText(r.comercial?.primeiroVencimento)});
  for(const n of after.nucleos||[]) {
    const prev=(before.nucleos||[]).find(x=>x.id===n.id);
    const id=n.externo?.kanbanId || n.id;
    if(!prev) { requireUuid(id); const m=after.municipios.find(x=>x.id===n.municipioId); insert('processos_kanban',id,{nucleo:n.nome||n.codigo,municipio:m?.nome||'',estado:m?.uf||'SC',etapa_atual:n.etapaProcesso||'Comercial',origem:'ERP',ativo:true}); }
    if(!uuid(id)) continue;
    for(const x of newItems(prev?.andamentos,n.andamentos)) insert('processos_kanban_andamentos',x.id,{processo_id:id,status:x.status,status_operacional:x.operacional,descricao_cliente:x.descricaoCliente,observacao_interna:x.observacao,visivel_ia:x.visivelIA===true,orientacao_ia:x.orientacaoIA||'',previsao:nullText(x.previsao),data_atualizacao:text(x.data).slice(0,10)||null,origem:'ERP'});
    for(const x of newItems(prev?.observacoes,n.observacoes)) insert('processos_kanban_observacoes',x.id,{processo_id:id,autor_id:who,autor_nome:name,autor_setor:x.setor||actor.setor,texto:x.texto});
    for(const x of newItems(prev?.historicoEtapas,n.historicoEtapas)) insert('processos_kanban_historico',x.id,{processo_id:id,etapa_anterior:x.de,etapa_nova:x.para,alterado_por:who,observacao:x.observacao||'',fluxo:x.fluxo||'interno'});
  }
  for(const s of newItems(before.setoresMeta,after.setoresMeta)) if(uuid(s.id)) insert('meta_setores',s.id,{nome:s.nome,ativo:s.ativo!==false,created_by:who});
  for(const m of after.metas||[]) {
    if(ideiaPlanejamento(m))continue;
    const anterior=(before.metas||[]).find(x=>x.id===m.id);
    const prev=ideiaPlanejamento(anterior) && !(state.base.metas||[]).some(x=>x.id===m.id) ? null : anterior;
    if(!prev) insert('metas',requireUuid(m.id),{titulo:m.titulo,observacoes:m.observacoes||'',semana_inicio:nullText(m.semana_inicio),prazo:nullText(m.prazo),status:m.status,setor_id:after.setoresMeta.find(s=>s.nome===m.setor && uuid(s.id))?.id||null,associacao_tipo:m.associacao_tipo==='nucleo'?'avulsa':m.associacao_tipo,associacao_id:m.associacao_tipo==='nucleo'?null:nullText(m.associacao_id),integracao_nucleo_id:m.associacao_tipo==='nucleo'?(after.nucleos.find(n=>n.id===m.associacao_id)?.externo?.kanbanId||m.associacao_id):null,created_by:who,icone:nullText(m.icone)});
    if(!uuid(m.id)) continue;
    const anteriores=new Set((prev?.responsaveis||[]).map(perfilResponsavel)),proximos=new Set((m.responsaveis||[]).map(perfilResponsavel));
    for(const u of anteriores)if(!proximos.has(u))ops.push({table:'meta_responsaveis',key:{meta_id:m.id,usuario_id:u},expected:{meta_id:m.id,usuario_id:u},remove:true});
    for(const u of [...proximos].filter(x=>!anteriores.has(x))){
      const perfil=(state.base.profiles||[]).find(p=>p.id===u);
      if(!perfil||perfil.ativo!==true)throw Object.assign(new Error('O responsável escolhido não possui perfil ativo no cadastro atual. Revise a escolha; a alteração foi preservada.'),{status:422,code:'RESPONSAVEL_INDISPONIVEL'});
      ops.push({table:'meta_responsaveis',key:{meta_id:m.id,usuario_id:perfil.id},insert:true,changes:{meta_id:m.id,usuario_id:perfil.id}});
    }
    for(const [campo,tabela] of [['checklist','meta_checklist'],['comentarios','meta_comentarios'],['historico','meta_historico']]){
      for(const x of newItems(prev?.[campo],m[campo])){
        const existente=(state.base[tabela]||[]).find(r=>r.id===x.id);
        if(existente&&existente.meta_id!==m.id)throw Object.assign(new Error('Este item já pertence a outra meta. Crie um novo item sem reutilizar seu histórico; o original foi preservado.'),{status:409,code:'IDENTIDADE_OUTRA_META'});
      }
    }
    for(const x of newItems(prev?.checklist,m.checklist)) insert('meta_checklist',x.id,{meta_id:m.id,titulo:x.titulo,concluido:!!x.concluido,concluido_em:horarioNovoChecklist(x.concluido_em),created_by:who});
    for(const x of newItems(prev?.comentarios,m.comentarios)) insert('meta_comentarios',x.id,{meta_id:m.id,autor_id:who,texto:x.texto});
    for(const x of newItems(prev?.historico,m.historico)) insert('meta_historico',x.id,{meta_id:m.id,meta_titulo:m.titulo,entidade_tipo:['ordem_servico','projeto','plano'].includes(m.associacao_tipo)?m.associacao_tipo:'avulsa',entidade_id:['ordem_servico','projeto','plano'].includes(m.associacao_tipo)?m.associacao_id:null,acao:x.acao,descricao:x.descricao||'',autor_id:who});
  }
  for(const o of after.ordensServico||[]) {
    const prev=(before.ordensServico||[]).find(x=>x.id===o.id);
    if(!prev) insert('ordens_servico',requireUuid(o.id),{nome:o.nome,nucleo_referente:o.nucleoReferente,etapa_atual:o.etapaAtual,municipio:o.municipio,estado:o.estado,observacoes:o.observacoes,created_by:who});
    if(uuid(o.id)) for(const x of newItems(prev?.comentarios,o.comentarios)) insert('ordem_servico_comentarios',x.id,{ordem_servico_id:o.id,autor_id:who,texto:x.texto});
  }
  for(const p of after.planos||[]) {
    const prev=(before.planos||[]).find(x=>x.id===p.id);
    if(!prev) insert('planos_trabalho',requireUuid(p.id),{titulo:p.titulo,descricao:p.descricao||'',status:p.status,projeto_id:p.projetoId||null,created_by:who});
    if(!uuid(p.id)) continue;
    for(const e of p.etapas||[]) {
      const old=prev?.etapas?.find(x=>x.id===e.id);
      if(!old) insert('etapas_plano',requireUuid(e.id),{plano_id:p.id,titulo:e.titulo,descricao:e.descricao||'',ordem:e.ordem,status:e.status,prioridade:e.prioridade,inicio_prazo:nullText(e.inicio),prazo:nullText(e.prazo),icone:nullText(e.icone)});
      for(const u of (old?.responsaveis||[]).filter(x=>!(e.responsaveis||[]).includes(x))) ops.push({table:'etapa_responsaveis',key:{etapa_id:e.id,usuario_id:rawUser(u)},expected:{etapa_id:e.id,usuario_id:rawUser(u)},remove:true});
      for(const u of (e.responsaveis||[]).filter(x=>!(old?.responsaveis||[]).includes(x))) ops.push({table:'etapa_responsaveis',key:{etapa_id:e.id,usuario_id:rawUser(u)},insert:true,changes:{etapa_id:e.id,usuario_id:rawUser(u)}});
      for(const x of newItems(old?.entregaveis,e.entregaveis)) insert('entregaveis',x.id,{etapa_id:e.id,titulo:x.titulo,concluido:!!x.concluido});
      // The extra nullable reference preserves the step without altering old plan-wide comments.
      for(const x of newItems(old?.comentarios,e.comentarios)) insert('comentarios_plano',x.id,{plano_id:p.id,integracao_etapa_id:e.id,autor_id:who,texto:x.texto});
    }
  }
  for(const a of newItems(before.agendas,after.agendas)) ops.push({action:'agenda',tempId:a.id,payload:{nome:a.nome,cor:a.cor}});
  for(const e of after.eventos||[]) {
    const prev=(before.eventos||[]).find(x=>x.id===e.id);
    // A never-confirmed local cancellation is not a new active reservation.
    // Keep the draft for history; existing remote cancellations use evento_status above.
    if(!prev && e.status!=='cancelado') ops.push({action:'evento',tempId:e.id,payload:{titulo:e.titulo,descricao:e.descricao,inicio:new Date(e.inicio).toISOString(),fim:new Date(e.fim).toISOString(),agenda_id:uuid(e.agendaId)?e.agendaId:null,participantes:e.participantes.map(rawUser),publico:e.publico,recorrencia:e.recorrencia||'nenhuma',repetir_ate:e.recorrenciaAte||null,...link(e.entidade)}});
    if(prev && !eq(prev.respostas?.[actor.id],e.respostas?.[actor.id])) ops.push({action:'resposta',payload:{id:e.id,resposta:e.respostas[actor.id]}});
  }
  for(const c of after.conversas||[]) {
    const prev=(before.conversas||[]).find(x=>x.id===c.id);
    if(!prev) ops.push({action:'conversa',tempId:c.id,payload:{tipo:c.tipo,titulo:c.titulo,participantes:c.participantes.map(rawUser),...link(['meta','ordem_servico'].includes(c.entidade?.tipo)?null:c.entidade)}});
    for(const x of newItems(prev?.mensagens,c.mensagens)) ops.push({action:'mensagem',tempId:x.id,payload:{conversa_id:c.id,texto:x.texto||'',evento_id:x.eventoId||null,resposta_id:x.respostaId||null}});
    if(prev?.exclusaoSolicitada?.id && !c.exclusaoSolicitada) ops.push({action:'decidir_exclusao',payload:{id:prev.exclusaoSolicitada.id,status:'rejeitado'}});
    if(c.exclusaoSolicitada && !prev?.exclusaoSolicitada) ops.push({action:'exclusao',payload:{conversa_id:c.id,motivo:c.exclusaoSolicitada.motivo}});
  }
  return ops;
}

// Three-way merge: a remote refresh never overwrites an unsaved local edit.
export function mesclarEdicoes(base,local,remote) {
  if(eq(base,local)) return copy(remote);
  if(eq(base,remote) || eq(local,remote)) return copy(local);
  if(Array.isArray(base) && Array.isArray(local) && Array.isArray(remote) && [...base,...local,...remote].every(x=>x && typeof x==='object' && x.id)) {
    const ids=[...new Set([...remote,...local].map(x=>x.id))];
    return ids.flatMap(id=>{
      const b=base.find(x=>x.id===id),l=local.find(x=>x.id===id),r=remote.find(x=>x.id===id);
      if(!l && b) return [];
      // A vanished remote row must not be resurrected by an unrelated local edit.
      // Keep only genuine local changes to that row for explicit conflict handling.
      if(!r) return l && (!b || !eq(b,l)) ? [copy(l)] : [];
      return [b && l ? mesclarEdicoes(b,l,r) : copy(l||r)];
    });
  }
  if(base && local && remote && !Array.isArray(local) && typeof local==='object') {
    return Object.fromEntries([...new Set([...Object.keys(remote),...Object.keys(local)])].filter(k=>k in local || !(k in base)).map(k=>[k,mesclarEdicoes(base[k],local[k],remote[k])]));
  }
  return copy(local);
}

const moradorCompartilhavel = (id,dados={}) =>
  uuid(id)||uuid(dados.financeiroRef)||(!!dados.remessaId&&!!dados.codigo);
const erroVinculoMorador = () => Object.assign(
  new Error('Este cadastro não tem vínculo confirmado no servidor. A alteração fica preservada neste aparelho; confira a ficha antes de retomar.'),
  {code:'CLIENTE_SEM_VINCULO_CANONICO',status:422}
);

// Called only at the point of a possible write, after any receipt lookup.
// A frozen legacy UPDATE without a reference does not prove which live row
// it addressed; do not infer absence. Explicit orphan/wrong inserts or relinks
// must never leave the device, but a genuine older receipt can still be read.
export function validarVinculoMoradoresDoEnvio(operacoes,depois){
  for(const op of operacoes||[]){
    if(!['integracao_moradores','integracao_complementos'].includes(op.table)||op.key?.colecao!=='processos'||op.remove)continue;
    const mudancas=op.changes||{};
    if(!op.insert&&!Object.hasOwn(mudancas,'referencia_tabela')&&!Object.hasOwn(mudancas,'referencia_id'))continue;
    const ficha=depois?.processos?.find(p=>p.id===op.key.registro_id);
    if(!moradorCompartilhavel(op.key.registro_id,ficha||mudancas.dados||{}))continue;
    const novoCanonico=operacoes.find(x=>x.table==='fin_receb_clientes'&&x.insert&&x.key?.id===op.key.registro_id);
    const esperado=ficha?.financeiroRef||novoCanonico?.key.id;
    if(mudancas.referencia_tabela!=='fin_receb_clientes'||!uuid(mudancas.referencia_id)||
       (esperado&&esperado!==mudancas.referencia_id))throw erroVinculoMorador();
  }
}
export function complementos(before,after,state,actor) {
  const operations=[];
  const ignored=new Set(['_compartilhado','_atualizadoEm','online','ultimaAtividade']);
  for(const collection of Object.keys(after)) {
    if(colecaoDerivada(collection)||['previaERP','versao'].includes(collection)) continue;
    const array=Array.isArray(after[collection]) && after[collection].every(x=>x && typeof x==='object' && x.id);
    const records=array?(collection==='auditoria'?after[collection].filter(r=>!['Entrou no sistema','Saiu do sistema','Sessão encerrada por inatividade'].includes(r.acao)):after[collection]):[{id:collection,valor:after[collection]}];
    if(array && !['auditoria','notificacoes'].includes(collection)) for(const removed of (before[collection]||[]).filter(x=>!records.some(r=>r.id===x.id))) {
      const prior=state.base.integracao_complementos.find(x=>x.colecao===collection && x.registro_id===removed.id);
      if(prior) operations.push({table:prior._tabela||destinoComplemento(collection),key:{colecao:collection,registro_id:removed.id},expected:esperadoComplementoNaExclusao(prior,state.bindings.some(b=>!b.parent&&b.collection===collection&&b.id===removed.id)),remove:true});
    }
    for(const r of records) {
      const old=array?(before[collection]||[]).find(x=>x.id===r.id):{id:collection,valor:before[collection]};
      if(eq(old,r)) continue;
      const b=state.bindings.find(b=>!b.parent && b.collection===collection && b.id===r.id);
      // PEND-20: de usuário ligado ao perfil, identidade e campos do perfil nunca vão para o complemento (a projeção não os lê dali).
      const excluded=new Set([...ignored,...Object.keys(b?.map||{}),...(b?nestedFields[collection]||[]:[]),...(b?.table==='profiles'?['setor','setorERP','tipoERP','erpRef','id','origem']:[])]);
      const prior=state.base.integracao_complementos.find(x=>x.colecao===(array?collection:'config') && x.registro_id===r.id);
      const data={...(prior?.dados||{})};
      const initialOwn=!b&&!prior;
      // Only fields edited in this action enter the complement; never cache shared columns.
      for(const field of new Set([...Object.keys(old||{}),...Object.keys(r)])) if(!excluded.has(field) && (initialOwn || !eq(old?.[field],r[field]))) {
        const sharedChildren=Object.keys(b?.map||{}).filter(path=>path.startsWith(`${field}.`)).map(path=>path.split('.')[1]);
        if(sharedChildren.length && r[field] && typeof r[field]==='object') {
          const values={...(data[field]||{})};
          for(const child of new Set([...Object.keys(old?.[field]||{}),...Object.keys(r[field])])) if(!sharedChildren.includes(child) && !eq(old?.[field]?.[child],r[field][child])) values[child]=copy(r[field][child]??null);
          if(Object.keys(values).length)data[field]=values;
        } else data[field]=copy(r[field]??null);
      }
      if(collection==='processos' && old?.situacao!==r.situacao && !['Ativo','Inativo'].includes(r.situacao))data.situacao=r.situacao;
      for(const path of Object.keys(b?.map||{}).filter(k=>k.includes('.'))) {
        const parts=path.split('.'),last=parts.pop();let target=data;
        for(const part of parts)target=target?.[part];
        if(target)delete target[last];
      }
      if(eq(data,prior?.dados||{})) continue;
      // An edit is not authorization to create a missing shared customer.
      // Creation above projects the real financial ID before generating its complement.
      // Preserve older local/owner-only records for review, without silently filing
      // an unlinked complement as a shared edit or guessing a canonical identity.
      if(collection==='processos' && moradorCompartilhavel(r.id,r) && (b?.table!=='fin_receb_clientes'||!uuid(b.row.id)||
        (prior&&(prior.referencia_tabela!=='fin_receb_clientes'||prior.referencia_id!==b.row.id))))throw erroVinculoMorador();
      const key={colecao:array?collection:'config',registro_id:r.id};
      if(prior) operations.push({table:prior?._tabela||destinoComplemento(key.colecao),key,expected:{dados:prior.dados},changes:{dados:data,updated_at:new Date().toISOString()}});
      else {
        const parent=r.nucleoId?state.bindings.find(x=>x.collection==='nucleos' && x.id===r.nucleoId):null;
        operations.push({table:destinoComplemento(key.colecao),key,insert:true,changes:{dados:data,criado_por:actor.erpRef||rawUser(actor.id),referencia_tabela:b?.table||parent?.table||(destinoComplemento(key.colecao)==='integracao_configuracoes'?'integracao_config':null),referencia_id:b?.row.id||parent?.row.id||null}});
      }
    }
  }
  for(const b of state.bindings.filter(x=>x.parent)) {
    const old=at(before,b),r=at(after,b);if(!r||eq(old,r))continue;
    const prior=state.base.integracao_complementos.find(e=>e.colecao===b.collection && e.registro_id===b.id);
    const data={...(prior?.dados||{})};
    for(const field of new Set([...Object.keys(old||{}),...Object.keys(r)])) if(!['id',...Object.keys(b.map),'responsaveis','entregaveis','comentarios'].includes(field) && !eq(old?.[field],r[field])) data[field]=copy(r[field]??null);
    if(eq(data,prior?.dados||{}))continue;
    const parent=state.bindings.find(x=>!x.parent && x.collection===b.parent.collection && x.id===b.parent.id);
    const key={colecao:b.collection,registro_id:b.id};
    operations.push(prior?{table:prior?._tabela||destinoComplemento(key.colecao),key,expected:{dados:prior.dados},changes:{dados:data}}:{table:destinoComplemento(key.colecao),key,insert:true,changes:{dados:data,criado_por:actor.erpRef||rawUser(actor.id),referencia_tabela:parent?.table||null,referencia_id:parent?.row.id||null}});
  }
  return operations;
}
export function prepararEdicao(before,after,state,actor) {
  // Summaries are read-only facts, never candidates for inserts, updates or deletes.
  before={...before,processos:(before.processos||[]).filter(p=>!p._resumo)};
  after={...after,processos:(after.processos||[]).filter(p=>!p._resumo)};
  const canonical=alteracoesCompartilhadas(before,after,state,actor);
  // Newly created canonical rows need the same binding rules as existing rows.
  const projected=copy(state.base);
  for(const op of canonical) if(op.insert && op.key.id && projected[op.table]) projected[op.table].push({...op.changes,...op.key});
  for(const op of canonical)if(op.tempId) {
    if(op.action==='conversa')projected.erp_conversas.push({...op.payload,id:op.tempId,created_by:actor.erpRef});
    if(op.action==='mensagem')projected.erp_mensagens.push({...op.payload,id:op.tempId,autor_id:actor.erpRef,created_at:new Date().toISOString()});
    if(op.action==='agenda')projected.erp_agendas.push({...op.payload,id:op.tempId});
    if(op.action==='evento')projected.erp_eventos.push({...op.payload,id:op.tempId,created_by:actor.erpRef});
  }
  const extended=projetar(projected,after);
  const metadata={...state,bindings:[...state.bindings,...extended.bindings.filter(b=>!state.bindings.some(old=>old.table===b.table && old.id===b.id))]};
  const extras=complementos(before,after,metadata,actor);
  // A conversão cria a meta canônica e passa a autorizar os extras por esse registro, atomicamente.
  for(const m of after.metas||[])if(!ideiaPlanejamento(m)&&ideiaPlanejamento((before.metas||[]).find(x=>x.id===m.id))){
    const op=extras.find(op=>op.key?.colecao==='metas'&&op.key.registro_id===m.id&&!op.remove);
    if(op)op.changes={...op.changes,referencia_tabela:'metas',referencia_id:m.id};
  }
  for(const op of extras) {if(op.insert && op.key.colecao==='conversas') {op.changes.referencia_tabela='erp_conversas';op.changes.referencia_id=op.key.registro_id;for(const k of ['tipo','titulo','participantes','mensagens','criadoPor'])delete op.changes.dados[k];}}
  return [...extras.filter(o=>o.remove),...canonical,...extras.filter(o=>!o.remove)];
}
// Repair only impossible zero values from older drafts when the original form
// proves the field was blank. Keep ids, concurrency checks and all other edits.
export function recuperarCamposVazios(operations,after) {
  return operations.map(op=>{
    if(op.table!=='fin_receb_clientes'||op.remove||op.action)return op;
    const cliente=after?.processos?.find(r=>r.id===op.key?.id||r.financeiroRef===op.key?.id);
    if(!cliente)return op;
    let changes=op.changes;
    for(const [field,column] of [['diaVencimento','dia_vencimento'],['parcelas','numero_parcelas']]) {
      if(changes?.[column]===0 && vazio(cliente.comercial?.[field]))changes={...changes,[column]:null};
    }
    return changes===op.changes?op:{...op,changes};
  });
}
export async function gravarOperacoes(operations,pedido,after) {
  operations=recuperarCamposVazios(operations,after);
  // PEND-03: an empty batch is not a write. Answering {aliases:{}} here, without
  // any request, gave the queue a receipt the server never issued.
  if(!operations.length) throw Object.assign(new Error('Nenhuma operação para gravar. Nada foi enviado ao servidor.'),{code:'INTENCAO_SEM_OPERACOES'});
  const result = await requisicao('rpc/integracao_gravar',{method:'POST',body:JSON.stringify({operacoes:operations,pedido})});
  if (operations.some(op => ['fin_receb_clientes','integracao_moradores','integracao_municipios','integracao_remessas','integracao_nucleos','integracao_complementos'].includes(op.table))) invalidarIndiceClientes();
  if (operations.some(op => op.table==='erp_eventos' || String(op.action||'').startsWith('evento'))) despacharCalendario();
  return result;
}

// The queue of invitations is written by the database. This only asks the server
// to deliver what is already queued, so a convite does not wait for the daily
// cron; the browser never learns who receives it, and a failure is harmless.
let despachoCalendario=null;
export function despacharCalendario() {
  if(despachoCalendario||!session)return despachoCalendario;
  const token=session.access_token;
  despachoCalendario=fetch('/api/calendario-emails',{method:'POST',headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(30000)}).catch(()=>{}).finally(()=>{despachoCalendario=null;});
  return despachoCalendario;
}

// Each person reads and changes only their own subscription; the RPC refuses
// any other account, so the token never travels between users.
export async function assinaturaCalendario(ajustes={}) {
  const linhas=await requisicao('rpc/integracao_calendario_assinatura',{method:'POST',body:JSON.stringify({p_convites:ajustes.convites??null,p_resumo:ajustes.resumo??null,p_regerar:!!ajustes.regerar})});
  const linha=Array.isArray(linhas)?linhas[0]:linhas;
  if(!linha?.token)throw new Error('Não foi possível abrir sua assinatura do calendário.');
  return {token:linha.token,convites:linha.receber_convites!==false,resumo:linha.receber_resumo!==false};
}

export async function lerArquivoERP(chave) {
  const scope=capturarSessao();scope.conferir();
  await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
  const [,bucket,path]=chave.split('|');
  scope.conferir();const r=await fetch(`${configERP.url}/storage/v1/object/authenticated/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,{headers:{apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`}});
  scope.conferir();if(!r.ok)throw new Error('Arquivo indisponível para esta conta.');
  const blob=await r.blob();
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{try{scope.conferir();resolve(reader.result);}catch(e){reject(e);}};reader.onerror=reject;reader.readAsDataURL(blob);});
}

// Immutable objects: replacing a template creates a new object and CAS-updates its pointer.
// PEND-08: the upload time limit follows the bytes actually sent (base64 text),
// without the 10 min ceiling meant for the binary uploads of `documentos`.
// PEND-30: `tipo` is the content type of the bytes (binary photos send their own);
// above ENVIO_RETOMAVEL_BYTES the upload is resumable (TUS) when the server offers it.
export async function conteudoStorage(path,bytes,{bruto=false,tipo='text/plain;charset=utf-8'}={}) {
  const scope=capturarSessao();scope.conferir();
  await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
  const tamanho=bytes?(bytes.byteLength??bytes.length):0;
  if(bytes&&tamanho>ENVIO_RETOMAVEL_BYTES){
    try{return await enviarRetomavel(scope,'integracao',path,bytes,tipo);}
    catch(e){if(e.code!=='RETOMAVEL_INDISPONIVEL')throw e;}
  }
  scope.conferir();const response=await fetch(`${configERP.url}/storage/v1/object/${bytes?'':'authenticated/'}integracao/${path.split('/').map(encodeURIComponent).join('/')}`,{method:bytes?'POST':'GET',headers:{apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`,...(bytes?{'Content-Type':tipo,'x-upsert':'false'}:{})},...(bytes?{body:bytes,signal:AbortSignal.any([scope.signal,AbortSignal.timeout(tempoLimiteEnvioMs(tamanho,Infinity))])}:{})}).catch(e=>{scope.conferir();throw e;});
  scope.conferir();if(bytes) {
    const result=await response.json().catch(()=>({}));scope.conferir();
    if(!response.ok && !['Duplicate','409'].includes(String(result.error||result.statusCode)))throw Object.assign(new Error(result.message||'Não foi possível guardar o arquivo no Supabase.'),{status:response.status,code:String(result.code||result.error||'STORAGE_UPLOAD')});
    return path;
  }
  if(!response.ok)throw Object.assign(new Error('Arquivo indisponível para esta conta.'),{status:response.status,code:'STORAGE_READ'});
  const value=await (bruto?response.arrayBuffer():response.text());scope.conferir();return value;
}

// PEND-30: resumable upload (TUS 1.0.0, Supabase Storage `/storage/v1/upload/resumable`)
// in 6 MB chunks, the size Supabase requires. The upload URL is kept on this device
// for 24 h, so a retry after a dropped connection continues from the server's
// offset (HEAD) instead of starting over. A server without the endpoint (404/405/501
// on creation) falls back to the single POST; 409 on creation means the object
// already exists (same content, same path), which is success as with the POST.
export const ENVIO_RETOMAVEL_BYTES=6*1024*1024;
const PEDACO_RETOMAVEL=6*1024*1024,VALIDADE_RETOMAVEL_MS=24*60*60*1000;
const chaveRetomavel=(bucket,path)=>`integracao-envio-retomavel-v1:${bucket}/${path}`;
const guardaLocal=()=>{try{return globalThis.localStorage||null;}catch{return null;}};
const b64=t=>btoa(String.fromCharCode(...new TextEncoder().encode(t)));
export async function enviarRetomavel(scope,bucket,path,bytes,tipo){
  const corpo=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),total=corpo.length,ls=guardaLocal(),chave=chaveRetomavel(bucket,path);
  const cab=()=>({apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`,'Tus-Resumable':'1.0.0'});
  const falha=(r,msg)=>Object.assign(new Error(msg),{status:r.status,code:'STORAGE_UPLOAD'});
  let url=null,offset=0;
  try{const salvo=JSON.parse(ls?.getItem(chave)||'null');if(salvo?.url&&Date.now()-salvo.em<VALIDADE_RETOMAVEL_MS&&salvo.total===total)url=salvo.url;}catch{/* sem retomada */}
  if(url){
    scope.conferir();const r=await fetch(url,{method:'HEAD',headers:cab(),signal:AbortSignal.any([scope.signal,AbortSignal.timeout(30000)])}).catch(()=>null);scope.conferir();
    const o=Number(r?.headers.get('Upload-Offset'));
    if(r?.ok&&Number.isSafeInteger(o)&&o>=0&&o<=total)offset=o;else{url=null;try{ls?.removeItem(chave);}catch{/* idem */}}
  }
  if(!url){
    const meta=[['bucketName',bucket],['objectName',path],['contentType',tipo],['cacheControl','3600']].map(([k,v])=>`${k} ${b64(v)}`).join(',');
    scope.conferir();const r=await fetch(`${configERP.url}/storage/v1/upload/resumable`,{method:'POST',headers:{...cab(),'Upload-Length':String(total),'Upload-Metadata':meta,'x-upsert':'false'},signal:AbortSignal.any([scope.signal,AbortSignal.timeout(30000)])}).catch(e=>{scope.conferir();throw e;});
    scope.conferir();
    if(r.status===409)return path;
    if([404,405,501].includes(r.status))throw Object.assign(new Error('Envio retomável indisponível.'),{code:'RETOMAVEL_INDISPONIVEL'});
    const local=r.headers.get('Location');
    if(!r.ok||!local)throw falha(r,'Não foi possível iniciar o envio do arquivo.');
    url=new URL(local,configERP.url).href;
    try{ls?.setItem(chave,JSON.stringify({url,em:Date.now(),total}));}catch{/* só otimização */}
  }
  while(offset<total){
    const pedaco=corpo.subarray(offset,Math.min(total,offset+PEDACO_RETOMAVEL));
    scope.conferir();const r=await fetch(url,{method:'PATCH',headers:{...cab(),'Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'},body:pedaco,signal:AbortSignal.any([scope.signal,AbortSignal.timeout(tempoLimiteEnvioMs(pedaco.length))])}).catch(e=>{scope.conferir();throw e;});
    scope.conferir();
    if(r.status===409){const atual=await fetch(url,{method:'HEAD',headers:cab()}).catch(()=>null);const o=Number(atual?.headers.get('Upload-Offset'));if(atual?.ok&&Number.isSafeInteger(o)&&o>offset&&o<=total){offset=o;continue;}}
    const novo=Number(r.headers.get('Upload-Offset'));
    if(!r.ok||!Number.isSafeInteger(novo)||novo<=offset||novo>total)throw falha(r,'O envio do arquivo foi interrompido. Ele continua de onde parou na próxima tentativa.');
    offset=novo;
  }
  try{ls?.removeItem(chave);}catch{/* idem */}
  return path;
}

// Only files explicitly attached after loading are uploaded. Existing ERP files stay in place.
export async function prepararArquivos(before,after,storage,actor) {
  const scope=capturarSessao();scope.conferir();
  const operations=[];
  for(const m of after.metas||[]) for(const a of m.arquivos||[]) {
    if((before.metas||[]).find(x=>x.id===m.id)?.arquivos?.some(x=>x.id===a.id))continue;
    if(a.chave?.startsWith('erp-storage|'))continue;
    const data=await storage.get(a.chave);if(!data)throw Object.assign(new Error(`O arquivo ${a.nome} não está disponível neste aparelho. O rascunho foi preservado.`),{status:422,code:'ARQUIVO_LOCAL_AUSENTE'});
    const blob=await (await fetch(data)).blob();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
    const path=`${actor.erpRef}/metas/${m.id}/${a.id}-${digest}`;
    // SYNC-M2: bytes already stored by an earlier attempt are not sent again.
    if(!anexoJaEnviado(path)){
    scope.conferir();await requisicao('rpc/erp_collab_directory',{method:'POST',body:'{}'});
    // PEND-30: above 6 MB the attachment goes resumable; without the endpoint, single POST.
    let retomado=false;
    if(blob.size>ENVIO_RETOMAVEL_BYTES){try{await enviarRetomavel(scope,'documentos',path,new Uint8Array(await blob.arrayBuffer()),a.tipo||'application/octet-stream');retomado=true;}catch(e){if(e.code!=='RETOMAVEL_INDISPONIVEL')throw e;}}
    if(!retomado){
    scope.conferir();const response=await fetch(`${configERP.url}/storage/v1/object/documentos/${path}`,{method:'POST',headers:{apikey:configERP.chave,Authorization:`Bearer ${session.access_token}`,'Content-Type':a.tipo||'application/octet-stream','x-upsert':'false'},body:blob,signal:AbortSignal.any([scope.signal,AbortSignal.timeout(tempoLimiteEnvioMs(blob.size))])}).catch(e=>{scope.conferir();throw e;});
    const result=await response.json().catch(()=>({}));scope.conferir();
    if(!response.ok && !['Duplicate','409'].includes(String(result.error||result.statusCode)))throw Object.assign(new Error(result.message||'Não foi possível enviar o arquivo.'),{status:response.status,code:String(result.code||result.error||'STORAGE_UPLOAD')});
    }
    registrarAnexoEnviado(path);}
    operations.push({table:'meta_arquivos',key:{id:a.id},insert:true,changes:{meta_id:m.id,nome:a.nome,caminho_storage:path,mime_type:a.tipo||null,tamanho_bytes:blob.size,enviado_por:actor.erpRef}});
  }
  return operations;
}

// Reuse the directory across modal mounts; never persist it outside this session.
export function lerIndiceClientes() {
  if (!session) return Promise.reject(new Error('Entre novamente para buscar clientes.'));
  if (indiceClientes && Date.now() - indiceCarregadoEm < VALIDADE_INDICE_MS) return Promise.resolve(indiceClientes);
  if (indiceJob) return indiceJob;
  const sessaoDaBusca = indiceSessao;
  const job = (async () => {
    // Realtime updates invalidate data, not the caller's session. Share one job
    // and reload automatically rather than rejecting an otherwise valid search.
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const geracao = indiceGeracao;
      let result;try{result=await carregarIndiceClientes();}catch(e){if(e.code==='SESSAO_ALTERADA')throw Object.assign(new Error('A sessão da busca mudou. Entre novamente para buscar clientes.'),{code:e.code});throw e;}
      if (!session || sessaoDaBusca !== indiceSessao) throw new Error('A sessão da busca mudou. Entre novamente para buscar clientes.');
      if (geracao === indiceGeracao) {
        indiceClientes = indiceAnterior = result; indiceCarregadoEm = Date.now();
        return result;
      }
      // Continuous edits must not starve the search. Return the completed read
      // without caching it; the next lookup will fetch again.
      if (tentativa === 2) return result;
    }
  })().finally(() => { if (indiceJob === job) indiceJob = null; });
  indiceJob = job;
  return job;
}
// BD-C1: pages by the last key read (keyset). With offset every page re-read and
// discarded the earlier rows under RLS, so the last page took ~10x the first.
// `chave` must be unique and part of the selected columns.
// Teto de segurança da leitura por chave (hoje ~12 mil clientes/fichas).
const MAX_LINHAS_CHAVE = 200000;
export async function lerPorChave(caminho, chave, limite = 500) {
  const scope = capturarSessao(), rows = [];
  for (let ultima = null; ; ) {
    const page = await requisicao(`${caminho}&order=${chave}&limit=${limite}${ultima === null ? '' : `&${chave}=gt.${encodeURIComponent(ultima)}`}`);
    scope.conferir(); rows.push(...page);
    if (page.length < limite) return rows;
    // A chave precisa mudar a cada página: se o servidor (ou um proxy) ignorar o filtro gt.,
    // (só igualdade: a ordem de texto do banco segue a collation, não a do JavaScript)
    // a mesma página voltaria para sempre e travaria o aparelho.
    const proxima = page[page.length - 1][chave];
    if (proxima == null || String(proxima) === String(ultima) || rows.length > MAX_LINHAS_CHAVE) throw new Error('Não foi possível continuar a leitura dos clientes. Tente novamente.');
    ultima = proxima;
  }
}
const COLUNAS_INDICE_CLIENTES = 'id,nome,codigo,municipio_id,remessa_id';
// Explicit JSON projections avoid downloading documents, CPF or financial data.
const PROJECAO_INDICE_FICHAS = 'registro_id,referencia_id,nome:dados->requerente->>nome,nomeConjuge:dados->conjuge->>nome,tipoPessoa:dados->requerente->>tipoPessoa,municipioId:dados->>municipioId,remessaId:dados->>remessaId,nucleoId:dados->>nucleoId,codigo:dados->>codigo,arquivamento:dados->extras->arquivamento';
const fichaDoIndice = e => ({registro_id:e.registro_id, referencia_id:e.referencia_id, dados:{municipioId:e.municipioId, remessaId:e.remessaId, nucleoId:e.nucleoId, codigo:e.codigo, extras:{arquivamento:e.arquivamento}, conjuge:{nome:e.nomeConjuge}, requerente:{nome:e.nome, tipoPessoa:e.tipoPessoa}}});
async function carregarIndiceClientes() {
  const clientesJob = lerPorChave(`fin_receb_clientes?select=${encodeURIComponent(COLUNAS_INDICE_CLIENTES)}`, 'id');
  const complementosJob = (async () => {
    const page = await lerPorChave(`integracao_moradores?select=${encodeURIComponent(PROJECAO_INDICE_FICHAS)}&colecao=eq.processos`, 'registro_id');
    return page.map(fichaDoIndice);
  })();
  const [clientes, complementos] = await Promise.all([clientesJob, complementosJob]);
  return {clientes, complementos};
}
// Desempenho (onda 1): troca no índice só as linhas dos ids avisados. Um id é a
// ficha (registro_id) ou o cadastro do Financeiro (fin_receb_clientes.id =
// referencia_id da ficha). Id avisado que não volta na leitura autorizada sai do
// índice, como numa leitura completa (apagado ou oculto pela RLS). A ordem das
// demais linhas não muda; linha nova vai para o fim.
export function corrigirLinhasIndice(indice, ids, clientesLidos, fichasLidas) {
  const alvo = new Set(ids.map(String));
  const trocar = (linhas, chave, afetada, lidas) => {
    const novas = new Map(lidas.map(l => [String(l[chave]), l])), usadas = new Set(), saida = [];
    for (const l of linhas) {
      const k = String(l[chave]);
      if (!afetada(l) && !novas.has(k)) { saida.push(l); continue; }
      if (novas.has(k) && !usadas.has(k)) { saida.push(novas.get(k)); usadas.add(k); }
    }
    for (const [k, l] of novas) if (!usadas.has(k)) saida.push(l);
    return saida;
  };
  return {
    clientes: trocar(indice.clientes || [], 'id', c => alvo.has(String(c.id)), clientesLidos),
    complementos: trocar(indice.complementos || [], 'registro_id', f => alvo.has(String(f.registro_id)) || (f.referencia_id != null && alvo.has(String(f.referencia_id))), fichasLidas),
  };
}
let filaCorrecaoIndice = Promise.resolve();
// Aviso de tempo real com ids de fichas: corrige o índice já carregado em vez de
// descartá-lo (antes, qualquer edição de qualquer usuário fazia todo aparelho com a
// busca aberta baixar ~5,7 MB de novo). Sem índice pronto, com leitura completa em
// andamento, sem ids ou em falha, volta ao comportamento anterior: invalidar.
export function corrigirIndiceClientes(ids) {
  const lista = Array.isArray(ids) ? [...new Set(ids.filter(v => v != null).map(String))] : [];
  if (!lista.length || !indiceClientes || indiceJob || !session) { invalidarIndiceClientes(); return Promise.resolve(false); }
  const aplicar = async () => {
    const base = indiceClientes, geracao = indiceGeracao;
    if (!base || indiceJob || !session) { if (geracao === indiceGeracao) invalidarIndiceClientes(); return false; }
    try {
      const scope = capturarSessao(), uuids = lista.filter(uuid);
      const em = valores => valores.map(v => encodeURIComponent(valorFiltro(v))).join(',');
      const fichas = `integracao_moradores?select=${encodeURIComponent(PROJECAO_INDICE_FICHAS)}&colecao=eq.processos`;
      const [clientes, porRegistro, porReferencia] = await Promise.all([
        uuids.length ? requisicao(`fin_receb_clientes?select=${encodeURIComponent(COLUNAS_INDICE_CLIENTES)}&id=in.(${em(uuids)})`) : [],
        requisicao(`${fichas}&registro_id=in.(${em(lista)})`),
        uuids.length ? requisicao(`${fichas}&referencia_id=in.(${em(uuids)})`) : [],
      ]);
      scope.conferir();
      // Outra leitura ou invalidação chegou antes: ela vale mais que esta correção.
      if (geracao !== indiceGeracao || indiceClientes !== base) return false;
      const lidas = new Map([...porRegistro, ...porReferencia].map(e => [String(e.registro_id), fichaDoIndice(e)]));
      indiceClientes = indiceAnterior = corrigirLinhasIndice(base, lista, clientes, [...lidas.values()]);
      indiceGeracao++;
      ouvintesIndice.forEach(ouvinte => ouvinte());
      return true;
    } catch {
      if (geracao === indiceGeracao && indiceClientes === base) invalidarIndiceClientes();
      return false;
    }
  };
  const job = filaCorrecaoIndice.then(aplicar);
  filaCorrecaoIndice = job.catch(() => false);
  return job;
}

const COLUNAS_FICHA_CLIENTE = 'id,nome,codigo,municipio_id,remessa_id,cpf_cnpj,ativo,valor_global,valor_entrada,numero_parcelas,valor_parcela,primeiro_vencimento,dia_vencimento';

export async function lerFichaCliente(cliente,{permitirAusente=false}={}) {
  const filtro = cliente.financeiroRef ? `referencia_id=eq.${encodeURIComponent(cliente.financeiroRef)}` : `registro_id=eq.${encodeURIComponent(cliente.id)}`;
  const referencia=cliente.financeiroRef||(uuid(cliente.id)?cliente.id:null);
  let [clientes, complementos] = await Promise.all([
    referencia ? lerTabela('fin_receb_clientes', COLUNAS_FICHA_CLIENTE, `&id=eq.${encodeURIComponent(referencia)}`) : [],
    requisicao(`integracao_moradores?colecao=eq.processos&${filtro}`),
  ]);
  // A queued edit may carry an old financial reference. Only fall back once
  // neither side recognizes it, and only to the exact integration record.
  // A failed read (including 403) must not authorize fallback or creation.
  if(!clientes.length&&!complementos.length&&cliente.financeiroRef)
    complementos=await requisicao(`integracao_moradores?colecao=eq.processos&registro_id=eq.${encodeURIComponent(cliente.id)}`);
  const vinculos=new Set(complementos.filter(e=>e.registro_id===cliente.id&&e.referencia_tabela==='fin_receb_clientes'&&uuid(e.referencia_id)).map(e=>e.referencia_id));
  const [vinculo]=vinculos;
  if(!clientes.length&&vinculos.size===1&&vinculo!==referencia)clientes=await lerTabela('fin_receb_clientes',COLUNAS_FICHA_CLIENTE,`&id=eq.${encodeURIComponent(vinculo)}`);
  if (!clientes.length && !complementos.length) {
    if(permitirAusente)return {clientes,complementos,indisponivel:true};
    throw Object.assign(new Error('Cliente indisponível para esta conta.'),{code:'CLIENTE_INDISPONIVEL'});
  }
  return {clientes, complementos};
}

export async function analisarMatriculaNUI(arquivo){
 if(!session)throw new Error('Entre novamente para analisar a matrícula.');
 if(arquivo.size>3*1024*1024)throw new Error('Envie PDF, PNG ou JPG de até 3 MB. Divida documentos maiores.');
 if(!['application/pdf','image/png','image/jpeg'].includes(arquivo.type))throw new Error('Formato aceito: PDF, PNG ou JPG.');
 await requisicao('profiles?select=id&id=eq.'+encodeURIComponent(session.user.id));
 const data=await new Promise((ok,erro)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=()=>erro(new Error('Não foi possível ler o arquivo.'));r.readAsDataURL(arquivo);});
 const response=await fetch('/api/ler-matricula',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({arquivo:arquivo.name,mime:arquivo.type,base64:data}),signal:AbortSignal.timeout(290000)});
 const result=await response.json();if(!response.ok)throw new Error(result.message||'Falha na análise.');return result;
}

// Caller-token/RLS receipt lookup. No side effect, no new request identity.
export async function consultarReciboOperacao(item){
 const operacoes=recuperarCamposVazios(item.payload,item.preparado?.depois);
 return requisicao('rpc/integracao_consultar_pedido',{method:'POST',body:JSON.stringify({operacoes,pedido:item.pedido})});
}
