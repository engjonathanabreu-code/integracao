-- Estado de produção em 29/11/2026 (lido de pg_policies e pg_proc, sem dados): funções
-- e políticas de LEITURA (SELECT e ALL) de planos_trabalho, etapas_plano,
-- etapa_responsaveis e entregaveis. Políticas de escrita não entram: BD-M1 não as altera.
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as
 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
grant usage on schema auth to authenticated,anon;
create table public.profiles(id uuid primary key,tipo text,setor text,ativo bool,updated_at timestamptz default '2026-11-01');
grant select on public.profiles to authenticated;
create schema integracao_atribuicoes_privado;
grant usage on schema integracao_atribuicoes_privado to authenticated;
create table integracao_atribuicoes_privado.contratos(usuario_id uuid primary key,revisao_perfil text,regras jsonb);
create table public.planos_trabalho(id uuid primary key,titulo text,created_by uuid);
create table public.etapas_plano(id uuid primary key,plano_id uuid not null references public.planos_trabalho(id) on delete cascade,titulo text);
create table public.etapa_responsaveis(etapa_id uuid not null references public.etapas_plano(id) on delete cascade,usuario_id uuid not null references public.profiles(id),primary key(etapa_id,usuario_id));
create table public.entregaveis(id uuid primary key,etapa_id uuid not null references public.etapas_plano(id) on delete cascade,titulo text);
grant select,insert,update,delete on public.planos_trabalho,public.etapas_plano,public.etapa_responsaveis,public.entregaveis to authenticated;

CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.tipo = 'Administrador' and p.ativo = true);
$function$;
CREATE FUNCTION public.is_erp_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.ativo is true and lower(trim(p.tipo)) = lower('Administrador'));
$function$;
CREATE FUNCTION public.is_tech_director() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.tipo = 'Diretor Técnico' and p.ativo = true);
$function$;
CREATE FUNCTION public.is_projects_director() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and lower(trim(p.tipo)) in ('diretor de projetos','diretor de projeto') and p.ativo = true);
$function$;
CREATE FUNCTION public.is_comercial() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.tipo = 'Comercial' and p.ativo = true);
$function$;
CREATE FUNCTION public.can_manage_core() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select public.is_admin() or public.is_comercial();
$function$;
CREATE FUNCTION public.can_access_plan(p_plano_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select public.is_admin() or public.is_tech_director() or public.is_projects_director() or exists (
    select 1 from public.etapas_plano ep
    join public.etapa_responsaveis er on er.etapa_id = ep.id
    join public.profiles p on p.id = er.usuario_id
    where ep.plano_id = p_plano_id and er.usuario_id = (select auth.uid()) and p.ativo = true);
$function$;
CREATE FUNCTION integracao_atribuicoes_privado.escolha(recurso text, acao text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
declare c integracao_atribuicoes_privado.contratos;p public.profiles;
begin
 select * into c from integracao_atribuicoes_privado.contratos where usuario_id=auth.uid();
 if not found then return null;end if;
 select * into p from public.profiles where id=auth.uid();
 if not found or p.ativo is not true then return false;end if;
 if md5(row(p.id,p.tipo,p.setor,p.ativo,p.updated_at)::text)<>c.revisao_perfil then return false;end if;
 return (c.regras#>>array[recurso,acao])::boolean;
end $function$;
CREATE FUNCTION integracao_atribuicoes_privado.escopo_plano(plano uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
 select exists(select 1 from public.profiles where id=auth.uid() and ativo) and
 (public.can_access_plan(plano) or (integracao_atribuicoes_privado.escolha('planos','criar') is true and exists(select 1 from public.planos_trabalho where id=plano and created_by=auth.uid())))
$function$;

alter table public.planos_trabalho enable row level security;
alter table public.etapas_plano enable row level security;
alter table public.etapa_responsaveis enable row level security;
alter table public.entregaveis enable row level security;
alter table public.profiles enable row level security;
create policy ler_todos on public.profiles for select to authenticated using (true);

create policy atribuicoes_plano_proprio on public.planos_trabalho for select to authenticated
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (created_by = auth.uid()));
create policy erp_admin_full_access on public.planos_trabalho for all to authenticated using (is_erp_admin()) with check (is_erp_admin());
create policy integracao_diretoria_projetos on public.planos_trabalho for all to authenticated
  using (( SELECT is_projects_director() AS is_projects_director)) with check (( SELECT is_projects_director() AS is_projects_director));
create policy integracao_financeiro_operar on public.planos_trabalho for all to authenticated
  using (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo AND ((lower(TRIM(BOTH FROM p.tipo)) = 'financeiro'::text) OR (lower(TRIM(BOTH FROM COALESCE(p.setor, ''::text))) = 'financeiro'::text)))));
create policy planos_admin_all on public.planos_trabalho for all to authenticated using (can_manage_core()) with check (can_manage_core());
create policy planos_responsavel_select on public.planos_trabalho for select to authenticated using (can_access_plan(id));

create policy atribuicoes_etapa_ler on public.etapas_plano for select to authenticated
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND integracao_atribuicoes_privado.escopo_plano(plano_id));
create policy erp_admin_full_access on public.etapas_plano for all to authenticated using (is_erp_admin()) with check (is_erp_admin());
create policy etapas_plano_admin_all on public.etapas_plano for all to authenticated using (can_manage_core()) with check (can_manage_core());
create policy etapas_plano_responsavel_select on public.etapas_plano for select to authenticated using (can_access_plan(plano_id));
create policy integracao_diretoria_projetos on public.etapas_plano for all to authenticated
  using (( SELECT is_projects_director() AS is_projects_director)) with check (( SELECT is_projects_director() AS is_projects_director));

create policy atribuicoes_plano_ler on public.etapa_responsaveis for select to authenticated
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (EXISTS ( SELECT 1 FROM etapas_plano e WHERE ((e.id = etapa_responsaveis.etapa_id) AND integracao_atribuicoes_privado.escopo_plano(e.plano_id)))));
create policy erp_admin_full_access on public.etapa_responsaveis for all to authenticated using (is_erp_admin()) with check (is_erp_admin());
create policy responsaveis_admin_all on public.etapa_responsaveis for all to authenticated using (can_manage_core()) with check (can_manage_core());
create policy responsaveis_plan_select on public.etapa_responsaveis for select to authenticated
  using (EXISTS ( SELECT 1 FROM etapas_plano ep WHERE ((ep.id = etapa_responsaveis.etapa_id) AND can_access_plan(ep.plano_id))));

create policy atribuicoes_plano_ler on public.entregaveis for select to authenticated
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (EXISTS ( SELECT 1 FROM etapas_plano e WHERE ((e.id = entregaveis.etapa_id) AND integracao_atribuicoes_privado.escopo_plano(e.plano_id)))));
create policy entregaveis_admin_all on public.entregaveis for all to authenticated using (can_manage_core()) with check (can_manage_core());
create policy entregaveis_plan_select on public.entregaveis for select to authenticated
  using (EXISTS ( SELECT 1 FROM etapas_plano ep WHERE ((ep.id = entregaveis.etapa_id) AND can_access_plan(ep.plano_id))));
create policy erp_admin_full_access on public.entregaveis for all to authenticated using (is_erp_admin()) with check (is_erp_admin());
create policy integracao_diretoria_projetos on public.etapa_responsaveis for all to authenticated
  using (( SELECT is_projects_director() AS is_projects_director)) with check (( SELECT is_projects_director() AS is_projects_director));
create policy integracao_financeiro_operar on public.etapa_responsaveis for all to authenticated
  using (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo AND ((lower(TRIM(BOTH FROM p.tipo)) = 'financeiro'::text) OR (lower(TRIM(BOTH FROM COALESCE(p.setor, ''::text))) = 'financeiro'::text)))));
create policy integracao_financeiro_operar on public.etapas_plano for all to authenticated
  using (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo AND ((lower(TRIM(BOTH FROM p.tipo)) = 'financeiro'::text) OR (lower(TRIM(BOTH FROM COALESCE(p.setor, ''::text))) = 'financeiro'::text)))));
create policy integracao_financeiro_operar on public.entregaveis for all to authenticated
  using (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo AND ((lower(TRIM(BOTH FROM p.tipo)) = 'financeiro'::text) OR (lower(TRIM(BOTH FROM COALESCE(p.setor, ''::text))) = 'financeiro'::text)))));
