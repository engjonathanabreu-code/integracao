-- Reversão de 20261129180000_planos_leitura_desempenho.sql (BD-M1).
-- Restaura as expressões das políticas exatamente como lidas de pg_policies em produção
-- em 29/11/2026, antes da mudança. Não toca em dados. Políticas primeiro (dependem das
-- funções), depois as funções novas.

begin;

alter policy atribuicoes_plano_proprio on public.planos_trabalho
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (created_by = auth.uid()));
alter policy planos_responsavel_select on public.planos_trabalho
  using (can_access_plan(id));
alter policy erp_admin_full_access on public.planos_trabalho
  using (is_erp_admin()) with check (is_erp_admin());
alter policy planos_admin_all on public.planos_trabalho
  using (can_manage_core()) with check (can_manage_core());

alter policy atribuicoes_etapa_ler on public.etapas_plano
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND integracao_atribuicoes_privado.escopo_plano(plano_id));
alter policy etapas_plano_responsavel_select on public.etapas_plano
  using (can_access_plan(plano_id));
alter policy erp_admin_full_access on public.etapas_plano
  using (is_erp_admin()) with check (is_erp_admin());
alter policy etapas_plano_admin_all on public.etapas_plano
  using (can_manage_core()) with check (can_manage_core());

alter policy atribuicoes_plano_ler on public.etapa_responsaveis
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (EXISTS ( SELECT 1
   FROM etapas_plano e
  WHERE ((e.id = etapa_responsaveis.etapa_id) AND integracao_atribuicoes_privado.escopo_plano(e.plano_id)))));
alter policy responsaveis_plan_select on public.etapa_responsaveis
  using (EXISTS ( SELECT 1
   FROM etapas_plano ep
  WHERE ((ep.id = etapa_responsaveis.etapa_id) AND can_access_plan(ep.plano_id))));
alter policy erp_admin_full_access on public.etapa_responsaveis
  using (is_erp_admin()) with check (is_erp_admin());
alter policy responsaveis_admin_all on public.etapa_responsaveis
  using (can_manage_core()) with check (can_manage_core());

alter policy atribuicoes_plano_ler on public.entregaveis
  using ((integracao_atribuicoes_privado.escolha('planos'::text, 'ler'::text) IS TRUE) AND (EXISTS ( SELECT 1
   FROM etapas_plano e
  WHERE ((e.id = entregaveis.etapa_id) AND integracao_atribuicoes_privado.escopo_plano(e.plano_id)))));
alter policy entregaveis_plan_select on public.entregaveis
  using (EXISTS ( SELECT 1
   FROM etapas_plano ep
  WHERE ((ep.id = entregaveis.etapa_id) AND can_access_plan(ep.plano_id))));
alter policy erp_admin_full_access on public.entregaveis
  using (is_erp_admin()) with check (is_erp_admin());
alter policy entregaveis_admin_all on public.entregaveis
  using (can_manage_core()) with check (can_manage_core());

drop function if exists integracao_atribuicoes_privado.etapas_criador();
drop function if exists integracao_atribuicoes_privado.etapas_responsavel();
drop function if exists integracao_atribuicoes_privado.planos_criados();
drop function if exists integracao_atribuicoes_privado.planos_responsavel();
drop function if exists integracao_atribuicoes_privado.planos_gerencia();

commit;
