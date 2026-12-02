-- Reversão de 20261202060000_codigo_cliente_reserva.sql (PEND-18).
--
-- Remove a função pública, a função privada e as duas tabelas de reserva. Nenhum
-- cliente muda: os códigos já gravados continuam como estão. As reservas ainda não
-- usadas se perdem (só lacunas na numeração). O aplicativo novo, sem a função, volta a
-- usar o número calculado no aparelho (como antes do PEND-18). Idempotente.
BEGIN;
DROP FUNCTION IF EXISTS public.integracao_cliente_reservar_numero(uuid,uuid,text,integer,bigint);
DROP FUNCTION IF EXISTS integracao_projetos_privado.reservar_numero_cliente(uuid,uuid,text,integer,bigint);
DROP TABLE IF EXISTS integracao_projetos_privado.clientes_reservas_numero;
DROP TABLE IF EXISTS integracao_projetos_privado.clientes_numeracao;
COMMIT;
