-- BD-C3 (pente fino, onda 4): relatório dos códigos de cliente repetidos no mesmo
-- município, para o Financeiro corrigir.
--
-- SOMENTE LEITURA: um único SELECT numa transação read only. PREPARADO, NÃO EXECUTADO.
-- Decisão do dono (30/11/2026): trava no banco só para código de cliente único por
-- município; CPF/CNPJ repetido continua permitido (só aviso na tela).
--
-- O código é comparado como o banco já compara no gatilho proteger_codigo e como a
-- trava 20261201190200_codigo_cliente_unico_municipio.sql vai comparar: sem espaços
-- nas pontas e sem diferença de maiúsculas (upper(btrim(codigo))). Código vazio ou
-- nulo não entra. Em 30/11/2026 eram 100 grupos assim (98 com o código idêntico).
-- Cliente sem município (municipio_id nulo) também não entra, nem na trava: o índice
-- único não compara nulos, então esses casos não impedem a trava.
--
-- Sem nome e sem CPF/CNPJ: só id do cliente, código, município, remessa, situação,
-- data de criação e a ficha do Integração ligada a ele (se houver). Cada grupo traz
-- todos os clientes com o mesmo código no município; basta mudar o código de todos
-- menos um (pela ficha do cliente no Integração ou no Financeiro).
--
-- A trava só pode ser aplicada quando esta consulta voltar VAZIA.
-- Nada a reverter: veja relatorio_codigos_repetidos-reversao.sql.

begin;
set transaction read only;

with normalizados as (
  select c.id, c.codigo, c.municipio_id, c.remessa_id, c.ativo, c.created_at,
         upper(btrim(c.codigo)) as codigo_normalizado
    from public.fin_receb_clientes c
   where nullif(btrim(c.codigo), '') is not null
     and c.municipio_id is not null
), grupos as (
  select municipio_id, codigo_normalizado, count(*) as clientes_no_grupo,
         dense_rank() over (order by municipio_id, codigo_normalizado) as grupo
    from normalizados
   group by municipio_id, codigo_normalizado
  having count(*) > 1
)
select g.grupo,
       g.codigo_normalizado,
       g.clientes_no_grupo,
       m.nome as municipio,
       n.municipio_id,
       n.id as cliente_id,
       n.codigo as codigo_gravado,
       r.nome as remessa,
       n.ativo,
       n.created_at as criado_em,
       (select string_agg(e.registro_id, ', ' order by e.registro_id)
          from public.integracao_moradores e
         where e.colecao = 'processos' and e.referencia_id = n.id) as cadastro_integracao
  from grupos g
  join normalizados n using (municipio_id, codigo_normalizado)
  left join public.fin_receb_municipios m on m.id = n.municipio_id
  left join public.fin_receb_remessas r on r.id = n.remessa_id
 order by m.nome nulls last, g.codigo_normalizado, n.created_at, n.id;

rollback;
