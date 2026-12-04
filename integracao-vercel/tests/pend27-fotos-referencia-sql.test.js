import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/fase-final/'+p,import.meta.url),'utf8');
const AUTOR_SQL='../../migrations/20261204122426_fotos_referencia_pelo_autor.sql';// aplicada em 04/12/2026
// D9 aplicada em 03/12/2026: o texto testado é o da migration registrada.
const lerAplicada=()=>readFile(new URL('../supabase/migrations/20261203181912_fotos_campo_ligar_fichas_d9.sql',import.meta.url),'utf8');
const AUTOR='00000000-0000-0000-0000-000000000001',OUTRO='00000000-0000-0000-0000-000000000002';
const C1='10000000-0000-0000-0000-000000000001',C2='10000000-0000-0000-0000-000000000002',OCULTO='10000000-0000-0000-0000-000000000009';

// Mesmas políticas de produção (03/12/2026), resumidas às tabelas usadas aqui.
async function banco(){
 const pg=new PGlite();
 await pg.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema integracao_crm_privado;
  grant usage on schema auth, integracao_crm_privado to authenticated;
  create function auth.uid() returns uuid language sql stable as
   'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  create table public.profiles(id uuid primary key,ativo bool);
  insert into profiles values('${AUTOR}',true),('${OUTRO}',true);
  grant select on profiles to authenticated;
  create function public.is_erp_admin() returns boolean language sql stable as 'select false';
  create table public.fin_receb_clientes(id uuid primary key);
  alter table fin_receb_clientes enable row level security;
  create policy ler on fin_receb_clientes for select to authenticated using (id<>'${OCULTO}');
  grant select on fin_receb_clientes to authenticated;
  insert into fin_receb_clientes values('${C1}'),('${C2}'),('${OCULTO}');
  create table public.processos_kanban(id uuid primary key);
  create function public.integracao_acesso(tabela text, registro uuid, dono uuid) returns boolean language plpgsql stable set search_path='' as $f$
  declare permitido boolean;
  begin
   if not exists(select 1 from public.profiles where id=auth.uid() and ativo) then return false; end if;
   if tabela='integracao_config' then return true; end if;
   if tabela is null then return dono=auth.uid() or public.is_erp_admin(); end if;
   if tabela not in ('processos_kanban','fin_receb_clientes') then return false; end if;
   execute format('select exists(select 1 from public.%I where id=$1)',tabela) into permitido using registro;
   return permitido;
  end $f$;
  create table public.integracao_arquivos(colecao text not null,registro_id text not null,dados jsonb not null,criado_por uuid not null,
   referencia_tabela text,referencia_id uuid,updated_at timestamptz not null default now(),primary key(colecao,registro_id));
  alter table integracao_arquivos enable row level security;
  create policy ler on integracao_arquivos for select to authenticated using (case when referencia_tabela is null then criado_por=auth.uid() else integracao_acesso(referencia_tabela,referencia_id,criado_por) end);
  create policy editar on integracao_arquivos for update to authenticated
   using (integracao_acesso(referencia_tabela,referencia_id,criado_por) and (referencia_tabela is distinct from 'integracao_config'))
   with check (integracao_acesso(referencia_tabela,referencia_id,criado_por) and (referencia_tabela is distinct from 'integracao_config'));
  grant select on integracao_arquivos to authenticated;
  grant update (dados,updated_at) on integracao_arquivos to authenticated;
  create table public.integracao_moradores(colecao text not null,registro_id text not null,dados jsonb not null,referencia_tabela text,referencia_id uuid,primary key(colecao,registro_id));
 `);
 return pg;
}
const como=(pg,id)=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id}';`);
const foto=(id,dono=AUTOR,ref=null)=>`('arquivos','integracao-foto-v4-${id}','{"chave":"integracao-foto-v4-${id}"}','${dono}',${ref?`'fin_receb_clientes','${ref}'`:'null,null'})`;
const ref=async(pg,id)=>(await pg.query(`select referencia_tabela t, referencia_id r from integracao_arquivos where registro_id=$1`,[id])).rows[0];

test('PEND-27: o autor liga uma vez a foto sem referência; ninguém muda referência existente',async()=>{
 const pg=await banco();
 try{
  await pg.exec(`insert into integracao_arquivos values ${foto('a')},${foto('b',OUTRO)},${foto('c',AUTOR,C2)},
   ('arquivos','${AUTOR}|integracao-campo-offline-v1','{}','${AUTOR}',null,null)`);
  await pg.exec(await ler(AUTOR_SQL));
  await pg.exec(await ler(AUTOR_SQL));// idempotente
  const ligar=(id,tabela='fin_receb_clientes',r=C1)=>pg.query(`select public.integracao_arquivo_referenciar($1,$2,$3) ok`,[id,tabela,r]).then(x=>x.rows[0].ok);

  await como(pg,AUTOR);
  assert.equal(await ligar('integracao-foto-v4-a'),true);
  assert.deepEqual(await ref(pg,'integracao-foto-v4-a'),{t:'fin_receb_clientes',r:C1});
  assert.equal(await ligar('integracao-foto-v4-a','fin_receb_clientes',C2),false,'repetir não muda a referência');
  assert.equal(await ligar('integracao-foto-v4-b'),false,'foto de outra pessoa');
  assert.equal(await ligar('integracao-foto-v4-c',undefined,C1),false,'já tinha referência');
  await assert.rejects(ligar(`${AUTOR}|integracao-campo-offline-v1`),e=>e.code==='22023');
  await assert.rejects(pg.query(`update integracao_arquivos set referencia_tabela='fin_receb_clientes',referencia_id=$1 where registro_id='integracao-foto-v4-c'`,[C1]),e=>e.code==='22023');
  await pg.exec(`reset role; insert into integracao_arquivos values ${foto('d')},${foto('e')}`);
  await como(pg,AUTOR);
  await assert.rejects(ligar('integracao-foto-v4-d','fin_receb_clientes',OCULTO),e=>e.code==='42501','registro que a pessoa não enxerga');
  await assert.rejects(ligar('integracao-foto-v4-d','integracao_config',C1),e=>e.code==='22023');
  // Sem sessão, como authenticated: nada muda.
  await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '';`);
  assert.equal(await ligar('integracao-foto-v4-e'),false);

  await como(pg,OUTRO);
  assert.equal((await pg.query(`select count(*)::int n from integracao_arquivos where registro_id='integracao-foto-v4-a'`)).rows[0].n,1,'quem lê a ficha passa a ler a foto');
  assert.equal((await pg.query(`update integracao_arquivos set referencia_tabela='fin_receb_clientes',referencia_id=$1 where registro_id='integracao-foto-v4-e'`,[C1])).affectedRows,0,'foto sem referência de outra pessoa');

  await pg.exec('reset role');
  await pg.exec(await ler('fotos-referencia-pelo-autor-reversao.sql'));
  await como(pg,AUTOR);
  await assert.rejects(pg.query(`update integracao_arquivos set referencia_tabela='fin_receb_clientes',referencia_id=$1 where registro_id='integracao-foto-v4-e'`,[C1]),e=>e.code==='42501');
 }finally{await pg.close();}
});

test('D9: liga só as fotos citadas por uma única ficha com referência, com trava, ensaio e reversão',async()=>{
 const pg=await banco();
 try{
  const ficha=(id,fotos,r=C1)=>`('processos','${id}',${`'${JSON.stringify({campo:{fotos:fotos.map(f=>({id:f,chave:'integracao-foto-v4-'+f,tipo:'fachada'}))}})}'`},${r?`'fin_receb_clientes','${r}'`:'null,null'})`;
  await pg.exec(`insert into integracao_arquivos values ${foto('a')},${foto('b')},${foto('c',OUTRO)},${foto('dup')},${foto('solta')},${foto('semref')},${foto('ja',AUTOR,C2)},
    ('arquivos','integracao-kml-v1-n1','{}','${AUTOR}',null,null)`);
  await pg.exec(`insert into integracao_moradores values ${ficha('p1',['a','b','ja'])},${ficha('p2',['c'],C2)},${ficha('p3',['dup'])},${ficha('p4',['dup'],C2)},${ficha('p5',['semref'],null)},
    ('processos','p6','{"campo":{"fotos":"invalido"}}',null,null)`);
  const semRef=async()=>(await pg.query(`select registro_id from integracao_arquivos where referencia_tabela is null order by 1`)).rows.map(r=>r.registro_id);
  const revisao=(await pg.query(await ler('fotos-campo-ligar-fichas-d9-revisao.sql'))).rows;
  assert.deepEqual(revisao.map(r=>[r.criterio,r.referencia_tabela,Number(r.fotos)]),[
   ['ficha_sem_ref','-',1],['sem_citacao','-',1],['uma_ficha','fin_receb_clientes',3],['varias_fichas','fin_receb_clientes',1]]);

  await assert.rejects(pg.exec(await lerAplicada()),/esperava 258 fotos ligadas, o critério achou 3/);
  await pg.exec('rollback');
  assert.equal((await semRef()).length,7,'a trava não grava nada');
  await pg.exec(`set correcao.fotos_esperadas='3'; set correcao.ensaio='sim';`);
  await assert.rejects(pg.exec(await lerAplicada()),/ENSAIO OK \(nada gravado\): 3/);
  await pg.exec(`rollback; set correcao.ensaio='nao';`);
  assert.equal((await semRef()).length,7);
  await pg.exec(await lerAplicada());
  assert.deepEqual(await semRef(),['integracao-foto-v4-dup','integracao-foto-v4-semref','integracao-foto-v4-solta','integracao-kml-v1-n1']);
  assert.deepEqual(await ref(pg,'integracao-foto-v4-c'),{t:'fin_receb_clientes',r:C2});
  assert.deepEqual(await ref(pg,'integracao-foto-v4-ja'),{t:'fin_receb_clientes',r:C2},'a já ligada fica como estava');
  await pg.exec(`set correcao.fotos_esperadas='0';`);
  await pg.exec(await lerAplicada());// repetir não liga de novo

  // Uma linha alterada depois do D9 fica de fora da reversão (e no backup).
  await pg.exec(`update integracao_arquivos set referencia_id='${C2}' where registro_id='integracao-foto-v4-b'`);
  await pg.exec(await ler('fotos-campo-ligar-fichas-d9-reversao.sql'));
  assert.deepEqual(await ref(pg,'integracao-foto-v4-a'),{t:null,r:null});
  assert.deepEqual(await ref(pg,'integracao-foto-v4-c'),{t:null,r:null});
  assert.deepEqual(await ref(pg,'integracao-foto-v4-b'),{t:'fin_receb_clientes',r:C2});
  assert.deepEqual((await pg.query(`select registro_id from integracao_crm_privado.backup_fotos_d9_20261203`)).rows.map(r=>r.registro_id),['integracao-foto-v4-b']);
 }finally{await pg.close();}
});
