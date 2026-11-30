-- Reversão de 20261129160000_ia_limite_diario.sql (IA-M6). Sem a função, /api/ia volta a analisar sem limite diário.
DROP FUNCTION IF EXISTS public.integracao_ia_consumir_cota(integer);
DROP TABLE IF EXISTS public.integracao_ia_uso_diario;
