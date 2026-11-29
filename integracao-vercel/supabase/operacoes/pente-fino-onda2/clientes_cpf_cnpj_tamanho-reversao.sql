-- Reversão de 20261129180600_clientes_cpf_cnpj_tamanho.sql (BD-C8). Remove a regra.
-- Não toca em dados.

begin;

alter table public.fin_receb_clientes drop constraint if exists fin_receb_clientes_cpf_cnpj_tamanho_check;

commit;
