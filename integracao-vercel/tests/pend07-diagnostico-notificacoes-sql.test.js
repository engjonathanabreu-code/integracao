// PEND-07: SQL preparado (não aplicado) que inclui o módulo "notificacoes" no
// validador do relato dos aparelhos. Banco em memória (PGlite); nada é enviado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {resumoDiagnostico} from '../src/diagnostico-sincronizacao.js';

const ler=p=>readFileSync(new URL('../supabase/'+p,import.meta.url),'utf8');
const BASE=ler('migrations/20261111134421_diagnostico_sincronizacao_dispositivos.sql');
const APLICAR=ler('operacoes/pendencias-20261130/20261201080000_diagnostico_modulo_notificacoes.sql');
const REVERTER=ler('operacoes/pendencias-20261130/diagnostico_modulo_notificacoes-reversao.sql');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const LISTA_ANTIGA="'pontoSolicitacoes','marketingGrupos','outros')",LISTA_NOVA="'pontoSolicitacoes','marketingGrupos','notificacoes','outros')";

async function banco(){
 const db=new PGlite();
 await db.exec(`create role authenticated;create role anon;create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;create table profiles(id uuid primary key,tipo text,ativo boolean);grant select on profiles to authenticated;alter table profiles enable row level security;create policy proprio on profiles for select to authenticated using(id=auth.uid());`);
 await db.query('insert into profiles values($1,$2,true)',[id(1),'Topografia']);
 await db.exec(BASE);
 const admin=async sql=>{await db.exec('reset role');await db.exec(sql);};
 const relatar=async resumo=>{
  await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(1)]);await db.exec('set role authenticated');
  return db.query(`insert into integracao_sincronizacao_dispositivos(usuario_id,instalacao_id,versao,resumo) values($1,$2,'teste-v1',$3)
   on conflict(usuario_id,instalacao_id) do update set resumo=excluded.resumo`,[id(1),id(10),JSON.stringify(resumo)]);
 };
 const fonte=async()=>{await db.exec('reset role');return (await db.query("select p.prosrc,p.prosecdef,p.proconfig,has_function_privilege('authenticated',p.oid,'execute') as authenticated,has_function_privilege('anon',p.oid,'execute') as anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='integracao_sincronizacao_privado' and p.proname='validar'")).rows[0];};
 return {db,admin,relatar,fonte};
}
const grupo=(modulo,codigo='SEM_ERRO',estado='pendente_local')=>({estado,modulo,codigo,quantidade:1});
const recusado=e=>e.code==='22023'&&/Resumo contém campos não permitidos/.test(e.message);

test('PEND-07 SQL: antes de aplicar, o módulo notificacoes derruba o relato inteiro; por isso o aplicativo continua relatando "outros"',async()=>{
 const {db,relatar}=await banco();
 try{
  await assert.rejects(relatar([grupo('metas'),grupo('notificacoes')]),recusado);
  // O que o aplicativo desta fase relata para uma pendência de notificações passa no validador vigente.
  const doAplicativo=resumoDiagnostico([{estado:'pendente_local',original:{modulo:'notificacoes'}}]);
  assert.deepEqual(doAplicativo,[grupo('outros')]);
  await relatar(doAplicativo);
 }finally{await db.close();}
});

test('PEND-07 SQL: depois de aplicar, notificacoes é aceito; o resto do validador, as permissões e a segurança não mudam',async()=>{
 const {db,admin,relatar,fonte}=await banco();
 try{
  const antes=await fonte();
  await admin(APLICAR);
  const depois=await fonte();
  // Só a lista de módulos muda.
  assert.ok(antes.prosrc.includes(LISTA_ANTIGA));
  assert.equal(depois.prosrc,antes.prosrc.replace(LISTA_ANTIGA,LISTA_NOVA));
  assert.deepEqual([depois.prosecdef,depois.proconfig,depois.authenticated,depois.anon],[false,antes.proconfig,false,false],'continua SECURITY INVOKER, com search_path vazio e sem EXECUTE');
  await relatar([grupo('notificacoes'),grupo('outros'),grupo('metas','PT409','bloqueado_conflito')]);
  assert.deepEqual((await db.query('select resumo from integracao_sincronizacao_dispositivos')).rows[0].resumo.map(g=>g.modulo),['notificacoes','outros','metas']);
  // As demais recusas continuam: módulo desconhecido, campo a mais, código livre, estado fora da lista.
  for(const resumo of [[grupo('agendas')],[{...grupo('notificacoes'),cpf:'privado'}],[grupo('notificacoes','senha privada')],[grupo('notificacoes','SEM_ERRO','em_pausa')],[{...grupo('notificacoes'),quantidade:0}]])
   await assert.rejects(relatar(resumo),recusado,JSON.stringify(resumo));
  // Idempotente.
  await admin(APLICAR);
  assert.equal((await fonte()).prosrc,depois.prosrc);
 }finally{await db.close();}
});

test('PEND-07 SQL: os códigos novos do relato (apelidos de 5 caracteres) passam no validador vigente, antes e depois',async()=>{
 const {db,admin,relatar}=await banco();
 try{
  const novos=['SEMOP','LOCSV','MUNNE','EDINV','RECIN','RECIV','CAMLI','CAMDP','REVNE','CLIND','CARAL','STORD','STOUP','LEGAD','TLREP','PG202','42703'];
  const resumo=novos.map(codigo=>grupo('processos',codigo,'bloqueado_validacao'));
  await relatar(resumo);
  // Os códigos longos de origem continuam recusados: o apelido é necessário.
  for(const codigo of ['INTENCAO_SEM_OPERACOES','PGRST202','LEGADO_RECUSADO'])await assert.rejects(relatar([grupo('processos',codigo)]),recusado);
  await admin(APLICAR);
  await relatar(resumo);
 }finally{await db.close();}
});

test('PEND-07 SQL: a reversão devolve a definição anterior e é idempotente',async()=>{
 const {db,admin,relatar,fonte}=await banco();
 try{
  const original=(await fonte()).prosrc;
  await admin(APLICAR);await relatar([grupo('notificacoes')]);
  await admin(REVERTER);
  assert.equal((await fonte()).prosrc,original);
  assert.equal((await fonte()).authenticated,false);
  await assert.rejects(relatar([grupo('notificacoes')]),recusado);
  await relatar([grupo('outros')]);
  await admin(REVERTER);
  assert.equal((await fonte()).prosrc,original);
  // E pode ser aplicado de novo depois de revertido.
  await admin(APLICAR);await relatar([grupo('notificacoes')]);
 }finally{await db.close();}
});

test('PEND-07 SQL: para sem alterar nada se o validador em produção não for a definição conhecida',async()=>{
 const {db,admin,fonte}=await banco();
 try{
  // Outra entrega mudou a lista de módulos depois de 30/11.
  await admin((await db.query("select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='integracao_sincronizacao_privado' and p.proname='validar'")).rows[0].def.replace("'marketingGrupos','outros'","'marketingGrupos','agendas','outros'"));
  const mudada=(await fonte()).prosrc;
  assert.ok(mudada.includes("'agendas'"));
  await assert.rejects(admin(APLICAR),/a lista de módulos do validador mudou/);
  await db.exec('rollback').catch(()=>{});
  assert.equal((await fonte()).prosrc,mudada,'a função de produção não foi sobrescrita');
  // Sem a função, também para.
  await admin('drop trigger validar_diagnostico on public.integracao_sincronizacao_dispositivos;drop function integracao_sincronizacao_privado.validar()');
  await assert.rejects(admin(APLICAR),/não existe; nada foi alterado/);
 }finally{await db.close();}
});

test('PEND-07 SQL: os arquivos ficam fora de supabase/migrations e só redefinem o validador',()=>{
 for(const sql of [APLICAR,REVERTER]){
  const semComentarios=sql.split('\n').filter(l=>!l.startsWith('--')).join('\n');
  assert.match(semComentarios,/^\s*begin;/);assert.match(semComentarios,/commit;\s*$/);
  assert.equal(semComentarios.match(/create or replace function integracao_sincronizacao_privado\.validar\(\)/g)?.length,1);
  // Fora dos corpos entre $$ (o validador cita tg_op='UPDATE'), nenhum outro comando.
  assert.doesNotMatch(semComentarios.replace(/\$\$[\s\S]*?\$\$/g,''),/\b(drop|alter|grant|revoke|insert|update|delete|truncate|create (?!or replace function))/i);
 }
 assert.match(APLICAR,/PREPARADO, NÃO APLICADO/);
});
