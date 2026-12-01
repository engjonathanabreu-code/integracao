-- PEND-07 (pendências de sincronização, Fase 0): o relato dos aparelhos passa a aceitar
-- o módulo "notificacoes".
--
-- APLICADA em 30/11/2026 (20h28 de Brasília) com autorização do dono (versão registrada 20261130232806).
--
-- O que muda: só a lista de módulos aceitos pelo validador do relato
-- (integracao_sincronizacao_privado.validar, gatilho de
-- public.integracao_sincronizacao_dispositivos). Entra 'notificacoes'; o resto da
-- função é a definição vigente em produção em 30/11/2026 (lida com pg_get_functiondef,
-- igual à da migration 20261111134421_diagnostico_sincronizacao_dispositivos.sql).
-- Nenhuma tabela, política, permissão ou dado muda. CREATE OR REPLACE mantém o dono e
-- as permissões da função (sem EXECUTE para public, anon e authenticated).
--
-- Por quê: pendência do módulo notificacoes hoje é relatada como 'outros', junto com
-- agendas, setores de meta e o que mais não está na lista. Em 30/11 havia itens
-- 'outros' em três aparelhos sem como saber de qual módulo eram.
--
-- Ordem: este SQL vem ANTES da mudança no aplicativo. O aplicativo desta fase continua
-- relatando 'outros' e funciona com ou sem este arquivo. Só depois de aplicado, uma
-- versão seguinte do aplicativo inclui 'notificacoes' na lista `modulos` de
-- src/diagnostico-sincronizacao.js. Na ordem inversa o validador recusaria o relato
-- inteiro do aparelho (erro 22023 "Resumo contém campos não permitidos").
--
-- Os códigos novos do relato (apelidos de 5 caracteres, como SEMOP, LEGAD, TLREP e
-- PG202) já passam na regra atual ^[0-9A-Z]{5}$ e não dependem deste arquivo.
--
-- Trava: se a função em produção não for a definição conhecida (lista de módulos
-- diferente), o arquivo para sem alterar nada. Idempotente: aplicar de novo não muda
-- nada. Reversão: supabase/operacoes/pendencias-20261130/diagnostico_modulo_notificacoes-reversao.sql.

begin;

do $$
declare vigente text;
begin
 select pg_get_functiondef(p.oid) into vigente
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='integracao_sincronizacao_privado' and p.proname='validar' and p.pronargs=0;
 if vigente is null then
  raise exception 'PEND-07: integracao_sincronizacao_privado.validar() não existe; nada foi alterado';
 end if;
 if position($lista$'pontoSolicitacoes','marketingGrupos','outros')$lista$ in vigente)=0
  and position($lista$'pontoSolicitacoes','marketingGrupos','notificacoes','outros')$lista$ in vigente)=0 then
  raise exception 'PEND-07: a lista de módulos do validador mudou desde 30/11/2026; revise este arquivo antes de aplicar. Nada foi alterado';
 end if;
end $$;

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
   or item->>'modulo' not in ('processos','municipios','remessas','nucleos','metas','planos','ordensServico','eventos','usuarios','arquivos','auditoria','config','crmCards','crmAtendimentos','crmTarefas','conversas','mensagens','pontoBatidas','pontoSolicitacoes','marketingGrupos','notificacoes','outros')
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
