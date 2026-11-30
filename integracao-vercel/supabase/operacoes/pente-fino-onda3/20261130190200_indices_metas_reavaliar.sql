-- BD-M9 (pente fino, onda 3): reavaliação dos índices das tabelas de Metas. SÓ LEITURA. PREPARADO, NÃO
-- EXECUTADO. Não remove nada e não tem reversão.
--
-- As estatísticas de uso do banco recomeçaram em 2026-11-25 20:15 UTC (reinício do
-- servidor) e parte dos índices foi criada em 2026-11-24
-- (migrations/20261124120000_rls_desempenho_sincronizacao.sql): a contagem ainda não diz
-- se um índice é usado.
--
-- REAVALIAR A PARTIR DE 2026-12-09 (14 dias de estatísticas). Rodar no editor SQL e
-- conferir a coluna "avaliacao". Antes, a consulta responde "aguardar" para todo índice
-- sem leitura. Um "candidato a remover" só sai com migration própria, depois de conferir
-- que o ERP (mesmo banco) e as rotinas mensais/raras não dependem dele; a remoção é
-- revertida recriando o índice com a definição da coluna "definicao".
-- Índices de chave primária, unicidade e de apoio a chave estrangeira ficam sempre.

begin;
set transaction read only;

-- Início dos contadores de uso dos índices: pg_stat_reset() (e o reset de uma tabela) grava
-- a data em pg_stat_database deste banco; pg_stat_bgwriter só registra o reset do bgwriter.
-- Sem reset registrado, vale o início do servidor.
with estatisticas as (
  select coalesce((select stats_reset from pg_stat_database where datname = current_database()),
                  pg_postmaster_start_time()) as desde
)
select s.relname as tabela,
       s.indexrelname as indice,
       s.idx_scan as leituras,
       s.last_idx_scan as ultima_leitura,
       pg_size_pretty(pg_relation_size(s.indexrelid)) as tamanho,
       e.desde as estatisticas_desde,
       case
         when i.indisprimary or i.indisunique
              or exists (select 1 from pg_constraint c where c.conindid = s.indexrelid)
           then 'manter: garante chave ou unicidade'
         when exists (select 1 from pg_constraint f
                       where f.contype = 'f' and f.conrelid = i.indrelid
                         and (select array_agg(k order by n) from unnest(i.indkey) with ordinality as u(k, n)
                               where n <= cardinality(f.conkey)) = f.conkey)
           then 'manter: apoia chave estrangeira'
         when s.idx_scan > 0 then 'manter: em uso'
         when now() - e.desde < interval '14 days' then 'aguardar: estatísticas com menos de 14 dias'
         else 'candidato a remover (conferir ERP antes)'
       end as avaliacao,
       pg_get_indexdef(s.indexrelid) as definicao
  from pg_stat_user_indexes s
  join pg_index i on i.indexrelid = s.indexrelid
  cross join estatisticas e
 where s.schemaname = 'public'
   and s.relname in ('metas', 'meta_setores', 'meta_responsaveis', 'meta_checklist', 'meta_comentarios',
                     'meta_historico', 'meta_arquivos', 'meta_projetos', 'integracao_metas')
 order by s.relname, s.idx_scan, s.indexrelname;

commit;
