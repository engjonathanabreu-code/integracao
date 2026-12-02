// PEND-17 (banco): CPF/CNPJ conferido só quando o documento muda. SQL preparado, não
// aplicado: supabase/operacoes/pendencias-20261130/20261202050000_cpf_cnpj_confere_so_quando_muda.sql.
// Parte da regra de 30/11 (migration 20261130011625, NOT VALID) e de proteger_codigo como
// estão em produção em 02/12/2026 (pg_get_constraintdef / pg_get_functiondef). Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {regraDaFalha,regraDoDetalhe} from '../src/diagnostico-validacao.js';

const ler=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8');
const SQL='operacoes/pendencias-20261130/20261202050000_cpf_cnpj_confere_so_quando_muda.sql';
const REVERSAO='operacoes/pendencias-20261130/cpf_cnpj_confere_so_quando_muda-reversao.sql';
const REGRA='fin_receb_clientes_cpf_cnpj_tamanho_check';
const base=`create role anon; create role authenticated; create role service_role;
 create schema integracao_projetos_privado; grant usage on schema integracao_projetos_privado to authenticated;
 create table public.fin_receb_clientes(id int primary key,nome text not null,codigo text,ativo boolean not null default true,
  numero_parcelas int,cpf_cnpj text);
 grant select,insert,update on public.fin_receb_clientes to authenticated;
 -- integracao_projetos_privado.proteger_codigo, como em produção (02/12/2026).
 CREATE OR REPLACE FUNCTION integracao_projetos_privado.proteger_codigo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
 declare codigo_normalizado text:=upper(btrim(new.codigo));
 begin
  if tg_op='UPDATE' and new.codigo is not distinct from old.codigo then return new;end if;
  if codigo_normalizado is null or codigo_normalizado='' then return new;end if;
  if codigo_normalizado !~ '^[A-Z0-9][A-Z0-9_-]{0,63}$' then raise exception 'Use até 64 letras, números, hífens ou sublinhados no código' using errcode='23514';end if;
  perform pg_advisory_xact_lock(hashtextextended('integracao-codigo:'||codigo_normalizado,0));
  if exists(select 1 from public.fin_receb_clientes c where c.id<>new.id and upper(btrim(c.codigo))=codigo_normalizado) then
   raise exception 'Este código já pertence a outro morador. Revise o código informado.' using errcode='23505';
  end if;
  return new;
 end $function$;
 revoke all on function integracao_projetos_privado.proteger_codigo() from public;
 create trigger projetos_codigo before insert or update of codigo on public.fin_receb_clientes for each row execute function integracao_projetos_privado.proteger_codigo();
 -- Clientes antigos, gravados antes da regra de 30/11: 1 e 2 fora dela, 3 vazio, 4 válido.
 insert into public.fin_receb_clientes(id,nome,codigo,cpf_cnpj) values
  (1,'Antigo Um','ABC01_001','123.456.789'),(2,'Antigo Dois','ABC01_002','1234'),(3,'Sem Documento','ABC01_003',null),(4,'Válido','ABC01_004','529.982.247-25');`;

async function banco(){
 const db=new PGlite();
 await db.exec(base);
 await db.exec(await ler('migrations/20261130011625_clientes_cpf_cnpj_tamanho.sql'));
 const como=async(papel,sql,params=[])=>{
  await db.exec(papel?`set role ${papel}`:'reset role');
  try{return await db.query(sql,params);}finally{await db.exec('reset role');}
 };
 const falha=(papel,sql,params)=>como(papel,sql,params).then(()=>null,e=>e);
 const restricao=async()=>(await db.query(`select convalidated v,pg_get_constraintdef(oid) d from pg_constraint where conname=$1`,[REGRA])).rows[0]??null;
 const gatilho=async()=>(await db.query(`select tgname from pg_trigger where tgrelid='public.fin_receb_clientes'::regclass and tgname='validar_cpf_cnpj_tamanho'`)).rows.length;
 return {db,como,falha,restricao,gatilho};
}
const comoApp=e=>({code:e.code,message:e.message,details:e.detail});

test('antes: a CHECK NOT VALID recusa mudar qualquer coluna de um cliente antigo fora da regra',async()=>{
 const {db,falha,restricao}=await banco();
 try{
  assert.equal((await restricao()).v,false,'como em produção: NOT VALID');
  for(const sql of ["update fin_receb_clientes set nome='Outro' where id=1","update fin_receb_clientes set ativo=false where id=1","update fin_receb_clientes set numero_parcelas=10 where id=2"]){
   const e=await falha('authenticated',sql);
   assert.equal(e?.code,'23514',sql);
   assert.equal(regraDaFalha(comoApp(e)).regra,REGRA);
   assert.match(e.detail,/Failing row contains/,'o DETAIL da CHECK traz a linha inteira');
  }
  assert.equal(await falha('authenticated',"update fin_receb_clientes set nome='Outro' where id=4"),null,'documento válido: passa');
 }finally{await db.close();}
});

test('depois: só confere o documento quando ele muda; a regra para documento novo continua',async()=>{
 const {db,como,falha,restricao,gatilho}=await banco();
 try{
  await db.exec(await ler(SQL));
  await db.exec(await ler(SQL));// idempotente
  assert.equal(await restricao(),null,'a CHECK saiu');
  assert.equal(await gatilho(),1);
  const acl=(await db.query(`select proacl::text a,prosecdef from pg_proc where oid='integracao_projetos_privado.conferir_cpf_cnpj_tamanho()'::regprocedure`)).rows[0];
  assert.equal(acl.prosecdef,false,'SECURITY INVOKER: a função não lê tabela nenhuma');
  assert.equal(acl.a,'{postgres=X/postgres}','só o dono executa, como proteger_codigo em produção');
  // Cliente antigo: outros campos e o mesmo documento passam, como authenticated.
  for(const sql of ["update fin_receb_clientes set nome='Outro' where id=1","update fin_receb_clientes set ativo=false,numero_parcelas=12 where id=2",
   "update fin_receb_clientes set cpf_cnpj=cpf_cnpj,nome='De novo' where id=1","update fin_receb_clientes set codigo='ABC01_101' where id=2"])
   assert.equal(await falha('authenticated',sql),null,sql);
  assert.deepEqual((await como(null,'select id,cpf_cnpj from fin_receb_clientes where id in (1,2) order by id')).rows,[{id:1,cpf_cnpj:'123.456.789'},{id:2,cpf_cnpj:'1234'}],'nenhum documento é alterado');
  // Documento novo ou alterado: mesma regra de antes, mesma recusa.
  for(const [sql,p] of [["update fin_receb_clientes set cpf_cnpj=$1 where id=1",['123.456.78']],["update fin_receb_clientes set cpf_cnpj=$1 where id=3",['1234567890']],
   ["update fin_receb_clientes set cpf_cnpj=$1 where id=4",['12.345.678/0001-9']],["insert into fin_receb_clientes(id,nome,cpf_cnpj) values(20,'Novo',$1)",['123456789012']]]){
   const e=await falha('authenticated',sql,p);
   assert.equal(e?.code,'23514',sql);
   assert.equal(e.message,`new row for relation "fin_receb_clientes" violates check constraint "${REGRA}"`,'mesmo texto da CHECK');
   assert.equal(e.constraint,REGRA);
   assert.deepEqual(JSON.parse(e.detail),{regra:REGRA,campo:'requerente.cpf'},'DETAIL com a chave, sem a linha');
   assert.equal(regraDaFalha({code:e.code,message:e.message}).regra,REGRA,'aplicativo antigo: lê pelo texto');
   assert.equal(regraDoDetalhe(comoApp(e)),REGRA,'aplicativo novo: lê pela chave');
  }
  let n=30;
  for(const v of ['529.982.247-25','52998224725','12.345.678/0001-95','12345678000195','',' ',null])
   assert.equal(await falha('authenticated','insert into fin_receb_clientes(id,nome,cpf_cnpj) values($1,$2,$3)',[n++,'Novo '+n,v]),null,String(v));
  for(const v of ['529.982.247-25','',null])assert.equal(await falha('authenticated','update fin_receb_clientes set cpf_cnpj=$1 where id=2',[v]),null,'corrigir ou apagar o antigo: '+v);
  // Ordem preservada: proteger_codigo (gatilho BEFORE) recusa antes, como antes da CHECK.
  const e=await falha('authenticated',"update fin_receb_clientes set codigo='ABC 01',cpf_cnpj='1' where id=4");
  assert.match(e?.message||'',/^Use até 64 letras/);
  // Fora da API (dono da tabela) a regra vale igual.
  assert.equal((await falha(null,"update fin_receb_clientes set cpf_cnpj='1' where id=4"))?.code,'23514');
 }finally{await db.close();}
});

test('guarda: regra diferente da de 02/12 (por exemplo validada) ou ausente sem o gatilho: nada é aplicado',async()=>{
 const {db,restricao,gatilho}=await banco();
 try{
  await db.exec(`update fin_receb_clientes set cpf_cnpj=null where id in (1,2); alter table fin_receb_clientes validate constraint ${REGRA};`);
  await assert.rejects(db.exec(await ler(SQL)),/PEND-17: a regra de CPF\/CNPJ mudou/);
  await db.exec('rollback');
  assert.equal((await restricao()).v,true,'a CHECK validada continua');
  assert.equal(await gatilho(),0);
  await db.exec(`alter table fin_receb_clientes drop constraint ${REGRA}`);
  await assert.rejects(db.exec(await ler(SQL)),/PEND-17: a regra de CPF\/CNPJ não existe/);
  await db.exec('rollback');
  assert.equal(await gatilho(),0);
 }finally{await db.close();}
});

test('reversão: volta a CHECK NOT VALID de 30/11, sem gatilho nem função, e permite validar depois da correção',async()=>{
 const {db,falha,restricao,gatilho}=await banco();
 try{
  const antes=await restricao();
  await db.exec(await ler(SQL));
  await db.exec(await ler(REVERSAO));
  await db.exec(await ler(REVERSAO));// idempotente
  assert.deepEqual(await restricao(),antes,'mesma definição, NOT VALID');
  assert.equal(await gatilho(),0);
  assert.equal((await db.query(`select to_regprocedure('integracao_projetos_privado.conferir_cpf_cnpj_tamanho()') f`)).rows[0].f,null);
  assert.equal((await falha('authenticated',"update fin_receb_clientes set nome='Outro' where id=1"))?.code,'23514','o problema de antes volta');
  // Caminho depois da correção dos documentos antigos pelo Financeiro.
  await db.exec(`update fin_receb_clientes set cpf_cnpj=null where id in (1,2); alter table fin_receb_clientes validate constraint ${REGRA};`);
  assert.equal((await restricao()).v,true);
 }finally{await db.close();}
});
