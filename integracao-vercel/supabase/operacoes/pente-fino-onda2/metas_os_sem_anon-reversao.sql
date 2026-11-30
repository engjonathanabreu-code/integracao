-- Reversão de 20261130011322_metas_os_sem_anon.sql (BD-M5). Devolve ao papel anon
-- exatamente os privilégios lidos em produção em 29/11/2026. Não toca em dados.

begin;

grant select, insert, update, delete, truncate, references, trigger, maintain
  on table public.metas, public.meta_setores, public.meta_responsaveis, public.meta_checklist, public.meta_comentarios, public.meta_historico, public.meta_arquivos, public.meta_projetos, public.ordens_servico, public.ordem_servico_comentarios
  to anon;

commit;
