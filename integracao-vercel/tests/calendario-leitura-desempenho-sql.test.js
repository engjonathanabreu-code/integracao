import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const id=(n)=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const pasta='supabase/operacoes/pente-fino-onda2/';
// Definições de produção (pg_proc/pg_policies em 29/11/2026), sem dados reais.
const fixture=`
 create role anon; create role authenticated;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
 grant usage on schema auth to authenticated,anon;
 create table public.profiles(id uuid primary key,tipo text,ativo bool);
 grant select on public.profiles to authenticated;
 create table public.erp_eventos(id uuid primary key,titulo text,agenda_id uuid,created_by uuid,participantes uuid[] default '{}');
 grant select,update on public.erp_eventos to authenticated;
 create schema erp_collab_private; grant usage on schema erp_collab_private to authenticated;
 CREATE FUNCTION erp_collab_private.active_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select auth.uid() is not null and exists(select 1 from public.profiles where id=auth.uid() and ativo=true); $f$;
 CREATE FUNCTION erp_collab_private.manager() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select auth.uid() is not null and exists(select 1 from public.profiles where id=auth.uid() and ativo=true
   and tipo in ('Administrador','Diretor de Projetos','Diretor de Projeto','Jurídico','Juridico')); $f$;
 CREATE FUNCTION erp_collab_private.event_visible(i uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select erp_collab_private.active_user() and exists (select 1 from public.erp_eventos e where e.id = i
   and (erp_collab_private.manager() or e.agenda_id is not null or e.created_by = auth.uid() or auth.uid() = any(e.participantes))); $f$;
 CREATE FUNCTION erp_collab_private.integracao_gestor_calendario() RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo
  AND tipo IN ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto')); $f$;
 CREATE FUNCTION erp_collab_private.integracao_eventos() RETURNS SETOF erp_eventos LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo) THEN
   RAISE EXCEPTION 'Sessão inválida' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT e.* FROM public.erp_eventos e
  WHERE erp_collab_private.integracao_gestor_calendario() OR e.agenda_id IS NOT NULL
  OR e.created_by=auth.uid() OR auth.uid()=ANY(e.participantes);
 END $f$;
 CREATE FUNCTION public.integracao_eventos() RETURNS SETOF erp_eventos LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT * FROM erp_collab_private.integracao_eventos(); $f$;
 alter table public.erp_eventos enable row level security;
 create policy eventos_read on public.erp_eventos for select to authenticated using (erp_collab_private.event_visible(id));
 create policy integracao_gestores_ler_evento on public.erp_eventos for select to authenticated using (erp_collab_private.integracao_gestor_calendario());
 create policy integracao_gestores_editar_evento on public.erp_eventos for update to authenticated
  using (erp_collab_private.integracao_gestor_calendario()) with check (erp_collab_private.integracao_gestor_calendario());
`;
const perfis=[[1,'Administrador',true],[2,'Jurídico',true],[3,'Diretor Técnico',true],[4,'Projetos',true],[5,'Projetos',false],[6,'Consulta',true]];
async function leituras(pg){
 const r={};
 for(const [n] of perfis){
  await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(n)}';`);
  const tabela=(await pg.query('select id from erp_eventos order by id')).rows.map(x=>x.id);
  const rpc=await pg.query('select id from integracao_eventos() order by id').then(x=>x.rows.map(y=>y.id),e=>e.message);
  r[n]={tabela,rpc};
 }
 await pg.exec('reset role');return r;
}
const politicas=pg=>pg.query(`select policyname,qual,with_check from pg_policies where tablename='erp_eventos' order by 1`).then(r=>r.rows);
const corpo=pg=>pg.query(`select prosrc from pg_proc where proname='integracao_eventos' and pronamespace='erp_collab_private'::regnamespace`).then(r=>r.rows[0].prosrc);

test('BD-M3: Calendário enxerga os mesmos eventos com as funções do usuário avaliadas uma vez',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(fixture);
  for(const [n,tipo,ativo] of perfis)await pg.query('insert into profiles values($1,$2,$3)',[id(n),tipo,ativo]);
  await pg.exec(`insert into erp_eventos values
   ('${id(101)}','agenda','${id(900)}',null,'{}'),
   ('${id(102)}','criado por 4',null,'${id(4)}','{}'),
   ('${id(103)}','participa 6',null,null,'{${id(6)},${id(5)}}'),
   ('${id(104)}','privado',null,'${id(5)}','{}');`);
  const antes=await leituras(pg),politicasAntes=await politicas(pg),corpoAntes=await corpo(pg);
  assert.equal(antes[1].tabela.length,4);assert.equal(antes[2].tabela.length,4);assert.equal(antes[3].tabela.length,4);
  assert.deepEqual(antes[2].rpc,[id(101)]);// Jurídico: gestor no ERP, não no Calendário
  assert.deepEqual(antes[4].tabela,[id(101),id(102)]);assert.deepEqual(antes[6].tabela,[id(101),id(103)]);
  assert.deepEqual(antes[5].tabela,[]);assert.match(antes[5].rpc,/Sessão inválida/);

  await pg.exec(await ler('supabase/migrations/20261130010435_calendario_leitura_desempenho.sql'));
  await pg.exec(await ler('supabase/migrations/20261130010435_calendario_leitura_desempenho.sql'));
  assert.deepEqual(await leituras(pg),antes);
  const depois=await politicas(pg);
  assert.doesNotMatch(depois.find(p=>p.policyname==='eventos_read').qual,/event_visible/);
  assert.match(depois.find(p=>p.policyname==='integracao_gestores_ler_evento').qual,/SELECT erp_collab_private\.integracao_gestor_calendario\(\)/);
  assert.match(await corpo(pg),/\(SELECT erp_collab_private\.integracao_gestor_calendario\(\)\)/);

  await pg.exec(await ler(pasta+'calendario_leitura_desempenho-reversao.sql'));
  assert.deepEqual(await leituras(pg),antes);
  assert.deepEqual(await politicas(pg),politicasAntes);
  const sem=s=>s.replace(/\s+/g,' ').trim();assert.equal(sem(await corpo(pg)),sem(corpoAntes));
 }finally{await pg.close();}
});
