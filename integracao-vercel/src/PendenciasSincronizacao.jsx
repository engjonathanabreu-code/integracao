import {detalhesValidacaoLocal} from './diagnostico-validacao.js';
import {diagnosticoOperacao} from './diagnostico-sincronizacao.js';
import {useState} from 'react';
import RevisaoConcorrencia from './RevisaoConcorrencia.jsx';
import {orientacaoPendencia,revisaoDeRecusa,classificarFalha,falhaPreparacaoSemEnvio,requerRevisaoFila} from './estado-sincronizacao.js';
import {leituraDivergenteComRecibo} from './estado-sincronizacao.js';
// motivoEspera (C5) may live in either module; until it exists the local
// dependency walk below keeps the grouping by root cause.
import * as estadoSync from './estado-sincronizacao.js';
import * as filaSync from './fila-intencoes.js';
import {avisoAguardandoEnvio} from './aviso-aguardando-envio.js';
import {temConexao} from './conexao-rede.js';
import {temSessao} from './dados-compartilhados.js';
import {correcaoPelaTela,correcaoJaGuardada,TEXTO_CORRIGIR,TEXTO_RETOMAR_MESMO,TEXTO_JA_GUARDADA,textoDescartarRecusa} from './correcao-pendencia.js';
import {acoesPendencia,situacaoPendencia,tentandoSozinho,pedeRevisao,gruposRecusasIguais} from './acoes-pendencias.js';
const estados={persistencia_falhou:'Ainda não guardada — exporte antes de sair',legado_revisao:'Original preservado para revisão',pendente_local:'Guardada no aparelho',resultado_desconhecido:'Resultado desconhecido',confirmado_aguardando_leitura:'Confirmada; aguardando leitura',bloqueado_conflito:'Valores diferentes — revisar',bloqueado_validacao:'Campos ou vínculos — revisar',falha_transitoria:'Aguardando nova tentativa'};
const motivos={RESPONSAVEL_INDISPONIVEL:'O responsável escolhido não está ativo no cadastro atual.',IDENTIDADE_OUTRA_META:'Um item pertence a outra meta. Preserve o histórico.',23503:'Uma referência está indisponível.',ARQUIVO_LOCAL_AUSENTE:'O arquivo original não está disponível neste aparelho.'};
// PEND-04: gravada no servidor (há recibo); só a leitura continua sendo conferida.
const rotulo=(i,agora=Date.now())=>{if(leituraDivergenteComRecibo(i))return 'Gravado; conferindo';if(tentandoSozinho(i,agora))return 'Tentando resolver sozinho';if(falhaPreparacaoSemEnvio(i))return 'Falhou antes de enviar';if(i.erro?.tempoLimiteRepetido)return 'Banco demorando — nova tentativa em cerca de 1 hora';const categoria=i.erro?.categoria||classificarFalha({status:i.erro?.status,code:i.erro?.codigo}).categoria;return categoria==='sessao'?'Sessão expirada — autenticar novamente':categoria==='permissao'?'Permissão insuficiente — solicitar revisão':categoria==='versao'&&!i.estado.startsWith('bloqueado')?'Aguardando atualização do sistema':estados[i.estado]||i.estado;};
const categoriaDe=i=>i.erro?.categoria||classificarFalha({status:i.erro?.status,code:i.erro?.codigo}).categoria;
const ativa=i=>!!i&&!['confirmado','substituido','dispensado'].includes(i.estado);
// Transient failures keep retrying on their own; from 8 failures on they are
// shown as late, never as something the user must review.
const atrasada=i=>!!i.erro&&(i.falhas||0)>=8&&categoriaDe(i)==='transitoria'&&!requerRevisaoFila(i)&&!i.erro.tempoLimiteRepetido;
// PEND-12 (tela): os botões de cada item (regras em acoes-pendencias.js).
// "Revisar" é o de sempre; os outros só aparecem quando o hook oferece a função
// (no aplicativo, sempre: "Baixar cópia" existe para todo item).
const LIGACOES={corrigir:'abrirRegistro',revisar:'abrirPendencia',enviar:'flush',descartar:'descartarPendencia',arquivar:'arquivarPendencia',dispensar_legado:'dispensarAvisoLegado',baixar:'reopen'};
const botoes={display:'flex',flexWrap:'wrap',gap:6,alignItems:'center'};
// Janela de resolução: três blocos (qual alteração, o que aconteceu, o que fazer).
const blocoPrevia={border:'1px solid var(--line)',borderRadius:12,padding:'12px 14px',overflowWrap:'anywhere'};
const etiquetaPrevia={fontSize:12,fontWeight:700,letterSpacing:'.04em',textTransform:'uppercase',color:'var(--muted)',marginBottom:6};
const registroIndisponivel=i=>categoriaDe(i)==='registro_indisponivel';
function tituloPendencia(i){
 const e=(i?.original?.intencao?.edicoes||[]).find(e=>e.colecao!=='auditoria'),v=[e?.depois?.valor,e?.antes?.valor].find(x=>x&&typeof x==='object')||{};
 const t=v.titulo||v.nome||v.codigo||v.requerente?.nome;
 return t?`${i.original.modulo} “${String(t).slice(0,60)}”`:`${i?.original?.modulo||'alteração'} ${String(i?.id||'').slice(0,8)}`;
}
// Root cause = the first active prerequisite reached by following dependencies.
// An entry that needs review on its own (a proven refusal, a conflict) is its
// own root: it is never shown as only waiting for another one, and keeps its
// own refusal actions.
function causaRaiz(i,itens){
 if(pedeRevisao(i)||String(i?.estado).startsWith('bloqueado_'))return null;
 const porId=new Map(itens.map(x=>[x.id,x])),deps=x=>x?.dependencias||x?.original?.dependencias||[],vistos=new Set([i.id]);
 // PEND-10: an entry this one may go ahead of is not a cause either. This list
 // holds only open entries, so a dependency missing from it is already closed.
 const agora=Date.now(),vivos={somenteVivos:true},liberacao=estadoSync.liberacaoDependentes(itens,agora,vivos);
 let atual=i;
 for(;;){
  // PEND-02: a prerequisite that already has a receipt and no longer holds later items is not a cause.
  const dep=deps(atual).map(id=>porId.get(id)).find(d=>ativa(d)&&!estadoSync.reciboLiberaSeguintes(d)&&!vistos.has(d.id)&&!liberacao.ultrapassa(atual,d));
  if(!dep)break;vistos.add(dep.id);atual=dep;
 }
 if(atual!==i)return atual;
 const f=[estadoSync.motivoEspera,filaSync.motivoEspera].find(x=>typeof x==='function');
 let m=null;try{m=f?f(i,itens,agora,vivos):null;}catch{m=null;}
 const alvo=m?.itemId&&porId.get(m.itemId);
 return alvo&&alvo!==i&&ativa(alvo)?alvo:null;
}
function agruparPorCausa(itens){
 const grupos=new Map();
 for(const i of itens){const raiz=causaRaiz(i,itens)||i;if(!grupos.has(raiz.id))grupos.set(raiz.id,{raiz,dependentes:[]});if(raiz!==i)grupos.get(raiz.id).dependentes.push(i);}
 // A root that is itself listed keeps its position; a missing one is shown by its dependents.
 return [...grupos.values()].map(g=>({...g,listada:itens.includes(g.raiz)}));
}
// SYNC-C4: quem espera por um item (por exemplo, edições de um cadastro novo
// recusado) não tem ação própria: a ação única fica no item que segura o grupo.
export function textoCausaRaiz(raiz,n){
 const quantas=n===1?'1 alteração seguinte aguarda':`${n} alterações seguintes aguardam`;
 return pedeRevisao(raiz)?`${quantas} este item. Revise só este item para liberar ${n===1?'a seguinte':'todas'}; ${n===1?'ela continua guardada':'elas continuam guardadas'} neste aparelho.`:`${quantas} este item e ${n===1?'será enviada':'serão enviadas'} automaticamente depois dele.`;
}
function DetalhesValidacao({item}){
 const dados=detalhesValidacaoLocal(item);
 if(!dados)return null;
 return <p><strong>Pedido {String(item.id||'').slice(0,8)}</strong>
  {dados.regra&&<> · Regra: {dados.regra}</>}
  {dados.campo&&<> · Campo: {dados.campo}</>}
  {dados.referencias.length>0&&<> · {dados.referencias.length===1?'Referência no pedido':'Referências candidatas'}: {dados.referencias.join(', ')}</>}
 </p>;
}
// SYNC-M12: a responsável deactivated after the edit no longer parks the item
// for good; the review offers the same edit without that assignment.
export function textoSemResponsaveis(lista){
 const nomes=[...new Set(lista.map(x=>x.nome||'responsável sem perfil'))],um=nomes.length===1;
 return {botao:`Enviar sem ${um?nomes[0]:'esses responsáveis'}`,
  aviso:`${um?nomes[0]:nomes.join(', ')} não ${um?'tem':'têm'} perfil ativo no cadastro atual. Você pode enviar o restante desta alteração sem ${um?'essa atribuição':'essas atribuições'}; o pedido original fica arquivado no histórico local.`,
  confirmar:`Enviar esta alteração sem ${um?nomes[0]:nomes.join(', ')} como responsável? O restante segue como foi editado e o original fica arquivado no histórico local.`};
}
function EnviarSemResponsaveis({lista,ocupado,enviar}){
 const t=textoSemResponsaveis(lista);
 return <><p>{t.aviso}</p><button className="btn btn-sm" disabled={ocupado} onClick={()=>{if(window.confirm(t.confirmar))enviar();}}>{t.botao}</button></>;
}
const valor=v=>v===undefined?'Não disponível nesta leitura':v===null?'Ausente':typeof v==='object'?JSON.stringify(v,null,2):String(v);
export default function PendenciasSincronizacao({sync,abrirRegistro,agora:agoraFixo}){
 const [ocupado,setOcupado]=useState(false);
 const p=sync.previaPendencia&&sync.pendencias?.some(i=>i.id===sync.previaPendencia.id)?sync.previaPendencia:null;
 // PEND-09: na recusa de validação de um registro com formulário, a ação principal é corrigir pela tela.
 const correcao=p&&!p.somenteExportar&&typeof abrirRegistro==='function'?correcaoPelaTela(p.item):null;
 const jaGuardada=!!correcao&&correcaoJaGuardada(p.item,sync.pendencias);
 const [lote,setLote]=useState('');
 const liberaAoResolver=p?agruparPorCausa(sync.pendencias||[]).find(g=>g.raiz.id===p.id)?.dependentes.length||0:0;
 const executar=async fn=>{if(ocupado)return;setOcupado(true);try{await fn();}finally{setOcupado(false);}};
 const agora=agoraFixo??Date.now(),todas=typeof sync.todasIntencoes==='function'?sync.todasIntencoes():sync.pendencias||[];
 // PEND-09: "Corrigir e reenviar" também na lista, não só na prévia.
 const corrigirNaLista=i=>{const c=typeof abrirRegistro==='function'?correcaoPelaTela(i,agora):null;return c&&!correcaoJaGuardada(i,sync.pendencias,agora)?c:null;};
 const acionar=(i,a)=>{
  if(a.confirmar&&!window.confirm(a.confirmar))return;
  if(a.tipo==='corrigir'){const c=correcaoPelaTela(i);if(c){sync.fecharPrevia?.();abrirRegistro(c.rota);}return;}
  const fn=sync[LIGACOES[a.tipo]];
  executar(()=>a.tipo==='enviar'||a.tipo==='baixar'?fn():fn(i.id));
 };
 const item=(i,raiz=null)=>{
  const atraso=atrasada(i),indisponivel=registroIndisponivel(i),sozinho=!raiz&&tentandoSozinho(i,agora);
  const acoes=acoesPendencia(i,{itens:todas,agora,raiz,atrasada:atraso,corrigir:!raiz&&!!corrigirNaLista(i)}).filter(a=>['corrigir','revisar'].includes(a.tipo)||typeof sync[LIGACOES[a.tipo]]==='function');
  const situacao=raiz?'':situacaoPendencia(i,{agora});
  return <>{i.original.modulo} · {raiz?`aguardando ${tituloPendencia(raiz)}`:atraso?'atrasado (tentando novamente automaticamente)':indisponivel?'Registro indisponível — recriar ou descartar':rotulo(i,agora)} · tentativa {i.tentativas}{motivos[i.erro?.codigo]&&<span> · {motivos[i.erro.codigo]}</span>}
   <p>{raiz?`Esta alteração espera ${tituloPendencia(raiz)} e será enviada depois que ela for concluída. Ela continua guardada neste aparelho; se não quiser mais enviá-la, você pode descartá-la.`:atraso?'A conexão com o servidor está instável. As tentativas continuam automaticamente; nenhuma ação é necessária.':sozinho?situacao:indisponivel?'O registro foi apagado ou ficou sem permissão para esta conta. Na revisão você pode descartar esta alteração; para recriá-lo, cadastre o registro novamente. O original continua preservado.':orientacaoPendencia(i)}</p>
   {situacao&&!sozinho&&!atraso&&<p>{situacao}</p>}
   {!raiz&&<DetalhesValidacao item={i}/>}
   <details><summary>Diagnóstico desta alteração</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(sync.diagnosticarPendencia?.(i.id)||diagnosticoOperacao(i),null,2)}</pre><p>A propagação para outros aparelhos exige observação na outra sessão.</p></details>
   {acoes.length>0&&<div style={botoes} role="group" aria-label={`Ações: ${tituloPendencia(i)}`}>{acoes.map(a=><button key={a.tipo} className={a.principal?'btn btn-sm btn-primario':'btn btn-sm'} disabled={ocupado} onClick={()=>acionar(i,a)}>{a.rotulo}</button>)}</div>}</>;
 };
 const lotes=typeof sync.descartarEmLote==='function'?gruposRecusasIguais(sync.pendencias||[],{agora,itens:todas}):[];
 const descartarLote=g=>{
  if(!window.confirm(g.confirmar))return;
  executar(async()=>{
   const r=await sync.descartarEmLote(g.ids),feitas=r?.descartadas?.length||0,ficaram=r?.mantidas?.length||0;
   setLote(feitas||ficaram?`${feitas===1?'1 alteração descartada':`${feitas} alterações descartadas`}.`+(ficaram?` ${ficaram===1?'1 continua':`${ficaram} continuam`} na lista: não foi possível confirmar com o servidor que nada foi gravado.`:''):'');
  });
 };
 if(!sync.pendencias?.length&&!p&&!sync.falhasAtualizacao?.length)return null;
 const aguardandoEnvio=avisoAguardandoEnvio(sync.pendencias,{online:temConexao(),sessao:temSessao()});
 // Atalho fora da lista: abre a janela de resolução da primeira pendência que a pessoa pode revisar.
 const resolverAgora=typeof sync.abrirPendencia==='function'?agruparPorCausa(sync.pendencias||[]).filter(g=>g.listada).map(g=>g.raiz).find(r=>acoesPendencia(r,{itens:todas,agora,atrasada:atrasada(r)}).some(x=>x.tipo==='revisar')):null;
 return <section style={{padding:'8px 18px'}} aria-label="Sincronização de alterações">
  {aguardandoEnvio&&<p role="status" style={{margin:'0 0 6px',fontSize:13}}>{aguardandoEnvio}</p>}
  {sync.pendencias?.some(i=>pedeRevisao(i,agora))&&!sync.erroGlobal&&<div className="topo-acoes" aria-label="Ações da fila">
   {resolverAgora&&!p&&<button className="btn btn-sm btn-primario" disabled={ocupado} onClick={()=>executar(()=>sync.abrirPendencia(resolverAgora.id))}>Resolver pendência agora</button>}
   <button className="btn btn-sm" disabled={ocupado} onClick={()=>executar(sync.flush)}>Retomar tentativas automáticas</button>
   <button className="btn btn-sm" disabled={ocupado} onClick={()=>executar(sync.reopen)}>Baixar cópia completa de recuperação</button>
  </div>}
  <details><summary>Pendências de sincronização ({(sync.pendencias||[]).length})</summary>
  {sync.falhasAtualizacao?.length>0&&<p role="status">{sync.falhasAtualizacao.length} ficha(s) aguardam atualização. As demais foram atualizadas; o conteúdo anterior e as pendências dessas fichas continuam preservados.</p>}
  <p>As alterações permanecem neste aparelho. Itens bloqueados podem ser revisados individualmente.</p>
  {sync.pendencias?.length>0&&sync.exportarSomentePendencias&&<><button className="btn btn-sm" disabled={ocupado} onClick={()=>executar(sync.exportarSomentePendencias)}>Baixar somente pendências</button>
   <p>Este arquivo local inclui apenas mudanças em aberto e referências dos arquivos pendentes, sem fotos, documentos ou dados de contexto. Para resgatar o contexto e os anexos, use a cópia completa de recuperação separada.</p></>}

  {lote&&<p role="status">{lote}</p>}
  {lotes.map(g=><div key={g.chave} role="group" aria-label={g.titulo} style={{margin:'6px 0'}}><p><strong>{g.titulo}.</strong> {g.motivo}</p>
   <div style={botoes}><button className="btn btn-sm" disabled={ocupado} onClick={()=>descartarLote(g)}>{g.rotulo}</button></div></div>)}
  <ul>{agruparPorCausa(sync.pendencias||[]).map(({raiz,dependentes,listada})=><li key={raiz.id}>{listada?item(raiz):<span>{tituloPendencia(raiz)}</span>}
   {dependentes.length>0&&<p role="note">{textoCausaRaiz(raiz,dependentes.length)}</p>}
   {dependentes.length>0&&<ul aria-label={`Aguardando ${tituloPendencia(raiz)}`}>{dependentes.map(i=><li key={i.id}>{item(i,raiz)}</li>)}</ul>}</li>)}</ul>
 </details>
 {p&&<div className="modal-fundo" role="dialog" aria-modal="true" aria-label="Resolver pendência" onKeyDown={e=>{if(e.key==='Escape'&&!ocupado)sync.fecharPrevia?.();}}>
  <div className="modal" style={{maxWidth:680}} tabIndex={-1} ref={el=>{if(el&&typeof document!=='undefined'&&!el.contains(document.activeElement))el.focus?.({preventScroll:true});}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:8,marginBottom:14}}>
    <h2 style={{margin:0,fontSize:20}}>Resolver pendência</h2>
    <button className="btn-icone" aria-label="Fechar janela da pendência" disabled={ocupado} onClick={sync.fecharPrevia}>×</button>
   </div>
   <section aria-label="Prévia da recuperação" style={{display:'grid',gap:12}}>
    <div style={blocoPrevia}><div style={etiquetaPrevia}>Alteração</div>
     <strong>Revisão: {p.item.original.modulo}</strong>{p.item.original?.intencao&&<span> · {tituloPendencia(p.item)}</span>}
     {liberaAoResolver>0&&<p style={{margin:'6px 0 0'}}>{liberaAoResolver===1?'Há 1 outra alteração esperando por esta. Ela segue sozinha assim que você resolver aqui.':`Há ${liberaAoResolver} outras alterações esperando por esta. Elas seguem sozinhas assim que você resolver aqui.`}</p>}
    </div>
    <div style={blocoPrevia}><div style={etiquetaPrevia}>O que aconteceu</div>
     <p style={{margin:0}}>Pedido {p.id.slice(0,8)}. {orientacaoPendencia(p.item)}</p>
     <DetalhesValidacao item={p.item}/>
    </div>
    <div style={blocoPrevia}><div style={etiquetaPrevia}>O que você precisa fazer</div>
   {correcao&&<div role="group" aria-label="Corrigir e reenviar">
    <p>{jaGuardada?TEXTO_JA_GUARDADA:TEXTO_CORRIGIR}</p>
    {!jaGuardada&&<button className="btn btn-sm btn-primario" disabled={ocupado} onClick={()=>{sync.fecharPrevia?.();abrirRegistro(correcao.rota);}}>Corrigir e reenviar</button>}
    <p>{TEXTO_RETOMAR_MESMO}</p>
   </div>}
   {p.somenteExportar?<p>{p.item.motivo}<button className="btn btn-sm" onClick={sync.reopen}>Baixar original preservado</button></p>:<>
    {p.leitura&&(p.leitura.campos.length>0||p.leitura.arquivos.length>0)?<section aria-label="Revisar leitura após recibo" style={{overflowWrap:'anywhere'}}>
     <p>A gravação tem recibo, mas estes valores não aparecem na leitura atual. Reconhecer essa leitura não reenvia a alteração. O conteúdo original continuará no histórico local, disponível para exportação.</p>
     {p.leitura.campos.map((c,n)=><details key={n}><summary>{c.caminho.join(' / ')}</summary><p>Base original: {valor(c.base)}</p><p>Alteração enviada: {valor(c.local)}</p><p>Valor atual compartilhado: {valor(c.remoto)}</p></details>)}
     {p.leitura.arquivos.map(a=><details key={a.id}><summary>Arquivo: {a.chave}</summary><p>Metadados enviados: {valor(a.esperado)}</p><p>Metadados atuais: {valor(a.atual)}</p></details>)}
     <button className="btn btn-sm" disabled={ocupado} onClick={()=>executar(()=>sync.resolverPendencia({}))}>Repetir somente a leitura</button>
     <button className="btn btn-sm" disabled={ocupado} onClick={()=>{if(window.confirm('Reconhecer os valores e arquivos atuais desta prévia sem reenviar a alteração? O pedido e o conteúdo original continuarão arquivados neste aparelho.'))executar(sync.reconhecerPendencia);}}>Reconhecer valores atuais sem reenviar</button>
    </section>:p.conflitos.length&&!(p.item.estado.startsWith('bloqueado')&&!revisaoDeRecusa(p.item)&&!p.item.recibo)?<RevisaoConcorrencia key={p.id} conflitos={p.conflitos} dados={p.dados} resolver={escolhas=>executar(()=>sync.resolverPendencia(escolhas))}/>:<><details><summary>Ver alterações preservadas</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:300,overflow:'auto'}}>{JSON.stringify(p.edicoes,null,2)}</pre></details><button className="btn btn-sm" disabled={ocupado} onClick={()=>executar(()=>sync.resolverPendencia({}))}>Confirmar retomada deste item</button>
     {p.responsaveisIndisponiveis?.length>0&&<EnviarSemResponsaveis lista={p.responsaveisIndisponiveis} ocupado={ocupado} enviar={()=>executar(()=>sync.resolverPendencia({},{semResponsaveis:true}))}/>}</>}
   </>}
    </div>
    <div style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'flex-end'}}>
     {!p.somenteExportar&&<>
    {revisaoDeRecusa(p.item)&&!p.item.recibo&&<button className="btn btn-sm" disabled={ocupado} onClick={()=>{if(window.confirm(textoDescartarRecusa(p.item,todas)))executar(sync.descartarPendencia);}}>Descartar esta alteração sem aplicar</button>}
     </>}
     <button className="btn btn-sm" disabled={ocupado} onClick={sync.fecharPrevia}>Fechar prévia</button>
    </div>
   </section>
  </div>
 </div>}
 </section>;
}
