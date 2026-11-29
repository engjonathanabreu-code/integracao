// SYNC-M6/USO-M4: aviso de tempo real com os ids das metas alteradas. O aparelho
// relê só essas metas (escopo C3) e a projeção fica igual à da leitura completa.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registrosDoAviso,acumularAviso,planejarAvisos,escopoDasMetas,LIMITE_REGISTROS_AVISO} from '../src/avisos-registros.js';
import {conectarTempoReal} from '../src/tempo-real.js';
import {tabelasCompletasDoEscopo} from '../src/leitura-intencoes.js';
import {definirSessao,lerBase,projetar} from '../src/dados-compartilhados.js';
import {tabelasProprias} from '../src/persistencia-modulos.js';
import {uuid} from './apoio-sync-fila.js';

test('registrosDoAviso: só lista de ids em texto, até o limite; o resto é desconhecido',()=>{
 assert.deepEqual(registrosDoAviso({modulo:'metas',registros:['a','b','a']}),['a','b']);
 assert.deepEqual(registrosDoAviso({modulo:'metas',registros:[]}),[]);
 for(const registros of [undefined,null,'a',[1],[''],Array.from({length:LIMITE_REGISTROS_AVISO+1},(_,i)=>'m'+i)])
  assert.equal(registrosDoAviso({modulo:'metas',registros}),null,JSON.stringify(registros));
});

test('acumularAviso/planejarAvisos: ids se somam; desconhecido e base inteira prevalecem',()=>{
 const p=new Map();
 acumularAviso(p,'metas',['m1']);acumularAviso(p,'metas',['m2','m1']);acumularAviso(p,'auxiliar',null);
 // Módulo sem leitor por registro relê o grupo, mesmo com ids.
 acumularAviso(p,'calendario',['e1']);
 assert.deepEqual(planejarAvisos(p),{completo:false,grupos:['auxiliar','calendario'],registros:{metas:['m1','m2']}});
 acumularAviso(p,'metas',null);acumularAviso(p,'metas',['m3']);
 assert.deepEqual(planejarAvisos(p),{completo:false,grupos:['metas','auxiliar','calendario'],registros:{}});
 acumularAviso(p,null);
 assert.equal(planejarAvisos(p).completo,true);
 // Lista vazia: a transação não mudou nenhuma meta.
 assert.deepEqual(planejarAvisos(acumularAviso(new Map(),'metas',[])),{completo:false,grupos:[],registros:{}});
 const muitos=new Map();for(let i=0;i<=LIMITE_REGISTROS_AVISO;i++)acumularAviso(muitos,'metas',['m'+i]);
 assert.deepEqual(planejarAvisos(muitos).grupos,['metas']);
});

test('tempo real entrega os ids do aviso; aviso antigo sem a coluna continua por módulo',async()=>{
 const sockets=[],changes=[];
 class WS{constructor(){this.sent=[];sockets.push(this);}send(m){this.sent.push(JSON.parse(m));}close(){}emit(m){this.onmessage?.({data:JSON.stringify(m)});}}
 const c=conectarTempoReal({url:'https://example.supabase.co',chave:'publica',token:async()=>'jwt',alterou:(m,r)=>changes.push([m,r]),estado:()=>{},WebSocketImpl:WS,setTimer:()=>0,clearTimer:()=>{}});
 await new Promise(r=>setTimeout(r,0));const s=sockets[0];s.onopen();const join=s.sent[0];
 s.emit({topic:join.topic,event:'postgres_changes',payload:{data:{record:{modulo:'metas',versao:3,registros:['m1']}}}});
 s.emit({topic:join.topic,event:'postgres_changes',payload:{data:{record:{modulo:'metas',versao:4}}}});
 s.emit({topic:join.topic,event:'postgres_changes',payload:{data:{record:{modulo:'metas',versao:5,registros:null}}}});
 assert.deepEqual(changes,[['metas',['m1']],['metas',null],['metas',null]]);
 c.fechar();
});

// Servidor REST falso, como em sync-c3-equivalencia.test.js.
const fonte=readFileSync(new URL('../src/dados-compartilhados.js',import.meta.url),'utf8');
const TABLES=JSON.parse(fonte.match(/const TABLES = (\[[^\]]+\])/)[1].replace(/'/g,'"'));
const TODAS=[...new Set([...TABLES,...tabelasProprias,'integracao_arquivos','meta_arquivos','erp_exclusoes_chat','documentos','fin_receb_clientes','integracao_moradores'])];
const U1=uuid(11),U2=uuid(12),EU=uuid(900),S1=uuid(21),M1=uuid(1),M2=uuid(2),M3=uuid(3),C1=uuid(31),C2=uuid(32),C4=uuid(34);
const servidor=()=>({...Object.fromEntries(TODAS.map(t=>[t,[]])),
 profiles:[{id:U1,nome:'Ana',email:'a@x',tipo:'Analista',setor:'Projetos',ativo:true},{id:U2,nome:'Bia',email:'b@x',tipo:'Analista',setor:'Projetos',ativo:true}],
 meta_setores:[{id:S1,nome:'Projetos',ativo:true}],
 metas:[{id:M1,titulo:'Meta 1',status:'pendente',setor_id:S1,associacao_tipo:'avulsa',created_by:U1},{id:M2,titulo:'Meta 2',status:'pendente',setor_id:S1,associacao_tipo:'avulsa',created_by:U2}],
 meta_responsaveis:[{meta_id:M1,usuario_id:U1},{meta_id:M2,usuario_id:U2}],
 meta_checklist:[{id:C1,meta_id:M1,titulo:'Item 1',concluido:false}],
 integracao_metas:[{colecao:'metas',registro_id:M1,dados:{nota:'local'}},{colecao:'checklist',registro_id:C1,dados:{peso:1}}],
});
function falso(db,chamadas){
 return async url=>{
  const u=String(url),[caminho,busca='']=u.split('/rest/v1/')[1].split('?');chamadas.push(u);
  if(caminho==='rpc/integracao_atribuicoes_contrato_ler')return Response.json({regras:{}});
  if(caminho==='rpc/erp_collab_directory')return Response.json(db.profiles.map(({id,nome,tipo,setor})=>({id,nome,tipo,setor})));
  if(caminho==='rpc/integracao_contagens_clientes')return Response.json({});
  const tabela=caminho==='rpc/integracao_eventos'?'erp_eventos':caminho;
  let linhas=[...(db[tabela]||[])];const params={};
  for(const par of busca.split('&')){const i=par.indexOf('=');params[par.slice(0,i)]=par.slice(i+1);}
  for(const [k,v] of Object.entries(params)){if(!v.startsWith('in.('))continue;const valores=v.slice(4,-1).split(',').map(x=>decodeURIComponent(x).replace(/^"(.*)"$/,'$1'));linhas=linhas.filter(r=>valores.includes(String(r[k])));}
  const cols=decodeURIComponent(params.order||'id').split(',');
  linhas.sort((a,b)=>{for(const c of cols){const x=String(a[c]??''),y=String(b[c]??'');if(x!==y)return x<y?-1:1;}return 0;});
  const offset=Number(params.offset||0),limit=Number(params.limit||500);
  return Response.json(structuredClone(linhas.slice(offset,offset+limit)));
 };
}
async function comServidor(db,corpo){
 const original=globalThis.fetch,chamadas=[];globalThis.fetch=falso(db,chamadas);
 definirSessao({user:{id:EU},access_token:'t',refresh_token:'r',expires_in:3600});
 try{return {r:await corpo(),chamadas};}finally{globalThis.fetch=original;definirSessao(null);}
}
const limpar=x=>JSON.parse(JSON.stringify(x));

test('SYNC-M6: aviso com ids relê só as metas avisadas e projeta como a leitura completa',async()=>{
 const antigo=servidor();
 const anterior=projetar((await comServidor(antigo,()=>lerBase())).r,{});
 // Colega: edita M1 (título, item novo com complemento), cria M3 e apaga M2.
 const novo=structuredClone(antigo);
 novo.metas[0]={...novo.metas[0],titulo:'Meta 1 revisada'};
 novo.meta_checklist.push({id:C2,meta_id:M1,titulo:'Item novo',concluido:true});
 novo.integracao_metas.push({colecao:'checklist',registro_id:C2,dados:{peso:3}});
 novo.metas=novo.metas.filter(m=>m.id!==M2);novo.meta_responsaveis=novo.meta_responsaveis.filter(r=>r.meta_id!==M2);
 novo.metas.push({id:M3,titulo:'Nova',status:'pendente',setor_id:S1,associacao_tipo:'avulsa',created_by:U2});
 novo.meta_responsaveis.push({meta_id:M3,usuario_id:U1});novo.meta_checklist.push({id:C4,meta_id:M3,titulo:'Primeiro',concluido:false});
 const escopo=escopoDasMetas([M1,M2,M3],anterior.db.metas);
 assert.ok(escopo?.metas&&escopo.meta_historico&&escopo.integracao_metas);
 const porEscopo=await comServidor(novo,()=>lerBase({escopo,tabelas:tabelasCompletasDoEscopo(escopo),anterior:structuredClone(anterior.base),semCache:true}));
 const completa=await comServidor(novo,()=>lerBase({semCache:true}));
 assert.deepEqual(limpar(projetar(porEscopo.r,{}).db),limpar(projetar(completa.r,{}).db));
 const metas=projetar(porEscopo.r,{}).db.metas;
 assert.equal(metas.find(m=>m.id===M1).checklist.find(c=>c.id===C2)?.peso,3);
 assert.equal(metas.some(m=>m.id===M2),false);assert.equal(metas.find(m=>m.id===M3).checklist.length,1);
 // Menos requisições que a releitura do grupo/base, e toda tabela de Metas filtrada.
 assert.ok(porEscopo.chamadas.length<completa.chamadas.length,`${porEscopo.chamadas.length} vs ${completa.chamadas.length}`);
 for(const c of porEscopo.chamadas){const t=c.split('/rest/v1/')[1].split('?')[0];if(t.startsWith('meta')&&t!=='meta_setores'||t==='integracao_metas')assert.ok(c.includes('in.('),`${t} lida sem filtro`);}
});

test('escopoDasMetas: sem ids não há escopo',()=>{
 assert.equal(escopoDasMetas([],[]),null);assert.equal(escopoDasMetas(null,[]),null);
});
