-- Reversão de 20261130090339_identificar_cliente_documento.sql (IA-C11).
-- Remove a função e o índice de expressão. Não toca em dados. A rota volta sozinha à
-- leitura paginada de todos os clientes quando a função não existe.

begin;

drop function if exists public.integracao_identificar_cliente_documento(text);
drop index if exists public.fin_receb_clientes_cpf_cnpj_digitos_idx;

commit;
