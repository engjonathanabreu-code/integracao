-- Reversão de 20261130090347_prazo_guarda_ia_crm.sql (BD-C11). Remove a função de prazo de
-- guarda. Linhas já apagadas por ela não voltam: só o backup do projeto as recupera.

begin;

drop function if exists integracao_crm_privado.aplicar_prazo_guarda_ia_crm(interval, interval, integer);

commit;
