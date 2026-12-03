// PEND-32: aviso por registro nos demais módulos lidos pela base ("tabela:chave"
// das tabelas folha) e a auditoria sem aviso próprio (lida junto, incremental).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {acumularAviso,planejarAvisos,registroDaTabela,escopoDosRegistros,lerAuditoriaJunto,CHAVE_AVISO,MODULOS_POR_TABELA,MODULOS_LEITURA_ESCOPO,MODULOS_COM_AUDITORIA} from '../src/avisos-registros.js';
import {GRUPOS_TEMPO_REAL,tabelasDosGrupos} from '../src/sincronizacao-regras.js';
import {tabelasCompletasDoEscopo} from '../src/leitura-intencoes.js';
import {LEITURA_INCREMENTAL} from '../src/leitura-incremental.js';
import {definirSessao,lerBase,projetar} from '../src/dados-compartilhados.js';
import {tabelasProprias} from '../src/persistencia-modulos.js';
import {uuid} from './apoio-sync-fila.js';

const fonte=readFileSync(new URL('../src/dados-compartilhados.js',import.meta.url),'utf8');
const TABLES=JSON.parse(fonte.match(/const TABLES = (\[[^\]]+\])/)[1].replace(/'/g,'"'));

test('CHAVE_AVISO: só tabelas da base, cada uma no seu módulo; Metas e Clientes ficam com o leitor próprio',()=>{
 for(const t of Object.keys(CHAVE_AVISO)){
  const grupos=Object.keys(GRUPOS_TEMPO_REAL).filter(g=>GRUPOS_TEMPO_REAL[g].includes(t));
  assert.equal(grupos.length,1,t);
  assert.ok([...TABLES,...tabelasProprias,'integracao_arquivos','erp_exclusoes_chat','documentos'].includes(t),t);
 }
 assert.deepEqual([...MODULOS_POR_TABELA].sort(),['auxiliar','calendario','chat','config','planos','processos','usuarios']);
 for(const g of MODULOS_LEITURA_ESCOPO)assert.ok(MODULOS_POR_TABELA.includes(g),g);
 for(const g of MODULOS_COM_AUDITORIA)assert.ok(GRUPOS_TEMPO_REAL[g],g);
});

test('registroDaTabela: só "tabela:chave" de tabela folha do próprio módulo',()=>{
 assert.deepEqual(registroDaTabela('processos','processos_kanban_andamentos:a1'),{tabela:'processos_kanban_andamentos',coluna:'id',chave:'a1'});
 assert.deepEqual(registroDaTabela('calendario','erp_evento_respostas:e1'),{tabela:'erp_evento_respostas',coluna:'evento_id',chave:'e1'});
 // Tabela pai, tabela de outro módulo, id sem tabela ou chave vazia: desconhecido.
 for(const [g,id] of [['processos','processos_kanban:p1'],['processos','erp_mensagens:m1'],['chat','m1'],['chat','erp_mensagens:'],['chat',7]])
  assert.equal(registroDaTabela(g,id),null,`${g} ${id}`);
});

test('acumularAviso: ids "tabela:chave" valem nos 12 módulos; um id inválido torna o aviso desconhecido',()=>{
 const p=new Map();
 acumularAviso(p,'processos',['processos_kanban_andamentos:a1']);
 acumularAviso(p,'processos',['processos_kanban_historico:h1','processos_kanban_andamentos:a1']);
 acumularAviso(p,'chat',['erp_mensagens:m1','erp_conversas:c1']);
 acumularAviso(p,'crm',['integracao_crm_cards:x']);
 assert.deepEqual(planejarAvisos(p),{completo:false,grupos:['chat','crm'],registros:{processos:['processos_kanban_andamentos:a1','processos_kanban_historico:h1']}});
 // Lista vazia (a transação não mudou registro visível) não relê nada.
 assert.deepEqual(planejarAvisos(acumularAviso(new Map(),'planos',[])),{completo:false,grupos:[],registros:{}});
});

test('escopoDosRegistros: escopo por tabela e coluna; null se algum id não serve',()=>{
 assert.deepEqual(escopoDosRegistros({processos:['processos_kanban_andamentos:a1','processos_kanban_andamentos:a2','integracao_nucleos:n1'],calendario:['erp_evento_respostas:e1']}),{
  processos_kanban_andamentos:{coluna:'id',ids:['a1','a2']},integracao_nucleos:{coluna:'registro_id',ids:['n1']},erp_evento_respostas:{coluna:'evento_id',ids:['e1']},
 });
 assert.equal(escopoDosRegistros({processos:['processos_kanban:p1']}),null);
 assert.equal(escopoDosRegistros({metas:['m1']}),null);
 assert.equal(escopoDosRegistros({}),null);
});

test('lerAuditoriaJunto: auditoria nova vem com o módulo relido, não com o auxiliar inteiro',()=>{
 assert.equal(lerAuditoriaJunto(new Map([['metas',new Set(['m1'])]])),true);
 assert.equal(lerAuditoriaJunto(new Map([['processos',null]])),true);
 // O auxiliar inteiro (banco atual) ou a base inteira já trazem a auditoria.
 assert.equal(lerAuditoriaJunto(new Map([['metas',new Set(['m1'])],['auxiliar',null]])),false);
 assert.equal(lerAuditoriaJunto(new Map([['*',null]])),false);
 // Módulos que não gravam auditoria do Integração não pedem a leitura.
 assert.equal(lerAuditoriaJunto(new Map([['crm',null]])),false);
 assert.equal(lerAuditoriaJunto(new Map()),false);
 assert.deepEqual(tabelasDosGrupos(['auditoria']),['integracao_auditoria']);
 assert.deepEqual(tabelasDosGrupos(['processos','auditoria']),[...GRUPOS_TEMPO_REAL.processos,'integracao_auditoria']);
 assert.ok(LEITURA_INCREMENTAL.integracao_auditoria,'auditoria lida só a partir da marca');
});

// Servidor REST falso, como em sync-m6-avisos-registros.test.js.
const TODAS=[...new Set([...TABLES,...tabelasProprias,'integracao_arquivos','meta_arquivos','erp_exclusoes_chat','documentos','fin_receb_clientes','integracao_moradores'])];
const U1=uuid(11),EU=uuid(900),P1=uuid(41),A1=uuid(51),A2=uuid(52),A3=uuid(53);
const servidor=()=>({...Object.fromEntries(TODAS.map(t=>[t,[]])),
 profiles:[{id:U1,nome:'Ana Fictícia',email:'a@x',tipo:'Analista',setor:'Projetos',ativo:true}],
 processos_kanban:[{id:P1,titulo:'Processo fictício',etapa:'Análise',created_at:'2026-11-01T10:00:00.000+00:00'}],
 processos_kanban_andamentos:[
  {id:A1,processo_id:P1,texto:'Primeiro',created_at:'2026-11-02T10:00:00.000+00:00'},
  {id:A2,processo_id:P1,texto:'Segundo',created_at:'2026-11-03T10:00:00.000+00:00'},
 ],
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

test('PEND-32: aviso de andamentos relê só esses andamentos e projeta como a leitura completa',async()=>{
 const antigo=servidor();
 const anterior=(await comServidor(antigo,()=>lerBase())).r;
 // Colega: edita A1, apaga A2 e cria A3. O gatilho avisa os três ids.
 const novo=structuredClone(antigo);
 novo.processos_kanban_andamentos=[{...novo.processos_kanban_andamentos[0],texto:'Primeiro revisado'},{id:A3,processo_id:P1,texto:'Terceiro',created_at:'2026-11-04T10:00:00.000+00:00'}];
 const escopo=escopoDosRegistros({processos:[A1,A2,A3].map(a=>'processos_kanban_andamentos:'+a)});
 const porEscopo=await comServidor(novo,()=>lerBase({escopo,tabelas:tabelasCompletasDoEscopo(escopo),anterior:structuredClone(anterior),semCache:true}));
 const completa=await comServidor(novo,()=>lerBase({semCache:true}));
 assert.deepEqual(limpar(projetar(porEscopo.r,{}).db),limpar(projetar(completa.r,{}).db));
 assert.deepEqual(porEscopo.r.processos_kanban_andamentos.map(a=>a.id).sort(),[A1,A3].sort());
 // Nenhuma tabela do módulo é relida inteira; o processo pai vem da base anterior.
 const lidas=porEscopo.chamadas.map(c=>c.split('/rest/v1/')[1].split('?')[0]);
 for(const t of GRUPOS_TEMPO_REAL.processos)if(lidas.includes(t))assert.equal(t,'processos_kanban_andamentos',`${t} relida`);
 assert.ok(porEscopo.chamadas.find(c=>c.includes('/processos_kanban_andamentos?')).includes('in.('));
 assert.ok(porEscopo.chamadas.length<completa.chamadas.length,`${porEscopo.chamadas.length} vs ${completa.chamadas.length}`);
});
