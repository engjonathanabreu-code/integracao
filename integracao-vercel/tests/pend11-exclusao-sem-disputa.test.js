// PEND-11 (parte pequena): exclusão e arquivamento conferem só a identidade e o
// campo que decide. Dois lugares aplicam a mesma regra e os dois são testados:
// a junção feita no aparelho antes de preparar o pedido (aplicarIntencao) e o
// valor esperado que vai para integracao_gravar (função real, em PGlite).
// Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {extrairIntencao,aplicarIntencao} from '../src/intencoes-edicao.js';
import {esperadoNaExclusao,esperadoComplementoNaExclusao,exclusaoSemDisputa} from '../src/exclusao-sem-disputa.js';
import {fixture,blank,id} from './fixture.js';
import {novaFila,CONTA,erroCom} from './apoio-sync-fila.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {VERSAO_REGRAS_CONFIRMACAO} from '../src/estado-sincronizacao.js';

const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const HORA='2026-11-30T12:00:00+00:00',DEPOIS='2026-11-30T15:30:00+00:00';
// Linhas como o servidor as devolve (select=*): com situação e updated_at.
function base(){
 const b=fixture();
 Object.assign(b.metas[0],{updated_at:HORA});
 Object.assign(b.processos_kanban[0],{ativo:true,excluido_erp:false,updated_at:HORA});
 Object.assign(b.meta_setores[0],{updated_at:HORA});
 b.integracao_metas=[{colecao:'metas',registro_id:id(7),dados:{campoExclusivo:'Detalhe'},referencia_tabela:'metas',referencia_id:id(7)}];
 b.integracao_configuracoes=[{colecao:'regrasIA',registro_id:'regra-1',dados:{id:'regra-1',nome:'Regra',texto:'Antes'},referencia_tabela:null,referencia_id:null}];
 return b;
}
const local=()=>({...blank(),regrasIA:[]});
// O que a fila faz em prepararItem: leitura nova, junção com a intenção e, sem
// conflito, as operações do pedido.
function preparar(edicoes,baseRemota){
 const remoto=projetar(baseRemota,local()),r=aplicarIntencao(remoto.db,edicoes);
 if(r.conflitos.length)return {conflitos:r.conflitos};
 return {operacoes:prepararEdicao(remoto.db,r.dados,remoto,remoto.db.usuarios[0])};
}
// A exclusão como o usuário a fez, sobre o que ele via.
function excluir(colecao){
 const visto=projetar(base(),local()),depois=copy(visto.db);depois[colecao]=[];
 return extrairIntencao(visto.db,depois);
}

test('valor esperado da exclusão: só a situação da tabela, nunca a linha inteira',()=>{
 const linha={id:id(7),titulo:'Meta',status:'Em andamento',observacoes:'',updated_at:HORA};
 assert.deepEqual(esperadoNaExclusao('metas',linha),{status:'Em andamento'});
 assert.deepEqual(esperadoNaExclusao('processos_kanban',{id:id(5),nucleo:'N',ativo:true,excluido_erp:false,updated_at:HORA}),{excluido_erp:false,ativo:true});
 assert.deepEqual(esperadoNaExclusao('meta_checklist',{id:id(1),titulo:'Item',concluido:false,concluido_em:null}),{concluido:false});
 assert.deepEqual(esperadoNaExclusao('fin_receb_clientes',{id:id(4),nome:'Morador',ativo:true,valor_global:10}),{ativo:true});
 // Tabela sem situação conhecida: só a identidade (a chave vai em `key`).
 assert.deepEqual(esperadoNaExclusao('fin_receb_remessas',{id:id(3),nome:'Remessa',updated_at:HORA}),{});
 // Coluna que a leitura não trouxe não é inventada; nulo é conferido como nulo.
 assert.deepEqual(esperadoNaExclusao('metas',{id:id(7),titulo:'Meta'}),{});
 assert.deepEqual(esperadoNaExclusao('metas',{id:id(7),status:null}),{status:null});
 const complemento={colecao:'metas',registro_id:id(7),dados:{a:1},referencia_tabela:'metas',referencia_id:id(7)};
 assert.deepEqual(esperadoComplementoNaExclusao(complemento,true),{referencia_tabela:'metas',referencia_id:id(7)});
 assert.deepEqual(esperadoComplementoNaExclusao(complemento,false),{dados:{a:1}});
});

test('operações de exclusão e de arquivamento saem com o valor esperado parcial',()=>{
 const meta=preparar(excluir('metas'),base()).operacoes;
 assert.deepEqual(meta,[
  {table:'integracao_metas',key:{colecao:'metas',registro_id:id(7)},expected:{referencia_tabela:'metas',referencia_id:id(7)},remove:true},
  {table:'metas',key:{id:id(7)},expected:{status:'Em andamento'},remove:true}]);
 const nucleo=preparar(excluir('nucleos'),base()).operacoes.find(o=>o.table==='processos_kanban');
 assert.deepEqual(nucleo,{table:'processos_kanban',key:{id:id(5)},expected:{excluido_erp:false,ativo:true},changes:{excluido_erp:true}});
 // Registro que só existe como complemento: o servidor não compara parte de
 // `dados` na exclusão, então o valor inteiro continua sendo o esperado.
 const regra=preparar(excluir('regrasIA'),base()).operacoes;
 assert.deepEqual(regra,[{table:'integracao_configuracoes',key:{colecao:'regrasIA',registro_id:'regra-1'},expected:{dados:{id:'regra-1',nome:'Regra',texto:'Antes'}},remove:true}]);
});

test('junção no aparelho: mudança alheia sem relação não segura a exclusão; mudança no campo que decide segura',()=>{
 // Outro usuário mudou o título e as observações (e o updated_at) depois do que quem excluiu via.
 const outra=base();Object.assign(outra.metas[0],{titulo:'Renomeada por outro',observacoes:'Anotação alheia',updated_at:DEPOIS});
 const semDisputa=preparar(excluir('metas'),outra);
 assert.equal(semDisputa.conflitos,undefined,'campo sem relação não é conflito');
 assert.deepEqual(semDisputa.operacoes.map(o=>[o.table,o.remove]),[['integracao_metas',true],['metas',true]]);
 // Outro usuário concluiu a meta: a exclusão foi decidida sobre outra situação.
 const concluida=base();Object.assign(concluida.metas[0],{status:'Concluída',updated_at:DEPOIS});
 const disputa=preparar(excluir('metas'),concluida);
 assert.equal(disputa.operacoes,undefined);
 assert.deepEqual(disputa.conflitos.map(c=>c.caminho),[['metas',id(7)]]);
 // Núcleo: observação interna alheia passa; desativado por outro, não.
 const anotado=base();Object.assign(anotado.processos_kanban[0],{observacao_interna:'Outro escreveu',updated_at:DEPOIS});
 assert.deepEqual(preparar(excluir('nucleos'),anotado).operacoes.find(o=>o.table==='processos_kanban').changes,{excluido_erp:true});
 const desativado=base();Object.assign(desativado.processos_kanban[0],{ativo:false,updated_at:DEPOIS});
 assert.deepEqual(preparar(excluir('nucleos'),desativado).conflitos.map(c=>c.caminho),[['nucleos',id(5)]]);
 // Coleção sem regra registrada continua como antes: qualquer diferença pede revisão.
 const regra=base();regra.integracao_configuracoes[0].dados.texto='Outro editou';
 assert.deepEqual(preparar(excluir('regrasIA'),regra).conflitos.map(c=>c.caminho),[['regrasIA','regra-1']]);
});

test('regra da junção: lista de itens, resumo e coleção desconhecida',()=>{
 assert.equal(exclusaoSemDisputa('metas',['checklist','*'],{id:'a',titulo:'Item',concluido:false},{id:'a',titulo:'Renomeado',concluido:false}),true);
 assert.equal(exclusaoSemDisputa('metas',['checklist','*'],{id:'a',titulo:'Item',concluido:false},{id:'a',titulo:'Item',concluido:true}),false);
 assert.equal(exclusaoSemDisputa('planos',['etapas','*','entregaveis','*'],{id:'a',concluido:false},{id:'a',concluido:false,por:'Outro'}),true);
 // Anexos e comentários não têm regra: seguem para revisão como antes.
 assert.equal(exclusaoSemDisputa('metas',['arquivos','*'],{id:'a'},{id:'a',nome:'x'}),false);
 assert.equal(exclusaoSemDisputa('metas',['comentarios','*'],{id:'a',texto:'a'},{id:'a',texto:'b'}),false);
 // Ficha em resumo (não carregada) nunca prova a situação.
 assert.equal(exclusaoSemDisputa('processos',[],{id:'p',situacao:'Ativo'},{id:'p',situacao:'Ativo',_resumo:true}),false);
 assert.equal(exclusaoSemDisputa('processos',[],{id:'p',situacao:'Ativo',telefone:'1'},{id:'p',situacao:'Ativo',telefone:'2'}),true);
 assert.equal(exclusaoSemDisputa('processos',[],{id:'p',situacao:'Ativo'},{id:'p',situacao:'Inativo'}),false);
 // Sem coleção (conciliação de registro avulso) e registro apagado no servidor: nada muda.
 assert.equal(exclusaoSemDisputa('',[],{id:'m',status:'a'},{id:'m',status:'a',titulo:'x'}),false);
 assert.equal(exclusaoSemDisputa(undefined,[],{id:'m',status:'a'},{id:'m',status:'a',titulo:'x'}),false);
 assert.equal(exclusaoSemDisputa('metas',[],{id:'m',status:'a'},undefined),false);
});

// Fila já gravada nos aparelhos: a exclusão que parou em conflito na preparação
// pelas regras anteriores (marcador 2) é preparada de novo uma única vez.
test('fila existente: conflito de exclusão anterior ao envio ganha uma nova preparação com as regras novas, uma vez só',async()=>{
 const edicoes=excluir('metas');
 const outra=base();Object.assign(outra.metas[0],{titulo:'Renomeada por outro',updated_at:DEPOIS});
 const concluida=base();Object.assign(concluida.metas[0],{status:'Concluída',updated_at:DEPOIS});
 const sessao={conta:CONTA,dono:'teste',sessaoAtual:()=>true,travas:null};
 // A preparação da fila, com a leitura do servidor de cada cenário.
 const prepararCom=(baseRemota,contagem)=>async()=>{
  contagem.n++;const p=preparar(edicoes,baseRemota);
  if(p.conflitos)throw erroCom('Há valores diferentes no servidor. Revise esta alteração.',{code:'PT409',status:409});
  return {operacoes:p.operacoes,antes:{metas:[]},depois:{metas:[]}};
 };
 const parada=async()=>{
  const f=novaFila(),pedido=crypto.randomUUID();
  await f.fila.enfileirar({conta:CONTA,id:pedido,unidade:JSON.stringify(['metas',id(7)]),recursos:[JSON.stringify(['metas',id(7)])],modulo:'metas',dependencias:[],operacoes:[],preparar:true,base:{},intencao:{edicoes,arquivos:{}}});
  const original=structuredClone((await f.ler(pedido)).original);
  await f.editar(pedido,i=>Object.assign(i,{estado:'bloqueado_conflito',fase:'preparacao',falhas:1,falhouEm:1,proximaTentativa:5000,conflitoRegrasVersao:2,
   erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'preparacao'}}));
  await f.fila.fechar();
  return {...f,pedido,original};
 };
 assert.equal(VERSAO_REGRAS_CONFIRMACAO,4);
 // Campo sem relação alterado por outro: agora a exclusão é enviada, com o mesmo pedido.
 const a=await parada(),enviados=[],preparos={n:0};let fila=a.abrir();await fila.listar(CONTA);
 let item=await a.ler(a.pedido);
 assert.deepEqual([item.estado,item.conflitoRegrasVersao,item.pedido],['pendente_local',4,a.pedido]);
 assert.deepEqual(item.original,a.original,'o original não muda');
 const pronto=await processarIntencao(fila,{...sessao,preparar:prepararCom(outra,preparos),consultarRecibo:async()=>null,enviar:async i=>{enviados.push(i);return {aliases:{}};},reler:async()=>{}});
 assert.equal(pronto.estado,'confirmado');assert.equal(preparos.n,1);
 assert.deepEqual(enviados.map(i=>[i.pedido,i.payload.map(o=>[o.table,o.remove,o.expected])]),[[a.pedido,[['integracao_metas',true,{referencia_tabela:'metas',referencia_id:id(7)}],['metas',true,{status:'Em andamento'}]]]]);
 // Situação alterada por outro: volta para revisão, nada sai, e nenhuma abertura posterior tenta de novo.
 const b=await parada(),tentativas={n:0};fila=b.abrir();await fila.listar(CONTA);
 await assert.rejects(()=>processarIntencao(fila,{...sessao,preparar:prepararCom(concluida,tentativas),enviar:async()=>assert.fail('não envia')}),{code:'PT409'});
 for(let dia=0;dia<30;dia++){
  b.relogio.agora+=86400000;await fila.fechar();fila=b.abrir();await fila.listar(CONTA);
  assert.equal(await fila.reservar(CONTA,{dono:'teste'}),null);
 }
 item=await b.ler(b.pedido);
 assert.deepEqual([item.estado,item.conflitoRegrasVersao,item.payload,item.enviadoEm,tentativas.n],['bloqueado_conflito',4,undefined,undefined,1]);
 assert.deepEqual(item.original,b.original);
});

test('integracao_gravar real: pedido de exclusão já preparado passa por mudança alheia sem relação e é recusado no campo que decide',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role authenticated;create role anon;create role service_role;create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;
   create table profiles(id uuid primary key,ativo boolean);insert into profiles values('${id(1)}',true),('${id(2)}',true);grant select on profiles to authenticated;
   create table integracao_pedidos(usuario_id uuid,pedido uuid,resumo text,resultado jsonb,primary key(usuario_id,pedido));grant select,insert on integracao_pedidos to authenticated;
   create table metas(id uuid primary key,titulo text,status text,observacoes text,updated_at timestamptz);
   create table processos_kanban(id uuid primary key,nucleo text,ativo boolean,excluido_erp boolean,observacao_interna text,updated_at timestamptz);
   create table integracao_metas(colecao text,registro_id text,dados jsonb,referencia_tabela text,referencia_id uuid,primary key(colecao,registro_id));
   create table integracao_configuracoes(colecao text,registro_id text,dados jsonb,referencia_tabela text,referencia_id uuid,primary key(colecao,registro_id));
   grant select,insert,update,delete on metas,processos_kanban,integracao_metas,integracao_configuracoes to authenticated;`);
  for(const file of ['./fixtures/gravar-antes-leitura.sql',...['20260928161356_chat_leitura_sem_conflito','20260928164241_notificacoes_leitura_sem_conflito','20260929145521_moradores_mesclagem_sem_conflito','20260929162047_modulos_mesclagem_sem_conflito','20260930133924_concorrencia_global_segura','20261110144604_aliases_tipados_gravacao','20261110152928_consulta_recibo_intencao_v2','20261112173052_recibos_canonicos_operacoes'].map(n=>'../supabase/migrations/'+n+'.sql')])await db.exec(read(file));
  const login=async n=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);await db.exec('set role authenticated');};
  const enviar=async(ops,pedido=crypto.randomUUID())=>(await db.query('select public.integracao_gravar($1,$2) r',[JSON.stringify(ops),pedido])).rows[0].r;
  const conta=async tabela=>(await db.query(`select count(*)::int n from ${tabela}`)).rows[0].n;
  // O banco começa igual à base que o aparelho leu.
  const semear=async()=>{
   const b=base(),m=b.metas[0],k=b.processos_kanban[0],c=b.integracao_metas[0],r=b.integracao_configuracoes[0];
   await db.exec('reset role;delete from metas;delete from processos_kanban;delete from integracao_metas;delete from integracao_configuracoes');
   await db.query('insert into metas values($1,$2,$3,$4,$5)',[m.id,m.titulo,m.status,m.observacoes,m.updated_at]);
   await db.query('insert into processos_kanban values($1,$2,$3,$4,$5,$6)',[k.id,k.nucleo,k.ativo,k.excluido_erp,k.observacao_interna,k.updated_at]);
   await db.query('insert into integracao_metas values($1,$2,$3,$4,$5)',[c.colecao,c.registro_id,JSON.stringify(c.dados),c.referencia_tabela,c.referencia_id]);
   await db.query('insert into integracao_configuracoes values($1,$2,$3,$4,$5)',[r.colecao,r.registro_id,JSON.stringify(r.dados),r.referencia_tabela,r.referencia_id]);
  };
  // O pedido fica pronto (payload fixo) e só sai depois: é a janela em que o
  // valor esperado antigo chegava ao servidor.
  const meta=preparar(excluir('metas'),base()).operacoes,nucleo=preparar(excluir('nucleos'),base()).operacoes.filter(o=>o.table==='processos_kanban');

  await semear();await login(2);
  await db.query("update metas set titulo='Renomeada por outro',observacoes='Anotação alheia',updated_at=$1",[DEPOIS]);
  await db.query("update integracao_metas set dados=dados||'{\"outroCampo\":\"de outro usuário\"}'");
  await login(1);
  const recibo=await enviar(meta);
  assert.deepEqual(recibo.resultados.map(r=>r.removido),[true,true]);
  assert.deepEqual([await conta('metas'),await conta('integracao_metas')],[0,0],'a exclusão passou com campos sem relação alterados por outro');

  await semear();await login(2);await db.query("update metas set status='Concluída',updated_at=$1",[DEPOIS]);await login(1);
  const pedido=crypto.randomUUID();
  await assert.rejects(enviar(meta,pedido),e=>e.code==='PT409'&&/O registro mudou antes da exclusão/.test(e.message));
  assert.deepEqual([await conta('metas'),await conta('integracao_metas')],[1,1],'nada foi excluído: o lote é atômico');
  assert.equal((await db.query('select count(*)::int n from integracao_pedidos where pedido=$1',[pedido])).rows[0].n,0,'recusa sem recibo');

  // O complemento apontado para outro registro por outra sessão não é excluído junto.
  await semear();await login(2);await db.query('update integracao_metas set referencia_id=$1',[id(99)]);await login(1);
  await assert.rejects(enviar(meta),e=>e.code==='PT409');
  assert.deepEqual([await conta('metas'),await conta('integracao_metas')],[1,1]);

  // Arquivamento do núcleo no kanban.
  await semear();await login(2);await db.query("update processos_kanban set observacao_interna='Outro escreveu',updated_at=$1",[DEPOIS]);await login(1);
  await enviar(nucleo);
  assert.deepEqual((await db.query('select excluido_erp,observacao_interna from processos_kanban')).rows[0],{excluido_erp:true,observacao_interna:'Outro escreveu'});
  await semear();await login(2);await db.query('update processos_kanban set ativo=false,updated_at=$1',[DEPOIS]);await login(1);
  await assert.rejects(enviar(nucleo),e=>e.code==='PT409');
  assert.equal((await db.query('select excluido_erp from processos_kanban')).rows[0].excluido_erp,false);
  // Já arquivado por outro: o mesmo valor dos dois lados não é disputa.
  await semear();await login(2);await db.query('update processos_kanban set excluido_erp=true,updated_at=$1',[DEPOIS]);await login(1);
  await enviar(nucleo);
  assert.equal((await db.query('select excluido_erp from processos_kanban')).rows[0].excluido_erp,true);

  // Registro que só existe como complemento: continua conferindo `dados` inteiro.
  const regra=preparar(excluir('regrasIA'),base()).operacoes;
  await semear();await login(2);await db.query("update integracao_configuracoes set dados=dados||'{\"texto\":\"Outro editou\"}'");await login(1);
  await assert.rejects(enviar(regra),e=>e.code==='PT409');
  assert.equal(await conta('integracao_configuracoes'),1);
 }finally{await db.close();}
});
