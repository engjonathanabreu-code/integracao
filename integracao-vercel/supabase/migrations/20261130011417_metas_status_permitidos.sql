-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011417).
-- BD-M6 (pente fino, onda 2): lista fixa de status de meta no banco. APLICADA em 30/11/2026.
--
-- Hoje metas.status aceita qualquer texto (só NOT NULL, padrão 'Em andamento'). Os
-- status usados pelo Integração são os quatro abaixo (src/metas-organizacao.js,
-- src/recusas-metas.js, src/exportar-somente-pendencias.js).
--
-- NOT VALID: a regra vale para toda meta criada ou alterada daqui em diante e não
-- reprova linhas antigas. Nada é apagado nem reescrito.
--
-- ANTES DE APLICAR: conferir com o ERP (mesmo banco) que ele não grava outro status em
-- metas, e rodar (só leitura) a contagem abaixo; um status fora da lista nela precisa
-- ser corrigido antes do VALIDATE ou acrescentado à lista:
--   select status, count(*) from public.metas group by 1 order by 1;
-- Depois de a contagem só mostrar os quatro status, validar as linhas antigas:
--   alter table public.metas validate constraint metas_status_check;
-- Uma gravação recusada aparece na fila como bloqueada por validação, com a orientação
-- de src/diagnostico-validacao.js (metas_status_check).
-- Idempotente. Reversão: metas_status_permitidos-reversao.sql (mesma pasta).

begin;

alter table public.metas drop constraint if exists metas_status_check;
alter table public.metas add constraint metas_status_check
  check (status in ('Em andamento', 'Aguardando aprovação', 'Concluído', 'Cancelado')) not valid;
-- Conferido antes de aplicar: todas as metas usavam um dos quatro status, então a regra foi validada.
alter table public.metas validate constraint metas_status_check;

commit;
