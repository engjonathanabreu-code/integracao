-- EDI-C6: relatório de CPF/CNPJ usado em mais de um cadastro de cliente.
--
-- SOMENTE LEITURA: um único SELECT, sem alterar tabela, função, política ou
-- dado. Preparado, NÃO executado. Rodar no SQL Editor (papel com leitura de
-- fin_receb_clientes e integracao_moradores) quando a Diretoria for revisar
-- os casos. Parte dos casos é legítima (a mesma pessoa com dois lotes).
--
-- Fontes: fin_receb_clientes.cpf_cnpj (clientes compartilhados com o
-- Financeiro) e, para fichas ainda sem cliente no Financeiro (referencia_id
-- nulo), o CPF/CNPJ do requerente em integracao_moradores. O documento é
-- comparado só pelos dígitos (com ou sem máscara). O relatório não mostra o
-- documento: só os 4 últimos dígitos e um número de grupo.
with documentos as (
  select 'fin_receb_clientes'::text as origem, c.id::text as cadastro, c.codigo::text as codigo, c.nome::text as nome,
         c.municipio_id::text as municipio_id, c.remessa_id::text as remessa_id, c.ativo as ativo,
         regexp_replace(coalesce(c.cpf_cnpj::text, ''), '\D', '', 'g') as documento
    from public.fin_receb_clientes c
  union all
  select 'integracao_moradores', e.registro_id::text, e.dados->>'codigo', e.dados->'requerente'->>'nome',
         e.dados->>'municipioId', e.dados->>'remessaId', true,
         regexp_replace(coalesce(nullif(e.dados->'requerente'->>'cpf', ''), e.dados->'requerente'->>'cnpj', ''), '\D', '', 'g')
    from public.integracao_moradores e
   where e.colecao = 'processos' and e.referencia_id is null
), validos as (
  select * from documentos where length(documento) in (11, 14)
), grupos as (
  select documento, count(*) as cadastros, count(distinct municipio_id) as municipios,
         dense_rank() over (order by count(distinct municipio_id) desc, count(*) desc, documento) as grupo
    from validos group by documento having count(*) > 1
)
select g.grupo, g.cadastros, g.municipios,
       case when length(g.documento) = 11 then 'CPF' else 'CNPJ' end as tipo,
       '…' || right(g.documento, 4) as final_documento,
       v.origem, v.cadastro, v.codigo, v.nome, m.nome as municipio, r.nome as remessa, v.ativo
  from grupos g
  join validos v using (documento)
  left join public.fin_receb_municipios m on m.id::text = v.municipio_id
  left join public.fin_receb_remessas r on r.id::text = v.remessa_id
 order by g.grupo, v.codigo nulls last, v.cadastro;
