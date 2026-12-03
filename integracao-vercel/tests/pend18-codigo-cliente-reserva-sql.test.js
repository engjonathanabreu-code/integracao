// PEND-18 (banco): reserva do número do cliente no servidor, por remessa.
// SQL aplicado em 02/12/2026: supabase/migrations/20261202193443_codigo_cliente_reserva.sql.
// O gatilho proteger_codigo repete a definição de produção (pg_get_functiondef, 02/12/2026).
// Duas sessões = dois usuários alternando na mesma base (PGlite tem uma conexão só).
// Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// O SQL aplicado fica em supabase/migrations; a reversão continua em operacoes.
const ler=p=>readFile(new URL((/^\d{14}_/.test(p)?'../supabase/migrations/':'../supabase/operacoes/pendencias-20261130/')+p,import.meta.url),'utf8');
const U=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [ANA,BIA,INATIVO]=[1,2,3];
const [MUN_A,MUN_B]=[U(901),U(902)];
const [REM_A4,REM_A5,REM_B1,REM_INATIVA]=[U(801),U(802),U(803),U(804)];
const base=`create role anon; create role authenticated; create role service_role;
 create schema auth; create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;
 create schema integracao_projetos_privado; grant usage on schema integracao_projetos_privado to authenticated;
 create table public.profiles(id uuid primary key,ativo boolean not null default true);
 create table public.fin_receb_remessas(id uuid primary key default gen_random_uuid(),municipio_id uuid not null,codigo text not null,ativo boolean not null default true);
 create table public.fin_receb_clientes(id uuid primary key default gen_random_uuid(),municipio_id uuid not null,remessa_id uuid,codigo text,nome text not null default 'Fictício');
 CREATE OR REPLACE FUNCTION integracao_projetos_privado.proteger_codigo()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
 AS $function$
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
 create trigger projetos_codigo before insert or update on public.fin_receb_clientes for each row execute function integracao_projetos_privado.proteger_codigo();
 alter table public.fin_receb_clientes enable row level security;
 create policy ler on public.fin_receb_clientes for select to authenticated using(true);
 create policy gravar on public.fin_receb_clientes for insert to authenticated with check(true);
 grant select,insert on public.fin_receb_clientes to authenticated;
 insert into public.profiles values('${U(ANA)}',true),('${U(BIA)}',true),('${U(INATIVO)}',false);
 insert into public.fin_receb_remessas(id,municipio_id,codigo,ativo) values
  ('${REM_A4}','${MUN_A}','ILH04',true),('${REM_A5}','${MUN_A}','ILH05',true),('${REM_B1}','${MUN_B}','ABC01',true),('${REM_INATIVA}','${MUN_A}','ILH09',false);
 -- Remessa ILH04 com códigos de 4 dígitos (como a maioria em produção) e um de 3.
 insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo) values
  ('${MUN_A}','${REM_A4}','ILH04_0096'),('${MUN_A}','${REM_A4}','ILH04_0097'),('${MUN_A}','${REM_A4}',' ilh04_095'),
  ('${MUN_A}','${REM_A4}',null),('${MUN_A}','${REM_A4}','CODIGO-ANTIGO'),
  -- Mesmo prefixo, em outra remessa: o código ILH04_099 já está ocupado.
  ('${MUN_A}','${REM_A5}','ILH04_099');`;

async function banco(){
 const db=new PGlite();
 await db.exec(base);
 const sql=await ler('20261202193443_codigo_cliente_reserva.sql');
 await db.exec(sql);
 const ator=n=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${n?U(n):''}',false);${n?' set role authenticated;':''}`);
 const reservar=async(n,pedido,remessa,{prefixo='ILH04_',largura=3,minimo=null}={})=>{
  await ator(n);
  return (await db.query('select public.integracao_cliente_reservar_numero($1,$2,$3,$4,$5) r',[pedido,remessa,prefixo,largura,minimo])).rows[0].r;
 };
 return {db,sql,ator,reservar};
}
const recusa=(codigo,texto)=>e=>e.code===codigo&&(!texto||texto.test(e.message));

test('PEND-18: duas sessões na mesma remessa recebem números diferentes; o mesmo pedido devolve a mesma reserva',async()=>{
 const {db,reservar}=await banco();
 try{
  // Maior número gravado na remessa: 97 (ILH04_0097). 98 está livre; 99 está ocupado em outra remessa.
  const a=await reservar(ANA,U(1001),REM_A4),b=await reservar(BIA,U(1002),REM_A4);
  assert.deepEqual([a.numero,a.codigo,a.municipio_id,a.remessa_id],[98,'ILH04_098',MUN_A,REM_A4]);
  assert.deepEqual([b.numero,b.codigo],[100,'ILH04_100'],'99 pulado: o código ILH04_099 já pertence a outro cliente');
  // Reenvio depois de resposta perdida: mesma reserva, nada novo.
  assert.deepEqual(await reservar(ANA,U(1001),REM_A4),a);
  const c=await reservar(ANA,U(1003),REM_A4);
  assert.equal(c.numero,101);
  // O mesmo pedido por outro usuário ou para outra remessa é recusado.
  await assert.rejects(reservar(BIA,U(1001),REM_A4),recusa('42501',/Pedido de reserva inválido/));
  await assert.rejects(reservar(ANA,U(1001),REM_A5),recusa('42501',/Pedido de reserva inválido/));
  // As duas fichas gravam com os números reservados; o gatilho continua barrando repetido.
  await reservar(ANA,U(1004),REM_B1,{prefixo:'ABC01_'});
  await db.exec(`insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo) values('${MUN_A}','${REM_A4}','${a.codigo}'),('${MUN_A}','${REM_A4}','${b.codigo}')`);
  await assert.rejects(db.exec(`insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo) values('${MUN_A}','${REM_A4}','ilh04_098')`),recusa('23505'));
  // Depois de gravados, o próximo segue a sequência (não reaproveita 98 a 101).
  assert.equal((await reservar(BIA,U(1005),REM_A4)).numero,102);
  // Outra remessa tem sequência própria.
  const outra=await reservar(BIA,U(1006),REM_B1,{prefixo:'ABC01_'});
  assert.deepEqual([outra.numero,outra.codigo,outra.municipio_id],[2,'ABC01_002',MUN_B]);
 }finally{await db.close();}
});

test('PEND-18: número mínimo do aparelho, largura e limites',async()=>{
 const {db,reservar}=await banco();
 try{
  // O aparelho guarda, sem enviar, cadastros até o 104: pede a partir do 105.
  assert.deepEqual(await reservar(ANA,U(2001),REM_A4,{minimo:105}).then(r=>[r.numero,r.codigo]),[105,'ILH04_105']);
  // Mínimo menor que o do servidor não volta a sequência; muito acima (mais de 999) é ignorado.
  assert.equal((await reservar(ANA,U(2002),REM_A4,{minimo:3})).numero,106);
  assert.equal((await reservar(ANA,U(2003),REM_A4,{minimo:5000})).numero,107);
  // Largura: zeros à esquerda até a largura pedida; número maior não é cortado.
  assert.equal((await reservar(ANA,U(2004),REM_A4,{largura:4})).codigo,'ILH04_0108');
  assert.equal((await reservar(ANA,U(2005),REM_A4,{largura:2})).codigo,'ILH04_109');
  // Prefixo em minúsculas e com espaços nas pontas: normalizado como o gatilho.
  assert.equal((await reservar(ANA,U(2006),REM_A4,{prefixo:' ilh04_ '})).codigo,'ILH04_110');
  await assert.rejects(reservar(ANA,U(2007),REM_A4,{prefixo:'ILH 04_'}),recusa('22023'));
  await assert.rejects(reservar(ANA,U(2008),REM_A4,{prefixo:'_ILH04'}),recusa('22023'));
  await assert.rejects(reservar(ANA,U(2009),REM_A4,{prefixo:'A'.repeat(49)}),recusa('22023'));
  await assert.rejects(reservar(ANA,U(2010),REM_A4,{largura:0}),recusa('22023'));
  await assert.rejects(reservar(ANA,U(2011),REM_A4,{largura:13}),recusa('22023'));
  await assert.rejects(reservar(ANA,U(2012),REM_INATIVA,{prefixo:'ILH09_'}),recusa('22023',/Remessa/));
  await assert.rejects(reservar(ANA,U(2013),U(999),{}),recusa('22023',/Remessa/));
  await assert.rejects(reservar(ANA,null,REM_A4),recusa('22023'));
  // Sessão: sem usuário ou perfil inativo.
  await assert.rejects(reservar(INATIVO,U(2014),REM_A4),recusa('42501',/Sessão ativa/));
  await assert.rejects(reservar(0,U(2015),REM_A4),recusa('42501',/Sessão ativa/));
 }finally{await db.close();}
});

test('PEND-18: sem acesso direto às tabelas; anon não executa; aplicar duas vezes e reverter',async()=>{
 const {db,sql,ator,reservar}=await banco();
 try{
  await reservar(ANA,U(3001),REM_A4);
  await ator(ANA);
  await assert.rejects(db.query('select * from integracao_projetos_privado.clientes_reservas_numero'),/permission denied/);
  await assert.rejects(db.query('select * from integracao_projetos_privado.clientes_numeracao'),/permission denied/);
  await assert.rejects(db.query('update integracao_projetos_privado.clientes_numeracao set ultimo=1'),/permission denied/);
  await db.exec('reset role; set role anon;');
  await assert.rejects(db.query(`select public.integracao_cliente_reservar_numero('${U(3002)}','${REM_A4}','ILH04_')`),/permission denied/);
  // Idempotente: aplicar de novo não perde a reserva nem a sequência.
  await ator(0);await db.exec(sql);
  assert.equal((await reservar(ANA,U(3001),REM_A4)).numero,98);
  assert.equal((await reservar(BIA,U(3003),REM_A4)).numero,100);
  // Funções existentes não mudam: o gatilho é o mesmo de antes.
  await ator(0);
  const antes=(await db.query(`select md5(prosrc) m from pg_proc where proname='proteger_codigo'`)).rows[0].m;
  const reversao=await ler('codigo_cliente_reserva-reversao.sql');
  await db.exec(reversao);await db.exec(reversao);
  const sobra=(await db.query(`select count(*)::int n from pg_proc where proname in ('integracao_cliente_reservar_numero','reservar_numero_cliente')`)).rows[0].n
   +(await db.query(`select count(*)::int n from pg_tables where tablename in ('clientes_numeracao','clientes_reservas_numero')`)).rows[0].n;
  assert.equal(sobra,0);
  assert.equal((await db.query(`select md5(prosrc) m from pg_proc where proname='proteger_codigo'`)).rows[0].m,antes);
  assert.equal((await db.query(`select count(*)::int n from public.fin_receb_clientes`)).rows[0].n,6,'nenhum cliente muda');
 }finally{await db.close();}
});

test('PEND-18: o SQL não redefine nenhuma função existente',async()=>{
 const sql=(await ler('20261202193443_codigo_cliente_reserva.sql')).replace(/--.*$/gm,'');
 const definidas=[...sql.matchAll(/CREATE OR REPLACE FUNCTION\s+([a-z_.]+)\(/gi)].map(m=>m[1]);
 assert.deepEqual(definidas,['integracao_projetos_privado.reservar_numero_cliente','public.integracao_cliente_reservar_numero']);
 assert.doesNotMatch(sql,/\b(update|delete)\s+(from\s+)?public\./i);
 assert.doesNotMatch(sql,/\b(alter|drop)\s+(table|function|trigger)\s+(if exists\s+)?public\./i);
});
