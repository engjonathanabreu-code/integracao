// USO-M4: histórico das metas fora da leitura completa, baixado ao abrir a meta.
// Dados fictícios; fetch simulado, nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {definirSessao,lerBase,lerHistoricoMetas} from '../src/dados-compartilhados.js';
import {juntarHistoricoMetas,metasDasEdicoes,historicoMetaNaBase,LIMITE_HISTORICO_METAS,registrarHistoricoMetas,historicoMetaCompleto,carregarHistoricoMeta} from '../src/historico-metas.js';
import {aplicarIntencao} from '../src/intencoes-edicao.js';
import {tabelasDosGrupos} from '../src/sincronizacao-regras.js';
import {recusasDaMeta} from '../src/recusas-metas.js';
import {uuid} from './apoio-sync-fila.js';

const entrar=()=>definirSessao({user:{id:uuid(900)},access_token:'token',refresh_token:'r',expires_in:3600});
const comFetch=async(fn,corpo)=>{const original=globalThis.fetch;globalThis.fetch=fn;entrar();try{return await corpo();}finally{globalThis.fetch=original;definirSessao(null);}};
const caminho=url=>{const u=new URL(String(url));return {t:u.pathname.replace(/^\/rest\/v1\/(rpc\/)?/,''),q:decodeURIComponent(u.search),u};};
const M1=uuid(1),M2=uuid(2),M3=uuid(3);
const h=(n,meta,acao,em='2026-11-20T10:00:00Z')=>({id:uuid(100+n),meta_id:meta,acao,descricao:'',autor_id:uuid(9),created_at:em});
const HIST=[h(1,M1,'Criada'),h(2,M1,'Conclusão solicitada'),h(3,M1,'Conclusão recusada'),h(4,M2,'Criada'),h(5,M2,'Comentário'),h(6,M3,'Conclusao aprovada'),h(7,M3,'Checklist concluído')];
// Simula o PostgREST só no que importa aqui: ilike em acao e in. em meta_id.
function servidor(pedidos,hist=HIST){
 return async url=>{
  const p=caminho(url);pedidos.push(p);
  if(p.t==='meta_historico'){
   let rows=hist;const acao=p.u.searchParams.get('acao'),meta=p.u.searchParams.get('meta_id');
   if(acao)rows=rows.filter(r=>new RegExp('^'+acao.slice(6).split('*').join('.*')+'$','i').test(r.acao));
   if(meta)rows=rows.filter(r=>meta.slice(4,-1).split(',').includes(r.meta_id));
   return Response.json(rows);
  }
  if(p.t==='erp_collab_directory')return Response.json([]);
  if(p.t==='integracao_contagens_clientes')return Response.json({});
  if(p.t==='integracao_atribuicoes_contrato_ler')return Response.json(null);
  return Response.json([]);
 };
}
const ids=rows=>rows.map(r=>r.id).sort();

test('leitura completa sob demanda traz só as conclusões e o histórico inteiro das metas pedidas',async()=>{
 const pedidos=[];
 const r=await comFetch(servidor(pedidos),()=>lerBase({historicoSobDemanda:true,historicoMetas:[M2]}));
 const hist=pedidos.filter(p=>p.t==='meta_historico');
 assert.ok(hist.every(p=>/acao=ilike\.\*conclus\*/.test(p.q)||/meta_id=in\./.test(p.q)),'nenhuma leitura inteira da tabela: '+hist.map(p=>p.q).join(' | '));
 assert.equal(hist.length,2);
 assert.deepEqual(ids(r.meta_historico),ids([h(2,M1),h(3,M1),h(4,M2),h(5,M2),h(6,M3)]));
 assert.deepEqual(r._historicoMetas,[M2]);
 assert.ok(r._leituraIncremental.meta_historico,'a marca da leitura incremental continua existindo');
});

test('sem a opção, a leitura completa continua igual (tabela inteira, sem marca de histórico)',async()=>{
 const pedidos=[];
 const r=await comFetch(servidor(pedidos),()=>lerBase({}));
 const hist=pedidos.filter(p=>p.t==='meta_historico');
 assert.equal(hist.length,1);assert.doesNotMatch(hist[0].q,/acao=|meta_id=/);
 assert.equal(r.meta_historico.length,HIST.length);
 assert.equal(r._historicoMetas,undefined);
});

test('leitura por escopo marca a meta como inteira; incremental mantém; grupo sem marca relê só o resumo e as inteiras',async()=>{
 const pedidos=[];
 const anterior=await comFetch(servidor(pedidos),()=>lerBase({historicoSobDemanda:true,historicoMetas:[M2]}));
 pedidos.length=0;
 const escopo={metas:{coluna:'id',ids:[M1]},meta_historico:{coluna:'meta_id',ids:[M1]}};
 const comEscopo=await comFetch(servidor(pedidos),()=>lerBase({anterior:{...anterior,...Object.fromEntries(tabelasDosGrupos(['metas','clientes']).filter(t=>!(t in anterior)).map(t=>[t,[]])),fin_receb_clientes:[],integracao_moradores:[]},escopo,historicoSobDemanda:true}));
 assert.ok(pedidos.some(p=>p.t==='meta_historico'&&new RegExp(`meta_id=in\\.\\(${M1}\\)`).test(p.q)));
 assert.deepEqual(comEscopo._historicoMetas,[M2,M1]);
 assert.deepEqual(ids(comEscopo.meta_historico.filter(r=>r.meta_id===M1)),ids([h(1,M1),h(2,M1),h(3,M1)]));

 // Grupo com marca válida: incremental, a lista de inteiras continua.
 pedidos.length=0;
 const tabelas=tabelasDosGrupos(['metas']);
 const comMarca={...comEscopo,_leituraIncremental:{meta_historico:{ate:new Date().toISOString(),completaEm:Date.now()}}};
 const inc=await comFetch(servidor(pedidos),()=>lerBase({tabelas,anterior:comMarca,historicoSobDemanda:true}));
 assert.ok(pedidos.filter(p=>p.t==='meta_historico').every(p=>/created_at=gte\./.test(p.q)||/meta_id=in\./.test(p.q)));
 assert.deepEqual(inc._historicoMetas,[M2,M1]);

 // Grupo sem marca: não lê a tabela inteira; resumo + metas inteiras.
 pedidos.length=0;
 const semMarca={...comEscopo,_leituraIncremental:{}};
 const grupo=await comFetch(servidor(pedidos),()=>lerBase({tabelas,anterior:semMarca,historicoSobDemanda:true,historicoMetas:[M3]}));
 const hist=pedidos.filter(p=>p.t==='meta_historico');
 assert.ok(hist.every(p=>/acao=ilike/.test(p.q)||/meta_id=in\./.test(p.q)));
 assert.match(hist.find(p=>/meta_id=in/.test(p.q)).q,new RegExp(`meta_id=in\\.\\(${M2},${M1},${M3}\\)`));
 assert.deepEqual(grupo._historicoMetas,[M2,M1,M3]);
 assert.equal(grupo.meta_historico.length,HIST.length);
});

test('ler o histórico de uma meta ao abrir',async()=>{
 const pedidos=[];
 const rows=await comFetch(servidor(pedidos),()=>lerHistoricoMetas([M2]));
 assert.deepEqual(ids(rows),ids([h(4,M2),h(5,M2)]));
 assert.match(pedidos[0].q,new RegExp(`meta_id=in\\.\\(${M2}\\)`));
});

test('regras puras: lista limitada, metas das edições e base antiga tratada como inteira',()=>{
 const muitas=Array.from({length:LIMITE_HISTORICO_METAS+5},(_,i)=>'m'+i);
 const junto=juntarHistoricoMetas(muitas,['m0']);
 assert.equal(junto.length,LIMITE_HISTORICO_METAS);assert.equal(junto.at(-1),'m0','a mais recente fica no fim');
 assert.deepEqual(metasDasEdicoes([{colecao:'metas',id:'a'},{colecao:'auditoria',id:'b'},{colecao:'metas',id:'a'}]),['a']);
 assert.equal(historicoMetaNaBase({},'x'),true,'base sem marca (antiga) tem o histórico inteiro');
 assert.equal(historicoMetaNaBase({_historicoMetas:['y']},'x'),false);
});

test('registro: sem o hook o histórico já está inteiro; com o hook, consulta e carga',async()=>{
 registrarHistoricoMetas();
 assert.equal(historicoMetaCompleto('x'),true);assert.equal(await carregarHistoricoMeta('x'),true);
 const carregadas=[];
 registrarHistoricoMetas({completo:id=>carregadas.includes(id),carregar:async id=>{carregadas.push(id);return true;}});
 try{
  assert.equal(historicoMetaCompleto('x'),false);
  assert.equal(await carregarHistoricoMeta('x'),true);assert.equal(historicoMetaCompleto('x'),true);
  registrarHistoricoMetas({completo:()=>false,carregar:async()=>{throw new Error('falha de rede fictícia');}});
  assert.equal(await carregarHistoricoMeta('x'),false,'falha vira false, sem exceção');
 }finally{registrarHistoricoMetas();}
});

test('conciliação: histórico parcial do servidor nunca apaga nem reenvia linhas antigas',()=>{
 const antigo=[{id:'h1',acao:'Criada'},{id:'h2',acao:'Comentário'},{id:'h3',acao:'Conclusão recusada'}];
 const novo={id:'h9',acao:'Comentário'};
 const local={metas:[{id:M1,titulo:'Meta',historico:antigo}]};
 const depois={metas:[{id:M1,titulo:'Meta',historico:[novo,...antigo]}]};
 const edicoes=[{colecao:'metas',id:M1,antes:{existe:true,valor:local.metas[0]},depois:{existe:true,valor:depois.metas[0]}}];
 // Servidor lido só com o resumo (a recusa): o resultado tem o resumo e a nova.
 const r=aplicarIntencao({metas:[{id:M1,titulo:'Meta',historico:[antigo[2]]}]},edicoes);
 assert.deepEqual(r.conflitos,[]);
 assert.deepEqual(r.dados.metas[0].historico.map(x=>x.id).sort(),['h3','h9']);
 // Contagem de recusas só precisa das linhas de conclusão.
 assert.equal(recusasDaMeta({historico:[antigo[2]]}).length,recusasDaMeta({historico:antigo}).length);
});
