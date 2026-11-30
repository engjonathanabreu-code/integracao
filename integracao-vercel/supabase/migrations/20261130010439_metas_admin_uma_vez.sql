-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130010439).
-- BD-M4 (pente fino, onda 2): a regra erp_admin_full_access das tabelas de Metas passa a
-- avaliar is_erp_admin() uma vez por consulta. APLICADA em 30/11/2026.
--
-- A correção de 24/11 (20261124120000_rls_desempenho_sincronizacao.sql) não incluiu esta
-- regra do ERP: is_erp_admin() ainda é chamada para cada linha lida ou gravada. Com
-- (select is_erp_admin()) o resultado é o mesmo e vira um InitPlan. Só a forma muda.
-- Idempotente. Reversão: metas_admin_uma_vez-reversao.sql (mesma pasta).

begin;

alter policy erp_admin_full_access on public.metas
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_setores
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_responsaveis
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_checklist
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_comentarios
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_historico
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));
alter policy erp_admin_full_access on public.meta_arquivos
  using ((select public.is_erp_admin())) with check ((select public.is_erp_admin()));

commit;
