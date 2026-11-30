-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130010429).
-- BD-M1 (pente fino, onda 2): desempenho das políticas de LEITURA de Planos, Etapas,
-- Responsáveis de etapa e Entregáveis. APLICADA em 30/11/2026.
--
-- Mesma correção aplicada em Metas em 24/11/2026
-- (supabase/migrations/20261124120000_rls_desempenho_sincronizacao.sql): o papel do
-- usuário é avaliado uma vez por consulta, (select f()), e o conjunto de planos/etapas
-- que o usuário alcança é calculado uma vez, em vez de can_access_plan(),
-- escopo_plano() e is_erp_admin()/can_manage_core() chamadas linha a linha.
--
-- A visibilidade é a mesma de antes (conferida em PGlite por
-- tests/planos-leitura-desempenho-sql.test.js, perfil a perfil):
--   can_access_plan(x)  = gerência (Administrador, Diretor Técnico, Diretor de Projetos)
--                         ou x é plano de uma etapa em que o usuário ativo é responsável;
--   escopo_plano(x)     = can_access_plan(x) ou (atribuição planos/criar e x criado por ele).
--   O "perfil ativo" de escopo_plano já é exigido por cada um desses ramos.
-- Nas tabelas filhas, o EXISTS em etapas_plano (sob a RLS de etapas_plano) é trocado por
-- um conjunto de etapas: a etapa sempre existe (chave estrangeira) e a regra de leitura
-- de etapas_plano é implicada pelas mesmas condições.
--
-- Políticas de escrita (INSERT/UPDATE/DELETE) não mudam.
-- Idempotente. Reversão: planos_leitura_desempenho-reversao.sql (mesma pasta).

begin;

-- Gerência de planos: o mesmo prefixo de can_access_plan().
create or replace function integracao_atribuicoes_privado.planos_gerencia()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.is_tech_director() or public.is_projects_director();
$$;

-- Planos com etapa em que o usuário (ativo) é responsável: o EXISTS de can_access_plan().
create or replace function integracao_atribuicoes_privado.planos_responsavel()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct ep.plano_id from public.etapas_plano ep
  join public.etapa_responsaveis er on er.etapa_id = ep.id
  join public.profiles p on p.id = er.usuario_id
  where er.usuario_id = (select auth.uid()) and p.ativo = true;
$$;

-- Planos criados pelo usuário: o segundo ramo de escopo_plano().
create or replace function integracao_atribuicoes_privado.planos_criados()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select pt.id from public.planos_trabalho pt where pt.created_by = (select auth.uid());
$$;

-- Etapas desses mesmos conjuntos, para responsáveis e entregáveis.
create or replace function integracao_atribuicoes_privado.etapas_responsavel()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select ep.id from public.etapas_plano ep
  where ep.plano_id in (select integracao_atribuicoes_privado.planos_responsavel());
$$;

create or replace function integracao_atribuicoes_privado.etapas_criador()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select ep.id from public.etapas_plano ep
  join public.planos_trabalho pt on pt.id = ep.plano_id
  where pt.created_by = (select auth.uid());
$$;

revoke execute on function integracao_atribuicoes_privado.planos_gerencia() from public, anon;
revoke execute on function integracao_atribuicoes_privado.planos_responsavel() from public, anon;
revoke execute on function integracao_atribuicoes_privado.planos_criados() from public, anon;
revoke execute on function integracao_atribuicoes_privado.etapas_responsavel() from public, anon;
revoke execute on function integracao_atribuicoes_privado.etapas_criador() from public, anon;
grant execute on function integracao_atribuicoes_privado.planos_gerencia() to authenticated;
grant execute on function integracao_atribuicoes_privado.planos_responsavel() to authenticated;
grant execute on function integracao_atribuicoes_privado.planos_criados() to authenticated;
grant execute on function integracao_atribuicoes_privado.etapas_responsavel() to authenticated;
grant execute on function integracao_atribuicoes_privado.etapas_criador() to authenticated;

-- planos_trabalho
alter policy atribuicoes_plano_proprio on public.planos_trabalho
  using ((select integracao_atribuicoes_privado.escolha('planos', 'ler')) is true
    and created_by = (select auth.uid()));
alter policy planos_responsavel_select on public.planos_trabalho
  using ((select integracao_atribuicoes_privado.planos_gerencia())
    or id in (select integracao_atribuicoes_privado.planos_responsavel()));
alter policy erp_admin_full_access on public.planos_trabalho
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy planos_admin_all on public.planos_trabalho
  using ((select public.can_manage_core())) with check ((select public.can_manage_core()));

-- etapas_plano
alter policy atribuicoes_etapa_ler on public.etapas_plano
  using ((select integracao_atribuicoes_privado.escolha('planos', 'ler')) is true
    and ((select integracao_atribuicoes_privado.planos_gerencia())
      or plano_id in (select integracao_atribuicoes_privado.planos_responsavel())
      or ((select integracao_atribuicoes_privado.escolha('planos', 'criar')) is true
        and plano_id in (select integracao_atribuicoes_privado.planos_criados()))));
alter policy etapas_plano_responsavel_select on public.etapas_plano
  using ((select integracao_atribuicoes_privado.planos_gerencia())
    or plano_id in (select integracao_atribuicoes_privado.planos_responsavel()));
alter policy erp_admin_full_access on public.etapas_plano
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy etapas_plano_admin_all on public.etapas_plano
  using ((select public.can_manage_core())) with check ((select public.can_manage_core()));

-- etapa_responsaveis
alter policy atribuicoes_plano_ler on public.etapa_responsaveis
  using ((select integracao_atribuicoes_privado.escolha('planos', 'ler')) is true
    and ((select integracao_atribuicoes_privado.planos_gerencia())
      or etapa_id in (select integracao_atribuicoes_privado.etapas_responsavel())
      or ((select integracao_atribuicoes_privado.escolha('planos', 'criar')) is true
        and etapa_id in (select integracao_atribuicoes_privado.etapas_criador()))));
alter policy responsaveis_plan_select on public.etapa_responsaveis
  using ((select integracao_atribuicoes_privado.planos_gerencia())
    or etapa_id in (select integracao_atribuicoes_privado.etapas_responsavel()));
alter policy erp_admin_full_access on public.etapa_responsaveis
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy responsaveis_admin_all on public.etapa_responsaveis
  using ((select public.can_manage_core())) with check ((select public.can_manage_core()));

-- entregaveis
alter policy atribuicoes_plano_ler on public.entregaveis
  using ((select integracao_atribuicoes_privado.escolha('planos', 'ler')) is true
    and ((select integracao_atribuicoes_privado.planos_gerencia())
      or etapa_id in (select integracao_atribuicoes_privado.etapas_responsavel())
      or ((select integracao_atribuicoes_privado.escolha('planos', 'criar')) is true
        and etapa_id in (select integracao_atribuicoes_privado.etapas_criador()))));
alter policy entregaveis_plan_select on public.entregaveis
  using ((select integracao_atribuicoes_privado.planos_gerencia())
    or etapa_id in (select integracao_atribuicoes_privado.etapas_responsavel()));
alter policy erp_admin_full_access on public.entregaveis
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy entregaveis_admin_all on public.entregaveis
  using ((select public.can_manage_core())) with check ((select public.can_manage_core()));

commit;
