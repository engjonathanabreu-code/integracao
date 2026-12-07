// Arquivo de pendências pelo suporte remoto (pedido do dono, 07/12/2026).
// Canal separado de `integracao_suporte_operar`: aquele nunca leva conteúdo
// cadastral; este leva o mesmo arquivo do botão "Baixar somente pendências",
// para leitura exclusiva do operador do suporte, guardado por 15 dias no servidor
// (supabase/migrations/20261207160000_suporte_arquivo_pendencias.sql).
// O aparelho só envia quando há um pedido do operador aberto para esta
// instalação e apresenta a mesma prova de instalação do suporte.
import {requisicao,configERP,capturarSessao as capturarSessaoReal} from './dados-compartilhados.js';
import {VERSAO_CLIENTE} from './diagnostico-sincronizacao.js';
import {SUPORTE_REMOTO_HABILITADO} from './suporte-remoto-api.js';
import {obterVinculoSuporte} from './suporte-remoto-vinculo.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const objeto=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const acoes=new Set(['listar','solicitar','cancelar','baixar','apagar','receber','enviar','recusar']);
const falha=(codigo,status)=>Object.assign(Error('O arquivo de pendências do suporte não está disponível para esta solicitação.'),{code:codigo,...(Number.isFinite(status)?{status}:{})});
// O servidor mede o arquivo como texto jsonb (com espaços) e aceita até 4 MiB.
// O aparelho mede o JSON compacto e para antes, com folga.
export const LIMITE_ARQUIVO_BYTES=3*1024*1024;
// Canal ausente (SQL ainda não aplicado) ou instalação não reconhecida: espera
// antes de consultar de novo, em vez de repetir a cada minuto.
export const PAUSA_CANAL_INDISPONIVEL_MS=30*60*1000;
const versaoSegura=v=>(String(v||'').replace(/[^a-zA-Z0-9._-]/g,'').slice(0,64))||'desconhecida';
const tamanhoTexto=texto=>typeof TextEncoder==='function'?new TextEncoder().encode(texto).length:texto.length;

export function criarApiArquivoPendencias({requisitar=requisicao,habilitado=SUPORTE_REMOTO_HABILITADO}={}){
 async function chamar(acao,args={},options={}){
  if(!habilitado)throw falha('SUPORTE_DESATIVADO');
  if(!acoes.has(acao)||!objeto(args))throw falha('SUPORTE_RECUSADO',400);
  // Como no suporte: só o cliente autenticado do Supabase, por TLS.
  if(requisitar===requisicao){let url;try{url=new URL(configERP.url);}catch{throw falha('SUPORTE_RECUSADO');}if(url.protocol!=='https:'||url.username||url.password)throw falha('SUPORTE_RECUSADO');}
  try{return await requisitar('rpc/integracao_suporte_pendencias',{method:'POST',signal:options.signal,body:JSON.stringify({acao,args})});}
  catch(e){
   // Nunca repassa a mensagem do Postgres nem a causa: podem trazer a linha recusada.
   const sessao=['SESSAO_ALTERADA','SESSAO_AUSENTE','SESSAO_EXPIRADA'].includes(e?.code),status=Number(e?.status);
   throw falha(sessao?e.code:status===413?'ARQUIVO_GRANDE':status===404?'CANAL_AUSENTE':[400,401,403,409,422].includes(status)?'SUPORTE_RECUSADO':'SUPORTE_INDISPONIVEL',status);
  }
 }
 return {chamar,listar:()=>chamar('listar'),solicitar:args=>chamar('solicitar',args),cancelar:id=>chamar('cancelar',{id}),baixar:id=>chamar('baixar',{id}),apagar:id=>chamar('apagar',{id})};
}
export const arquivoPendenciasApi=criarApiArquivoPendencias();

// Lado do aparelho. `passo()` consulta se o operador pediu o arquivo desta
// instalação e, se pediu, gera e envia. Devolve null quando não havia pedido,
// ou {estado:'enviado'|'recusado'|'nao_aceito', ...}. Nunca lança.
export function criarEnvioArquivoPendencias({usuario,api=arquivoPendenciasApi,sync,capturarSessao=capturarSessaoReal,agora=Date.now,
 habilitado=SUPORTE_REMOTO_HABILITADO,obterVinculo=obterVinculoSuporte,versao=VERSAO_CLIENTE,ativo=()=>true,
 ambiente=()=>globalThis.navigator?.onLine!==false,limite=LIMITE_ARQUIVO_BYTES,pausaMs=PAUSA_CANAL_INDISPONIVEL_MS}={}){
 const owner=typeof usuario==='string'?usuario:usuario?.erpRef;
 const obterSync=typeof sync==='function'?sync:()=>sync;
 let encerrado=false,emCurso=false,vinculo,pausaAte=0;
 const vistos=new Set();
 const interrompida=()=>Object.assign(Error('O envio do arquivo foi interrompido.'),{code:'SESSAO_ALTERADA'});
 async function passo(){
  if(!habilitado||encerrado||emCurso||!uuid(owner)||!ambiente()||!ativo()||agora()<pausaAte)return null;
  const s=obterSync();
  if(!s?.diagnosticoPronto?.()||typeof s.gerarArquivoPendencias!=='function')return null;
  emCurso=true;
  try{
   const scope=capturarSessao();
   const conferir=()=>{if(encerrado||!ativo()||scope.signal?.aborted||scope.owner!==owner)throw interrompida();scope.conferir();};
   conferir();
   vinculo??=await obterVinculo(owner,{capturarSessao});conferir();
   if(vinculo?.conta!==owner||!uuid(vinculo?.instalacao_id)||!/^[0-9a-f]{64}$/.test(vinculo?.prova_instalacao||''))return null;
   const prova={instalacao_id:vinculo.instalacao_id,prova_instalacao:vinculo.prova_instalacao};
   const chamar=async(acao,args)=>{conferir();const r=await api.chamar(acao,args,{signal:scope.signal});conferir();return r;};
   let entrega;
   try{entrega=await chamar('receber',prova);}
   catch(e){
    // SQL não aplicado, instalação ainda não registrada pelo suporte ou suporte
    // sem autorização para esta conta: não é erro do aparelho; espera e tenta depois.
    if(['CANAL_AUSENTE','SUPORTE_RECUSADO'].includes(e?.code))pausaAte=agora()+(e.code==='CANAL_AUSENTE'?pausaMs:Math.min(pausaMs,120000));
    return null;
   }
   const pedido=entrega?.pedido;
   if(entrega?.habilitado===false||!objeto(pedido)||!uuid(pedido.id)||vistos.has(pedido.id))return null;
   if(!Number.isFinite(Date.parse(pedido.expira_em))||Date.parse(pedido.expira_em)<=agora())return null;
   vistos.add(pedido.id);
   const alvo={id:pedido.id,...prova};
   const recusar=async motivo=>{try{await chamar('recusar',{...alvo,motivo});}catch{}return {estado:'recusado',motivo};};
   let gerado;
   try{gerado=await s.gerarArquivoPendencias();conferir();}
   catch(e){if(e?.code==='SESSAO_ALTERADA')return null;return await recusar('FALHA_LOCAL');}
   if(!objeto(gerado?.dados))return await recusar('FALHA_LOCAL');
   let texto;
   try{texto=JSON.stringify(gerado.dados);}catch{return await recusar('FALHA_LOCAL');}
   const teto=Math.min(limite,Number.isSafeInteger(pedido.limite_bytes)&&pedido.limite_bytes>0?Math.floor(pedido.limite_bytes*.75):limite);
   const bytes=tamanhoTexto(texto);
   if(bytes>teto)return await recusar('ARQUIVO_GRANDE');
   const pendencias=Array.isArray(gerado.dados.pendencias)?Math.min(gerado.dados.pendencias.length,100000):0;
   try{
    const r=await chamar('enviar',{...alvo,conteudo:gerado.dados,pendencias,versao:versaoSegura(versao)});
    return r?.aceito===true?{estado:'enviado',bytes,pendencias}:{estado:'nao_aceito'};
   }catch(e){
    if(e?.code==='ARQUIVO_GRANDE')return await recusar('ARQUIVO_GRANDE');
    // Resposta perdida: o pedido continua aberto no servidor até vencer; este
    // aparelho pode tentar de novo na próxima consulta.
    vistos.delete(pedido.id);return null;
   }
  }catch{return null;}
  finally{emCurso=false;}
 }
 return {passo,fechar:()=>{encerrado=true;},get executando(){return emCurso;}};
}
