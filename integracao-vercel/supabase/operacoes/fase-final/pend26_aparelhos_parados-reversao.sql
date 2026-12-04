-- Reversão de supabase/migrations/20261204122349_pend26_aparelhos_parados.sql (PEND-26).
-- Efeito: apaga a coluna `ambiente` dos relatos e a tabela de descartes, com os
-- registros de "este aparelho não existe mais". Exporte a tabela antes se quiser guardar.
-- O aplicativo continua funcionando: volta a relatar sem `ambiente` e esconde o botão
-- de descarte. Idempotente.
-- Prova depois: a consulta do arquivo de aplicação volta a dar 0 | null | 0.
begin;
set local lock_timeout='5s';
drop table if exists public.integracao_sincronizacao_descartes;
drop function if exists integracao_sincronizacao_privado.registrar_descarte();
drop trigger if exists validar_ambiente_diagnostico on public.integracao_sincronizacao_dispositivos;
drop function if exists integracao_sincronizacao_privado.validar_ambiente();
alter table public.integracao_sincronizacao_dispositivos drop column if exists ambiente;
commit;
