// PEND-20 (banco): setor do usuário (decisão D5). SQL preparado, não aplicado:
// supabase/migrations/20261202193520_setor_do_perfil.sql e a reversão.
// As definições de partida (políticas de profiles e de integracao_notificacoes,
// is_admin, is_erp_admin, integracao_mailing_privado.setor e
// integracao_notificacao_visivel) são as vigentes em produção em 02/12/2026, lidas com
// pg_get_functiondef e pg_policies. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {setorDoPerfilERP,SETOR_POR_TIPO_PERFIL} from '../src/permissoes.js';

// O SQL aplicado fica em supabase/migrations; a reversão continua em operacoes.
const ler=p=>readFile(new URL((/^\d{14}_/.test(p)?'../supabase/migrations/':'../supabase/operacoes/pendencias-20261130/')+p,import.meta.url),'utf8');
const U=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Perfis fictícios: tipo e setor gravado no perfil.
const PERFIS=[[1,'Administrador','Administrador'],[2,'Diretor de Projetos','Projetos'],[3,'Diretor Técnico',null],[4,'Comercial','Comercial'],
 [5,'Topografia','Projetos'],[6,'Financeiro','Financeiro'],[7,'Marketing','Marketing'],[8,'Comercial',null]];
const [ADMIN,DIR_PROJ,DIR_TEC,COMERCIAL,TOPO_PROJ,FIN,MKT]=[1,2,3,4,5,6,7];
const base=`create role anon; create role authenticated; create role service_role;
 create schema auth; create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated, anon;
 create table public.profiles(id uuid primary key,nome text not null default '',tipo text not null,setor text,ativo boolean not null default true,updated_at timestamptz not null default now());
 create function public.is_admin() returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.tipo = 'Administrador'
      and p.ativo = true
  );
$function$;
 create function public.is_erp_admin() returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.ativo is true
      and lower(trim(p.tipo)) = lower('Administrador')
  );
$function$;
 -- Simplificadas: só servem às políticas de leitura dos diretores.
 create function public.is_tech_director() returns boolean language sql stable security definer set search_path to '' as
  $$select exists(select 1 from public.profiles p where p.id=auth.uid() and p.ativo and p.tipo='Diretor Técnico')$$;
 create function public.is_projects_director() returns boolean language sql stable security definer set search_path to '' as
  $$select exists(select 1 from public.profiles p where p.id=auth.uid() and p.ativo and p.tipo in ('Diretor de Projetos','Diretor de Projeto'))$$;
 alter table public.profiles enable row level security;
 create policy erp_admin_full_access on public.profiles for all to authenticated using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
 create policy profiles_admin_all on public.profiles for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
 create policy profiles_read_self on public.profiles for select to authenticated using ((id = (select auth.uid())) and (ativo = true));
 create policy profiles_tech_director_select on public.profiles for select to public using (((select public.is_tech_director()) and (ativo = true)));
 create policy profiles_projects_director_select on public.profiles for select to authenticated using (((select public.is_projects_director()) and (ativo = true)
  and (lower(trim(both from coalesce(setor, ''::text))) = any (array['projetos'::text, 'topografia'::text, 'pós-protocolo'::text, 'pos-protocolo'::text, 'pós protocolo'::text, 'pos protocolo'::text]))));
 grant select, update on public.profiles to authenticated;
 create schema integracao_mailing_privado;
 create function integracao_mailing_privado.setor(tipo text, setor text) returns text language sql immutable set search_path to '' as $function$
 select case when tipo in ('Administrador','Diretor Técnico','Diretor de Projetos') then 'diretoria' when lower(trim(tipo))='financeiro' or lower(trim(setor))='financeiro' then 'financeiro' when tipo in ('Comercial','Atendimentos') then 'comercial' when tipo='Topografia' then 'topografia' when tipo='Projetos' then 'projeto' when tipo='Pós-protocolo' then 'posprotocolo' when tipo='Jurídico' then 'juridico' else 'consulta' end
$function$;
 revoke all on function integracao_mailing_privado.setor(text,text) from public;
 create table public.integracao_notificacoes(colecao text not null default 'notificacoes',registro_id text primary key,dados jsonb not null,criado_por uuid);
 create function public.integracao_notificacao_visivel(dados jsonb, dono uuid) returns boolean language sql stable set search_path to '' as $function$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.ativo AND (
 dono=p.id OR public.is_erp_admin() OR dados->'usuarios' ? ('erp_'||p.id::text) OR
 dados->'setores' ? CASE p.tipo WHEN 'Administrador' THEN 'diretoria' WHEN 'Diretor Técnico' THEN 'diretoria' WHEN 'Diretor de Projetos' THEN 'diretoria' WHEN 'Comercial' THEN 'comercial' WHEN 'Atendimentos' THEN 'comercial' WHEN 'Topografia' THEN 'topografia' WHEN 'Projetos' THEN 'projeto' WHEN 'Pós-protocolo' THEN 'posprotocolo' WHEN 'Jurídico' THEN 'juridico' ELSE 'consulta' END));
$function$;
 alter table public.integracao_notificacoes enable row level security;
 set search_path to public;
 create policy ler on public.integracao_notificacoes for select to authenticated using (
((( SELECT
        CASE p.tipo
            WHEN 'Administrador'::text THEN 'diretoria'::text
            WHEN 'Diretor Técnico'::text THEN 'diretoria'::text
            WHEN 'Diretor de Projetos'::text THEN 'diretoria'::text
            WHEN 'Comercial'::text THEN 'comercial'::text
            WHEN 'Atendimentos'::text THEN 'comercial'::text
            WHEN 'Topografia'::text THEN 'topografia'::text
            WHEN 'Projetos'::text THEN 'projeto'::text
            WHEN 'Pós-protocolo'::text THEN 'posprotocolo'::text
            WHEN 'Jurídico'::text THEN 'juridico'::text
            ELSE 'consulta'::text
        END AS "case"
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo)) IS NOT NULL) AND ((criado_por = ( SELECT auth.uid() AS uid)) OR ( SELECT is_erp_admin() AS is_erp_admin) OR ((dados -> 'usuarios'::text) ? ('erp_'::text || (( SELECT auth.uid() AS uid))::text)) OR ((dados -> 'setores'::text) ? ( SELECT
        CASE p.tipo
            WHEN 'Administrador'::text THEN 'diretoria'::text
            WHEN 'Diretor Técnico'::text THEN 'diretoria'::text
            WHEN 'Diretor de Projetos'::text THEN 'diretoria'::text
            WHEN 'Comercial'::text THEN 'comercial'::text
            WHEN 'Atendimentos'::text THEN 'comercial'::text
            WHEN 'Topografia'::text THEN 'topografia'::text
            WHEN 'Projetos'::text THEN 'projeto'::text
            WHEN 'Pós-protocolo'::text THEN 'posprotocolo'::text
            WHEN 'Jurídico'::text THEN 'juridico'::text
            ELSE 'consulta'::text
        END AS "case"
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo))))));
 reset search_path;
 create policy marcar on public.integracao_notificacoes for update to authenticated using (public.integracao_notificacao_visivel(dados, criado_por)) with check (public.integracao_notificacao_visivel(dados, criado_por));
 grant select, update on public.integracao_notificacoes to authenticated;
 insert into public.profiles(id,nome,tipo,setor) values ${PERFIS.map(([n,t,s])=>`('${U(n)}','Pessoa ${n}','${t}',${s===null?'null':`'${s}'`})`).join(',')};
 insert into public.integracao_notificacoes(registro_id,dados,criado_por) values
  ('aviso-topografia','{"setores":["topografia"],"usuarios":[]}','${U(ADMIN)}'),
  ('aviso-projeto','{"setores":["projeto"],"usuarios":[]}','${U(ADMIN)}'),
  ('aviso-comercial','{"setores":["comercial"],"usuarios":[]}','${U(ADMIN)}'),
  ('aviso-financeiro','{"setores":["financeiro"],"usuarios":[]}','${U(ADMIN)}'),
  ('aviso-consulta','{"setores":["consulta"],"usuarios":[]}','${U(ADMIN)}');`;

async function banco(){
 const db=new PGlite();
 await db.exec(base);
 const ator=n=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${n?U(n):''}',false);${n?' set role authenticated;':''}`);
 const avisos=async n=>{await ator(n);return (await db.query('select registro_id from public.integracao_notificacoes order by 1')).rows.map(r=>r.registro_id);};
 const marcar=async(n,id)=>{await ator(n);return (await db.query(`update public.integracao_notificacoes set dados=dados||'{"lidaPor":[]}' where registro_id=$1 returning 1`,[id])).rows.length;};
 const setorMailing=async(tipo,setor)=>{await ator(0);return (await db.query('select integracao_mailing_privado.setor($1,$2) s',[tipo,setor])).rows[0].s;};
 const exprLer=async()=>{await ator(0);await db.exec('set search_path to public');return (await db.query(`select pg_get_expr(polqual,polrelid) q, md5(pg_get_expr(polqual,polrelid)) m from pg_policy where polname='ler'`)).rows[0];};
 return {db,ator,avisos,marcar,setorMailing,exprLer};
}

test('premissa conferida no banco: só o Administrador grava profiles.setor; nenhum SQL de permissão é necessário',async()=>{
 const {db,ator}=await banco();
 const gravar=async(n,alvo,setor)=>{await ator(n);return (await db.query('update public.profiles set setor=$2 where id=$1 returning id',[U(alvo),setor])).rows.length;};
 assert.equal(await gravar(ADMIN,COMERCIAL,'Topografia'),1,'Administrador grava (profiles_admin_all / erp_admin_full_access)');
 assert.equal(await gravar(DIR_TEC,COMERCIAL,'Comercial'),0,'Diretor Técnico vê o perfil, mas não grava');
 assert.equal(await gravar(DIR_PROJ,TOPO_PROJ,'Financeiro'),0,'Diretor de Projetos vê o perfil, mas não grava');
 assert.equal(await gravar(COMERCIAL,COMERCIAL,'Financeiro'),0,'ninguém dá a si mesmo outro setor');
 await ator(0);
 assert.deepEqual((await db.query('select setor from public.profiles where id=$1',[U(COMERCIAL)])).rows[0].setor,'Topografia');
 await db.close();
});

test('o SQL aplica a mesma regra de setor do aplicativo no Mailing e nos avisos; reaplicar não muda nada; a reversão volta ao tipo',async()=>{
 const {db,ator,avisos,marcar,setorMailing,exprLer}=await banco();
 const sql=await ler('20261202193520_setor_do_perfil.sql'),reversao=await ler('setor_do_perfil-reversao.sql');
 // A política de partida desta reprodução é a mesma de produção (md5 da expressão).
 assert.equal((await exprLer()).m,'68e1447c8cb709375779d6d89deacd3d');
 // Antes: só o tipo. Topografia com setor Projetos vê avisos de topografia; Financeiro vê os de consulta.
 assert.deepEqual(await avisos(TOPO_PROJ),['aviso-topografia']);
 assert.deepEqual(await avisos(FIN),['aviso-consulta']);
 assert.equal(await setorMailing('Topografia','Projetos'),'topografia');
 await ator(0);await db.exec(sql);
 // Mesma regra do aplicativo (setorDoPerfilERP) em todas as combinações.
 const tipos=['Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto','Comercial','Atendimentos','Topografia','Projetos','Pós-protocolo','Jurídico','Financeiro','Marketing'];
 const rotulos=[null,'','Administrador','Administrativo','Marketing','Diretoria','Comercial','Atendimentos','Topografia','Projeto','Projetos','Pós-protocolo','pos protocolo','POS-PROTOCOLO','Jurídico','juridico','Financeiro',' financeiro ','Consulta'];
 for(const tipo of tipos)for(const rotulo of rotulos){
  const app=setorDoPerfilERP({tipo,setor:rotulo},SETOR_POR_TIPO_PERFIL);
  await ator(0);
  assert.equal((await db.query('select public.integracao_setor_do_perfil($1,$2) s',[tipo,rotulo])).rows[0].s,app,`${tipo}/${rotulo}`);
  assert.equal(await setorMailing(tipo,rotulo),app,`mailing ${tipo}/${rotulo}`);
 }
 // Depois: o setor do perfil vale nos avisos (ler e marcar).
 assert.deepEqual(await avisos(TOPO_PROJ),['aviso-projeto']);
 assert.deepEqual(await avisos(FIN),['aviso-financeiro']);
 assert.deepEqual(await avisos(MKT),['aviso-consulta']);
 assert.deepEqual(await avisos(COMERCIAL),['aviso-comercial']);
 assert.equal((await avisos(ADMIN)).length,5,'Administrador continua vendo tudo');
 assert.equal(await marcar(TOPO_PROJ,'aviso-projeto'),1);
 assert.equal(await marcar(TOPO_PROJ,'aviso-topografia'),0);
 // O Administrador troca o setor no Integração: Mailing e avisos acompanham.
 await ator(ADMIN);await db.query(`update public.profiles set setor='Topografia' where id=$1`,[U(TOPO_PROJ)]);
 assert.deepEqual(await avisos(TOPO_PROJ),['aviso-topografia']);
 // A função nova é só para contas autenticadas.
 await ator(0);
 assert.deepEqual((await db.query(`select has_function_privilege('anon','public.integracao_setor_do_perfil(text,text)','execute') a,
  has_function_privilege('authenticated','public.integracao_setor_do_perfil(text,text)','execute') b`)).rows[0],{a:false,b:true});
 // Reaplicar: a guarda reconhece a definição desta frente.
 const depois=await exprLer();
 assert.match(depois.q,/integracao_setor_do_perfil/);
 await db.exec(sql);
 assert.equal((await exprLer()).m,depois.m);
 // Reversão: volta ao tipo, remove a função e a política volta à expressão de produção.
 await db.exec(reversao);
 assert.equal((await exprLer()).m,'68e1447c8cb709375779d6d89deacd3d');
 assert.equal((await db.query(`select to_regprocedure('public.integracao_setor_do_perfil(text,text)') f`)).rows[0].f,null);
 await ator(ADMIN);await db.query(`update public.profiles set setor='Projetos' where id=$1`,[U(TOPO_PROJ)]);
 assert.deepEqual(await avisos(TOPO_PROJ),['aviso-topografia']);
 assert.deepEqual(await avisos(FIN),['aviso-consulta']);
 assert.equal(await setorMailing('Topografia','Projetos'),'topografia');
 // Reverter de novo não falha.
 await ator(0);await db.exec(reversao);
 await db.close();
});

test('a guarda não aplica nada se uma das definições mudou depois de 02/12/2026',async()=>{
 const {db,ator,setorMailing}=await banco();
 const sql=await ler('20261202193520_setor_do_perfil.sql');
 await ator(0);
 await db.exec(`create or replace function public.integracao_notificacao_visivel(dados jsonb, dono uuid) returns boolean language sql stable set search_path to '' as $$select false$$`);
 await assert.rejects(db.exec(sql),/PEND-20: public.integracao_notificacao_visivel\(jsonb,uuid\) mudou/);
 await db.exec('rollback');await ator(0);
 assert.equal((await db.query(`select to_regprocedure('public.integracao_setor_do_perfil(text,text)') f`)).rows[0].f,null,'nada foi criado');
 assert.equal(await setorMailing('Topografia','Projetos'),'topografia');
 await db.close();
});
