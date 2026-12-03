import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {fixture,blank,id} from './fixture.js';
import {projetar,definirSessao} from '../src/dados-compartilhados.js';
import {useDadosCompartilhados} from '../src/use-dados-compartilhados.js';

// PEND-32 — conta quantas cargas completas e quantas requisições uma gravação
// provoca. Hook real, IndexedDB real e servidor fictício; nada sai do navegador.
// O tempo real fica conectado (como nos aparelhos) e o teste injeta os avisos
// que o banco mandaria para a gravação, com ou sem os ids dos registros.
const base=fixture();
base.processos_kanban_andamentos=[{id:id(40),processo_id:id(5),texto:'Andamento fictício',created_at:'2026-11-12T18:00:00.000+00:00'}];
const actor=projetar(base,blank()).db.usuarios[0],receipts={};
const stats={requests:[],posts:0};
const storage={get:async k=>localStorage.getItem(k),set:async(k,v)=>localStorage.setItem(k,v)};
const json=(v,status=200)=>Response.json(v,{status});
window.fetch=async(input,options={})=>{
 const u=new URL(typeof input==='string'?input:input.url,location.href),t=u.pathname.split('/').at(-1);
 if(!u.hostname.endsWith('.supabase.co'))return json({code:'REDE_BLOQUEADA'},503);
 stats.requests.push({t,busca:u.search});
 if(t==='integracao_atribuicoes_contrato_ler')return json({regras:{},pendencias:[]});
 if(t==='erp_collab_directory')return json(base.profiles);
 if(t==='integracao_contagens_clientes')return json([]);
 if(t==='integracao_consultar_pedido')return json(receipts[JSON.parse(options.body).pedido]||null);
 if(t==='integracao_gravar'){
  stats.posts++;const {pedido,operacoes}=JSON.parse(options.body);
  if(!receipts[pedido]){
   for(const op of operacoes){
    const rows=base[op.table]||=[],match=r=>Object.entries(op.key).every(([k,v])=>r[k]===v),row=rows.find(match);
    if(op.remove)base[op.table]=rows.filter(r=>!match(r));
    else if(row)Object.assign(row,op.changes);
    else rows.push({created_at:new Date().toISOString(),updated_at:new Date().toISOString(),...op.key,...op.changes});
   }
   receipts[pedido]={aliases:{}};
  }
  return json(receipts[pedido]);
 }
 let rows=base[t==='integracao_eventos'?'erp_eventos':t]||[];
 // Leitura por registro (escopo): `coluna=in.(a,b)`.
 for(const [k,f] of u.searchParams)if(f.startsWith('in.(')){const v=f.slice(4,-1).split(',').map(x=>x.replace(/^"|"$/g,''));rows=rows.filter(r=>v.includes(String(r[k])));}
 return json(rows.slice(Number(u.searchParams.get('offset')||0),Number(u.searchParams.get('offset')||0)+500));
};
// Tempo real fictício: aceita a entrada no canal e deixa o teste mandar avisos.
let socket=null;
window.WebSocket=class{
 static OPEN=1;
 constructor(){this.readyState=0;socket=this;setTimeout(()=>{this.readyState=1;this.onopen?.();},0);}
 send(texto){const m=JSON.parse(texto);
  if(m.event==='phx_join'){this.topic=m.topic;setTimeout(()=>{this.onmessage?.({data:JSON.stringify({topic:m.topic,event:'phx_reply',ref:m.ref,payload:{status:'ok'}})});this.onmessage?.({data:JSON.stringify({topic:m.topic,event:'system',payload:{status:'ok'}})});},0);}
  if(m.event==='heartbeat')setTimeout(()=>this.onmessage?.({data:JSON.stringify({topic:'phoenix',event:'phx_reply',ref:m.ref,payload:{status:'ok'}})}),0);}
 close(){this.readyState=3;}
};
const aviso=(modulo,registros=null)=>socket?.onmessage?.({data:JSON.stringify({topic:socket.topic,event:'postgres_changes',payload:{data:{record:{modulo,versao:Date.now(),registros}}}})});
// Uma carga completa lê todos os grupos; uma leitura por grupo ou por registro
// lê só os seus. Conta como completa cada vez que as cinco tabelas de grupos
// diferentes abaixo são lidas inteiras (sem filtro).
const MARCAS=['meta_setores','erp_agendas','processos_kanban','integracao_configuracoes','planos_trabalho'];
function medir(desde=0){
 const lidas=stats.requests.slice(desde);
 const inteiras=t=>lidas.filter(r=>r.t===t&&!/=in\.|=gte\./.test(decodeURIComponent(r.busca))).length;
 return {completas:Math.min(...MARCAS.map(inteiras)),requisicoes:lidas.length,porTabela:lidas.reduce((a,r)=>(a[r.t]=(a[r.t]||0)+1,a),{})};
}
function Harness(){
 const [db,setDb]=useState(blank()),[ready,setReady]=useState(false),[fatal,setFatal]=useState('');
 const sync=useDadosCompartilhados({setDb,storage,baseLimpa:blank});
 useEffect(()=>{definirSessao({user:{id:id(1)},access_token:'fixture-sem-credencial-real',expires_in:3600});sync.open(actor,null).then(()=>setReady(true)).catch(e=>setFatal(e.message));return()=>sync.close();},[]);
 window.cargas={sync,db,ready,fatal,stats,base,actor,id,aviso,medir};
 return <main><h1>Cargas por gravação</h1><p>{fatal||sync.error}</p><p>{db.metas[0]?.titulo}</p><p data-tempo-real>{sync.tempoReal}</p></main>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
