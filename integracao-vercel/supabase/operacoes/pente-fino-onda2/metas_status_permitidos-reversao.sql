-- Reversão de 20261129180500_metas_status_permitidos.sql (BD-M6). Remove a regra;
-- metas.status volta a aceitar qualquer texto. Não toca em dados.

begin;

alter table public.metas drop constraint if exists metas_status_check;

commit;
