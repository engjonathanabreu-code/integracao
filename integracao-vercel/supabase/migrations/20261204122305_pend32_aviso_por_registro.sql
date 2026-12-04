-- APLICADA em 04/12/2026 no Supabase de produção (versão 20261204122305), com autorização do dono.
-- Antes: 71 gatilhos de revisão por módulo e 23 por registro; integracao_auditoria com o gatilho integracao_revisao.
-- Depois: 52 por módulo e 77 por registro (inserir/atualizar/excluir nas 18 tabelas); integracao_auditoria sem gatilho de revisão.
-- Aplicada pelo apply_migration sem o begin/commit (a migration já roda numa transação).
-- Reversão: supabase/operacoes/fase-final/pend32-aviso-por-registro-reversao.sql.

-- PEND-32 — aviso de tempo real por registro nos outros 12 módulos e fim do
-- aviso do módulo "auxiliar" a cada linha de auditoria.
-- Operação descrita em
-- docs/auditoria-pendencias-20261130/fase-final-operacao.md).
--
-- EFEITO
--  1. As tabelas "folha" dos módulos processos, planos, calendario, chat,
--     usuarios, config e auxiliar passam a dizer, em integracao_revisoes.registros,
--     quais linhas a transação mudou, no formato 'tabela:chave' (até 50; acima
--     disso, null). A chave é a mesma coluna que o navegador usa para reler
--     (src/avisos-registros.js, CHAVE_AVISO). Tabela folha = nenhuma outra tabela
--     do módulo depende da linha para existir ou ficar visível.
--  2. Tabelas pai (processos_kanban, erp_agendas, erp_eventos, erp_conversas,
--     planos_trabalho, etapas_plano, etapa_responsaveis, projetos, profiles) e os
--     módulos crm, ponto, semanal e marketing continuam avisando o módulo
--     inteiro (registros null), como hoje. Na mesma transação, uma tabela pai
--     torna o aviso inteiro "desconhecido" (null), como já acontece em Metas.
--  3. integracao_auditoria deixa de avisar o módulo auxiliar. Toda gravação do
--     Integração que escreve auditoria muda também outro módulo; o aparelho com o
--     build novo lê as linhas novas da auditoria junto (leitura incremental).
--
-- COMPATIBILIDADE
--  - Build novo: relê só as linhas avisadas (processos, planos, calendário, chat)
--    ou o grupo (config, usuarios, auxiliar), sem o auxiliar inteiro.
--  - Build antigo: ignora os ids fora de Metas/Clientes e relê o módulo, como
--    hoje. A auditoria nova aparece nele na próxima leitura do auxiliar ou na
--    releitura completa periódica (até 7 min), não mais na hora.
--  - Gravação que só escreve auditoria (sem outro módulo) deixa de avisar; ela
--    aparece na próxima leitura. A tela de auditoria não é tempo real crítico.
--
-- RISCO
--  - Baixo. Só troca gatilhos de aviso (AFTER ... FOR EACH STATEMENT); dados não
--    mudam. Falha ao montar os ids nunca impede a gravação: vira aviso do módulo
--    inteiro (função existente sinalizar_revisao_registros, já em produção).
--  - CREATE/DROP TRIGGER pega lock SHARE ROW EXCLUSIVE em cada tabela por um
--    instante; com lock_timeout de 3 s a operação desiste em vez de enfileirar
--    gravações. Se desistir, rodar de novo mais tarde (é idempotente).
--
-- REVERSÃO: pend32-aviso-por-registro-reversao.sql (volta ao gatilho único por
-- tabela, que avisa o módulo inteiro, e recoloca o da auditoria).
--
-- PROVA (antes e depois; só leitura)
--  a) gatilhos de aviso por tabela:
--     select c.relname,t.tgname,p.proname,encode(t.tgargs,'escape') args
--       from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
--      where not t.tgisinternal and p.proname like 'sinalizar_revisao%' order by 1,2;
--     antes: integracao_auditoria tem integracao_revisao ('auxiliar'); as 18
--     tabelas folha têm integracao_revisao (sinalizar_revisao).
--     depois: integracao_auditoria sem gatilho de aviso; as 18 com
--     integracao_revisao_inserir/_atualizar/_excluir (sinalizar_revisao_registros).
--  b) avisos com ids (depois de algumas horas de uso):
--     select modulo,versao,registros from public.integracao_revisoes order by modulo;
--  c) no navegador: tests/cargas-gravacao.browser.cjs mede as cargas por
--     gravação com os avisos do banco atual e com os deste arquivo.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

comment on column public.integracao_revisoes.registros is
 'Ids (texto) dos registros alterados pela transação desta versão; null = qualquer registro do módulo. Metas: id da meta; Clientes: id da ficha; demais módulos: ''tabela:chave'' das tabelas folha (src/avisos-registros.js, CHAVE_AVISO).';

-- Mesmo auxiliar (revisao_por_registro) da migration 20261130011141_tempo_real_por_registro.sql.
create or replace function pg_temp.pend32_por_registro(p_tabela text,p_modulo text,p_id text) returns void language plpgsql as $$
declare v_args text:=format('%L,%L',p_modulo,p_id);
begin
 if to_regclass('public.'||p_tabela) is null then return;end if;
 execute format('drop trigger if exists integracao_revisao on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_inserir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_atualizar on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_excluir on public.%I',p_tabela);
 execute format('create trigger integracao_revisao_inserir after insert on public.%I referencing new table as novos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,v_args);
 execute format('create trigger integracao_revisao_excluir after delete on public.%I referencing old table as antigos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,v_args);
 execute format('create trigger integracao_revisao_atualizar after update on public.%I referencing old table as antigos new table as novos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,v_args);
end $$;

-- Tabelas folha e a chave de releitura (igual a CHAVE_AVISO no navegador).
select pg_temp.pend32_por_registro(t,m,format('%L||%I',t||':',c)) from (values
 ('integracao_arquivos','auxiliar','registro_id'),
 ('integracao_notificacoes','auxiliar','registro_id'),
 ('erp_evento_respostas','calendario','evento_id'),
 ('integracao_calendario','calendario','registro_id'),
 ('erp_mensagens','chat','id'),
 ('erp_exclusoes_chat','chat','id'),
 ('integracao_chat','chat','registro_id'),
 ('integracao_complementos','config','registro_id'),
 ('integracao_configuracoes','config','registro_id'),
 ('entregaveis','planos','id'),
 ('comentarios_plano','planos','id'),
 ('documentos','planos','id'),
 ('integracao_planos','planos','registro_id'),
 ('processos_kanban_andamentos','processos','id'),
 ('processos_kanban_historico','processos','id'),
 ('processos_kanban_observacoes','processos','id'),
 ('integracao_nucleos','processos','registro_id'),
 ('integracao_usuarios','usuarios','registro_id')
) v(t,m,c);

-- A auditoria não avisa mais o módulo auxiliar (era quase toda gravação).
drop trigger if exists integracao_revisao on public.integracao_auditoria;

notify pgrst,'reload schema';
commit;
