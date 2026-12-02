-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193505), com autorização do dono.
-- PEND-17 (Fase 2 das pendências de sincronização, 02/12/2026): CPF/CNPJ conferido só
-- quando o documento muda.
--
-- PREPARADO, NÃO APLICADO. Nada em supabase/migrations/. Reversão:
-- supabase/operacoes/pendencias-20261130/cpf_cnpj_confere_so_quando_muda-reversao.sql.
-- Teste: tests/pend17-cpf-cnpj-confere-so-quando-muda-sql.test.js (PGlite).
--
-- Ponto de partida: produção em 02/12/2026 (projeto ycdsyilyvaxslkwbkxyo, PostgreSQL 17.6),
-- lida no catálogo. pg_get_constraintdef da regra de 30/11
-- (migration 20261130011625_clientes_cpf_cnpj_tamanho.sql), ainda NOT VALID:
--   CHECK (((cpf_cnpj IS NULL) OR (btrim(cpf_cnpj) = ''::text) OR
--     (length(regexp_replace(cpf_cnpj, '[^0-9]'::text, ''::text, 'g'::text)) = ANY (ARRAY[11, 14])))) NOT VALID
-- Gatilhos de fin_receb_clientes (pg_trigger): atribuicoes_auditar, atribuicoes_proteger,
-- integracao_clientes_valores_contrato_restritos, integracao_crm_novo_cliente,
-- integracao_revisao_atualizar/excluir/inserir e projetos_codigo; nenhum mexe em cpf_cnpj.
-- Contagem agregada (sem dados pessoais): 22 de 11.663 clientes com documento fora da
-- regra, 21 deles ativos. O bloco "guarda" abaixo não aplica nada se a regra estiver
-- diferente disso (por exemplo, já validada pelo Financeiro).
--
-- PROBLEMA: CHECK NOT VALID só deixa de reprovar as linhas antigas na criação. O PostgreSQL
-- confere a CHECK em todo INSERT e em todo UPDATE da linha, mude ou não a coluna. Para os 22
-- clientes antigos, salvar nome, código, município, remessa, situação ou condições de venda
-- é recusado (23514) por um documento que ninguém tocou, e quem pode corrigir é o Financeiro.
--
-- O QUE MUDA:
-- 1. A CHECK fin_receb_clientes_cpf_cnpj_tamanho_check sai.
-- 2. No lugar, o gatilho BEFORE INSERT OR UPDATE validar_cpf_cnpj_tamanho
--    (função integracao_projetos_privado.conferir_cpf_cnpj_tamanho, mesmo padrão de
--    proteger_codigo) confere a mesma regra: vazio (nulo ou em branco), ou 11 (CPF) ou 14
--    (CNPJ) dígitos, com ou sem pontuação. Na inclusão, sempre; na alteração, só quando
--    cpf_cnpj muda (IS DISTINCT FROM). Alterar outros campos de um cliente antigo passa;
--    gravar nele um documento novo fora da regra continua recusado.
-- 3. A recusa sai igual à da CHECK, para o aplicativo antigo e o novo: SQLSTATE 23514, o
--    mesmo texto ("new row for relation "fin_receb_clientes" violates check constraint
--    "fin_receb_clientes_cpf_cnpj_tamanho_check"", que src/diagnostico-validacao.js lê),
--    CONSTRAINT com o mesmo nome, e DETAIL com a chave estável do PEND-15
--    ({"regra":"fin_receb_clientes_cpf_cnpj_tamanho_check","campo":"requerente.cpf"}).
--    O DETAIL da CHECK trazia a linha inteira ("Failing row contains…", dados pessoais);
--    o do gatilho não traz nenhum valor.
-- 4. O nome do gatilho começa por "v" de propósito: gatilhos BEFORE disparam em ordem
--    alfabética e a CHECK era conferida depois de todos eles. Assim as recusas de
--    atribuicoes_proteger, integracao_clientes_valores_contrato_restritos e projetos_codigo
--    continuam vindo antes desta quando a mesma gravação viola mais de uma regra.
--
-- O QUE NÃO MUDA: a regra para documento novo ou alterado; nenhum documento é lido para
-- fora, apagado ou corrigido; os outros gatilhos, políticas e permissões da tabela; o
-- integracao_gravar e o PEND-15 (não mexe em nenhuma das 12 funções dele). A função nova
-- não lê tabela nenhuma e não tem EXECUTE para anon/authenticated/service_role (como
-- proteger_codigo: gatilho não confere EXECUTE ao disparar). O teste de contrato do PEND-14
-- não lê esta CHECK (descarta esta forma); regenerar o catálogo depois não muda o JSON.
--
-- RISCO: baixo. É uma regra que tolera mais, não menos. Pontos de atenção:
-- - Gatilho não dispara com session_replication_role = replica (restauração lógica,
--   algumas cargas em massa); a CHECK valia mesmo assim. Uma carga nesse modo pode gravar
--   documento fora da regra. O aplicativo não usa esse modo.
-- - ALTER TABLE ... DROP CONSTRAINT pede trava exclusiva em fin_receb_clientes por um
--   instante; lock_timeout de 5 s desiste em vez de enfileirar a tabela atrás de uma
--   transação longa. Se desistir, nada muda: rodar de novo num momento calmo.
-- - Pendências antigas dos aparelhos recusadas por esta regra num desses 22 clientes sem
--   tocar no documento passam a ser aceitas quando reenviadas ("Corrigir e reenviar" ou
--   rearme). É o efeito desejado, mas é gravação que hoje não acontece.
--
-- QUANDO APLICAR: a qualquer momento (só tolera mais; não depende da consulta de versões).
-- Coordenar com o aplicativo: src/validadores.js tem BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO
-- = true, que faz a tela recusar mudar a linha de um cliente com documento antigo fora da
-- regra (é o que o banco faz hoje). Aplicado este SQL, publicar o aplicativo com o valor
-- false; enquanto isso, a tela só é mais restrita que o banco para esses 22 clientes.
-- Depois que o Financeiro corrigir os 22: a reversão recria a CHECK e aí
--   alter table public.fin_receb_clientes validate constraint fin_receb_clientes_cpf_cnpj_tamanho_check;
-- devolve a regra como CHECK validada (e BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO volta a não
-- importar, porque não haverá documento antigo fora dela).
-- Conferência antes de aplicar (só leitura, contagem sem dados pessoais):
--   select count(*) from public.fin_receb_clientes
--   where not (cpf_cnpj is null or btrim(cpf_cnpj) = ''
--     or length(regexp_replace(cpf_cnpj, '[^0-9]', '', 'g')) in (11, 14));
-- Idempotente.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guarda$
DECLARE definicao text;
BEGIN
 SELECT pg_get_constraintdef(c.oid) INTO definicao FROM pg_constraint c
  WHERE c.conrelid = 'public.fin_receb_clientes'::regclass AND c.conname = 'fin_receb_clientes_cpf_cnpj_tamanho_check';
 IF definicao IS NULL THEN
  -- Já aplicado: só segue se o gatilho desta frente estiver lá.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.fin_receb_clientes'::regclass
    AND t.tgname = 'validar_cpf_cnpj_tamanho' AND NOT t.tgisinternal) THEN
   RAISE EXCEPTION 'PEND-17: a regra de CPF/CNPJ não existe em fin_receb_clientes e o gatilho desta frente também não. Nada foi aplicado.';
  END IF;
 ELSIF definicao <> $d$CHECK (((cpf_cnpj IS NULL) OR (btrim(cpf_cnpj) = ''::text) OR (length(regexp_replace(cpf_cnpj, '[^0-9]'::text, ''::text, 'g'::text)) = ANY (ARRAY[11, 14])))) NOT VALID$d$ THEN
  RAISE EXCEPTION 'PEND-17: a regra de CPF/CNPJ mudou depois de 02/12/2026 (validada ou com outra definição). Nada foi aplicado.';
 END IF;
END $guarda$;

CREATE OR REPLACE FUNCTION integracao_projetos_privado.conferir_cpf_cnpj_tamanho()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and new.cpf_cnpj is not distinct from old.cpf_cnpj then return new; end if;
 if new.cpf_cnpj is null or btrim(new.cpf_cnpj)='' or length(regexp_replace(new.cpf_cnpj,'[^0-9]','','g')) in (11,14) then return new; end if;
 raise exception 'new row for relation "fin_receb_clientes" violates check constraint "fin_receb_clientes_cpf_cnpj_tamanho_check"'
  using errcode='23514', schema='public', table='fin_receb_clientes', column='cpf_cnpj',
   constraint='fin_receb_clientes_cpf_cnpj_tamanho_check',
   detail=jsonb_build_object('regra','fin_receb_clientes_cpf_cnpj_tamanho_check','campo','requerente.cpf')::text;
end $function$;

REVOKE ALL ON FUNCTION integracao_projetos_privado.conferir_cpf_cnpj_tamanho() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS validar_cpf_cnpj_tamanho ON public.fin_receb_clientes;
CREATE TRIGGER validar_cpf_cnpj_tamanho BEFORE INSERT OR UPDATE ON public.fin_receb_clientes
 FOR EACH ROW EXECUTE FUNCTION integracao_projetos_privado.conferir_cpf_cnpj_tamanho();

ALTER TABLE public.fin_receb_clientes DROP CONSTRAINT IF EXISTS fin_receb_clientes_cpf_cnpj_tamanho_check;

COMMIT;
