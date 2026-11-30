-- Reversão de 20261130132637_metas_aprovacao_diretoria.sql (USO-M3). Devolve a
-- permitido() à regra anterior (contrato, senão o herdado) e remove a função diretoria().
-- Não mexe em metas já aprovadas.

begin;

create or replace function integracao_atribuicoes_privado.permitido(recurso text, acao text, herdado boolean default true)
returns boolean language sql stable set search_path = '' as $$select coalesce(integracao_atribuicoes_privado.escolha(recurso,acao),herdado)$$;

drop function if exists integracao_metas_privado.diretoria();

commit;
