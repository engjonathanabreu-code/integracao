-- Reversão da D9 (supabase/migrations/20261203181912_fotos_campo_ligar_fichas_d9.sql): devolve referência nula às fotos ligadas pelo D9.
-- Só desfaz a linha que ainda tem exatamente a referência registrada no backup; o que mudou depois fica como está.
-- Efeito: as fotos voltam a ser lidas só pelo autor e pelos administradores (situação anterior).
-- Prova (depois: 0 | 0):
--   select count(*) from public.integracao_arquivos a join integracao_crm_privado.backup_fotos_d9_20261203 b
--    on b.registro_id=a.registro_id where a.colecao='arquivos' and a.referencia_tabela is not null;
--   select to_regclass('integracao_crm_privado.backup_fotos_d9_20261203');  -- nulo quando tudo foi desfeito
begin;
set local lock_timeout='5s';
do $$
declare n int; total int;
begin
 select count(*) into total from integracao_crm_privado.backup_fotos_d9_20261203;
 with desfeitas as (
  update public.integracao_arquivos a set referencia_tabela=null, referencia_id=null
  from integracao_crm_privado.backup_fotos_d9_20261203 b
  where a.colecao='arquivos' and a.registro_id=b.registro_id
    and a.referencia_tabela=b.referencia_tabela and a.referencia_id=b.referencia_id
  returning a.registro_id
 )
 delete from integracao_crm_privado.backup_fotos_d9_20261203 b using desfeitas d where b.registro_id=d.registro_id;
 get diagnostics n=row_count;
 raise notice 'D9 revertido: % de % fotos voltaram a ficar sem referência',n,total;
 -- Linhas que mudaram depois do D9 ficam no backup, para conferência manual.
 if not exists(select 1 from integracao_crm_privado.backup_fotos_d9_20261203) then
  drop table integracao_crm_privado.backup_fotos_d9_20261203;
 end if;
end $$;
commit;
