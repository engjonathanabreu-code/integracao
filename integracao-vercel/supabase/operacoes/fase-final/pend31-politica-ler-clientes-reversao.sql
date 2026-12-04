-- Reversão de supabase/migrations/20261204122656_pend31_politica_ler_clientes.sql: o ramo de clientes das 14
-- políticas volta a ser "referencia_id IN (SELECT origem.id FROM
-- fin_receb_clientes origem)" e a função é removida.
-- EFEITO: mesmas linhas visíveis; a leitura volta ao custo anterior.
-- RISCO: baixo. PROVA: a mesma consulta de contagens por perfil do arquivo de
-- aplicação, e o EXPLAIN volta a mostrar "Seq Scan on fin_receb_clientes origem".
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=public,extensions;

do $$
declare
 r record;v_total int:=0;
 v_antigo constant text:='WHEN (referencia_tabela = ''fin_receb_clientes''::text) THEN (referencia_id IN ( SELECT origem.id FROM fin_receb_clientes origem))';
 v_troca constant text:='WHEN (referencia_tabela = ''fin_receb_clientes''::text) THEN (referencia_id IN ( SELECT integracao_crm_privado.clientes_ids_leitura() AS clientes_ids_leitura))';
begin
 for r in select tablename,policyname,regexp_replace(qual,'\s+',' ','g') qual from pg_policies
   where schemaname='public' and cmd='SELECT' and policyname in ('ler','integracao_ler') and position(v_troca in regexp_replace(qual,'\s+',' ','g'))>0
 loop
  execute format('alter policy %I on public.%I using (%s)',r.policyname,r.tablename,replace(r.qual,v_troca,v_antigo));
  v_total:=v_total+1;
 end loop;
 raise notice 'PEND-31: % políticas revertidas',v_total;
end $$;

drop function if exists integracao_crm_privado.clientes_ids_leitura();

notify pgrst,'reload schema';
commit;
