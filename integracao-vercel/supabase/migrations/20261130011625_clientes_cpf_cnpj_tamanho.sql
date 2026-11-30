-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011625).
-- BD-C8 (pente fino, onda 2): o banco passa a recusar CPF/CNPJ de tamanho inválido em
-- fin_receb_clientes. APLICADA em 30/11/2026.
--
-- Regra: vazio (nulo ou em branco) continua aceito; preenchido precisa ter 11 (CPF) ou
-- 14 (CNPJ) dígitos, com ou sem pontuação. Não é exigido o preenchimento: hoje há
-- centenas de clientes sem documento, e exigir travaria o cadastro deles.
--
-- NOT VALID: a regra vale para todo cliente criado ou alterado daqui em diante e não
-- reprova os registros antigos. Nenhum CPF/CNPJ é apagado ou corrigido por esta mudança.
--
-- ANTES DE APLICAR: conferir com o Financeiro (dono de fin_receb_clientes, que também
-- grava e importa clientes). Os registros antigos inválidos (22 em 24/11) precisam ser
-- corrigidos pelo Financeiro a partir do documento do cliente; não há correção
-- automática segura. Listagem só de leitura para essa conferência (traz dados pessoais:
-- rodar apenas por quem já tem acesso ao cadastro):
--   select id, codigo, nome, cpf_cnpj from public.fin_receb_clientes
--   where not (cpf_cnpj is null or btrim(cpf_cnpj) = ''
--     or length(regexp_replace(cpf_cnpj, '[^0-9]', '', 'g')) in (11, 14));
-- Depois da correção, validar os antigos:
--   alter table public.fin_receb_clientes validate constraint fin_receb_clientes_cpf_cnpj_tamanho_check;
-- Uma gravação recusada aparece na fila como bloqueada por validação, com a orientação
-- de src/diagnostico-validacao.js (fin_receb_clientes_cpf_cnpj_tamanho_check).
-- Idempotente. Reversão: clientes_cpf_cnpj_tamanho-reversao.sql (mesma pasta).

begin;

alter table public.fin_receb_clientes drop constraint if exists fin_receb_clientes_cpf_cnpj_tamanho_check;
alter table public.fin_receb_clientes add constraint fin_receb_clientes_cpf_cnpj_tamanho_check
  check (cpf_cnpj is null or btrim(cpf_cnpj) = ''
    or length(regexp_replace(cpf_cnpj, '[^0-9]', '', 'g')) in (11, 14)) not valid;

commit;
