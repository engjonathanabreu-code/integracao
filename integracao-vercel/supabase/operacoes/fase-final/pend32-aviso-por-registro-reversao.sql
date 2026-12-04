-- Reversão de supabase/migrations/20261204122305_pend32_aviso_por_registro.sql.
-- EFEITO: as 18 tabelas folha voltam ao gatilho único integracao_revisao, que
-- avisa o módulo inteiro (registros null), e a auditoria volta a avisar o
-- módulo auxiliar. Metas e Clientes (migration 20261130011141) não mudam.
-- RISCO: baixo; os aparelhos voltam a reler o módulo inteiro a cada aviso.
-- PROVA: a mesma consulta de gatilhos do arquivo de aplicação; depois desta
-- reversão, as 18 tabelas e integracao_auditoria têm só integracao_revisao.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function pg_temp.pend32_por_modulo(p_tabela text,p_modulo text) returns void language plpgsql as $$
begin
 if to_regclass('public.'||p_tabela) is null then return;end if;
 execute format('drop trigger if exists integracao_revisao_inserir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_atualizar on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_excluir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao on public.%I',p_tabela);
 execute format('create trigger integracao_revisao after insert or update or delete on public.%I for each statement execute function integracao_crm_privado.sinalizar_revisao(%L)',p_tabela,p_modulo);
end $$;

select pg_temp.pend32_por_modulo(t,m) from (values
 ('integracao_arquivos','auxiliar'),('integracao_notificacoes','auxiliar'),('integracao_auditoria','auxiliar'),
 ('erp_evento_respostas','calendario'),('integracao_calendario','calendario'),
 ('erp_mensagens','chat'),('erp_exclusoes_chat','chat'),('integracao_chat','chat'),
 ('integracao_complementos','config'),('integracao_configuracoes','config'),
 ('entregaveis','planos'),('comentarios_plano','planos'),('documentos','planos'),('integracao_planos','planos'),
 ('processos_kanban_andamentos','processos'),('processos_kanban_historico','processos'),('processos_kanban_observacoes','processos'),('integracao_nucleos','processos'),
 ('integracao_usuarios','usuarios')
) v(t,m);

comment on column public.integracao_revisoes.registros is
 'Ids (texto) dos registros alterados pela transação desta versão; null = qualquer registro do módulo.';

notify pgrst,'reload schema';
commit;
