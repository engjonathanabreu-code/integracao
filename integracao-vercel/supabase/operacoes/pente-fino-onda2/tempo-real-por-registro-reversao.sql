-- Reversão de 20261130011141_tempo_real_por_registro.sql: volta ao aviso por
-- módulo (um gatilho integracao_revisao por tabela) e remove a coluna registros.
-- Os aparelhos com a versão nova voltam sozinhos a reler o módulo inteiro.
begin;

create or replace function pg_temp.revisao_por_modulo(p_tabela text,p_modulo text) returns void language plpgsql as $$
begin
 if to_regclass('public.'||p_tabela) is null then return;end if;
 execute format('drop trigger if exists integracao_revisao_inserir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_atualizar on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_excluir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao on public.%I',p_tabela);
 execute format('create trigger integracao_revisao after insert or update or delete on public.%I for each statement execute function integracao_crm_privado.sinalizar_revisao(%L)',p_tabela,p_modulo);
end $$;

select pg_temp.revisao_por_modulo('metas','metas');
select pg_temp.revisao_por_modulo('meta_responsaveis','metas');
select pg_temp.revisao_por_modulo('meta_checklist','metas');
select pg_temp.revisao_por_modulo('meta_comentarios','metas');
select pg_temp.revisao_por_modulo('meta_historico','metas');
select pg_temp.revisao_por_modulo('meta_arquivos','metas');
select pg_temp.revisao_por_modulo('integracao_metas','metas');
select pg_temp.revisao_por_modulo('fin_receb_clientes','clientes');
select pg_temp.revisao_por_modulo('integracao_moradores','clientes');

drop function if exists integracao_crm_privado.sinalizar_revisao_registros();

create or replace function integracao_crm_privado.sinalizar_revisao() returns trigger language plpgsql security definer set search_path='' as $$begin
 update public.integracao_revisoes set versao=versao+1 where modulo=tg_argv[0];return null;
end $$;
revoke all on function integracao_crm_privado.sinalizar_revisao() from public,anon,authenticated;

alter table public.integracao_revisoes drop column if exists registros;

notify pgrst,'reload schema';
commit;
