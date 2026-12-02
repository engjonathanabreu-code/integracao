-- Reversão de 20261202050000_cpf_cnpj_confere_so_quando_muda.sql (PEND-17).
--
-- Volta ao estado de 02/12/2026: a CHECK fin_receb_clientes_cpf_cnpj_tamanho_check de
-- 30/11, NOT VALID (mesma definição da migration 20261130011625), sem o gatilho e sem a
-- função. NOT VALID não lê as linhas existentes: nenhum documento é conferido, alterado ou
-- apagado. Com a CHECK de volta, mudar qualquer coluna de um cliente com documento antigo
-- fora da regra volta a ser recusado (23514); se o aplicativo publicado estiver com
-- BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO = false, ele precisa voltar a true.
--
-- Também é o caminho depois que o Financeiro corrigir os documentos antigos: rodar esta
-- reversão e, em seguida,
--   alter table public.fin_receb_clientes validate constraint fin_receb_clientes_cpf_cnpj_tamanho_check;
-- Idempotente.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.fin_receb_clientes DROP CONSTRAINT IF EXISTS fin_receb_clientes_cpf_cnpj_tamanho_check;
ALTER TABLE public.fin_receb_clientes ADD CONSTRAINT fin_receb_clientes_cpf_cnpj_tamanho_check
  CHECK (cpf_cnpj IS NULL OR btrim(cpf_cnpj) = ''
    OR length(regexp_replace(cpf_cnpj, '[^0-9]', '', 'g')) IN (11, 14)) NOT VALID;

DROP TRIGGER IF EXISTS validar_cpf_cnpj_tamanho ON public.fin_receb_clientes;
DROP FUNCTION IF EXISTS integracao_projetos_privado.conferir_cpf_cnpj_tamanho();

COMMIT;
