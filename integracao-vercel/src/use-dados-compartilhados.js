import {somentePendencias,nomeArquivoPendencias,identificarExportacao} from './exportar-somente-pendencias.js';
import {exportarCopiaRecuperacao} from './copia-recuperacao.js';
import {recuperarAnexosMetas} from './recuperacao-anexos-metas.js';
import {criarDiarioCompartilhado} from './diario-compartilhado.js';
import {semearOriginais,extrairIntencao} from './intencoes-edicao.js';
import {selecionarArquivosDaEdicao,arquivosDaIntencao} from './arquivos-intencoes.js';
import {remapearIdentidades as remap} from './aliases-tipados.js';
import {separarCriacoesPendentes,recuperarCorDeAgenda,mensagemRejeicao} from './recuperacao-sincronizacao.js';
import {temConexao} from './conexao-rede.js';
import {criarConfirmacoesMutacoes,erroConfirmacao,alteracoesConfirmadas,verificarReleituraNotificacoesLegadas,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO} from './confirmacao-mutacoes.js';
import {erroConcorrencia} from './concorrencia.js';
import {conciliarMaisRecentes as conciliarEdicoes,atualizarAutomaticamente as atualizarComRascunho,preservarRegistrosAusentes,separarReservasConflitantes} from './conciliacao-automatica.js';
import {rejeicaoDefinitiva} from './atualizacao-rascunho.js';
import {temEdicaoEmAndamento} from './protecao-edicao.js';
import {conectarTempoReal} from './tempo-real.js';
import {tabelasDosGrupos,falhaTransitoria,gruposDasOperacoes} from './sincronizacao-regras.js';
import {filaRascunho} from './fila-rascunho.js';
import {clientesDasOperacoes,clientesComEdicao,clientesDasIntencoes,fichasVisiveis,atualizarFichas,preservarFichaAnterior} from './sincronizacao-clientes.js';
import {metasLocaisParaCompartilhar} from './metas-identidade.js';
import {gruposDeLeituraDaIntencao,escopoDaIntencao,tabelasCompletasDoEscopo} from './leitura-intencoes.js';
import {dispensaReleituraCompleta} from './releitura-periodica.js';
import {acumularAviso,planejarAvisos,escopoDasMetas,fichasDoAviso,escopoDosRegistros,lerAuditoriaJunto,MODULOS_LEITURA_ESCOPO} from './avisos-registros.js';
import {definirAdiadas,registrarAdiadas,JANELA_PROPRIA_MS,fichaMudouNoServidor} from './atualizacoes-adiadas.js';
import {GRUPOS_TEMPO_REAL} from './sincronizacao-regras.js';
// A record scope reuses the other tables of a complete server read only while
// that read is recent; otherwise preparation/confirmation keep the group/full read.
const VALIDADE_BASE_ESCOPO_MS=10*60*1000,VALIDADE_LEITURA_PASSAGEM_MS=5000;
import {abrirArquivos,fecharArquivos,capturarArquivos,arquivosPendentes,arquivosPendentesGravados,prepararArmazenamento,confirmarArquivos,reconhecerArquivos,visualizarCopiaCampoConferida,consolidarPacotesAparelho,semPacotesAparelho,ligarArquivosSemReferencia,preEnviarArquivos} from './arquivos-compartilhados.js';
import {lerPacotesDoAparelho} from './pacotes-aparelho.js';
import {podarAparelho} from './manutencao-aparelho.js';
import {useRef,useState,useEffect} from 'react';
import {diagnosticoOperacao,motivoEsperaLocal,VERSAO_CLIENTE} from './diagnostico-sincronizacao.js';
import {reciboComprovaGravacao} from './recibo-operacoes.js';
import {podeRetomarLeituraAutomaticamente} from './estado-sincronizacao.js';
import {pedeRevisao,esperaPorRevisao,mensagemEsperaRevisao,auditoriasSemEnvio,TEXTO_NADA_A_ENVIAR} from './acoes-pendencias.js';
import {atrasoProximaPassagem} from './agenda-passagem.js';
import {diagnosticosSuporte,prepararRecuperacaoAtualizacao,edicaoVisivelParaAtualizar,filaPermiteAtualizar} from './suporte-remoto-local.js';
// estadoSessao (C2) may be absent until the session work is integrated.
import * as sessaoCompartilhada from './dados-compartilhados.js';
import {pedidoDaAuditoria} from './composicao-intencoes.js';
import {registrosDaConfirmacao} from './divisao-intencoes.js';
import {criarSaidasLista} from './saidas-lista-pendencias.js';
import {fichaSemVinculo,registrarVinculoFicha,fichasReligadas} from './vinculo-ficha.js';
import {configERP,consultarReciboOperacao,tokenTempoReal,invalidarIndiceClientes,corrigirIndiceClientes,temSessao,definirSessao,lerBase,baseCompleta,lerMoradoresMunicipio,lerFichaCliente,projetar,copy,prepararEdicao,prepararArquivos,gravarOperacoes} from './dados-compartilhados.js';
import {lerHistoricoMetas,substituirEscopo} from './dados-compartilhados.js';
import {juntarHistoricoMetas,metasDasEdicoes,historicoMetaNaBase,registrarHistoricoMetas} from './historico-metas.js';

export function useDadosCompartilhados({setDb,storage,baseLimpa,usarDiario=true}) {
  const diario=useRef(null),[pendencias,setPendencias]=useState([]),[previaPendencia,setPreviaPendencia]=useState(null);
  const current=useRef(null), server=useRef(null), actor=useRef(null), busy=useRef(false), pending=useRef(false), timer=useRef(null), generation=useRef(0);
  // SYNC-M7: alheios = groups notified by someone else (not the echo of this
  // device's own send within JANELA_PROPRIA_MS); shown while an edit defers them.
  const alheios=useRef(new Set()),contadorAlheios=useRef(0),enviosProprios=useRef(new Map());
  const marcarEnvioProprio=ops=>{const agora=Date.now();for(const [g,tabelas] of Object.entries(GRUPOS_TEMPO_REAL))if((ops||[]).some(o=>tabelas.includes(o?.table)))enviosProprios.current.set(g,agora);};
  const publicarAdiadas=()=>definirAdiadas(avisos.current,alheios.current,contadorAlheios.current);
  const vivo=useRef(null),avisos=useRef(new Map()),avisoTimer=useRef(null),retentativas=useRef(0);
  const [tempoReal,setTempoReal]=useState('desconectado');
  const [falhasAtualizacao,setFalhasAtualizacao]=useState([]);
  const [status,setStatus]=useState(''),[error,setError]=useState('');
  // Recovery warnings survive routine synchronization updates until another
  // export or a session change. Never let a queue refresh hide a partial copy.
  const [avisoExportacao,setAvisoExportacao]=useState(''),[statusExportacao,setStatusExportacao]=useState('');
  // PEND-12: a correção que não mudou nada foi encerrada sem envio; dito uma vez.
  const [avisoSemEnvio,setAvisoSemEnvio]=useState('');
  const recuperacoes=useRef([]),[reservasPreservadas,setReservasPreservadas]=useState(0);
  const [conflitos,setConflitos]=useState([]),revisao=useRef(null);
  const [summaryReady,setSummaryReady]=useState(false),[summaryError,setSummaryError]=useState('');
  const summaryJob=useRef(null);
  const attempt=useRef(null),lastRefresh=useRef(0);
  const confirmacoes=useRef(null),gravacoesLocais=useRef(0),ultimaGravacaoLocal=useRef(null),registrosConfirmacao=useRef(null),[avisoSessao,setAvisoSessao]=useState('');
  // A timed-out confirmation is reported as background work only while its
  // queued intention does not require review.
  // PEND-09: after a composition the audit line is also in the archived entries; the live request answers.
  // A request queued behind an earlier one of the same record that needs review
  // cannot leave this device: say so within seconds, with its own text.
  const exigeRevisao=id=>{const itens=diario.current?.itens()||[],item=pedidoDaAuditoria(itens,id);if(!item)return false;if(pedeRevisao(item))return true;const raiz=esperaPorRevisao(item,itens);return raiz?mensagemEsperaRevisao(raiz):false;};
  if(!confirmacoes.current)confirmacoes.current=criarConfirmacoesMutacoes({exigeRevisao,conferirEm:4000});
  const rejeitarConfirmacoes=(mensagem,codigo,causa)=>confirmacoes.current.falhar(erroConfirmacao(mensagem,codigo,causa));
  const municipioAtivo=useRef(null),desatualizados=useRef(new Set());
  const municipios=useRef(new Set()), opening=useRef(false), municipalityLoads=useRef(new Map());
  const restaurarMunicipios=ids=>{
    municipios.current=new Set(ids);
    // A restored draft is not proof of a complete current municipal load.
    // Opening recovers only edited client files; entering a nucleus must fetch all.
    municipios.current.forEach(id=>desatualizados.current.add(id));
  };
  const baseCompletaEm=useRef(0),leituraPassagem=useRef(null);
  // SYNC-M5: start time of the last complete read and of the current realtime
  // connection; periodic/focus rereads are skipped while both prove a fresh base.
  const completaIniciadaEm=useRef(0),estadoTempoReal=useRef('desconectado'),conectadoDesde=useRef(0);
  const releituraDispensada=()=>dispensaReleituraCompleta({tempoReal:estadoTempoReal.current,conectadoDesde:conectadoDesde.current,ultimaCompletaEm:completaIniciadaEm.current,agora:Date.now()});
  const estadoDoTempoReal=estado=>{if(estado==='conectado'&&estadoTempoReal.current!=='conectado')conectadoDesde.current=Date.now();estadoTempoReal.current=estado;setTempoReal(estado);};
  const conferirGeracao=gen=>{if(gen!==generation.current)throw Object.assign(new Error('Sessão encerrada.'),{code:'SESSAO_ALTERADA'});};
  const carregarBase=async(seed,grupos=null,{fichasAvulsas=true,semCache=false,escopo=null,historicoMetas=[]}={})=>{
    const gen=generation.current,iniciadaEm=Date.now();
    if(escopo)grupos=null;
    const completa=!grupos&&!escopo,tabelas=escopo?tabelasCompletasDoEscopo(escopo):grupos?tabelasDosGrupos(grupos):null;
    const lista=municipioAtivo.current&&municipios.current.has(municipioAtivo.current)?[municipioAtivo.current]:[];
    // Within one queue pass, consecutive items reuse the same complete read for
    // a few seconds, until any write is sent or another tab reports one.
    const passagem=completa&&semCache?leituraPassagem.current:null,chave=JSON.stringify(lista);
    // USO-M4: a cached complete read serves only if it has the whole history of these metas.
    const emCache=passagem?.base&&passagem.chave===chave&&Date.now()-passagem.em<VALIDADE_LEITURA_PASSAGEM_MS&&(!usarDiario||historicoMetas.every(id=>historicoMetaNaBase(passagem.base,id)))?structuredClone(passagem.base):null;
    const base=emCache||await lerBase({municipios:lista,tabelas,anterior:completa?null:server.current?.base,semCache,escopo,historicoSobDemanda:usarDiario,historicoMetas:usarDiario?juntarHistoricoMetas(server.current?.base?._historicoMetas,historicoMetas):[]});
    conferirGeracao(gen);
    if(completa&&!emCache){baseCompletaEm.current=Date.now();completaIniciadaEm.current=iniciadaEm;if(passagem)Object.assign(passagem,{base:structuredClone(base),chave,em:Date.now()});}
    if(server.current&&(completa||grupos?.includes('clientes'))){
      const antigos=server.current.base,ativos=new Set(base.fin_receb_clientes.map(c=>c.id)),extras=new Set((base.integracao_moradores||[]).map(e=>e.registro_id)), idsAtivos=new Set(antigos.fin_receb_clientes.filter(c=>c.municipio_id===municipioAtivo.current).map(c=>c.id));
      base.fin_receb_clientes=[...antigos.fin_receb_clientes.filter(c=>c.municipio_id!==municipioAtivo.current&&!ativos.has(c.id)),...base.fin_receb_clientes];
      base.integracao_moradores=[...(antigos.integracao_moradores||[]).filter(e=>!extras.has(e.registro_id)&&!idsAtivos.has(e.referencia_id)&&e.dados?.municipioId!==municipioAtivo.current),...(base.integracao_moradores||[])];
    }
    // Keep opened clients without a municipality available during refresh/save.
    const avulsos=(seed?.processos||[]).filter(p=>!p.municipioId&&!p._resumo&&p._compartilhado);
    if(usarDiario&&!fichasAvulsas)for(const cliente of avulsos)preservarFichaAnterior(base,server.current?.base,cliente);
    base._moradoresResumo=server.current?.base._moradoresResumo||[];
    if(usarDiario){
      base._falhasFichas=structuredClone(server.current?.base._falhasFichas||[]);
      for(const falha of base._falhasFichas)preservarFichaAnterior(base,server.current?.base,{id:falha.id});
    }
    await atualizarFichas(base,fichasAvulsas&&(completa||grupos?.includes('clientes'))?avulsos:[],lerFichaCliente,{isolarFalhas:usarDiario,anterior:server.current?.base});
    conferirGeracao(gen);lastRefresh.current=Date.now();return base;
  };
  // Projection carries local-only records for display; they are not server rows.
  // Keep them out of the remote baseline when rebasing pending edits, otherwise
  // their creation disappears from the diff and only child history may be sent.
  const projetarRemoto=(base,seed,baseline=server.current?.db)=>{
    const state=separarCriacoesPendentes(projetar(base,seed),baseline,attempt.current,actor.current);
    const locais=new Set(metasLocaisParaCompartilhar(base,state.db,actor.current).map(m=>m.id));
    return locais.size?{...state,db:{...state.db,metas:state.db.metas.filter(m=>!locais.has(m.id))}}:state;
  };
  const storageKey=()=>`integracao-compartilhado-${actor.current?.erpRef}${usarDiario?'-cache-v2':''}`;
  const atualizarPendentes=(base,before,local,envio=attempt.current)=>{
    const clientes=[...clientesComEdicao(before,local),...clientesDasOperacoes((envio?.operations||[]).map(op=>({...op,remove:false})),[...local.processos,...before.processos])];
    return atualizarFichas(base,[...new Map(clientes.map(c=>[c.id,c])).values()],lerFichaCliente);
  };
  const publish=db=>{current.current=db;setDb(db);};
  const gravaRascunho=useRef(null);if(!gravaRascunho.current)gravaRascunho.current=filaRascunho(storage);
  const saveDraft=async()=>{if(actor.current && current.current) {const owner=actor.current.erpRef;await gravaRascunho.current(storageKey(),JSON.stringify({db:usarDiario?server.current?.db:current.current,baseline:server.current?.db,base:server.current?.base,pending:usarDiario?false:pending.current,attempt:usarDiario?null:attempt.current,recuperacoes:recuperacoes.current,municipios:[...municipios.current]}),owner);}};
  const atualizarDiario=items=>{
    const ativas=items.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado));
    setPendencias(ativas);
    setPreviaPendencia(p=>p&&!ativas.some(i=>i.id===p.id)?null:p);
    pending.current=ativas.length>0;
    // PEND-12: a junção automática ainda por fazer não conta como revisão.
    const bloqueadas=ativas.filter(i=>pedeRevisao(i));
    setStatus(bloqueadas.length?`${bloqueadas.length} alteração(ões) aguardando revisão; as demais podem sincronizar.`:gravacoesLocais.current>0?'Guardando alterações neste aparelho…':pending.current?'Alterações guardadas neste aparelho; aguardando confirmação.':'Dados compartilhados no Supabase');
    // PEND-12: composição sem mudança: o formulário que espera não cai no
    // "enviando em segundo plano"; a espera termina e o aviso diz que não havia nada a enviar.
    if(auditoriasSemEnvio(items).filter(id=>confirmacoes.current.concluirSemEnvio(id)).length)setAvisoSemEnvio(TEXTO_NADA_A_ENVIAR);
  };
  const edicoesDiario=()=>{
    const itens=diario.current?.itens()||[],aliases=Object.assign({},...itens.filter(i=>i.recibo).map(i=>i.recibo.aliases||{}));
    return remap(itens.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado)).flatMap(i=>i.original?.intencao?.edicoes||[]),aliases);
  };
  const hidratarFichasDiario=async(base,edicoes,gen,{isolarFalhas=false,anterior=server.current?.base}={})=>{
    // A summary load does not prove that an edited resident was deleted. Read
    // only the referenced files with the current account before projection.
    const clientes=clientesDasIntencoes(edicoes);
    await atualizarFichas(base,clientes,lerFichaCliente,{isolarFalhas,anterior});conferirGeracao(gen);
    setFalhasAtualizacao(base._falhasFichas||[]);
    return clientes;
  };
  const filtrarFichasDiario=(state,clientes)=>{
    const falhas=new Set((state.base._falhasFichas||[]).map(f=>f.id));
    const consultados=new Set(clientes.filter(c=>!falhas.has(c.id)).map(c=>c.id)),visiveis=fichasVisiveis(state.base,clientes);
    // A successful empty read is authoritative, including RLS-hidden rows.
    // Never restore such a row from the old cache or the pending original.
    state.db.processos=state.db.processos.filter(p=>!consultados.has(p.id)||visiveis.has(p.id));
    return state;
  };
  const iniciarDiario=(user,gen)=>{
    diario.current=criarDiarioCompartilhado({conta:user.erpRef,estadoSessao:()=>sessaoCompartilhada.estadoSessao(),ativo:()=>gen===generation.current&&actor.current?.erpRef===user.erpRef,atualizou:atualizarDiario,notificar:()=>{
      if(gen!==generation.current)return;
      if(leituraPassagem.current)leituraPassagem.current.base=null;
      // Share the existing coalesced refresh queue: an alert received while
      // another tab is processing must survive that busy interval.
      // PEND-32: with realtime connected, this tab receives the database
      // notice of the other tab's write (with the record ids) like any other
      // device, so the queue notice alone no longer forces a complete read.
      if(estadoTempoReal.current==='conectado')return;
      acumularAviso(avisos.current,'*');
      if(!avisoTimer.current)avisoTimer.current=setTimeout(processarAvisos,400);
     },
      carregar:async edicoes=>{
        const seed=semearOriginais(server.current.db,edicoes);
        // Preparation and confirmation read only this intention's records over a
        // recent complete server base. A mapped intention over a stale base does
        // one complete read (renewing it); unmapped ones keep groups or full read.
        const mapeado=baseCompleta(server.current?.base)?escopoDaIntencao({edicoes},{}):null;
        const escopo=mapeado&&Date.now()-baseCompletaEm.current<VALIDADE_BASE_ESCOPO_MS?mapeado:null;
        // USO-M4: the whole history of this intention's metas is always read.
        const base=await carregarBase(seed,mapeado&&!escopo?null:gruposDeLeituraDaIntencao(edicoes),{fichasAvulsas:false,semCache:true,escopo,historicoMetas:metasDasEdicoes(edicoes)});conferirGeracao(gen);
        const clientes=await hidratarFichasDiario(base,edicoes,gen);
        return filtrarFichasDiario(projetarRemoto(base,seed,server.current.db),clientes);
      },
      preparar:async(state,depois,arquivos)=>{
        const ops=prepararEdicao(state.db,depois,state,user),files=await prepararArquivos(state.db,depois,storage,user);conferirGeracao(gen);
        const assets=await prepararArmazenamento(state,depois,arquivos||{});conferirGeracao(gen);
        return {operacoes:[...ops,...files,...assets.operations],sent:assets.sent,identicos:assets.identicos};
      },projetarProvaMetas:(remoto,edicoes)=>{
        const ids=new Set(edicoes.filter(e=>e.colecao==='metas').map(e=>e.id));
        // Proof must not read arbitrary local-only fields carried by projection.
        return projetar(remoto.base,{...remoto.db,metas:remoto.db.metas.filter(m=>!ids.has(m.id)),auditoria:[],notificacoes:[]});
      },planejarMetas:(antes,depois,state)=>prepararEdicao(antes,depois,state,user),
      confirmarEstado:(_item,state,prova)=>{
        conferirGeracao(gen);server.current=state;
        const ids=new Set(prova.operacoes.filter(op=>op.table==='integracao_notificacoes').map(op=>op.key.registro_id));
        const relido=ids.size?{...state.db,notificacoes:[...(state.db.notificacoes||[]).filter(n=>!ids.has(n.id)),...(state.base.integracao_notificacoes||[]).filter(n=>ids.has(n.registro_id)).map(n=>n.dados)]}:state.db;
        confirmacoes.current.confirmar(prova.depois,relido,{estadoConferido:true,operacoes:prova.operacoes});
      },
      // Any write (even with an unknown result) invalidates the pass read cache.
      enviar:(...args)=>{if(leituraPassagem.current)leituraPassagem.current.base=null;marcarEnvioProprio(args[0]);return gravarOperacoes(...args);},consultarRecibo:consultarReciboOperacao,
      confirmar:async(item,state)=>{
        conferirGeracao(gen);server.current=state;
        // PEND-21 (D2): a typed receipt for this request proves the write. The
        // read only refreshes the screen; a newer or canonical value there does
        // not hold the item. Legacy receipts keep the exact comparison.
        const comprovado=reciboComprovaGravacao(item.recibo,item.payload,item.pedido);
        if(item.preparado&&!comprovado&&!alteracoesConfirmadas(item.preparado.antes,item.preparado.depois,state.db,item.recibo?.aliases||{},item.payload||[])){
          const reciboVerificado=await verificarReleituraNotificacoesLegadas(item,state.base,user.erpRef,consultarReciboOperacao);
          conferirGeracao(gen);
          if(!reciboVerificado)throw Object.assign(Error('O recibo existe, mas a leitura ainda diverge. Nenhuma gravação será repetida.'),{code:'LEITURA_DIVERGENTE',status:409});
        }
        try{await confirmarArquivos(item.preparado?.sent,state.base);}
        catch(e){
          // A newer file read after a proven write: keep the local copy and its
          // journal, accept the read for the screen (never consumes a newer version).
          if(!comprovado||e.code!=='LEITURA_DIVERGENTE')throw e;
          conferirGeracao(gen);await reconhecerArquivos(item.preparado?.sent,state.base);
        }
        conferirGeracao(gen);
        confirmacoes.current.confirmar(item.preparado?.depois||state.db,state.db,{...item.recibo,operacoes:item.payload||[],comprovado});
      },
      aceitarLeitura:async(item,state)=>{
        conferirGeracao(gen);await reconhecerArquivos(item.preparado?.sent,state.base);conferirGeracao(gen);server.current=state;
      }
    });
    return diario.current;
  };
  const reconciliarCopiasCampoConfirmadas=async(d,gen)=>{
    for(const item of d.itens().filter(i=>i.estado==='dispensado'&&i.decisao?.tipo==='campo_ja_presente_no_servidor')){
      const p=item.decisao.prova;
      if(p&&capturarArquivos([p.id])[p.id]?.version===p.version){
        visualizarCopiaCampoConferida(p,item.original.intencao.arquivos[p.id]);conferirGeracao(gen);
      }
    }
  };
  const recuperarArquivosDiario=async()=>{
    const gen=generation.current,d=diario.current;if(!d||!server.current)return;
    await d.atualizar();conferirGeracao(gen);await reconciliarCopiasCampoConfirmadas(d,gen);
    // A review can be archived before a local cache write is interrupted.
    // Complete only that same version; never turn the archived upload into a
    // fresh write or consume a newer local file when the app opens again.
    for(const item of d.itens().filter(i=>i.estado==='confirmado'&&i.recibo||i.estado==='dispensado'&&i.decisao?.tipo==='manter_remoto')){
      const fila=capturarArquivos(),selecionados=Object.fromEntries(Object.entries(item.preparado?.sent||arquivosDaIntencao(item,d.itens())).filter(([id,f])=>f.version&&fila[id]?.version===f.version));
      if(Object.keys(selecionados).length){await reconhecerArquivos(selecionados,server.current.base);conferirGeracao(gen);}
    }
    // PEND-25: old copies of the device packages are closed with proof and
    // this installation's single entry is the one sent (one request per pass).
    await consolidarPacotesAparelho(d);conferirGeracao(gen);
    await d.adicionarArquivos(server.current.db,capturarArquivos());conferirGeracao(gen);
  };
  const flushDiario=async()=>{
    if(busy.current||opening.current||!diario.current||!server.current||!temSessao()||!temConexao())return;
    busy.current=true;const gen=generation.current,d=diario.current;
    leituraPassagem.current={base:null};
    try{if(!temEdicaoEmAndamento()&&d.itens().some(i=>podeRetomarLeituraAutomaticamente(i,Date.now())))await d.verificarReleiturasTemporarias();conferirGeracao(gen);await recuperarArquivosDiario();{const religadas=fichasReligadas(d.itens(),server.current);if(religadas.length){await d.rearmarVinculo(religadas);conferirGeracao(gen);}}await preEnviarArquivos(d.itens()).catch(()=>{});conferirGeracao(gen);await d.executar();conferirGeracao(gen);await reconciliarCopiasCampoConfirmadas(d,gen);await ligarArquivosSemReferencia(server.current).catch(e=>{if(e.code==='SESSAO_ALTERADA')throw e;});conferirGeracao(gen);void podarAparelho(actor.current?.erpRef);publish(d.materializar(server.current.db));await saveDraft();conferirGeracao(gen);setError('');}
    catch(e){if(gen===generation.current){setError(e.message);setStatus(e.code?.startsWith('PERSISTENCIA')?'Não foi possível guardar as alterações. Baixe uma cópia antes de sair.':'Alterações pendentes — consulte a revisão.');rejeitarConfirmacoes(e.message,e.code||'CONFIRMACAO_FALHOU',e);}}
    finally{leituraPassagem.current=null;if(gen===generation.current){busy.current=false;
      // PEND-06: next pass at the real due time of the entries that can advance on
      // their own. An entry that only waits for another one schedules nothing.
      const atraso=atrasoProximaPassagem(d.itens(),Date.now(),{editando:temEdicaoEmAndamento(),gravando:gravacoesLocais.current>0});
      if(atraso!==null){clearTimeout(timer.current);timer.current=setTimeout(flush,atraso);}}}
  };

  const atualizarPreservando=async(base,remoto,gen,obter=()=>current.current)=>{
    for(let i=0;i<3;i++){
      const local=copy(obter()),resultado=atualizarComRascunho(base,local,remoto);
      if(!resultado.resolvidos.length)return resultado;
      await storage.set(`${storageKey()}-conflitos-${Date.now()}-${i}`,JSON.stringify({base,local,remoto,resolvidos:resultado.resolvidos}));
      if(gen!==generation.current)throw new Error('Sessão encerrada.');
      if(JSON.stringify(local)===JSON.stringify(obter()))return resultado;
    }
    throw new Error('Novas edições preservadas. A sincronização será retomada.');
  };

  // forcar (SYNC-M7/EDI-M5): the person asked for the deferred update now, at a
  // point where no form baseline is open (e.g. before opening Editar).
  const processarAvisos=async({forcar=false}={})=>{
    clearTimeout(avisoTimer.current);avisoTimer.current=null;
    if(!actor.current||!avisos.current.size){publicarAdiadas();return true;}
    const editando=temEdicaoEmAndamento();
    if(opening.current||busy.current||!forcar&&editando||document.visibilityState==='hidden'||!temConexao()){if(editando)publicarAdiadas();avisoTimer.current=setTimeout(processarAvisos,1500);return false;}
    // SYNC-M6: groups without ids (or '*') keep the group/complete read; Metas
    // with ids read only those goals. A failure puts every notice back.
    const pendentes=new Map([...avisos.current].map(([g,ids])=>[g,ids&&new Set(ids)]));avisos.current.clear();
    const deOutros=new Set(alheios.current);alheios.current.clear();
    const plano=planejarAvisos(pendentes);
    // PEND-32: other modules with record ids; new audit rows come with the
    // group read (incremental) instead of a notice of the whole auxiliar module.
    const outros=Object.fromEntries(Object.entries(plano.registros).filter(([g])=>!['metas','clientes'].includes(g)));
    const grupos=lerAuditoriaJunto(pendentes)?[...plano.grupos,'auditoria']:plano.grupos;
    let ok=true;
    if(plano.completo||grupos.length)ok=await refresh({force:true,grupos:plano.completo?null:grupos});
    if(ok&&plano.registros.metas)ok=await refresh({force:true,metas:plano.registros.metas});
    if(ok&&plano.registros.clientes)ok=await refresh({force:true,fichas:plano.registros.clientes});
    if(ok&&Object.keys(outros).length)ok=await refresh({force:true,registros:outros});
    if(!ok){for(const [g,ids] of pendentes)acumularAviso(avisos.current,g,ids&&[...ids]);deOutros.forEach(g=>alheios.current.add(g));}
    publicarAdiadas();
    if(avisos.current.size)avisoTimer.current=setTimeout(processarAvisos,ok?500:10000);
    return !!ok;
  };
  const avisar=(grupo,registros=null)=>{if(grupo==='financeiro'){window.dispatchEvent(new CustomEvent('integracao:atualizacao',{detail:{modulo:grupo}}));return;}acumularAviso(avisos.current,grupo,registros);if(grupo&&!(Date.now()-(enviosProprios.current.get(grupo)||0)<JANELA_PROPRIA_MS)){alheios.current.add(grupo);contadorAlheios.current++;}if(grupo==='clientes'||!grupo){if(grupo&&Array.isArray(registros))corrigirIndiceClientes(registros);else invalidarIndiceClientes();if(!(grupo&&Array.isArray(registros)))municipios.current.forEach(id=>desatualizados.current.add(id));}window.dispatchEvent(new CustomEvent('integracao:atualizacao',{detail:{modulo:grupo,registros}}));if(!avisoTimer.current)avisoTimer.current=setTimeout(processarAvisos,400);};
  // PEND-04: a realtime notice of a group (or a realtime reconnection, null)
  // brings forward the read-back of this device's writes to that group that
  // already have a receipt. Only the read is repeated; nothing is sent again.
  const conferirGravadas=grupo=>{const d=diario.current,gen=generation.current;if(!usarDiario||typeof d?.anteciparReleituras!=='function')return;d.anteciparReleituras(grupo).then(total=>{if(total&&gen===generation.current&&actor.current&&temSessao()&&temConexao())return flush();}).catch(()=>{});};
  const iniciarTempoReal=()=>{vivo.current?.fechar();vivo.current=conectarTempoReal({url:configERP.url,chave:configERP.chave,token:tokenTempoReal,alterou:(grupo,registros)=>{avisar(grupo,registros);conferirGravadas(grupo);},estado:estadoDoTempoReal});};
  const conciliar=async(escolhas={})=>{
    const gen=generation.current,anterior=server.current;
    const base=await carregarBase(current.current);
    if(gen!==generation.current)return false;
    await atualizarPendentes(base,anterior.db,current.current);
    if(gen!==generation.current)return false;
    const state=projetarRemoto(base,current.current);
    const baseAnterior=separarCriacoesPendentes({...state,db:anterior.db},anterior.db,attempt.current,actor.current).db;
    if(attempt.current?.rejeitada)publish(preservarRegistrosAusentes(anterior.db,current.current,state.db));
    if(attempt.current?.rejeitada&&/ativo já está reservado/.test(attempt.current.erro||'')){
      const versaoLocal=JSON.stringify(current.current);
      const reparo=separarReservasConflitantes(attempt.current.before,current.current,state.db);
      if(reparo.preservadas.length){
        await storage.set(`${storageKey()}-reservas-${Date.now()}`,JSON.stringify(reparo.preservadas));
        if(gen!==generation.current)return false;
        if(versaoLocal!==JSON.stringify(current.current)){timer.current=setTimeout(flush,500);return false;}
        recuperacoes.current.push(...reparo.preservadas);setReservasPreservadas(recuperacoes.current.length);publish(reparo.dados);
      }
    }
    // Choices apply only to the version actually shown in the review.
    const atuais=revisao.current&&JSON.stringify(revisao.current.remoto)===JSON.stringify(state.db)?escolhas:{};
    let resultado=conciliarEdicoes(baseAnterior,recuperarCorDeAgenda(current.current,state.db,attempt.current),state.db,atuais);
    if(resultado.conflitos.length){revisao.current={remoto:state.db};setConflitos(resultado.conflitos);setStatus('Alterações preservadas — aguardando suas escolhas.');setError('Há alterações diferentes no mesmo campo. Escolha os valores para continuar.');return false;}
    // Archive both versions before rebasing a rejected (never confirmed) request.
    await storage.set(`${storageKey()}-revisao-${Date.now()}`,JSON.stringify({dados:current.current,base:anterior.db,envio:attempt.current,remoto:state.db}));
    if(gen!==generation.current)return false;
    // Edits may arrive while the durable backup is being written.
    resultado=conciliarEdicoes(baseAnterior,recuperarCorDeAgenda(current.current,state.db,attempt.current),state.db,atuais);
    if(resultado.conflitos.length){revisao.current={remoto:state.db};setConflitos(resultado.conflitos);setError('Há alterações diferentes no mesmo campo. Escolha os valores para continuar.');return false;}
    server.current=state;publish(resultado.dados);attempt.current=null;revisao.current=null;setConflitos([]);setError('');
    pending.current=arquivosPendentes()||JSON.stringify(resultado.dados)!==JSON.stringify(state.db);
    if(!pending.current)retentativas.current=0;
    setStatus(pending.current?'Conciliando alterações…':'Dados compartilhados no Supabase');await saveDraft();
    if(pending.current)timer.current=setTimeout(flush,500);
    return true;
  };
  const resolverConflitos=async escolhas=>{
    if(busy.current||!revisao.current)return;
    // An unknown write may already have succeeded: consult its receipt first.
    if(attempt.current&&!attempt.current.rejeitada&&!attempt.current.confirmacao){await flush();if(attempt.current&&!attempt.current.rejeitada)return;}
    retentativas.current=0;
    busy.current=true;const gen=generation.current;
    try{await conciliar(escolhas);}catch(e){if(gen===generation.current)setError(e.message);}finally{if(gen===generation.current)busy.current=false;}
  };
  const flush=async()=>{
    if(usarDiario)return flushDiario();
    if(!temSessao()){rejeitarConfirmacoes('A sessão terminou antes da confirmação. As alterações continuam no rascunho.','SESSAO_ENCERRADA');return;}
    if(busy.current || !pending.current || !server.current) return;
    if(revisao.current&&(!attempt.current||attempt.current.rejeitada)&&!attempt.current?.confirmacao){rejeitarConfirmacoes('Há alterações concorrentes. Revise as diferenças antes de continuar.','CONFLITO_EDICAO');return;}
    if(!temConexao()) {rejeitarConfirmacoes('Sem conexão para confirmar a gravação. As alterações continuam no rascunho.','SEM_CONEXAO');setStatus('Alterações guardadas neste aparelho; aguardando conexão.');await saveDraft();return;}
    busy.current=true;const gen=generation.current;
    const who=actor.current;
    setStatus('Salvando alterações no Supabase…');setError('');
    try {
      if(attempt.current?.rejeitada){if(retentativas.current>=3){setError(mensagemRejeicao(attempt.current));setStatus('Alterações pendentes — dados locais preservados.');return;}await conciliar();return;}
      if(!attempt.current) {
        const before=copy(server.current.db),after=copy(current.current);
        const operations=prepararEdicao(before,after,server.current,who);
        const files=await prepararArquivos(before,after,storage,who);
        if(gen!==generation.current)return;
        const assets=await prepararArmazenamento(server.current,after);
        if(gen!==generation.current)return;
        attempt.current={before,after,operations:[...operations,...files,...assets.operations],sent:assets.sent,id:crypto.randomUUID()};
        await saveDraft();
      }
      const {after,operations,id,sent}=attempt.current;
      if(!operations.length){const remoto=server.current.db;server.current={...server.current,db:copy(after)};attempt.current=null;pending.current=arquivosPendentes()||JSON.stringify(current.current)!==JSON.stringify(after);setStatus('Dados atualizados');await saveDraft();confirmacoes.current.confirmar(after,remoto,{semAlteracoes:true});if(pending.current)timer.current=setTimeout(flush,500);return;}
      let result=attempt.current.confirmacao;
      if(!result){
        result=await gravarOperacoes(operations,id,after);
        if(gen!==generation.current)return;
        attempt.current.confirmacao=result;
        // Persist the receipt before any read. A reload resumes reconciliation, not the write.
        await saveDraft();
      }
      if(gen!==generation.current) return;
      setStatus('Alterações salvas; atualizando dados…');
      const aliases=result.aliases||{};
      const saved=remap(after,aliases),grupos=gruposDasOperacoes(operations);
      const base=await carregarBase(saved,grupos);
      // The active route may not have selected a municipality (global search).
      // Refresh changed financial customers explicitly before projecting the saved form.
      await atualizarFichas(base,clientesDasOperacoes(remap(operations,aliases),saved.processos),lerFichaCliente);
      if(gen!==generation.current) return;
      await confirmarArquivos(sent,base);
      const state=projetar(base,saved);
      const resultado=await atualizarPreservando(saved,state.db,gen,()=>remap(current.current,aliases));
      if(gen!==generation.current)return;
      attempt.current=null;publish(resultado.dados);
      pending.current=arquivosPendentes()||JSON.stringify(resultado.dados)!==JSON.stringify(state.db);
      server.current=pending.current?{...state,db:resultado.baseline}:state;
      if(resultado.conflitos.length){
        revisao.current={remoto:state.db};setConflitos(resultado.conflitos);
        setError('Há alterações diferentes no mesmo campo. Escolha os valores para continuar.');
        setStatus('Dados atualizados — edições locais aguardando suas escolhas.');
      }else{revisao.current=null;setConflitos([]);setStatus(pending.current?'Salvando próximas alterações…':'Dados compartilhados no Supabase');}
      await saveDraft();
      retentativas.current=0;
      if(resultado.conflitos.length)rejeitarConfirmacoes('A gravação foi recebida, mas há alterações concorrentes para revisar.','CONFLITO_EDICAO');
      else confirmacoes.current.confirmar(after,state.db,result);

      if(pending.current&&!revisao.current) timer.current=setTimeout(flush,500);
    } catch(e) {
      if(gen!==generation.current)return;
      rejeitarConfirmacoes(attempt.current?.confirmacao?'A gravação foi recebida pelo servidor, mas a leitura de confirmação falhou. As alterações continuam preservadas.':`Não foi possível confirmar a gravação: ${e.message}. As alterações continuam no rascunho.`,attempt.current?.confirmacao?'LEITURA_PENDENTE':'CONFIRMACAO_FALHOU',e);
      if(attempt.current&&!attempt.current.confirmacao&&rejeicaoDefinitiva(e)){attempt.current.rejeitada=true;attempt.current.erro=e.message;}
      if((erroConcorrencia(e)||rejeicaoDefinitiva(e))&&attempt.current&&!attempt.current.confirmacao){
        try {
          if(retentativas.current++<3){await conciliar();return;}
          setError(erroConcorrencia(e)?'As alterações continuam concorrentes. Tente novamente para consultar a versão atual.':mensagemRejeicao(e));setStatus('Alterações pendentes — dados locais preservados.');await saveDraft();return;
        }catch(leitura){e=leitura;}
      }
      console.warn('[sincronizacao]',{fase:attempt.current?.confirmacao?'atualizacao':'gravacao',codigo:e.code||e.status||e.name});
      setError(e.message);setStatus(attempt.current?.confirmacao?'Alterações já salvas — aguardando atualização da tela.':'Alterações pendentes — dados locais preservados.');await saveDraft();
      if(falhaTransitoria(e)){clearTimeout(timer.current);timer.current=setTimeout(flush,Math.min(30000,2000*2**Math.min(retentativas.current++,4)));}
    } finally {if(gen===generation.current)busy.current=false;}
  };
  const open=async (user,legacy)=>{
    baseCompletaEm.current=0;completaIniciadaEm.current=0;leituraPassagem.current=null;
    setAvisoExportacao('');
    rejeitarConfirmacoes('A sessão foi reaberta antes da confirmação. Confira a sincronização do rascunho.','SESSAO_ALTERADA');
    vivo.current?.fechar();clearTimeout(avisoTimer.current);avisoTimer.current=null;avisos.current.clear();alheios.current.clear();publicarAdiadas();
    diario.current?.fechar();diario.current=null;setFalhasAtualizacao([]);actor.current=user;generation.current++;server.current=null;municipioAtivo.current=null;desatualizados.current.clear();municipios.current=new Set();setSummaryReady(false);setSummaryError('');opening.current=true;setStatus('Carregando municípios…');setError('');setStatusExportacao('');setAvisoExportacao('');
    const gen=generation.current;busy.current=false;clearTimeout(timer.current);attempt.current=null;revisao.current=null;pending.current=false;current.current=null;municipalityLoads.current.clear();
    try {
    const antigo=usarDiario?await storage.get(`integracao-compartilhado-${user.erpRef}`):null;conferirGeracao(gen);
    if(usarDiario){const d=iniciarDiario(user,gen);await d.migrar(antigo);conferirGeracao(gen);await d.atualizar();conferirGeracao(gen);}
    const cached=await storage.get(storageKey());conferirGeracao(gen);
    let draft=cached?JSON.parse(cached):null;
    if(usarDiario&&!draft&&antigo){try{const original=JSON.parse(antigo);if(original.baseline)draft={...original,db:original.baseline,pending:false,attempt:null};}catch{/* Original already archived for selective review. */}}

    attempt.current=draft?.attempt||null;recuperacoes.current=draft?.recuperacoes||[];setReservasPreservadas(recuperacoes.current.length);
    if(!temSessao()) {
      if(!draft?.base) throw new Error('Entre conectado uma vez para disponibilizar os dados desta conta neste aparelho.');
      await abrirArquivos(user,draft.base,storage);conferirGeracao(gen);
      server.current={...projetar(draft.base,draft.baseline),db:draft.baseline};publish(draft.db);pending.current=!!draft.pending;
      restaurarMunicipios(draft.municipios||[]);setSummaryReady(true);
      setStatus('Modo offline. Entre novamente conectado para enviar as alterações.');
      if(usarDiario){await recuperarArquivosDiario();atualizarDiario(diario.current.itens());publish(diario.current.materializar(server.current.db));}
      return current.current.usuarios.find(u=>u.erpRef===user.erpRef)||user;
    }
    let base;
    try {base=await carregarBase(baseLimpa());}
    catch(e){
      conferirGeracao(gen);
      if(!draft?.base||!draft?.baseline||!falhaTransitoria(e))throw e;
      await abrirArquivos(user,draft.base,storage);conferirGeracao(gen);
      server.current={...projetar(draft.base,draft.baseline),db:draft.baseline};publish(draft.db);
      pending.current=!!draft.pending||!!attempt.current;restaurarMunicipios(draft.municipios||[]);
      setSummaryReady(true);setStatus(attempt.current?.confirmacao?'Alterações já salvas — retomando atualização automaticamente.':'Dados locais disponíveis; retomando a conexão automaticamente.');
      if(pending.current)timer.current=setTimeout(flush,2000);else timer.current=setTimeout(()=>refresh({force:true}),2000);
      iniciarTempoReal();
      if(usarDiario){await recuperarArquivosDiario();atualizarDiario(diario.current.itens());publish(diario.current.materializar(server.current.db));}
      return current.current.usuarios.find(u=>u.erpRef===user.erpRef)||user;
    }
    conferirGeracao(gen);await abrirArquivos(user,base,storage);conferirGeracao(gen);
    if(legacy && !(await storage.get('integracao-antes-compartilhamento'))) await storage.set('integracao-antes-compartilhamento',JSON.stringify(legacy));
    conferirGeracao(gen);const legacyOwner=await storage.get('integracao-dono-base-local');conferirGeracao(gen);
    if(!legacyOwner)await storage.set('integracao-dono-base-local',user.erpRef);
    conferirGeracao(gen);const seed=(!legacyOwner||legacyOwner===user.erpRef?legacy:null) || baseLimpa();
    if(!legacy) {seed.setoresMeta=[];seed.agendas=[];}
    if(draft?.pending&&draft.baseline)await atualizarPendentes(base,draft.baseline,draft.db,draft.attempt);
    const clientesDiario=usarDiario?await hidratarFichasDiario(base,edicoesDiario(),gen,{isolarFalhas:true,anterior:draft?.base}):[];
    conferirGeracao(gen);const state=draft?.pending?projetarRemoto(base,draft.db,draft.baseline):projetar(base,draft?.db||seed);
    if(usarDiario)filtrarFichasDiario(state,clientesDiario);
    // In-flight edits from an earlier session retain their original baseline for conflict checks.
    if(draft?.pending && draft.baseline) {
      restaurarMunicipios(draft.municipios||[...new Set((draft.baseline.processos||[]).filter(p=>!p._resumo).map(p=>p.municipioId))]);
      await storage.set(`${storageKey()}-revisao-recebimento`,JSON.stringify(draft));
      conferirGeracao(gen);const baseline=separarCriacoesPendentes({...state,db:draft.baseline},draft.baseline,attempt.current,user).db;
      const resultado=atualizarComRascunho(baseline,draft.db,state.db);
      server.current={...state,db:resultado.baseline};publish(attempt.current?.rejeitada?preservarRegistrosAusentes(draft.baseline,resultado.dados,state.db):resultado.dados);pending.current=true;
      if(resultado.conflitos.length){revisao.current={remoto:state.db};setConflitos(resultado.conflitos);setError('Há alterações diferentes no mesmo campo. Escolha os valores para continuar.');}
      setStatus('Dados atualizados — alterações locais preservadas.');
    } else {
      const locais=metasLocaisParaCompartilhar(base,state.db,user);
      const ids=new Set(locais.map(m=>m.id));
      // Local-only metas are not a server baseline: enqueue their complete creation,
      // including assignees, checklist and attachments, on the next flush.
      server.current=locais.length?{...state,db:{...state.db,metas:state.db.metas.filter(m=>!ids.has(m.id))}}:state;
      publish(state.db);pending.current=locais.length>0;
      setStatus(locais.length?`${locais.length} meta(s) local(is) aguardando envio aos responsáveis.`:'Dados compartilhados no Supabase');
    }
    pending.current=pending.current||arquivosPendentes();
    if(usarDiario){
      // Local-only entities discovered by the projection become explicit intentions.
      const local=current.current;if(JSON.stringify(local)!==JSON.stringify(server.current.db))await diario.current.adicionar(server.current.db,local,selecionarArquivosDaEdicao(extrairIntencao(server.current.db,local),capturarArquivos()));
      await recuperarArquivosDiario();
      conferirGeracao(gen);await diario.current.atualizar();conferirGeracao(gen);publish(diario.current.materializar(server.current.db));
    }
    await saveDraft();
    conferirGeracao(gen);if(pending.current)timer.current=setTimeout(flush,250);
    setSummaryReady(true);iniciarTempoReal();
    if(usarDiario){atualizarDiario(diario.current.itens());publish(diario.current.materializar(server.current.db));}
      return current.current.usuarios.find(u=>u.erpRef===user.erpRef)||user;
    } finally {if(gen===generation.current)opening.current=false;}
  };
  const loadMunicipio=async(id,cliente=null)=>{
    const individual=!id && cliente;
    const chave=individual ? `cliente:${cliente.id}` : id;
    if(individual && current.current?.processos.some(p=>p.id===cliente.id&&!p._resumo))return current.current;
    if(!individual && municipios.current.has(id) && !desatualizados.current.has(id) && (!cliente || current.current?.processos.some(p=>(p.id===cliente.id||(cliente.financeiroRef&&p.financeiroRef===cliente.financeiroRef))&&!p._resumo)))return current.current;
    if(municipalityLoads.current.has(chave))return municipalityLoads.current.get(chave);
    const gen=generation.current;
    const job=(async()=>{
      if(!temSessao()){
        if(!municipios.current.has(chave)&&(server.current?.base._moradoresResumo||current.current?.processos.some(p=>p.municipioId===id&&p._resumo)))throw new Error('Conecte-se para baixar os clientes deste município.');
        if(!individual)municipios.current.add(id);return current.current;
      }
      const started=Date.now();
      while(busy.current){if(Date.now()-started>35000)throw new Error('Aguarde a sincronização terminar e tente abrir o município novamente.');await new Promise(r=>setTimeout(r,50));if(gen!==generation.current)throw new Error('Sessão encerrada.');}
      busy.current=true;
      try {
        const carga=individual ? await lerFichaCliente(cliente) : await lerMoradoresMunicipio(id);
        if(gen!==generation.current)throw new Error('Sessão encerrada.');
        const prior=server.current;
        const clientIds=new Set(carga.clientes.map(c=>c.id)),extraIds=new Set(carga.complementos.map(e=>e.registro_id));
        const base={...prior.base,
          fin_receb_clientes:[...prior.base.fin_receb_clientes.filter(c=>(individual||c.municipio_id!==id)&&!clientIds.has(c.id)),...carga.clientes],
          integracao_moradores:[...(prior.base.integracao_moradores||[]).filter(e=>!extraIds.has(e.registro_id)&&(individual||e.dados?.municipioId!==id)),...carga.complementos]};
        const state=projetar(base,prior.db);
        const merged=usarDiario?state.db:(await atualizarPreservando(prior.db,state.db,gen,()=>attempt.current?.rejeitada?preservarRegistrosAusentes(prior.db,current.current,state.db):current.current)).dados;
        if(gen!==generation.current)throw new Error('Sessão encerrada.');
        server.current=state;publish(usarDiario?diario.current.materializar(state.db):merged);if(!individual){municipios.current.add(id);desatualizados.current.delete(id);}
        await saveDraft();return current.current;
      } finally {if(gen===generation.current){busy.current=false;if(pending.current)timer.current=setTimeout(flush,500);}}
    })();
    municipalityLoads.current.set(chave,job);
    try {return await job;} finally {if(municipalityLoads.current.get(chave)===job)municipalityLoads.current.delete(chave);}
  };
  const mutate=(fn,entry)=>{
    if(!current.current || !server.current) throw new Error('Os dados compartilhados ainda estão carregando.');
    if(!pending.current)retentativas.current=0;
    const next=fn(copy(current.current));
    const previousSummaries=new Map(current.current.processos.filter(p=>p._resumo).map(p=>[p.id,p]));
    for(const p of next.processos||[])if(previousSummaries.has(p.id)){if(JSON.stringify(p)!==JSON.stringify(previousSummaries.get(p.id)))throw new Error('Abra o município antes de alterar este cliente.');previousSummaries.delete(p.id);}
    if(previousSummaries.size)throw new Error('Abra o município antes de remover clientes.');
    if(entry)next.auditoria=[entry,...(next.auditoria||[])].slice(0,2000);
    const antes=current.current;publish(next);pending.current=true;setStatus('Guardando alterações neste aparelho…');
    if(usarDiario){
      const gen=generation.current;gravacoesLocais.current++;
      // "Guardadas neste aparelho" only after the IndexedDB write resolves.
      // PEND-10: the queue splits this recording per record; "Salvo" checks the records of its audit line.
      let gravacao;try{const edicoes=extrairIntencao(antes,next),arquivos=selecionarArquivosDaEdicao(edicoes,capturarArquivos());registrosConfirmacao.current=registrosDaConfirmacao(edicoes,arquivos);gravacao=diario.current.adicionar(antes,next,arquivos,{validar:true,contexto:{fichaSemVinculo:f=>fichaSemVinculo(server.current,f),registroServidor:(colecao,id)=>(server.current?.db?.[colecao]||[]).find(r=>r?.id===id)||null}});}catch(e){gravacoesLocais.current--;
        // PEND-13: refused by a validator, nothing was stored: the screen goes back to what it was.
        if(e?.code==='VALIDACAO_LOCAL'&&gen===generation.current){publish(antes);setStatus('Alteração não guardada');setError(e.message);}
        throw e;}
      ultimaGravacaoLocal.current=Promise.resolve(gravacao).then(()=>true,()=>false);
      Promise.resolve(gravacao).then(()=>{gravacoesLocais.current--;if(gen===generation.current&&!gravacoesLocais.current)setStatus(s=>s==='Guardando alterações neste aparelho…'?'Alterações guardadas neste aparelho; aguardando confirmação.':s);},
          e=>{gravacoesLocais.current--;if(gen===generation.current){setError('Não foi possível guardar a alteração. Baixe uma cópia antes de sair.');setStatus('Alteração ainda não persistida');rejeitarConfirmacoes(e.message,'PERSISTENCIA_LOCAL',e);}});
    }
    else saveDraft().catch(e=>setError(e.message));
    clearTimeout(timer.current);timer.current=setTimeout(flush,250);
  };
  const mutateConfirmed=async(fn,entry,{permitirOffline=false,retomarTransporteCadastro=false}={})=>{
    // SYNC-M11: forms that accept offline saving (permitirOffline) also queue
    // without a session (offline login); the queue sends after a connected login.
    const semSessaoAceita=()=>permitirOffline&&usarDiario;
    if(!current.current||!server.current||!actor.current||!temSessao()&&!semSessaoAceita())throw erroConfirmacao('Entre em uma sessão conectada para salvar.','SESSAO_ENCERRADA');
    if(!permitirOffline&&!temConexao())throw erroConfirmacao('Conecte-se para salvar. O texto digitado deve permanecer aberto para tentar novamente.','SEM_CONEXAO');
    if(revisao.current)throw erroConfirmacao('Revise as alterações concorrentes antes de salvar.','CONFLITO_EDICAO');
    const antes=copy(current.current);setAvisoSemEnvio('');
    const identificada={...(entry||{}),id:entry?.id||crypto.randomUUID()};
    const gen=generation.current;
    // A form reuses its idOperacao when saving again: resume the existing
    // intention instead of applying fn (and creating the record) a second time.
    const jaAplicada=!!entry?.id&&(confirmacoes.current.registrada?.(identificada.id)||(current.current.auditoria||[]).some(a=>a?.id===identificada.id));
    registrosConfirmacao.current=null;
    if(!jaAplicada)mutate(dados=>{
      try { return fn(dados); }
      catch(e) { throw Object.assign(erroConfirmacao(e.message,e.code||"VALIDACAO_LOCAL",e),{naoEnviada:true}); }
    },identificada);
    const primeira=jaAplicada?null:confirmacoes.current.aguardar(identificada.id,antes,current.current,{registros:registrosConfirmacao.current});
    const gravada=jaAplicada||!usarDiario?null:ultimaGravacaoLocal.current;
    const acompanhar=async(repetir=false)=>{
      try{
        // SYNC-M10/M11: without connection or session nothing confirms now. Once
        // the intention is durable in the queue, report background work at once
        // instead of holding the form for the 45 s timeout; a failed local write
        // still surfaces through the pending confirmation (PERSISTENCIA_LOCAL).
        // Resuming the same request still requires a session and a connection.
        if(!repetir&&gen===generation.current&&actor.current&&primeira&&gravada&&semSessaoAceita()&&(!temSessao()||!temConexao())){
          if(!await gravada)return await primeira;
          primeira.catch(()=>{});
          throw Object.assign(erroConfirmacao(MENSAGEM_SEGUNDO_PLANO,'CONFIRMACAO_SEGUNDO_PLANO'),{segundoPlano:true});
        }
        if(repetir&&gen===generation.current&&semSessaoAceita()&&!temSessao())throw erroConfirmacao('Entre conectado nesta conta para enviar. A alteração continua guardada neste aparelho.','SESSAO_ENCERRADA');
        if(gen!==generation.current||!actor.current||!temSessao())throw erroConfirmacao('A sessão mudou. Reabra o registro para conferir a gravação.','SESSAO_ALTERADA');
        if(repetir&&!confirmacoes.current.confirmada(identificada.id)){
          if(!temConexao())throw erroConfirmacao('Sem conexão para confirmar a tentativa anterior. O rascunho continua preservado.','SEM_CONEXAO');
          if(retomarTransporteCadastro&&usarDiario&&diario.current){
            await diario.current.rearmarCadastro(identificada.id);conferirGeracao(gen);
          }
          if(!pending.current&&!attempt.current)throw erroConfirmacao('A tentativa anterior exige revisão. Confira os dados atuais antes de salvar uma nova alteração.','REVISAO_NECESSARIA');
          clearTimeout(timer.current);timer.current=setTimeout(flush,0);
        }
        return await (repetir?confirmacoes.current.retentar(identificada.id):primeira);
      }catch(e){
        // Retomar a intenção existente nunca reexecuta fn sobre o próprio estado
        // otimista, o que produziria um falso conflito nos editores com CAS.
        const falha=erroConfirmacao(e.message,e.code||'CONFIRMACAO_FALHOU',e);
        if(emSegundoPlano(e))falha.segundoPlano=true;
        falha.retentarConfirmacao=()=>acompanhar(true);
        throw falha;
      }
    };
    return acompanhar(jaAplicada);
  };
  const refresh=async({force=false,manual=false,grupos=null,metas=null,fichas=null,registros=null}={})=>{
    // SYNC-M6: notified goals are read by scope only over a recent complete
    // base (the same rule as the queue's preparation); otherwise the group.
    const baseRecente=usarDiario&&baseCompleta(server.current?.base)&&Date.now()-baseCompletaEm.current<VALIDADE_BASE_ESCOPO_MS;
    // PEND-32: "table:key" records of the other modules are read the same way
    // when the scoped read is lighter than the module; otherwise the groups.
    const escopo=metas?(baseRecente?escopoDasMetas(metas,server.current.db.metas):null):registros&&baseRecente&&Object.keys(registros).every(g=>MODULOS_LEITURA_ESCOPO.includes(g))?escopoDosRegistros(registros):null;
    if(metas&&!escopo)grupos=['metas'];
    if(registros&&!escopo)grupos=Object.keys(registros);
    // SYNC-C7: an edited existing file is reread alone (lerFichaCliente).
    if(fichas&&!usarDiario)grupos=['clientes'];
    if(usarDiario){
      if(!actor.current||opening.current||busy.current||!server.current||!temSessao()||!temConexao())return false;
      busy.current=true;const gen=generation.current;
      try{
        await diario.current.atualizar();conferirGeracao(gen);
        const alvo=fichas?fichasDoAviso(fichas,server.current.db.processos):null;
        if(alvo&&!alvo.length)return true;
        let base;
        if(alvo){base=structuredClone(server.current.base);await atualizarFichas(base,alvo,lerFichaCliente,{isolarFalhas:true,anterior:server.current.base});conferirGeracao(gen);}
        else{base=await carregarBase(server.current.db,grupos,{escopo});conferirGeracao(gen);}
        const clientes=[...(alvo||[]),...await hidratarFichasDiario(base,edicoesDiario(),gen,{isolarFalhas:true})];
        const state=filtrarFichasDiario(projetarRemoto(base,server.current.db),clientes);
        server.current=state;publish(diario.current.materializar(state.db));await saveDraft();conferirGeracao(gen);setError('');return true;
      }
      catch(e){if(gen===generation.current)setError(e.message);return false;}
      finally{if(gen===generation.current){busy.current=false;if(pending.current)timer.current=setTimeout(flush,250);}}
    }

    if(!force&&Date.now()-lastRefresh.current<120000)return;
    if(manual) {
      if(!temConexao())throw new Error('Conecte-se à internet para atualizar os dados.');
      if(!actor.current||!server.current||!temSessao())throw new Error('Não há conexão autenticada disponível para atualizar os dados.');
      if(opening.current||busy.current)throw new Error('Há uma sincronização em andamento. Aguarde e tente novamente.');
    }
    if(!actor.current||opening.current||!server.current||busy.current||(!manual&&temEdicaoEmAndamento())||!temSessao()||!temConexao()||(!manual&&document.visibilityState==='hidden'))return;
    busy.current=true;const gen=generation.current;
    try {
      const base=await carregarBase(current.current,grupos);
      if(gen!==generation.current)return false;
      if(pending.current&&(!grupos||grupos.includes('clientes')))await atualizarPendentes(base,server.current.db,current.current);
      if(gen!==generation.current||(!manual&&temEdicaoEmAndamento()))return false;
      await abrirArquivos(actor.current,base,storage);
      if(gen!==generation.current||(!manual&&temEdicaoEmAndamento()))return false;
      const state=projetarRemoto(base,current.current);
      if(pending.current){
        // Keep the original request, receipt and local baseline durably recoverable.
        await storage.set(`${storageKey()}-revisao-recebimento`,JSON.stringify({dados:current.current,base:server.current.db,envio:attempt.current,remoto:state.db}));
        if(gen!==generation.current)return false;
        // Recompute after storage: another local action may have arrived meanwhile.
        const resultado=atualizarComRascunho(server.current.db,current.current,state.db);
        server.current={...state,db:resultado.baseline};publish(resultado.dados);
        if(resultado.conflitos.length){
          revisao.current={remoto:state.db};setConflitos(resultado.conflitos);
          setError('Há alterações diferentes no mesmo campo. Escolha os valores para continuar.');
          setStatus('Dados atualizados — edições locais aguardando suas escolhas.');
        }else{
          revisao.current=null;setConflitos([]);
          setStatus('Dados atualizados — alterações locais preservadas.');
        }
      }else{server.current=state;publish(state.db);setStatus('Dados compartilhados no Supabase');setError('');}
      await saveDraft();
    }catch(e){if(gen!==generation.current)return false;setError(e.message);if(manual)throw e;return false;}
    finally{if(gen===generation.current){busy.current=false;if(pending.current&&!revisao.current&&!attempt.current?.rejeitada)timer.current=setTimeout(flush,500);}}
    if(manual)invalidarIndiceClientes();
    return true;
  };
  const close=()=>{baseCompletaEm.current=0;completaIniciadaEm.current=0;leituraPassagem.current=null;setAvisoSessao('');rejeitarConfirmacoes('A sessão terminou antes da confirmação. O rascunho permanece preservado.','SESSAO_ENCERRADA');vivo.current?.fechar();vivo.current=null;clearTimeout(avisoTimer.current);avisoTimer.current=null;avisos.current.clear();alheios.current.clear();publicarAdiadas();saveDraft().catch(()=>{});generation.current++;busy.current=false;opening.current=false;clearTimeout(timer.current);fecharArquivos();summaryJob.current=null;municipalityLoads.current.clear();actor.current=null;diario.current?.fechar();diario.current=null;setFalhasAtualizacao([]);setPendencias([]);setPreviaPendencia(null);server.current=null;current.current=null;pending.current=false;revisao.current=null;setConflitos([]);retentativas.current=0;definirSessao(null);setStatus('');setError('');setAvisoExportacao('');setStatusExportacao('');};
  const reopen=async()=>{
    setAvisoExportacao('');setStatusExportacao('');
    const gen=generation.current;
    try {
      if(!actor.current||!current.current)throw Error('Abra a conta que contém as pendências antes de exportar.');
      const chave=storageKey(),d=diario.current,conta=actor.current.erpRef;
      // Capture local state and queued bytes before awaiting IndexedDB. Export
      // remains available during a send and cannot mix another account's data.
      const conteudo=copy({dados:current.current,base:server.current?.db,envio:attempt.current,reservasPreservadas:recuperacoes.current,arquivosPendentes:capturarArquivos()});
      conteudo.diario=usarDiario?await d.exportar():undefined;conferirGeracao(gen);
      // PEND-29: the Campo and Comercial packages of this device and the photos
      // their unsent units still need, as the screen shows them.
      conteudo.pacotesAparelho=await lerPacotesDoAparelho(chave=>storage.get(chave));conferirGeracao(gen);
      conteudo.recuperacaoAnexosMetas=await recuperarAnexosMetas({diario:conteudo.diario,envio:conteudo.envio,conta,storage,conferir:()=>conferirGeracao(gen)});conferirGeracao(gen);
      const resultado=await exportarCopiaRecuperacao({conteudo:JSON.stringify(conteudo,null,2),baixar:snapshot=>{
        conferirGeracao(gen);const url=URL.createObjectURL(new Blob([snapshot],{type:'application/json'}));
        try{const a=document.createElement('a');a.href=url;a.download='integracao-rascunho-preservado.json';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
      },preservar:async snapshot=>{conferirGeracao(gen);await storage.set(`${chave}-revisao-${Date.now()}`,snapshot);conferirGeracao(gen);await saveDraft();}});
      conferirGeracao(gen);
      const parcial=!conteudo.recuperacaoAnexosMetas.completa;
      setStatusExportacao(parcial?'Cópia parcial enviada para download; as pendências continuam preservadas.':'Cópia enviada para download. Confira o arquivo antes de fechar a tela; as pendências continuam preservadas.');
      const avisos=[];
      if(parcial)avisos.push(`${conteudo.recuperacaoAnexosMetas.ausentes.length} anexo(s) de Metas não puderam ser incluídos. Preserve este aparelho e revise os arquivos indicados na cópia antes de fechar a tela.`);
      if(!resultado.copiaInterna)avisos.push('A cópia interna do navegador não pôde ser atualizada. Confirme o download antes de fechar esta tela.');
      setAvisoExportacao(avisos.join(' '));
      // PEND-12: true only once the download was handed to the browser; the
      // exits that need a copy first (diario.arquivarComCopia, dispensarLegado)
      // refuse anything else.
      return true;
    }catch(e){if(gen===generation.current)setError(e.message);return false;}
  };
  // O mesmo arquivo do botão e do envio ao suporte (suporte-arquivo-pendencias.js).
  const gerarArquivoPendencias=async()=>{
    const gen=generation.current,d=diario.current;
    if(!d||!actor.current)return null;
    const quando=new Date(),usuario=actor.current.nome;
    const dados=identificarExportacao(somentePendencias(await d.snapshotPendencias()),{usuario,versaoApp:VERSAO_CLIENTE,quando});conferirGeracao(gen);
    return {dados,usuario,quando};
  };
  const exportarSomentePendencias=async()=>{
    const gen=generation.current;
    if(!diario.current||!actor.current)return;
    try{
      const gerado=await gerarArquivoPendencias();if(!gerado)return;
      const {dados,usuario,quando}=gerado;
      const url=URL.createObjectURL(new Blob([JSON.stringify(dados,null,2)],{type:'application/json'}));
      try{const a=document.createElement('a');a.href=url;a.download=nomeArquivoPendencias(usuario,quando);a.click();}
      finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(e){if(gen===generation.current)setError('Não foi possível exportar somente as pendências. O diário permanece intacto.');}
  };
  useEffect(()=>{
    // A queue pass or opening may be running: wait a few seconds for it.
    // SYNC-C8: an open file with a draft is compared with the server without
    // replacing the screen. A queued edit of this file means the difference
    // may be this device's own write: say nothing.
    const conferirFicha=async ficha=>{
      if(!ficha||!server.current||!temSessao()||!temConexao())return false;
      const propria=(diario.current?.itens()||[]).some(i=>!['confirmado','substituido','dispensado'].includes(i.estado)&&(i.original?.intencao?.edicoes||[]).some(e=>e.colecao==='processos'&&e.id===ficha.id));
      if(propria)return false;
      const gen=generation.current,base=server.current.base,carga=await lerFichaCliente(ficha,{permitirAusente:true});
      return gen===generation.current&&base===server.current?.base&&fichaMudouNoServidor(base,carga,ficha);
    };
    registrarAdiadas({conferirFicha,aplicar:async()=>{for(let i=0;i<20&&(busy.current||opening.current);i++)await new Promise(r=>setTimeout(r,250));return processarAvisos({forcar:true});}});
    // USO-M4: the whole history of a meta is read when it is opened. Only the
    // history rows of that meta change in the server base; a later read that
    // started earlier may drop them, and the screen then asks again.
    const carregarHistoricoMeta=async id=>{
      if(!usarDiario||!server.current||historicoMetaNaBase(server.current.base,id))return true;
      if(!actor.current||!temSessao()||!temConexao())return false;
      const gen=generation.current,rows=await lerHistoricoMetas([id]);conferirGeracao(gen);
      if(!server.current)return false;
      const anterior=server.current.base;
      const base={...anterior,meta_historico:substituirEscopo('meta_historico',anterior.meta_historico||[],'meta_id',[String(id)],rows),_historicoMetas:juntarHistoricoMetas(anterior._historicoMetas,[id])};
      const state=projetarRemoto(base,server.current.db);
      server.current=state;publish(diario.current?diario.current.materializar(state.db):state.db);await saveDraft();return true;
    };
    registrarVinculoFicha(f=>fichaSemVinculo(server.current,f));
    registrarHistoricoMetas({completo:id=>!usarDiario||!server.current||historicoMetaNaBase(server.current.base,id),carregar:carregarHistoricoMeta});
    // C5: transient/session items become eligible again on these signals; the
    // queue (retomarTransitorias, A1) never touches items that need review.
    const sessaoInvalida=()=>typeof sessaoCompartilhada.estadoSessao==='function'&&sessaoCompartilhada.estadoSessao()==='invalida';
    const retomar=motivo=>{
      const d=diario.current;
      if(!usarDiario||!d||typeof d.retomarTransitorias!=='function'||sessaoInvalida())return Promise.resolve();
      return Promise.resolve().then(()=>d.retomarTransitorias(motivo)).catch(()=>{});
    };
    const retomarEEnviar=motivo=>{const gen=generation.current;return retomar(motivo).then(()=>{if(gen===generation.current&&actor.current&&pending.current&&!sessaoInvalida()&&temConexao())return flush();});};
    const tick=setInterval(()=>{void retomarEEnviar('tick').finally(()=>{if(!releituraDispensada())refresh();});},120000);
    const sessao=evento=>{
      const estado=evento?.detail?.estado;
      if(estado==='invalida'){setAvisoSessao('Sessão expirada — entre novamente; suas alterações estão guardadas.');return;}
      if(estado==='valida'){setAvisoSessao('');if(actor.current)void retomarEEnviar('sessao');}
    };
    let conexaoAnterior=temConexao();
    const online=()=>{
      const conectada=temConexao(),reconectou=conectada&&!conexaoAnterior;
      conexaoAnterior=conectada;
      if(!actor.current)return;
      if(!conectada){vivo.current?.fechar();vivo.current=null;setTempoReal('offline');return;}
      if(!vivo.current)iniciarTempoReal();else vivo.current.reconectar();
      const d=diario.current,gen=generation.current;
      const verificar=reconectou&&usarDiario&&d&&temSessao()?d.verificarPreparacoesAoReconectar().catch(()=>{}):Promise.resolve();
      void verificar.then(()=>retomar('online')).then(()=>{if(gen===generation.current&&pending.current&&temConexao()&&!sessaoInvalida())flush();});
      avisar(null);
    };
    const foco=()=>{if(actor.current&&document.visibilityState!=='hidden'){void retomarEEnviar('foco');if(!releituraDispensada())avisar(null);}};
    const filePending=evento=>{if(!actor.current)return;const arquivos=semPacotesAparelho(evento.detail?.arquivos||capturarArquivos());if(usarDiario&&current.current&&Object.keys(arquivos).length){const gen=generation.current;diario.current.adicionarArquivos(current.current,arquivos).catch(e=>{if(gen===generation.current)setError(e.message);});}pending.current=true;setStatus('Arquivos aguardando gravação no Supabase');clearTimeout(timer.current);timer.current=setTimeout(flush,250);};
    // Includes edits still only in memory (IndexedDB write not finished).
    const protegerSaida=e=>{if(pending.current||gravacoesLocais.current>0){e.preventDefault();e.returnValue='';}};
    // Ending an edit may release a previously deferred read-back. Only
    // exhausted receipts with a bounded repair qualify; never create a write.
    let releituraTimer;
    const retomarReleitura=()=>{
      clearTimeout(releituraTimer);
      if(!pending.current||!usarDiario||!diario.current?.itens().some(i=>podeRetomarLeituraAutomaticamente(i,Date.now())))return;
      releituraTimer=setTimeout(()=>{if(actor.current&&!opening.current&&!busy.current&&!temEdicaoEmAndamento()&&temSessao()&&temConexao())void flushDiario();},250);
    };
    const observador=typeof MutationObserver==='function'?new MutationObserver(retomarReleitura):null;
    observador?.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-edicao-pendente','open']});
    window.addEventListener('focusout',retomarReleitura);
    window.addEventListener('beforeunload',protegerSaida);
    window.addEventListener('integracao:arquivo-pendente',filePending);
    window.addEventListener('integracao:sessao',sessao);
    window.addEventListener('integracao:conexao',online);window.addEventListener('online',online);window.addEventListener('offline',online);window.addEventListener('focus',foco);window.addEventListener('visibilitychange',foco);
    return()=>{registrarAdiadas();registrarHistoricoMetas();registrarVinculoFicha();definirAdiadas(null);clearTimeout(releituraTimer);observador?.disconnect();window.removeEventListener('focusout',retomarReleitura);generation.current++;diario.current?.fechar();rejeitarConfirmacoes('A tela de sincronização foi encerrada antes da confirmação.','TELA_ENCERRADA');vivo.current?.fechar();clearTimeout(avisoTimer.current);window.removeEventListener('offline',online);window.removeEventListener('visibilitychange',foco);window.removeEventListener('beforeunload',protegerSaida);clearInterval(tick);clearTimeout(timer.current);window.removeEventListener('integracao:arquivo-pendente',filePending);window.removeEventListener('integracao:sessao',sessao);window.removeEventListener('integracao:conexao',online);window.removeEventListener('online',online);window.removeEventListener('focus',foco);};
  },[]);
  const abrirPendencia=async id=>{const gen=generation.current;try{const previa=await diario.current.previa(id);conferirGeracao(gen);setPreviaPendencia(previa);}catch(e){if(gen===generation.current)setError(e.message);}};
  const resolverPendencia=async(escolhas,opcoes)=>{const gen=generation.current;try{await diario.current.resolver(previaPendencia.id,escolhas,opcoes);conferirGeracao(gen);setPreviaPendencia(null);await flush();}catch(e){if(gen===generation.current)setError(e.message);}};
  const reconhecerPendencia=async()=>{const gen=generation.current;try{const d=diario.current;await d.reconhecerLeitura(previaPendencia.id);conferirGeracao(gen);setPreviaPendencia(null);publish(d.materializar(server.current.db));await saveDraft();await flush();}catch(e){if(gen===generation.current)setError(e.message);}};
  // PEND-12: a string id comes from the list (proof of the queue, saidas-lista-pendencias.js); none, from the preview's button.
  const descartarPendencia=async(id)=>{const gen=generation.current;try{const d=diario.current;await (typeof id==='string'?saidasLista(gen).descartar(id):d.descartar(previaPendencia.id));conferirGeracao(gen);setPreviaPendencia(null);publish(d.materializar(server.current.db));await saveDraft();conferirGeracao(gen);await flush();return true;}catch(e){if(gen===generation.current)setError(e.message);return false;}};
  // PEND-12 (tela): the exits of the list (rules in saidas-pendencias.js; the
  // journal decides again and asks for the proof). The copy is the complete
  // recovery copy (reopen), downloaded before anything is closed.
  const aposSaida=async gen=>{const d=diario.current;conferirGeracao(gen);publish(d.materializar(server.current.db));await saveDraft();conferirGeracao(gen);await flush();};
  const saidasLista=gen=>criarSaidasLista({diario:()=>diario.current,baixarCopia:()=>reopen(),interrompida:()=>gen!==generation.current});
  const arquivarPendencia=async id=>{const gen=generation.current;try{await saidasLista(gen).arquivar(id);if(previaPendencia?.id===id)setPreviaPendencia(null);await aposSaida(gen);return true;}catch(e){if(gen===generation.current)setError(e.message);return false;}};
  const dispensarAvisoLegado=async id=>{const gen=generation.current;try{await diario.current.dispensarLegado(id,{baixarCopia:()=>reopen()});conferirGeracao(gen);if(previaPendencia?.id===id)setPreviaPendencia(null);return true;}catch(e){if(gen===generation.current)setError(e.message);return false;}};
  // Same refusal, same cause: one copy first, then each discard with its own
  // proof. One that cannot be discarded stays as it was and is counted apart.
  const descartarEmLote=async ids=>{
    const gen=generation.current;let resultado={descartadas:[],mantidas:[]};
    try{
      resultado=await saidasLista(gen).descartarEmLote(ids);
      setPreviaPendencia(p=>p&&resultado.descartadas.includes(p.id)?null:p);
      await aposSaida(gen);
    }catch(e){if(gen===generation.current)setError(e.message);}
    return resultado;
  };
  const tentarNovamente=async()=>{const gen=generation.current;retentativas.current=0;if(usarDiario&&diario.current){try{await diario.current.retomarAutomaticas();conferirGeracao(gen);}catch(e){if(gen===generation.current)setError(e.message);return;}}return flush();};
  const contextoEspera=()=>({diarioPronto:usarDiario&&!!diario.current,abrindo:opening.current,basePronta:!!server.current,sessaoPronta:temSessao(),processando:busy.current,editando:temEdicaoEmAndamento()});
  const diagnosticarPendencia=id=>{const itens=diario.current?.itens()||[],item=itens.find(i=>i.id===id);return item?diagnosticoOperacao(item,Date.now(),itens,contextoEspera()):null;};
  const executarSuporte=async({tipo,pedido=null,revisao=null},conferirComando=()=>{},revalidar=async()=>{})=>{
    const gen=generation.current,d=diario.current;
    const verificar=()=>{conferirGeracao(gen);try{conferirComando();}catch{throw Object.assign(Error('Solicitação de suporte interrompida.'),{code:'SESSAO_ALTERADA'});}};
    const validar=async()=>{verificar();try{await revalidar();}catch{throw Object.assign(Error('Solicitação de suporte interrompida.'),{code:'SESSAO_ALTERADA'});}verificar();};
    const resultado=(codigo,motivo=null)=>({codigo,itens:diagnosticosSuporte(d?.itens()||[],pedido).map(i=>motivo?{...i,espera:motivo}:i)});
    verificar();
    const motivo=motivoEsperaLocal(contextoEspera());
    if(motivo)return resultado('EM_ANDAMENTO',motivo);
    busy.current=true;clearTimeout(timer.current);
    try{
      await d.esperar();verificar();await d.atualizar();verificar();
      const alvo=pedido?d.itens().find(i=>i.id===pedido):null;
      if(pedido&&!alvo)return resultado('PEDIDO_AUSENTE');
      if(['diagnostico','revisar_bloqueios'].includes(tipo))return resultado('DIAGNOSTICO');
      if(tipo==='solicitar_atualizacao')return resultado('ATUALIZACAO_SOLICITADA');
      if(['consultar_recibo','reler_confirmacao'].includes(tipo)){
        if(!pedido||!alvo?.payload||tipo==='reler_confirmacao'&&!alvo.recibo)return resultado('REVISAO_NECESSARIA');
        const lido=await d.consultarExistente(pedido,{modo:tipo==='consultar_recibo'?'consulta':'releitura',validar,verificar});verificar();
        publish(d.materializar(server.current.db));await saveDraft();verificar();
        return resultado(!lido?'EM_ANDAMENTO':tipo==='reler_confirmacao'?'LEITURA_CONFIRMADA':lido.recibo?alvo.recibo?'RECIBO_LOCAL':'RECIBO_ENCONTRADO':'SEM_RECIBO');
      }
      if(tipo==='retomar_validacao_crm'){
        const novo=await d.retomarRecusaCrm({pedido,revisao,validar,verificar});verificar();
        if(!novo)return resultado('REVISAO_NECESSARIA');
        await d.executar({id:novo.id,validar,verificar});verificar();
        publish(d.materializar(server.current.db));await saveDraft();verificar();
        const envio=d.itens().find(i=>i.id===novo.id);
        return {codigo:envio?.estado==='confirmado'&&envio.recibo?'LEITURA_CONFIRMADA':envio?.estado?.startsWith('bloqueado')?'REVISAO_NECESSARIA':'EM_ANDAMENTO',
          itens:diagnosticosSuporte(d.itens(),novo.id)};
      }
      if(tipo!=='retomar_automaticas')return resultado('REVISAO_NECESSARIA');
      if(alvo&&(alvo.estado.startsWith('bloqueado')||['persistencia_falhou','legado_revisao'].includes(alvo.estado)))return resultado('REVISAO_NECESSARIA');
      const aptos=d.itens().filter(i=>(!pedido||i.id===pedido)&&!['confirmado','substituido','dispensado','persistencia_falhou','legado_revisao'].includes(i.estado)&&!i.estado.startsWith('bloqueado')).map(i=>i.id);
      if(!aptos.length)return resultado('SEM_ALTERACAO');
      await validar();await d.retomarAutomaticas({id:pedido});verificar();
      await d.executar({id:pedido,validar,verificar});verificar();
      publish(d.materializar(server.current.db));await saveDraft();verificar();
      const depois=d.itens().filter(i=>aptos.includes(i.id));
      return resultado(depois.some(i=>i.erro?.codigo==='LEITURA_DIVERGENTE')?'LEITURA_DIVERGENTE':depois.some(i=>i.estado.startsWith('bloqueado'))?'REVISAO_NECESSARIA':depois.length&&depois.every(i=>i.estado==='confirmado')?'LEITURA_CONFIRMADA':'EM_ANDAMENTO');
    }catch(e){
      if(e.code==='SESSAO_ALTERADA'||gen!==generation.current)throw e;
      if(e.code==='LEITURA_DIVERGENTE')return resultado('LEITURA_DIVERGENTE');
      return resultado(e.code==='ARQUIVO_LOCAL_AUSENTE'?'ARQUIVO_LOCAL_AUSENTE':e.status===403?'REVISAO_NECESSARIA':'RESULTADO_INCERTO');
    }finally{if(gen===generation.current){busy.current=false;if(pending.current){clearTimeout(timer.current);timer.current=setTimeout(flush,3000);}}}
  };
  const prepararAtualizacaoSuporte=async({automatica=false,comPendencias=false}={})=>{
    const gen=generation.current,d=diario.current,conta=actor.current?.erpRef;
    if(!conta||!d||busy.current||opening.current||!current.current||!server.current)return false;
    const semEdicao=()=>gen===generation.current&&actor.current?.erpRef===conta&&!opening.current&&!temEdicaoEmAndamento()&&!edicaoVisivelParaAtualizar()&&filaPermiteAtualizar(d.itens(),comPendencias);
    const seguro=()=>semEdicao()&&!arquivosPendentes();
    busy.current=true;
    try{
      await d.esperar();conferirGeracao(gen);await d.atualizar();conferirGeracao(gen);
      // PEND-05: com pendências, a própria fila gravada é a recuperação; sem cópia extra.
      // Arquivo aguardando envio também é pendência gravada: basta a fila de arquivos
      // guardada no aparelho ser exatamente a que está em memória.
      if(comPendencias){if(!semEdicao())return false;await saveDraft();conferirGeracao(gen);await d.esperar();conferirGeracao(gen);const gravados=!arquivosPendentes()||await arquivosPendentesGravados();conferirGeracao(gen);return gravados&&semEdicao();}
      if(!seguro())return false;
      const diarioPreservado=await d.exportar();conferirGeracao(gen);
      return await prepararRecuperacaoAtualizacao({conta,storage,automatica,snapshot:()=>({protocolo:1,conta,dados:current.current,base:server.current,diario:diarioPreservado}),seguro,conferir:()=>conferirGeracao(gen),esperar:async()=>{await d.esperar();await saveDraft();}});
    }catch{return false;}finally{if(gen===generation.current){busy.current=false;if(pending.current){clearTimeout(timer.current);timer.current=setTimeout(flush,3000);}}}
  };
  const erroFila=pendencias.some(i=>i.estado==='persistencia_falhou')?'O navegador não conseguiu guardar uma alteração. Baixe uma cópia antes de sair.':'';
  const filaRevisavel=pendencias.some(i=>pedeRevisao(i));
  const erroGlobal=[erroFila,error,avisoExportacao].filter(Boolean).join(' ');
  return {avisoSessao,avisoSemEnvio,exportarSomentePendencias,gerarArquivoPendencias,erroGlobal,statusExportacao,executarSuporte,prepararAtualizacaoSuporte,diagnosticarPendencia,falhasAtualizacao,diagnosticoPronto:()=>!!diario.current&&!opening.current&&!!server.current,pendencias,previaPendencia,abrirPendencia,resolverPendencia,reconhecerPendencia,descartarPendencia,arquivarPendencia,dispensarAvisoLegado,descartarEmLote,todasIntencoes:()=>diario.current?.itens()||[],fecharPrevia:()=>setPreviaPendencia(null),definirMunicipioAtivo:id=>{municipioAtivo.current=id;},open,mutate,mutateConfirmed,close,flush:tentarNovamente,refresh,reopen,loadMunicipio,status,error:[filaRevisavel?'Abra Pendências para revisar cada alteração.':'',erroGlobal].filter(Boolean).join(' '),reservasPreservadas,conflitos,resolverConflitos,summaryReady,summaryError,tempoReal,salvamentoConfirmado:!!attempt.current?.confirmacao,ready:()=>!!server.current};
}
