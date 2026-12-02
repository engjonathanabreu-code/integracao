-- Reversão de supabase/operacoes/pendencias-20261130/20261202040000_religar_ficha_financeiro.sql (PEND-16).
--
-- Remove as duas funções da Diretoria. Não desfaz religações já feitas: cada uma está em
-- integracao_auditoria (acao 'Ficha religada ao Financeiro', com a referência anterior em
-- dados->'referenciaAnterior') e, se preciso, é desfeita por outra religação ou manualmente
-- a partir dessa linha. Nenhum dado muda. Idempotente.
--
-- Efeito no aplicativo: a tela da Diretoria volta a dizer que a ação depende da atualização
-- do banco; o aviso e o bloqueio da ficha sem vínculo continuam (são só do aplicativo).
begin;
drop function if exists public.integracao_religar_ficha(text, uuid, text);
drop function if exists public.integracao_fichas_sem_vinculo();
commit;
