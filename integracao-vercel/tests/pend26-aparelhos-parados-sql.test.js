// PEND-26: SQL preparado (não aplicado) da coluna `ambiente` e do registro de
// "este aparelho não existe mais". Banco em memória (PGlite); nada é enviado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const ler=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8');
const BASE=ler('migrations/20261111134421_diagnostico_sincronizacao_dispositivos.sql');
const APLICAR=ler('migrations/20261204122349_pend26_aparelhos_parados.sql');
const REVERTER=ler('operacoes/fase-final/pend26_aparelhos_parados-reversao.sql');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

async function banco(){
 const db=new PGlite();
 await db.exec(`create role authenticated;create role anon;create role service_role;create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;create table profiles(id uuid primary key,tipo text,ativo boolean);grant select on profiles to authenticated;alter table profiles enable row level security;create policy proprio on profiles for select to authenticated using(id=auth.uid());`);
 await db.query('insert into profiles values($1,$2,true),($3,$4,true),($5,$6,true),($7,$8,false)',[id(1),'Topografia',id(2),'Comercial',id(3),'Diretor Técnico',id(4),'Administrador']);
 await db.exec(BASE);
 const login=async n=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);await db.exec('set role authenticated');};
 const admin=async(sql,p)=>{await db.exec('reset role');return p?db.query(sql,p):(await db.exec(sql)).at(-1);};
 // Relato de um aparelho com o último contato forçado (o validador põe a hora do servidor).
 const relato=async(u,inst,horas,resumo=[{estado:'pendente_local',modulo:'arquivos',codigo:'SEM_ERRO',quantidade:5}])=>{
  await admin('insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo) values($1,$2,$3,$4) on conflict(usuario_id,instalacao_id) do update set resumo=excluded.resumo',[id(u),id(inst),'v-teste',JSON.stringify(resumo)]);
  await admin('alter table integracao_sincronizacao_dispositivos disable trigger validar_diagnostico');
  await admin(`update integracao_sincronizacao_dispositivos set ultimo_contato=now()-make_interval(hours=>$3) where usuario_id=$1 and instalacao_id=$2`,[id(u),id(inst),horas]);
  await admin('alter table integracao_sincronizacao_dispositivos enable trigger validar_diagnostico');
 };
 return {db,login,admin,relato};
}

test('PEND-26 SQL: antes de aplicar, o relato com ambiente é recusado (o aplicativo reenvia sem ele)',async()=>{
 const {db,login}=await banco();
 try{
  await login(1);
  await assert.rejects(db.query(`insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo,ambiente) values($1,$2,'v','[]','{}')`,[id(1),id(10)]),/column "ambiente"/);
 }finally{await db.close();}
});

test('PEND-26 SQL: ambiente só com chaves e tipos permitidos; relato antigo sem ambiente segue aceito',async()=>{
 const {db,login,admin}=await banco();
 try{
  await admin(APLICAR);await admin(APLICAR); // reexecutável
  await login(1);
  const salvar=(ambiente,inst=10)=>db.query(`insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo,ambiente) values($1,$2,'v','[]',$3)
   on conflict(usuario_id,instalacao_id) do update set ambiente=excluded.ambiente`,[id(1),id(inst),ambiente===undefined?null:JSON.stringify(ambiente)]);
  const bom={pendenciaMaisAntiga:'2026-11-20T10:00:00.000Z',raizes:2,dependentes:40,plataforma:'android',navegador:'chrome',instalado:true,persistente:false,discoUsadoMb:120,discoCotaMb:5000};
  await salvar(bom);await salvar({...bom,persistente:null,discoUsadoMb:null,pendenciaMaisAntiga:null});await salvar(undefined,11);await salvar(null,12);
  await db.query(`insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo) values($1,$2,'v','[]')`,[id(1),id(13)]);
  for(const ruim of [{...bom,cpf:'1'},{...bom,plataforma:'Android do Fulano'},{...bom,navegador:1},{...bom,raizes:-1},{...bom,raizes:'2'},{...bom,instalado:'sim'},
   {...bom,pendenciaMaisAntiga:'ontem'},[],'texto',{...bom,discoUsadoMb:1.5}])
   await assert.rejects(salvar(ruim,20),e=>e.code==='22023'&&/Ambiente inválido/.test(e.message));
  // O resto do relato continua validado pelo gatilho de sempre.
  await assert.rejects(db.query(`insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo,ambiente) values($1,$2,'v','[{"cpf":"x"}]','{}')`,[id(1),id(21)]),/Resumo/);
  const r=(await db.query('select instalacao_id,ambiente from integracao_sincronizacao_dispositivos order by instalacao_id')).rows;
  assert.deepEqual(r.map(x=>x.ambiente===null),[false,true,true,true]);
 }finally{await db.close();}
});

test('PEND-26 SQL: descarte pelo dono ou pela Diretoria, só de aparelho parado, com registro imutável',async()=>{
 const {db,login,admin,relato}=await banco();
 try{
  await admin(APLICAR);
  await relato(1,10,72);await relato(1,11,2);await relato(2,20,96);
  const descartar=(alvoU,alvoI,motivo=null)=>db.query('insert into integracao_sincronizacao_descartes(usuario_id,instalacao_id,motivo) values($1,$2,$3)',[id(alvoU),id(alvoI),motivo]);
  await login(1);
  await descartar(1,10,'celular perdido');
  await assert.rejects(descartar(1,11),e=>e.code==='22023'&&/contato recente/.test(e.message),'aparelho com contato nas últimas 48 h');
  await assert.rejects(descartar(2,20),e=>e.code==='42501','outra conta, sem ser Diretoria: a linha nem é visível');
  await assert.rejects(descartar(1,99),e=>e.code==='42501');
  await assert.rejects(db.query('insert into integracao_sincronizacao_descartes(usuario_id,instalacao_id,descartado_por) values($1,$2,$3)',[id(1),id(10),id(3)]),/permission denied/,'quem descarta é sempre o banco que diz');
  await assert.rejects(descartar(1,10,''),/check/);
  const [d]=(await db.query('select * from integracao_sincronizacao_descartes')).rows;
  assert.equal(d.descartado_por,id(1));assert.equal(d.motivo,'celular perdido');assert.equal(d.pendencias_no_ultimo_relato,5);assert.equal(d.versao_aparelho,'v-teste');
  assert.ok(d.ultimo_contato_aparelho<d.descartado_em);
  await assert.rejects(db.query('update integracao_sincronizacao_descartes set motivo=$1',['x']),/permission denied/);
  await assert.rejects(db.query('delete from integracao_sincronizacao_descartes'),/permission denied/);
  await login(2);assert.equal((await db.query('select * from integracao_sincronizacao_descartes')).rows.length,0,'outra conta não lê o descarte');
  await login(3);await descartar(2,20);assert.equal((await db.query('select * from integracao_sincronizacao_descartes')).rows.length,2,'Diretoria descarta e lê todos');
  await login(4);await assert.rejects(descartar(1,10),/row-level security|42501|indisponível/);
  await db.exec('reset role;set role anon');await assert.rejects(db.query('select * from integracao_sincronizacao_descartes'),/permission denied/);
  await db.exec('reset role;set role service_role');await assert.rejects(db.query('delete from integracao_sincronizacao_descartes'),/permission denied/);
 }finally{await db.close();}
});

test('PEND-26 SQL: a reversão devolve o banco ao estado de hoje',async()=>{
 const {db,admin}=await banco();
 try{
  await admin(APLICAR);await admin(REVERTER);await admin(REVERTER);
  const r=(await admin(`select (select count(*) from information_schema.columns where table_name='integracao_sincronizacao_dispositivos' and column_name='ambiente')::int coluna,
   to_regclass('public.integracao_sincronizacao_descartes')::text tabela,
   (select count(*) from pg_trigger where tgname in ('validar_ambiente_diagnostico','registrar_descarte'))::int gatilhos,
   (select count(*) from pg_trigger where tgname='validar_diagnostico')::int validador`)).rows[0];
  assert.deepEqual(r,{coluna:0,tabela:null,gatilhos:0,validador:1});
 }finally{await db.close();}
});
