// PEND-12 (tela): a fila fictícia de referência (tests/fixtures/fila-ficticia-fase1.json,
// formato do commit f0ef086) aberta no navegador pela fila real (IndexedDB real)
// e pelo diário real, e mostrada pelo componente real de pendências, com o
// estilo do aplicativo. As saídas executam no diário de verdade; a cópia de
// recuperação, o envio e a revisão só são registrados (sem rede). O relógio
// é o da fotografia da fila (`?dias=` avança). Somente dados fictícios.
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CSS} from '../src/estilos-app.js';
import UI_GUIDE_CSS from '../src/ui-guide.css?raw';
import PendenciasSincronizacao from '../src/PendenciasSincronizacao.jsx';
import {abrirFilaIntencoes} from '../src/fila-intencoes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {criarSaidasLista} from '../src/saidas-lista-pendencias.js';
import dados from './fixtures/fila-ficticia-fase1.json';

const q=new URLSearchParams(location.search),conta=q.get('conta')||'conta-fixture';
const agora=dados.geradaEm+Number(q.get('dias')||0)*86400000;
const LOJAS=['intencoes','originais','sequencias'];
const pedido=p=>new Promise((ok,falha)=>{p.onsuccess=()=>ok(p.result);p.onerror=()=>falha(p.error);});
const chamadas=[];
const semRede=async()=>{throw Object.assign(new TypeError('Failed to fetch'),{harness:'sem rede nesta jornada'});};

async function abrir(){
 // As lojas são criadas pelo código em teste; os registros entram pela própria API do IndexedDB.
 const nome='fila-ficticia-'+Math.random().toString(36).slice(2);
 const nova=()=>abrirFilaIntencoes({nome,agora:()=>agora,aleatorio:()=>1});
 const criadora=nova();await criadora.contarPorConta();await criadora.fechar();
 const banco=await pedido(indexedDB.open(nome,1));
 await new Promise((ok,falha)=>{
  const tx=banco.transaction(LOJAS,'readwrite');tx.oncomplete=ok;tx.onabort=()=>falha(tx.error||Error('A fila fictícia não foi carregada.'));
  for(const loja of LOJAS)for(const registro of dados.banco[loja])tx.objectStore(loja).put(registro);
 });
 banco.close();
 const fila=nova();
 let atualizar=()=>{};
 const diario=criarDiarioCompartilhado({conta,fila,ativo:()=>true,atualizou:itens=>atualizar(itens),carregar:semRede,preparar:semRede,enviar:semRede,
  consultarRecibo:async item=>structuredClone(dados.recibosNoServidor[item.pedido]??null),confirmar:async()=>{}});
 // Como na abertura do aplicativo: o rascunho antigo guardado é reimportado (o ilegível vira aviso).
 if(dados.rascunhosLegados[conta])await diario.migrar(dados.rascunhosLegados[conta]);
 await diario.atualizar();
 return {fila,diario,ligar:fn=>{atualizar=fn;}};
}

function Harness({ambiente}){
 const {fila,diario}=ambiente;
 const ativas=itens=>itens.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado));
 const [pendencias,setPendencias]=useState(()=>ativas(diario.itens()));
 const [erro,setErro]=useState('');
 useEffect(()=>{ambiente.ligar(itens=>setPendencias(ativas(itens)));},[]);
 const registrar=(tipo,id=null)=>{chamadas.push({tipo,id});};
 const baixarCopia=async()=>{registrar('copia');return true;};
 const saidas=criarSaidasLista({diario:()=>diario,baixarCopia});
 const saida=fn=>async(...a)=>{setErro('');try{const r=await fn(...a);setPendencias(ativas(diario.itens()));return r??true;}catch(e){setErro(e.message);return false;}};
 const sync={pendencias,todasIntencoes:()=>diario.itens(),erroGlobal:erro,previaPendencia:null,fecharPrevia:()=>{},
  abrirPendencia:async id=>registrar('revisar',id),flush:async()=>registrar('enviar'),reopen:async()=>{registrar('copia');return true;},
  // As saídas da lista são as do aplicativo (saidas-lista-pendencias.js); só a cópia é registrada.
  descartarPendencia:saida(async id=>{registrar('descartar',id);await saidas.descartar(id);}),
  arquivarPendencia:saida(async id=>{registrar('arquivar',id);await saidas.arquivar(id);}),
  dispensarAvisoLegado:saida(async id=>{registrar('dispensar_legado',id);await diario.dispensarLegado(id,{baixarCopia});}),
  descartarEmLote:async ids=>{registrar('lote');let r={descartadas:[],mantidas:[]};try{r=await saidas.descartarEmLote(ids);}catch(e){setErro(e.message);}setPendencias(ativas(diario.itens()));return r;}};
 window.harness={pronto:true,conta,agora,chamadas,pendencias:()=>pendencias.map(i=>({id:i.id,estado:i.estado})),
  estado:async id=>(await fila.listar(conta)).find(i=>i.id===id)?.estado||null,pedidoDe:id=>diario.itens().find(i=>i.id===id)?.pedido||null,erro:()=>erro};
 return <div data-ui-guide className="rb"><style>{CSS}{UI_GUIDE_CSS}</style>
  {erro&&<p role="alert">{erro}</p>}
  <PendenciasSincronizacao sync={sync} abrirRegistro={rota=>registrar('corrigir',rota?.id||null)} agora={agora}/></div>;
}
abrir().then(ambiente=>createRoot(document.getElementById('root')).render(<Harness ambiente={ambiente}/>),e=>{document.body.textContent='Falha ao abrir a fila fictícia: '+e.message;window.harness={falha:e.message};});
