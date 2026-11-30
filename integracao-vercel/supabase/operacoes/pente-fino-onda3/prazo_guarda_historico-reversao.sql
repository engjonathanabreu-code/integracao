-- Reversão de 20261130190000_prazo_guarda_historico.sql (BD-M8). Remove a função de prazo
-- de guarda. Linhas já apagadas por ela não voltam: só o backup do projeto as recupera.

begin;

drop function if exists integracao_crm_privado.aplicar_prazo_guarda_historico(interval, interval, integer);

commit;
