-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130090339).
-- IA-C11 (pente fino, onda 3): a identificação do cliente pelo agente (api/identificar-integracao.js)
-- passa a procurar o CPF/CNPJ no banco, em vez de ler os mais de 10 mil moradores em páginas de 500.
-- APLICADA em 30/11/2026.
--
-- integracao_identificar_cliente_documento(p_documento) compara só os dígitos do documento com só
-- os dígitos de fin_receb_clientes.cpf_cnpj (a mesma regra de candidatosIdentidade em
-- src/crm-regras.js) e devolve no máximo 50 clientes, somente id, nome, codigo, cpf_cnpj e
-- municipio_id. Um índice de expressão nos dígitos evita ler a tabela inteira.
-- Uso exclusivo do servidor (service_role): anon e authenticated não executam.
--
-- ORDEM DE PUBLICAÇÃO: indiferente. Sem a função, a rota volta sozinha à leitura paginada atual.
-- A busca por nome continua lendo a base inteira (a comparação aproximada fica em JavaScript).
-- Idempotente. Reversão: identificar_cliente_documento-reversao.sql (mesma pasta).

begin;

create index if not exists fin_receb_clientes_cpf_cnpj_digitos_idx
 on public.fin_receb_clientes ((regexp_replace(coalesce(cpf_cnpj, ''), '[^0-9]', '', 'g')));

create or replace function public.integracao_identificar_cliente_documento(p_documento text)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
 select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'codigo', c.codigo, 'cpf_cnpj', c.cpf_cnpj, 'municipio_id', c.municipio_id) order by c.id), '[]'::jsonb)
 from (
  select c.id, c.nome, c.codigo, c.cpf_cnpj, c.municipio_id
  from public.fin_receb_clientes c
  where regexp_replace(coalesce(p_documento, ''), '[^0-9]', '', 'g') <> ''
    and regexp_replace(coalesce(c.cpf_cnpj, ''), '[^0-9]', '', 'g') = regexp_replace(p_documento, '[^0-9]', '', 'g')
  order by c.id
  limit 50
 ) c
$function$;

revoke all on function public.integracao_identificar_cliente_documento(text) from public, anon, authenticated;
grant execute on function public.integracao_identificar_cliente_documento(text) to service_role;

commit;
