-- Reversão de supabase/migrations/20261130232806_diagnostico_modulo_notificacoes.sql (PEND-07).
--
-- Devolve o validador do relato dos aparelhos à definição anterior, sem o módulo
-- 'notificacoes' (a da migration 20261111134421_diagnostico_sincronizacao_dispositivos.sql).
-- Nenhuma tabela, política, permissão ou dado muda; relatos já gravados com
-- 'notificacoes' ficam como estão até o aparelho relatar de novo.
--
-- ATENÇÃO: só reverter com o aplicativo relatando 'outros' para esse módulo (é o que
-- faz a versão desta fase). Um aplicativo que já relate 'notificacoes' teria o relato
-- inteiro recusado (erro 22023) depois da reversão. Idempotente.

begin;

create or replace function integracao_sincronizacao_privado.validar() returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb;
begin
 if tg_op='UPDATE' and (new.usuario_id<>old.usuario_id or new.instalacao_id<>old.instalacao_id) then
  raise exception 'Identidade do diagnóstico é imutável' using errcode='22023';
 end if;
 if jsonb_typeof(new.resumo)<>'array' or jsonb_array_length(new.resumo)>256 then
  raise exception 'Resumo inválido' using errcode='22023';
 end if;
 for item in select * from jsonb_array_elements(new.resumo) loop
  if jsonb_typeof(item)<>'object' or not (item ?& array['estado','modulo','codigo','quantidade'])
   or item-array['estado','modulo','codigo','quantidade']<>'{}'::jsonb
   or item->>'estado' not in ('persistencia_falhou','legado_revisao','pendente_local','resultado_desconhecido','confirmado_aguardando_leitura','bloqueado_conflito','bloqueado_validacao','falha_transitoria')
   or item->>'modulo' not in ('processos','municipios','remessas','nucleos','metas','planos','ordensServico','eventos','usuarios','arquivos','auditoria','config','crmCards','crmAtendimentos','crmTarefas','conversas','mensagens','pontoBatidas','pontoSolicitacoes','marketingGrupos','outros')
   or not (item->>'codigo' ~ '^[0-9A-Z]{5}$' or item->>'codigo' in ('SEM_ERRO','OUTRO','SESSAO_EXPIRADA','SESSAO_AUSENTE','TRANSPORTE','LEITURA_DIVERGENTE','ARQUIVO_LOCAL_AUSENTE','RESPONSAVEL_INDISPONIVEL','IDENTIDADE_OUTRA_META','PERSISTENCIA_INDISPONIVEL','PERSISTENCIA_ABORTADA','FILA_BLOQUEADA'))
   or jsonb_typeof(item->'quantidade')<>'number' or item->>'quantidade' !~ '^[1-9][0-9]{0,6}$'
   or exists(select 1 from jsonb_each(item) f where f.key<>'quantidade' and jsonb_typeof(f.value)<>'string') then
   raise exception 'Resumo contém campos não permitidos' using errcode='22023';
  end if;
 end loop;
 new.ultimo_contato=clock_timestamp();
 return new;
end $$;

commit;
