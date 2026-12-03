-- Reversão de pend31-indices-moradores-hot.sql: recria os dois índices com as
-- mesmas definições de produção (pg_get_indexdef em 03/12/2026).
-- EFEITO: volta ao estado anterior (sem HOT nas gravações de ficha).
-- RISCO: baixo; CREATE INDEX CONCURRENTLY não bloqueia gravações, leva segundos
-- (11,5 mil linhas). Rodar cada comando sozinho, fora de transação. Se for
-- interrompido, apagar o índice INVALID e repetir.
-- PROVA: a consulta de pg_stat_user_indexes do arquivo de aplicação mostra os
-- dois índices de volta (idx_scan 0).
create index concurrently if not exists integracao_moradores_atualizado_idx on public.integracao_moradores using btree (updated_at desc);
create index concurrently if not exists integracao_moradores_nucleo_idx on public.integracao_moradores using btree ((dados->>'nucleoId'));
