-- Reversão de 20261201190200_codigo_cliente_unico_municipio.sql (BD-C3).
--
-- Remove só o índice único por município. O gatilho projetos_codigo (anterior a esta
-- onda) continua recusando código repetido nas novas gravações. Nenhum dado muda.
-- Idempotente.
begin;
drop index if exists public.fin_receb_clientes_codigo_municipio_unico;
commit;
