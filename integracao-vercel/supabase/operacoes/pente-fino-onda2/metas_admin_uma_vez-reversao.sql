-- Reversão de 20261129180200_metas_admin_uma_vez.sql (BD-M4). Restaura a expressão lida
-- de pg_policies em produção em 29/11/2026. Não toca em dados.

begin;

alter policy erp_admin_full_access on public.metas
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_setores
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_responsaveis
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_checklist
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_comentarios
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_historico
  using (is_erp_admin()) with check (is_erp_admin());
alter policy erp_admin_full_access on public.meta_arquivos
  using (is_erp_admin()) with check (is_erp_admin());

commit;
