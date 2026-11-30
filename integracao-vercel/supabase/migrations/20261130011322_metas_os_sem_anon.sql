-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011322).
-- BD-M5 (pente fino, onda 2): o papel anon (visitante sem login) deixa de ter permissão
-- de tabela em Metas e Ordens de Serviço. APLICADA em 30/11/2026.
--
-- ANTES DE APLICAR: conferir com os responsáveis pelo ERP e pelo Financeiro (mesmo banco)
-- que nenhuma tela, integração ou função deles lê ou grava estas tabelas sem login.
-- O Integração sempre usa o token do usuário (src/dados-compartilhados.js, requisicao()).
--
-- Hoje (pg_class.relacl em 29/11/2026, PostgreSQL 17) anon tem SELECT, INSERT,
-- UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER e MAINTAIN nessas tabelas; as regras (RLS)
-- bloqueiam, mas são a única barreira. A RLS, as políticas e o papel authenticated não
-- mudam. Novas tabelas continuam recebendo os privilégios padrão do Supabase.
--
-- Conferência depois de aplicar (deve voltar vazio):
--   select table_name, privilege_type from information_schema.role_table_grants
--   where grantee = 'anon' and table_schema = 'public'
--     and table_name in ('metas','meta_setores','meta_responsaveis','meta_checklist','meta_comentarios','meta_historico','meta_arquivos','meta_projetos','ordens_servico','ordem_servico_comentarios');
-- Idempotente. Reversão: metas_os_sem_anon-reversao.sql (mesma pasta).

begin;

revoke all on table public.metas, public.meta_setores, public.meta_responsaveis, public.meta_checklist, public.meta_comentarios, public.meta_historico, public.meta_arquivos, public.meta_projetos, public.ordens_servico, public.ordem_servico_comentarios
  from anon;

commit;
