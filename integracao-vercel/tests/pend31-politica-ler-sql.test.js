// PEND-31: SQL preparado (não aplicado) da política "ler" com a lista de
// clientes vinda de uma função. Mesmas linhas para cada perfil, antes e depois,
// e reversão de volta ao texto original.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const sql=p=>readFile(new URL('../supabase/operacoes/fase-final/'+p,import.meta.url),'utf8');
const POLITICA='../../migrations/20261204122656_pend31_politica_ler_clientes.sql';// aplicada em 04/12/2026
const TABELAS=['integracao_arquivos','integracao_auditoria','integracao_calendario','integracao_chat','integracao_complementos','integracao_configuracoes','integracao_metas','integracao_moradores','integracao_municipios','integracao_nucleos','integracao_ordens_servico','integracao_planos','integracao_remessas','integracao_usuarios'];
const ATIVO='00000000-0000-4000-8000-000000000001',INATIVO='00000000-0000-4000-8000-000000000002',C1='00000000-0000-4000-8000-0000000000c1',C2='00000000-0000-4000-8000-0000000000c2',M1='00000000-0000-4000-8000-0000000000a1';
// Mesmo formato da política de produção (20260915131909), com menos ramos.
const LER=`(exists(select 1 from public.profiles perfil where perfil.id=(select auth.uid()) and perfil.ativo)) and case
 when referencia_tabela='integracao_config' then true
 when referencia_tabela is null then criado_por=(select auth.uid())
 when referencia_tabela='metas' then referencia_id in (select origem.id from public.metas origem)
 when referencia_tabela='fin_receb_clientes' then referencia_id in (select origem.id from public.fin_receb_clientes origem)
 else false end`;
async function preparar(){
 const pg=new PGlite();
 await pg.exec(`
  create role anon; create role authenticated;
  create schema auth; create schema integracao_crm_privado; create schema extensions;
  grant usage on schema auth,integracao_crm_privado,public to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table public.profiles(id uuid primary key,ativo boolean);
  create table public.metas(id uuid primary key);
  create table public.fin_receb_clientes(id uuid primary key,nome text);
  create table public.integracao_crm_cards(id uuid primary key,cliente_id uuid);
  insert into public.profiles values('${ATIVO}',true),('${INATIVO}',false);
  insert into public.metas values('${M1}');
  insert into public.fin_receb_clientes values('${C1}','Cliente fictício 1'),('${C2}','Cliente fictício 2');
  alter table public.profiles enable row level security; create policy ver on public.profiles for select to authenticated using (true);
  alter table public.metas enable row level security; create policy ver on public.metas for select to authenticated using (true);
  alter table public.integracao_crm_cards enable row level security; create policy ver on public.integracao_crm_cards for select to authenticated using (false);
  alter table public.fin_receb_clientes enable row level security;
  create policy integracao_financeiro_consulta on public.fin_receb_clientes for select to authenticated using (exists(select 1 from public.profiles where profiles.id=(select auth.uid()) and profiles.ativo));
  create policy integracao_crm_clientes_ler on public.fin_receb_clientes for select to authenticated using (exists(select 1 from public.integracao_crm_cards c where c.cliente_id=fin_receb_clientes.id));
  grant select on all tables in schema public to authenticated;
 `);
 for(const t of TABELAS){
  const nome=t==='integracao_complementos'?'integracao_ler':'ler';
  await pg.exec(`create table public.${t}(colecao text,registro_id text,referencia_tabela text,referencia_id uuid,criado_por uuid,primary key(colecao,registro_id));
   alter table public.${t} enable row level security;
   create policy ${nome} on public.${t} for select to authenticated using (${LER});
   grant select on public.${t} to authenticated;
   insert into public.${t} values('x','c1','fin_receb_clientes','${C1}',null),('x','c9','fin_receb_clientes','00000000-0000-4000-8000-0000000000c9',null),
    ('x','m1','metas','${M1}',null),('x','cfg','integracao_config',null,null),('x','meu',null,null,'${ATIVO}');`);
 }
 return pg;
}
async function visiveis(pg,perfil){
 const r=await pg.transaction(async tx=>{
  await tx.query(`select set_config('request.jwt.claim.sub',$1,true)`,[perfil]);
  await tx.exec('set local role authenticated');
  const linhas={};for(const t of TABELAS)linhas[t]=(await tx.query(`select registro_id from public.${t} order by 1`)).rows.map(x=>x.registro_id);
  return linhas;
 });
 return r;
}
const quals=async pg=>(await pg.query(`select tablename,policyname,qual from pg_policies where schemaname='public' and policyname in ('ler','integracao_ler') order by 1`)).rows;

test('PEND-31: mesmas linhas por perfil depois da troca; reversão volta ao texto original',async()=>{
 const pg=await preparar();
 try{
  const antes={ativo:await visiveis(pg,ATIVO),inativo:await visiveis(pg,INATIVO)},textos=await quals(pg);
  assert.deepEqual(antes.ativo.integracao_moradores,['c1','cfg','m1','meu']);
  assert.deepEqual(antes.inativo.integracao_moradores,[]);
  await pg.exec(await sql(POLITICA));
  const depois=await quals(pg);
  assert.equal(depois.length,14);
  for(const p of depois){assert.match(p.qual,/integracao_crm_privado\.clientes_ids_leitura\(\)/);assert.doesNotMatch(p.qual,/FROM fin_receb_clientes origem/);}
  assert.deepEqual(await visiveis(pg,ATIVO),antes.ativo);
  assert.deepEqual(await visiveis(pg,INATIVO),antes.inativo);
  // A função não entrega ids a quem não tem perfil ativo.
  const direto=await pg.transaction(async tx=>{await tx.query(`select set_config('request.jwt.claim.sub',$1,true)`,[INATIVO]);await tx.exec('set local role authenticated');return (await tx.query('select count(*)::int n from integracao_crm_privado.clientes_ids_leitura()')).rows[0].n;});
  assert.equal(direto,0);
  await pg.exec(await sql('pend31-politica-ler-clientes-reversao.sql'));
  assert.deepEqual(await quals(pg),textos);
  assert.equal((await pg.query(`select count(*)::int n from pg_proc where proname='clientes_ids_leitura'`)).rows[0].n,0);
  assert.deepEqual(await visiveis(pg,ATIVO),antes.ativo);
 }finally{await pg.close();}
});

test('PEND-31: não aplica se a política que dá todos os clientes ao perfil ativo mudou',async()=>{
 const pg=await preparar();
 try{
  await pg.exec(`alter policy integracao_financeiro_consulta on public.fin_receb_clientes using (false)`);
  const textos=await quals(pg);
  await assert.rejects(pg.exec(await sql(POLITICA)),/integracao_financeiro_consulta mudou/);
  await pg.exec('rollback');
  assert.deepEqual(await quals(pg),textos);
 }finally{await pg.close();}
});

test('PEND-31: SQL dos índices só remove os dois índices sem uso, fora de transação',async()=>{
 const aplicar=await sql('pend31-indices-moradores-hot.sql'),reverter=await sql('pend31-indices-moradores-hot-reversao.sql');
 const comandos=s=>s.split('\n').filter(l=>l&&!l.startsWith('--'));
 assert.deepEqual(comandos(aplicar).filter(l=>/index/i.test(l)),[
  'drop index concurrently if exists public.integracao_moradores_nucleo_idx;',
  'drop index concurrently if exists public.integracao_moradores_atualizado_idx;']);
 assert.equal(/\bbegin\b/i.test(comandos(aplicar).join('\n')),false);
 assert.equal(comandos(reverter).filter(l=>/create index concurrently/.test(l)).length,2);
});
