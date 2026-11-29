-- Reversão de 20261129180400_financeiro_clientes_sem_anon.sql (BD-C7). Devolve ao papel
-- anon exatamente os privilégios lidos em produção em 29/11/2026 (fin_receb_clientes sem
-- SELECT, como deixou 20261117143100_ficha_clientes_grants_anon.sql). Não toca em dados.

begin;

grant insert, update, delete, truncate, references, trigger, maintain
  on table public.fin_receb_clientes to anon;
grant select, insert, update, delete, truncate, references, trigger, maintain
  on table public.fin_receb_importacoes, public.fin_receb_municipios, public.fin_receb_parcelas, public.fin_receb_remessas
  to anon;

commit;
