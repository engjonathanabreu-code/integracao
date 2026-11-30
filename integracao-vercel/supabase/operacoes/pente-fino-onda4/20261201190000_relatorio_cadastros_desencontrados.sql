-- BD-C4 (pente fino, onda 4): relatório de cadastros e clientes desencontrados.
--
-- SOMENTE LEITURA: um único SELECT numa transação read only, sem alterar tabela,
-- função, política ou dado. PREPARADO, NÃO EXECUTADO. Decisão do dono (30/11/2026):
-- só relatório para revisão manual, sem correção automática e sem trava no banco.
-- Rodar no editor SQL (papel com leitura de fin_receb_clientes e integracao_moradores)
-- quando a equipe for revisar os casos.
--
-- Lista duas situações:
--  1. "cadastro sem cliente": ficha do Integração (integracao_moradores, coleção
--     processos) que aponta para um cliente do Financeiro (fin_receb_clientes) que não
--     existe mais. Em 30/11/2026 eram 20. Fichas ligadas a processos_kanban (16) não
--     entram: apontam para outra tabela.
--  2. "cliente sem cadastro": cliente do Financeiro sem nenhuma ficha no Integração.
--     Em 30/11/2026 eram 121.
-- Sem CPF/CNPJ e sem nome: só id, código, município e remessa. A coluna
-- "possivel_correspondente" é só uma pista para a revisão: o id de um cliente (ou de
-- uma ficha) do mesmo município com o mesmo código, quando houver.
-- Nada a reverter: veja relatorio_cadastros_desencontrados-reversao.sql.

begin;
set transaction read only;

with cadastro_sem_cliente as (
  select 'cadastro sem cliente'::text as situacao,
         e.registro_id::text as cadastro_id,
         e.referencia_id::text as cliente_id,
         nullif(btrim(e.dados->>'codigo'), '') as codigo,
         nullif(e.dados->>'municipioId', '') as municipio_id,
         nullif(e.dados->>'remessaId', '') as remessa_id,
         null::boolean as cliente_ativo,
         e.updated_at as data_referencia
    from public.integracao_moradores e
   where e.colecao = 'processos'
     and e.referencia_id is not null
     and coalesce(e.referencia_tabela, 'fin_receb_clientes') = 'fin_receb_clientes'
     and not exists (select 1 from public.fin_receb_clientes c where c.id = e.referencia_id)
), cliente_sem_cadastro as (
  select 'cliente sem cadastro'::text,
         null::text,
         c.id::text,
         nullif(btrim(c.codigo), ''),
         c.municipio_id::text,
         c.remessa_id::text,
         c.ativo,
         c.created_at
    from public.fin_receb_clientes c
   where not exists (select 1 from public.integracao_moradores e
                      where e.colecao = 'processos' and e.referencia_id = c.id)
), casos as (
  select * from cadastro_sem_cliente
  union all
  select * from cliente_sem_cadastro
)
select x.situacao,
       x.cadastro_id,
       x.cliente_id,
       x.codigo,
       m.nome as municipio,
       x.municipio_id,
       r.nome as remessa,
       x.cliente_ativo,
       x.data_referencia,
       case x.situacao
         when 'cadastro sem cliente' then (
           select string_agg(c.id::text, ', ' order by c.id)
             from public.fin_receb_clientes c
            where x.codigo is not null and c.municipio_id::text = x.municipio_id
              and upper(btrim(c.codigo)) = upper(x.codigo))
         else (
           select string_agg(e.registro_id, ', ' order by e.registro_id)
             from public.integracao_moradores e
            where x.codigo is not null and e.colecao = 'processos'
              and e.dados->>'municipioId' = x.municipio_id
              and upper(btrim(e.dados->>'codigo')) = upper(x.codigo))
       end as possivel_correspondente
  from casos x
  left join public.fin_receb_municipios m on m.id::text = x.municipio_id
  left join public.fin_receb_remessas r on r.id::text = x.remessa_id
 order by x.situacao, m.nome nulls last, x.codigo nulls last, coalesce(x.cadastro_id, x.cliente_id);

rollback;
