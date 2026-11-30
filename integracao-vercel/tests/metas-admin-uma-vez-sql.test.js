import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const id=(n)=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const pasta='supabase/operacoes/pente-fino-onda2/';
const tabelas=['metas','meta_setores','meta_responsaveis','meta_checklist','meta_comentarios','meta_historico','meta_arquivos'];

test('BD-M4: erp_admin_full_access de Metas avalia is_erp_admin uma vez e mantém o acesso do administrador',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`create role anon; create role authenticated; create schema auth;
   create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
   grant usage on schema auth to authenticated;
   create table public.profiles(id uuid primary key,tipo text,ativo bool);grant select on public.profiles to authenticated;
   CREATE FUNCTION public.is_erp_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.ativo is true and lower(trim(p.tipo)) = lower('Administrador')); $f$;
   insert into profiles values('${id(1)}','Administrador',true),('${id(2)}','Projetos',true),('${id(3)}','Administrador',false);`);
  for(const t of tabelas)await pg.exec(`create table public.${t}(id int primary key);insert into public.${t} values(1),(2);
   grant select,insert,update,delete on public.${t} to authenticated;alter table public.${t} enable row level security;
   create policy erp_admin_full_access on public.${t} for all to authenticated using (is_erp_admin()) with check (is_erp_admin());`);
  const acesso=async()=>{const r={};for(const n of [1,2,3]){await pg.exec(`reset role;set role authenticated;set request.jwt.claim.sub='${id(n)}';`);
   r[n]=[];for(const t of tabelas){const lidas=(await pg.query(`select count(*)::int n from ${t}`)).rows[0].n;
    const gravou=await pg.query(`insert into ${t} values(${10+n})`).then(()=>true,()=>false);r[n].push([t,lidas,gravou]);}}
   await pg.exec('reset role');for(const t of tabelas)await pg.exec(`delete from ${t} where id>2`);return r;};
  const politicas=()=>pg.query(`select tablename,qual,with_check from pg_policies where policyname='erp_admin_full_access' order by 1`).then(r=>r.rows);
  const antes=await acesso(),politicasAntes=await politicas();
  assert.ok(antes[1].every(([,n,g])=>n===2&&g));assert.ok(antes[2].every(([,n,g])=>n===0&&!g));assert.ok(antes[3].every(([,n,g])=>n===0&&!g));
  await pg.exec(await ler('supabase/migrations/20261130010439_metas_admin_uma_vez.sql'));
  assert.deepEqual(await acesso(),antes);
  for(const p of await politicas()){assert.match(p.qual,/SELECT is_erp_admin\(\)/);assert.match(p.with_check,/SELECT is_erp_admin\(\)/);}
  await pg.exec(await ler(pasta+'metas_admin_uma_vez-reversao.sql'));
  assert.deepEqual(await acesso(),antes);
  assert.deepEqual(await politicas(),politicasAntes);
 }finally{await pg.close();}
});
