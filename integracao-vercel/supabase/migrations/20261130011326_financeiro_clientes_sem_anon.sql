-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011326).
-- BD-C7 (pente fino, onda 2): o papel anon (visitante sem login) deixa de ter permissão
-- de tabela em fin_receb_* (clientes, importações, municípios, parcelas e remessas).
-- APLICADA em 30/11/2026.
--
-- ANTES DE APLICAR: conferir com o Financeiro (dono de fin_receb_*) e com o ERP que
-- nenhuma tela, importação ou função deles usa essas tabelas sem login.
-- O Integração sempre usa o token do usuário (src/dados-compartilhados.js, requisicao()).
--
-- Hoje (pg_class.relacl em 29/11/2026, PostgreSQL 17) anon tem INSERT, UPDATE, DELETE,
-- TRUNCATE, REFERENCES, TRIGGER e MAINTAIN em fin_receb_clientes (o SELECT já foi
-- retirado em 20261117143100_ficha_clientes_grants_anon.sql) e esses mais SELECT nas
-- outras quatro. As regras de acesso (RLS) bloqueiam, mas são a única barreira. RLS, políticas e
-- o papel authenticated não mudam.
--
-- Conferência depois de aplicar (deve voltar vazio):
--   select table_name, privilege_type from information_schema.role_table_grants
--   where grantee = 'anon' and table_schema = 'public' and table_name like 'fin\_receb\_%';
-- Idempotente. Reversão: financeiro_clientes_sem_anon-reversao.sql (mesma pasta).

begin;

revoke all on table public.fin_receb_clientes, public.fin_receb_importacoes, public.fin_receb_municipios, public.fin_receb_parcelas, public.fin_receb_remessas
  from anon;

commit;
