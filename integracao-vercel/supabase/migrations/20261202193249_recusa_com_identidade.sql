-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193249), com autorização do dono.
-- PEND-15 (Fase 2 das pendências de sincronização, 02/12/2026): recusa com identidade.
--
-- PREPARADO, NÃO APLICADO. Nada em supabase/migrations/. Reversão:
-- supabase/operacoes/pendencias-20261130/recusa_com_identidade-reversao.sql.
-- Teste: tests/pend15-recusa-com-identidade-sql.test.js (PGlite).
--
-- Ponto de partida: as definições vigentes em produção em 02/12/2026, lidas com
-- pg_get_functiondef (projeto ycdsyilyvaxslkwbkxyo). O bloco "guarda" abaixo confere o
-- md5 do corpo de cada função e não aplica nada se alguma tiver mudado depois.
--
-- O QUE MUDA (só a forma da recusa):
-- 1. Cada RAISE das 12 funções abaixo passa a levar DETAIL com uma chave estável em JSON,
--    {"regra":"…","campo":"…"} (e "tabela" em integracao_gravar), como o PT409 de
--    integracao_gravar já fazia. O aplicativo identifica a regra pela chave, não pelo texto.
--    O texto de cada mensagem continua exatamente o mesmo.
-- 2. integracao_gravar ganha ERRCODE próprio onde era P0001 sem código:
--    - 42501 (permissão): "Sessão inválida", "Exclusão não autorizada",
--      "Gravação não autorizada", "Gravação não autorizada ou registro ambíguo";
--    - 22023 (pedido mal formado): "Lote inválido", "Tabela não permitida",
--      "Identificador obrigatório", "Informe exatamente a chave primária do registro",
--      "Exclusão não permitida nesta tabela", "Ação não permitida",
--      "Alteração inválida", "Identidade do registro não pode ser alterada";
--    - PEDUS (código próprio): "Pedido já utilizado para outra alteração". Para o
--      aplicativo novo é resultado desconhecido, nunca recusa (já existe gravação com
--      esse pedido no servidor).
-- 3. Negação de UPDATE por RLS deixa de chegar como "Registro indisponível": quando o
--    SELECT … FOR UPDATE não acha a linha, a função confere se a linha é visível num
--    SELECT simples. Visível: 42501 "Esta conta não tem permissão para alterar o registro
--    em <tabela>." (regra sem_permissao_registro). Não visível: a mesma P0001
--    "Registro indisponível ou sem permissão: <tabela>" de hoje (regra registro_indisponivel).
--
-- Funções: public.integracao_gravar, public.integracao_consultar_pedido,
-- integracao_crm_privado.sincronizar_status, public.integracao_validar_evento,
-- public.integracao_validar_leitura, erp_collab_private.integracao_arquivamento_diretoria,
-- public.integracao_clientes_valores_contrato_restritos,
-- public.integracao_proteger_confirmacao_nui, public.erp_collab_action,
-- public.proteger_atualizacao_entregavel, public.proteger_atualizacao_etapa_plano,
-- integracao_metas_privado.proteger_identidades.
--
-- O QUE NÃO MUDA: o que é aceito ou recusado (mesmas condições, na mesma ordem, na
-- mesma transação); o texto das mensagens; os ERRCODE de todas as funções exceto
-- integracao_gravar (sincronizar_status continua P0001, de que depende a retomada remota
-- do CRM; integracao_consultar_pedido continua 42501, 22023 e PT409); dono, permissões
-- (CREATE OR REPLACE mantém a ACL), SECURITY DEFINER/INVOKER, search_path e volatilidade;
-- recibos já gravados. Nenhum dado é lido para fora nem alterado. Idempotente.
--
-- Aplicativo antigo (sem PEND-15): continua parando na revisão as mesmas recusas. 42501
-- chega como HTTP 403 (categoria permissão) e 22023/PEDUS como HTTP 400 (validação):
-- as duas já levavam o pedido para a revisão, como a P0001 de antes. Muda só o texto de
-- orientação: permissão em vez de "registro apagado… recrie ou descarte".
--
-- RISCO: baixo. A consulta extra de visibilidade roda só no caminho que já termina em
-- recusa. Uma P0001 de integracao_gravar que um aparelho antigo reconhecia pelo texto
-- ("Registro indisponível…", "Identidade…", "Exclusão…") continua com o mesmo texto.
-- Fora do escopo desta frente (continuam sem DETAIL): erp_collab_private.mutate e as
-- demais funções de calendário/chat, integracao_atribuicoes_privado.proteger_mutacao,
-- integracao_projetos_privado.proteger_campos/proteger_codigo/validar_*,
-- integracao_proteger_funil_comercial, integracao_proteger_representantes e as RPC
-- próprias de CRM, ofícios, termos, ponto e financeiro.
--
-- QUANDO APLICAR: a qualquer momento, antes ou depois de publicar o aplicativo. Não
-- endurece regra nenhuma, então não depende da consulta de versões dos aparelhos.
-- Se outro SQL preparado mexer numa destas funções (por exemplo PEND-16 a PEND-20), o
-- que for aplicado por último precisa partir da definição já aplicada: a guarda
-- abaixo recusa sobrescrever uma definição diferente.
BEGIN;

DO $guarda$
DECLARE f record; atual text;
BEGIN
 -- Cada função precisa estar na definição vigente em 02/12/2026 ou já na desta
 -- frente (md5 do corpo, pg_proc.prosrc). Qualquer outra: alguém mudou a função
 -- depois desta preparação e nada é aplicado.
 FOR f IN SELECT * FROM (VALUES
  ('public.integracao_gravar(jsonb,uuid)','70af3fe108d7b10197b7d8234535feac','7b56c6a2a2c3b6d19ecec6c728dfd40c'),
  ('public.integracao_consultar_pedido(jsonb,uuid)','86612b0026b19bf5941cfb6a50643a1d','f1338ab0b7e0d30e3ed98deb1d9b1f84'),
  ('integracao_crm_privado.sincronizar_status()','b488dd8fbd6842785db817fec99cd246','280f8d8bf9790a143c6abc85d2d68773'),
  ('public.integracao_validar_evento()','46d656122d97eedfad6dd990caa0437c','10449ff7a4216aaef09a76b5e02f0f6b'),
  ('public.integracao_validar_leitura()','a82f9d3e06a46f84700493d493c333a5','fc6719a38aad078bd4a821d9abf2f340'),
  ('erp_collab_private.integracao_arquivamento_diretoria()','955a8b8ce947a07a5b296efd5bf7ae93','5c9e003ecd23440c37fadb429e0309e8'),
  ('public.integracao_clientes_valores_contrato_restritos()','27a7cb5b2268aff300f8368de8c00bf4','9ccfcf8ef5e7cbb1d1e96a9ca781685e'),
  ('public.integracao_proteger_confirmacao_nui()','2045c3eede19182221897aacb99c5236','97e7185821dad51964044fd90b0061fc'),
  ('public.erp_collab_action(text,jsonb)','0c725bbb3d2bec52fd26989f4db8e61b','fd21ac1c3919ee7b24c289d4a138d4a0'),
  ('public.proteger_atualizacao_entregavel()','5a685fbdccf712e207453ae182c2c3dd','1932ea8a1d53a5a20ec3a6983007aa92'),
  ('public.proteger_atualizacao_etapa_plano()','b9a30e81210aa901b26687c8132734fc','110fd9bbe1ebd069c5ef6e63af4f294f'),
  ('integracao_metas_privado.proteger_identidades()','1167d8755fc4728e16100f99cb09a21f','a03c75398b8ce71cfa68ba2a07706669')
 ) v(assinatura,vigente,pend15) LOOP
  SELECT md5(p.prosrc) INTO atual FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure(f.assinatura);
  IF atual IS NULL OR atual NOT IN (f.vigente,f.pend15) THEN
   RAISE EXCEPTION 'PEND-15: % mudou desde 02/12/2026 (md5 do corpo %). Refaça este SQL a partir da definição atual.',f.assinatura,coalesce(atual,'ausente');
  END IF;
 END LOOP;
END $guarda$;

CREATE OR REPLACE FUNCTION public.integracao_gravar(operacoes jsonb, pedido uuid DEFAULT gen_random_uuid())
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE op jsonb; tabela text; chave jsonb; anterior jsonb; mudancas jsonb;
 atual jsonb; colunas text; valores text; atribuicoes text; resultado jsonb; filtro text; pk text[];
 aliases jsonb:='{}'; a record; consulta text; quantidade integer; recibo public.integracao_pedidos;
 resultados_canonicos jsonb:='[]'; imagem_canonica jsonb; campos_canonicos jsonb; indice_canonico integer:=0; leitura_canonica boolean; visivel boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo) THEN RAISE EXCEPTION 'Sessão inválida' USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','sessao_invalida','campo',NULL)::text; END IF;
 IF jsonb_typeof(operacoes)<>'array' OR jsonb_array_length(operacoes)>1000 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','lote_invalido','campo',NULL)::text; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||pedido::text,0));
 SELECT * INTO recibo FROM public.integracao_pedidos r WHERE r.usuario_id=auth.uid() AND r.pedido=integracao_gravar.pedido;
 IF FOUND THEN
  IF recibo.resumo<>md5(operacoes::text) THEN RAISE EXCEPTION 'Pedido já utilizado para outra alteração' USING ERRCODE='PEDUS',DETAIL=jsonb_build_object('regra','pedido_ja_utilizado','campo',NULL)::text; END IF;
  RETURN recibo.resultado;
 END IF;
 FOR op IN SELECT value FROM jsonb_array_elements(operacoes) LOOP
  op:=public.integracao_remap_identidades(op,aliases);
  tabela:=op->>'table'; chave:=op->'key'; anterior:=op->'expected'; mudancas:=op->'changes';
  IF tabela IS NOT NULL THEN
   IF tabela NOT IN ('profiles','fin_receb_municipios','fin_receb_remessas','fin_receb_clientes','processos_kanban','processos_kanban_andamentos','processos_kanban_observacoes','processos_kanban_historico','meta_setores','metas','meta_responsaveis','meta_checklist','meta_comentarios','meta_historico','meta_arquivos','ordens_servico','ordem_servico_comentarios','planos_trabalho','etapas_plano','etapa_responsaveis','entregaveis','comentarios_plano','erp_agendas','erp_eventos','erp_conversas','integracao_complementos','integracao_moradores','integracao_nucleos','integracao_municipios','integracao_remessas','integracao_metas','integracao_planos','integracao_ordens_servico','integracao_chat','integracao_usuarios','integracao_calendario','integracao_notificacoes','integracao_auditoria','integracao_configuracoes','integracao_arquivos') THEN RAISE EXCEPTION 'Tabela não permitida' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','tabela_nao_permitida','campo',NULL,'tabela',tabela)::text; END IF;
   IF chave IS NULL OR chave='{}' OR jsonb_typeof(chave)<>'object' THEN RAISE EXCEPTION 'Identificador obrigatório' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','identificador_obrigatorio','campo',NULL,'tabela',tabela)::text; END IF;
   SELECT array_agg(attr.attname::text ORDER BY attr.attname) INTO pk FROM pg_catalog.pg_index i JOIN pg_catalog.pg_attribute attr ON attr.attrelid=i.indrelid AND attr.attnum=ANY(i.indkey)
   WHERE i.indrelid=format('public.%I',tabela)::regclass AND i.indisprimary;
   IF pk IS DISTINCT FROM ARRAY(SELECT jsonb_object_keys(chave) ORDER BY 1) THEN RAISE EXCEPTION 'Informe exatamente a chave primária do registro' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','chave_primaria_invalida','campo',NULL,'tabela',tabela)::text; END IF;
   SELECT string_agg(format('t.%I=k.%I',key,key),' AND ') INTO filtro FROM jsonb_each(chave);
   IF NOT coalesce((op->>'insert')::boolean,false) THEN
    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t, jsonb_populate_record(NULL::public.%I,$1) k WHERE %s FOR UPDATE OF t',tabela,tabela,filtro) INTO atual USING chave;
    IF atual IS NULL THEN
     -- PEND-15: a row the caller can read but not lock for update was denied by
     -- an UPDATE policy: that is a permission refusal, not a missing record.
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I t, jsonb_populate_record(NULL::public.%I,$1) k WHERE %s)',tabela,tabela,filtro) INTO visivel USING chave;
     IF visivel THEN RAISE EXCEPTION 'Esta conta não tem permissão para alterar o registro em %.',tabela USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','sem_permissao_registro','campo',NULL,'tabela',tabela)::text; END IF;
     RAISE EXCEPTION 'Registro indisponível ou sem permissão: %',tabela USING DETAIL=jsonb_build_object('regra','registro_indisponivel','campo',NULL,'tabela',tabela)::text;
    END IF;
    -- Read receipts are per-user, monotonic metadata, not a whole-chat edit.
    -- Preserve every other user's receipt and all non-chat optimistic checks.
    IF tabela='integracao_chat' AND chave->>'colecao'='conversas'
       AND NOT coalesce((op->>'remove')::boolean,false)
       AND jsonb_typeof(mudancas->'dados'->'lidaPor')='object'
       AND ((mudancas->'dados')-'lidaPor') IS NOT DISTINCT FROM ((anterior->'dados')-'lidaPor')
       AND jsonb_typeof(mudancas->'dados'->'lidaPor'->('erp_'||auth.uid()::text))='string' THEN
      mudancas:=jsonb_set(mudancas,'{dados}',
        (atual->'dados') || jsonb_build_object('lidaPor',
          coalesce(atual->'dados'->'lidaPor','{}'::jsonb) || jsonb_build_object(
            'erp_'||auth.uid()::text,
            CASE WHEN (atual->'dados'->'lidaPor'->>('erp_'||auth.uid()::text))::timestamptz >
                      (mudancas->'dados'->'lidaPor'->>('erp_'||auth.uid()::text))::timestamptz
              THEN atual->'dados'->'lidaPor'->('erp_'||auth.uid()::text)
              ELSE mudancas->'dados'->'lidaPor'->('erp_'||auth.uid()::text) END)));
      anterior:=jsonb_set(anterior,'{dados}',atual->'dados');
    END IF;
    -- A read marker is additive and owned by the caller, even from a stale draft.
    IF tabela='integracao_notificacoes' AND chave->>'colecao'='notificacoes'
       AND NOT coalesce((op->>'remove')::boolean,false)
       AND jsonb_typeof(mudancas->'dados'->'lidaPor')='array'
       AND jsonb_typeof(atual->'dados'->'lidaPor')='array'
       AND ((mudancas->'dados')-'lidaPor') IS NOT DISTINCT FROM ((anterior->'dados')-'lidaPor')
       AND (mudancas->'dados'->'lidaPor') @> jsonb_build_array('erp_'||auth.uid()::text) THEN
      mudancas:=jsonb_set(mudancas,'{dados}',
        (atual->'dados') || jsonb_build_object('lidaPor',
          CASE WHEN (atual->'dados'->'lidaPor') @> jsonb_build_array('erp_'||auth.uid()::text)
            THEN atual->'dados'->'lidaPor'
            ELSE (atual->'dados'->'lidaPor') || jsonb_build_array('erp_'||auth.uid()::text) END));
      anterior:=jsonb_set(anterior,'{dados}',atual->'dados');
    END IF;
    -- A repeated completion has one result. Keep the first recorded author/time.
    IF tabela='meta_checklist' AND NOT coalesce((op->>'remove')::boolean,false)
       AND mudancas ? 'concluido' AND (atual->'concluido') IS NOT DISTINCT FROM (mudancas->'concluido')
       AND (anterior->'concluido') IS DISTINCT FROM (mudancas->'concluido') THEN
      mudancas:=mudancas-'concluido_em'-'concluido_por';
      anterior:=anterior-'concluido_em'-'concluido_por';
    END IF;
    FOR a IN SELECT * FROM jsonb_each(coalesce(anterior,'{}')) LOOP
     IF (atual->a.key) IS DISTINCT FROM a.value THEN
      IF NOT coalesce((op->>'remove')::boolean,false) AND mudancas ? a.key THEN
       BEGIN
        mudancas:=jsonb_set(mudancas,ARRAY[a.key],public.integracao_mesclar_json_seguro(
          a.value,mudancas->a.key,atual->a.key));
       EXCEPTION WHEN SQLSTATE 'PT409' THEN
        RAISE EXCEPTION 'Alterações diferentes em %. Revise o campo % para continuar.',tabela,a.key
          USING ERRCODE='PT409',DETAIL=jsonb_build_object('regra','alteracoes_diferentes','tabela',tabela,'chave',chave,'campo',a.key)::text;
       END;
      ELSE
       RAISE EXCEPTION 'O registro mudou antes da exclusão ou alteração em %.',tabela USING ERRCODE='PT409',DETAIL=jsonb_build_object('regra','registro_mudou','campo',(a.key),'tabela',tabela)::text;
      END IF;
     END IF;
    END LOOP;
   END IF;
  END IF;
  IF coalesce((op->>'remove')::boolean,false) THEN
   IF tabela='profiles' THEN RAISE EXCEPTION 'Exclusão não permitida nesta tabela' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','exclusao_nao_permitida','campo',NULL,'tabela',tabela)::text; END IF;
   EXECUTE format('DELETE FROM public.%I t USING jsonb_populate_record(NULL::public.%I,$1) k WHERE %s',tabela,tabela,filtro) USING chave;
   GET DIAGNOSTICS quantidade=ROW_COUNT;
   IF quantidade<>1 THEN RAISE EXCEPTION 'Exclusão não autorizada' USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','exclusao_nao_autorizada','campo',NULL,'tabela',tabela)::text; END IF;
  ELSIF op ? 'action' THEN
   IF op->>'action' NOT IN ('agenda','agenda_atualizar','evento','evento_status','evento_cor','evento_mover','resposta','conversa','mensagem','exclusao','decidir_exclusao','lida','pessoal') THEN RAISE EXCEPTION 'Ação não permitida' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','acao_nao_permitida','campo',NULL)::text; END IF;
   resultado:=public.erp_collab_action(op->>'action',op->'payload');
   IF op ? 'tempId' THEN aliases:=aliases||jsonb_build_object(op->>'tempId',resultado->>'id'); END IF;
  ELSE
   IF tabela IS NULL OR mudancas IS NULL OR jsonb_typeof(mudancas)<>'object' OR mudancas='{}' THEN RAISE EXCEPTION 'Alteração inválida' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','alteracao_invalida','campo',NULL,'tabela',tabela)::text; END IF;
   IF NOT coalesce((op->>'insert')::boolean,false) AND (mudancas ? 'id' OR mudancas ? 'created_by' OR mudancas ? 'criado_por' OR mudancas ? 'referencia_tabela' OR mudancas ? 'referencia_id') THEN RAISE EXCEPTION 'Identidade do registro não pode ser alterada' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','identidade_imutavel','campo',(SELECT c FROM unnest(ARRAY['id','created_by','criado_por','referencia_tabela','referencia_id']) c WHERE mudancas ? c LIMIT 1),'tabela',tabela)::text; END IF;
   IF coalesce((op->>'insert')::boolean,false) THEN
    mudancas:=mudancas||chave;
    SELECT string_agg(format('%I',key),','), string_agg(format('r.%I',key),',') INTO colunas,valores FROM jsonb_each(mudancas);
    consulta:=format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1) r ON CONFLICT (%s) DO NOTHING',tabela,colunas,valores,tabela,
      (SELECT string_agg(format('%I',x),',') FROM unnest(pk) x));
    EXECUTE consulta USING mudancas;
    GET DIAGNOSTICS quantidade=ROW_COUNT;
    IF quantidade=0 THEN
     EXECUTE format('SELECT to_jsonb(t) FROM public.%I t, jsonb_populate_record(NULL::public.%I,$1) k WHERE %s FOR UPDATE OF t',tabela,tabela,filtro) INTO atual USING chave;
     IF atual IS NULL THEN
      EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I t, jsonb_populate_record(NULL::public.%I,$1) k WHERE %s)',tabela,tabela,filtro) INTO visivel USING chave;
      IF visivel THEN RAISE EXCEPTION 'Esta conta não tem permissão para alterar o registro em %.',tabela USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','sem_permissao_registro','campo',NULL,'tabela',tabela)::text; END IF;
      RAISE EXCEPTION 'Registro indisponível ou sem permissão: %',tabela USING DETAIL=jsonb_build_object('regra','registro_indisponivel','campo',NULL,'tabela',tabela)::text;
     END IF;
     EXECUTE format('SELECT to_jsonb(jsonb_populate_record(NULL::public.%I,$1))',tabela) INTO resultado USING mudancas;
     FOR a IN SELECT * FROM jsonb_each(mudancas) LOOP
      IF a.key IN ('created_by','criado_por','created_at','updated_at') THEN CONTINUE; END IF;
      BEGIN
       mudancas:=jsonb_set(mudancas,ARRAY[a.key],public.integracao_mesclar_json_seguro(
        CASE WHEN a.key='dados' THEN '{}'::jsonb ELSE NULL::jsonb END,resultado->a.key,atual->a.key));
      EXCEPTION WHEN SQLSTATE 'PT409' THEN
       RAISE EXCEPTION 'O item já foi criado com outro valor em %. Revise o campo %.',tabela,a.key USING ERRCODE='PT409',DETAIL=jsonb_build_object('regra','item_ja_criado','campo',(a.key),'tabela',tabela)::text;
      END;
     END LOOP;
     mudancas:=mudancas-'created_by'-'criado_por'-'created_at'-'updated_at'-'referencia_tabela'-'referencia_id';
     FOREACH colunas IN ARRAY pk LOOP mudancas:=mudancas-colunas; END LOOP;
     IF mudancas<>'{}' AND NOT atual @> mudancas THEN
      SELECT string_agg(format('%I=r.%I',key,key),',') INTO atribuicoes FROM jsonb_each(mudancas);
      EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I,$1) r, jsonb_populate_record(NULL::public.%I,$2) k WHERE %s',tabela,atribuicoes,tabela,tabela,filtro) USING mudancas,chave;
      GET DIAGNOSTICS quantidade=ROW_COUNT;
      IF quantidade<>1 THEN RAISE EXCEPTION 'Gravação não autorizada' USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','gravacao_nao_autorizada','campo',NULL,'tabela',tabela)::text; END IF;
     END IF;
    END IF;
   ELSE
    SELECT string_agg(format('%I=r.%I',key,key),',') INTO atribuicoes FROM jsonb_each(mudancas);
    EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I,$1) r, jsonb_populate_record(NULL::public.%I,$2) k WHERE %s',tabela,atribuicoes,tabela,tabela,filtro) USING mudancas,chave;
    GET DIAGNOSTICS quantidade=ROW_COUNT;
    IF quantidade<>1 THEN RAISE EXCEPTION 'Gravação não autorizada ou registro ambíguo' USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','gravacao_nao_autorizada','campo',NULL,'tabela',tabela)::text; END IF;
   END IF;
  END IF;
  -- BEGIN RECIBO_CANONICO_V1
  IF op ? 'action' AND NOT coalesce((op->>'remove')::boolean,false) THEN
   resultados_canonicos:=resultados_canonicos||jsonb_build_array(jsonb_build_object(
    'indice',indice_canonico,'tipo','acao','acao',op->>'action',
    'canonico',resultado,'versao',md5(coalesce(resultado,'null'::jsonb)::text)));
  ELSE
   imagem_canonica:=NULL;campos_canonicos:=NULL;leitura_canonica:=true;
   IF NOT coalesce((op->>'remove')::boolean,false) THEN
    -- Same invoker, RLS and locks. A hidden post-write row is unavailable,
    -- never an inferred deletion. Insert-only permissions remain supported.
    BEGIN
     EXECUTE format('SELECT to_jsonb(t) FROM public.%I t, jsonb_populate_record(NULL::public.%I,$1) k WHERE %s',tabela,tabela,filtro) INTO imagem_canonica USING chave;
    EXCEPTION WHEN insufficient_privilege THEN leitura_canonica:=false;
    END;
    IF imagem_canonica IS NULL THEN leitura_canonica:=false; END IF;
    SELECT coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) INTO campos_canonicos
     FROM jsonb_each(imagem_canonica) e
     WHERE chave ? e.key OR coalesce(op->'changes','{}'::jsonb) ? e.key
      OR e.key IN ('created_at','updated_at');
   END IF;
   resultados_canonicos:=resultados_canonicos||jsonb_build_array(jsonb_build_object(
    'indice',indice_canonico,'tipo','registro','tabela',tabela,'chave',chave,
    'removido',coalesce((op->>'remove')::boolean,false),'disponivel',leitura_canonica,
    'canonico',CASE WHEN leitura_canonica THEN campos_canonicos ELSE NULL END,
    'versao',CASE WHEN NOT leitura_canonica THEN NULL WHEN imagem_canonica IS NULL THEN md5(jsonb_build_object('tabela',tabela,'chave',chave,'removido',true)::text) ELSE md5(imagem_canonica::text) END));
  END IF;
  indice_canonico:=indice_canonico+1;
  -- END RECIBO_CANONICO_V1
 END LOOP;
 resultado:=jsonb_build_object('aliases',aliases,'protocoloRecibo',1,'pedido',pedido,
  'confirmadoEm',clock_timestamp(),'resultados',resultados_canonicos);
 INSERT INTO public.integracao_pedidos(usuario_id,pedido,resumo,resultado) VALUES(auth.uid(),pedido,md5(operacoes::text),resultado);
 RETURN resultado;
END $function$
;

CREATE OR REPLACE FUNCTION public.integracao_consultar_pedido(operacoes jsonb, pedido uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE recibo public.integracao_pedidos;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo) THEN RAISE EXCEPTION 'Sessão inválida' USING ERRCODE='42501',DETAIL=jsonb_build_object('regra','sessao_invalida','campo',NULL)::text; END IF;
 IF jsonb_typeof(operacoes)<>'array' OR jsonb_array_length(operacoes)>1000 OR pedido IS NULL THEN RAISE EXCEPTION 'Pedido inválido' USING ERRCODE='22023',DETAIL=jsonb_build_object('regra','pedido_invalido','campo',NULL)::text; END IF;
 SELECT * INTO recibo FROM public.integracao_pedidos r WHERE r.usuario_id=auth.uid() AND r.pedido=integracao_consultar_pedido.pedido;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF recibo.resumo<>md5(operacoes::text) THEN RAISE EXCEPTION 'Pedido já utilizado para outra alteração' USING ERRCODE='PT409',DETAIL=jsonb_build_object('regra','pedido_ja_utilizado','campo',NULL)::text; END IF;
 RETURN recibo.resultado;
END $function$
;

CREATE OR REPLACE FUNCTION integracao_crm_privado.sincronizar_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare card uuid; etapa text;
begin
 if tg_table_name='integracao_crm_cards' then
   if new.status is distinct from old.status and new.cliente_id is not null then
     -- A record whose own status already maps to this stage keeps its text.
     update public.integracao_moradores set dados=jsonb_set(dados,'{requerente}',coalesce(dados->'requerente','{}'::jsonb)||jsonb_build_object('statusCRM',new.status))
     where referencia_id=new.cliente_id and colecao='processos'
       and integracao_crm_privado.etapa_do_status(dados->'requerente'->>'statusCRM') is distinct from new.status;
   end if;
 else
   if new.dados->'requerente'->>'statusCRM' is distinct from old.dados->'requerente'->>'statusCRM' then
     etapa=integracao_crm_privado.etapa_do_status(new.dados->'requerente'->>'statusCRM');
     -- A status that is not a funnel stage belongs to the record only: it is
     -- saved, never mirrored, and never fails the card CHECK.
     if etapa is null then return new;end if;
     select c.id into card from public.integracao_crm_cards c
       where c.cliente_id=new.referencia_id and c.status is distinct from etapa;
     if card is not null then
       if not integracao_crm_privado.card_permitido(card) then
         -- An authenticated editor without CRM access changes the record only.
         if auth.uid() is not null and not coalesce(integracao_crm_privado.permite('crm'),false) then return new;end if;
         if not coalesce(
           auth.uid() is not null
           and tg_table_schema='public' and tg_table_name='integracao_moradores' and tg_op='UPDATE'
           and old.colecao='processos' and new.colecao='processos'
           and old.registro_id=new.registro_id
           and old.referencia_tabela='fin_receb_clientes' and new.referencia_tabela='fin_receb_clientes'
           and old.referencia_id=new.referencia_id
           and not exists(select 1 from public.integracao_moradores m
             where m.colecao='processos' and m.referencia_id=new.referencia_id and m.registro_id<>new.registro_id)
           and integracao_crm_privado.permite('crm')
           and integracao_atribuicoes_privado.permitido('clientes','editar'), false)
         then raise exception 'Status comercial exige permissão no CRM e para editar este cadastro' using detail=jsonb_build_object('regra','status_crm_sem_permissao','campo','requerente.statusCRM')::text;end if;

         -- The original UPDATE already passed its row access checks. The
         -- definer only mirrors this field; no general CRM write is exposed.
         update public.integracao_crm_cards set status=etapa
           where id=card and cliente_id=new.referencia_id and arquivado_em is null;
         if not found then raise exception 'Ficha comercial indisponível para sincronizar o status' using detail=jsonb_build_object('regra','ficha_comercial_indisponivel','campo','requerente.statusCRM')::text;end if;
       else
         update public.integracao_crm_cards set status=etapa where id=card;
       end if;
     end if;
   end if;
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.integracao_validar_evento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NOT NULL THEN
  IF NEW.cor IS DISTINCT FROM OLD.cor AND NOT erp_collab_private.integracao_gestor_calendario() THEN RAISE EXCEPTION 'Somente a administração pode alterar cores' USING DETAIL=jsonb_build_object('regra','evento_cor_administracao','campo','cor')::text; END IF;
  IF NEW.participantes IS DISTINCT FROM OLD.participantes AND EXISTS(SELECT 1 FROM unnest(NEW.participantes) p WHERE NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p AND ativo)) THEN RAISE EXCEPTION 'Participante inválido' USING DETAIL=jsonb_build_object('regra','evento_participante_invalido','campo','participantes')::text; END IF;
  IF NEW.agenda_id IS NOT NULL AND NOT NEW.publico THEN RAISE EXCEPTION 'Reservas de ativos devem ser públicas para a equipe' USING DETAIL=jsonb_build_object('regra','evento_reserva_publica','campo','publico')::text; END IF;
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.integracao_validar_leitura()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE eu text:='erp_'||auth.uid()::text;
BEGIN
 IF (NEW.dados-'lidaPor') IS DISTINCT FROM (OLD.dados-'lidaPor') OR
 (coalesce(NEW.dados->'lidaPor','[]')-eu) IS DISTINCT FROM (coalesce(OLD.dados->'lidaPor','[]')-eu)
 THEN RAISE EXCEPTION 'Somente a própria confirmação de leitura pode ser alterada' USING DETAIL=jsonb_build_object('regra','leitura_somente_propria','campo','lidaPor')::text; END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION erp_collab_private.integracao_arquivamento_diretoria()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare antes jsonb; depois jsonb;
begin
 if tg_table_name='integracao_complementos' and new.colecao not in ('municipios','remessas','nucleos','processos') then return new; end if;
 depois:=new.dados#>'{extras,arquivamento}';
 if tg_op='UPDATE' then
  antes:=old.dados#>'{extras,arquivamento}';
  if antes is not distinct from depois then return new; end if;
 elsif depois->'ativo' is distinct from 'true'::jsonb then
  return new;
 end if;
 if auth.uid() is null and current_user in ('postgres','service_role') then return new; end if;
 if erp_collab_private.integracao_diretoria() then return new; end if;
 raise exception 'Somente a Diretoria pode arquivar ou restaurar cadastros.' using errcode='42501',detail=jsonb_build_object('regra','arquivamento_so_diretoria','campo','extras.arquivamento')::text;
end $function$
;

CREATE OR REPLACE FUNCTION public.integracao_clientes_valores_contrato_restritos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  antes jsonb := to_jsonb(old);
  depois jsonb := to_jsonb(new);
  coluna text;
begin
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  foreach coluna in array array['valor_global','valor_entrada','numero_parcelas','valor_parcela','primeiro_vencimento','dia_vencimento'] loop
    if (depois -> coluna) is distinct from (antes -> coluna) then
      if not exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.ativo
          and (p.tipo in ('Administrador','Diretor Técnico','Diretor de Projetos','Comercial','Atendimentos')
            or lower(trim(coalesce(p.tipo,''))) = 'financeiro'
            or lower(trim(coalesce(p.setor,''))) = 'financeiro')
      ) then
        raise exception 'Somente Diretoria, Comercial e Financeiro podem alterar os valores do contrato do cliente.'
          using errcode = '42501', detail = jsonb_build_object('regra','valores_contrato_restritos','campo',coluna)::text;
      end if;
      return new;
    end if;
  end loop;
  return new;
end
$function$
;

CREATE OR REPLACE FUNCTION public.integracao_proteger_confirmacao_nui()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare anterior jsonb;
begin
 if new.colecao<>'nucleos' then return new; end if;
 anterior=case when TG_OP='UPDATE' then old.dados->'leiturasMatriculas' else null end;
 if (new.dados->'leiturasMatriculas') is distinct from anterior then
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and ativo and tipo in ('Administrador','Diretor de Projetos','Projetos')) then
   raise exception 'Somente Projetos ou administradores confirmam sugestões de matrícula' using errcode='42501',detail=jsonb_build_object('regra','confirmacao_matricula_restrita','campo','leiturasMatriculas')::text;
  end if;
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.erp_collab_action(op text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if op='remover_pessoal' then delete from public.erp_agenda_pessoal where usuario_id=auth.uid() and chave=left(p->>'chave',300); return jsonb_build_object('id',null); end if;
 if op='agenda' then return erp_collab_private.create_agenda(p->>'nome',coalesce(p->>'cor','#0f766e')); end if;
 if op='agenda_atualizar' then return erp_collab_private.update_agenda((p->>'id')::uuid,p->>'nome',p->>'cor'); end if;
 if op='evento_mover' then return erp_collab_private.move_event((p->>'id')::uuid,(p->>'dia')::date); end if;
 if op in ('evento','conversa') and nullif(p->>'entidade_tipo','') is not null and not erp_collab_private.entity_visible(p->>'entidade_tipo',(p->>'entidade_id')::uuid) then raise exception 'Você não tem acesso ao registro associado' using detail=jsonb_build_object('regra','registro_associado_sem_acesso','campo','entidade_id')::text; end if;
 return erp_collab_private.mutate(op,p);
end $function$
;

CREATE OR REPLACE FUNCTION public.proteger_atualizacao_entregavel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if public.can_manage_core() or exists (
    select 1 from public.profiles p where p.id=(select auth.uid()) and p.ativo
    and (lower(trim(p.tipo))='financeiro' or lower(trim(coalesce(p.setor,'')))='financeiro')
  ) then return new; end if;
  if not public.is_stage_assignee(old.etapa_id) then
    raise exception 'Usuário não possui acesso a este entregável' using detail=jsonb_build_object('regra','entregavel_sem_acesso','campo',NULL)::text;
  end if;
  if (to_jsonb(new) - array['concluido','concluido_por','concluido_em','updated_at'])
     <> (to_jsonb(old) - array['concluido','concluido_por','concluido_em','updated_at']) then
    raise exception 'Usuário comum pode apenas marcar ou desmarcar o entregável' using detail=jsonb_build_object('regra','entregavel_campos_restritos','campo','concluido')::text;
  end if;
  if new.concluido then
    new.concluido_por := (select auth.uid());
    new.concluido_em := coalesce(new.concluido_em, now());
  else new.concluido_por := null; new.concluido_em := null; end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.proteger_atualizacao_etapa_plano()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if public.can_manage_core() or exists (
    select 1 from public.profiles p where p.id=(select auth.uid()) and p.ativo
    and (lower(trim(p.tipo))='financeiro' or lower(trim(coalesce(p.setor,'')))='financeiro')
  ) then return new; end if;
  if not public.is_stage_assignee(old.id) then
    raise exception 'Usuário não possui acesso a esta etapa' using detail=jsonb_build_object('regra','etapa_sem_acesso','campo',NULL)::text;
  end if;
  if (to_jsonb(new) - array['status', 'observacoes', 'updated_at'])
     <> (to_jsonb(old) - array['status', 'observacoes', 'updated_at']) then
    raise exception 'Usuário comum pode alterar apenas status e observações' using detail=jsonb_build_object('regra','etapa_campos_restritos','campo','status')::text;
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION integracao_metas_privado.proteger_identidades()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'metas' then
    if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.created_by is distinct from old.created_by) then
      raise exception 'Identidade e autoria da meta são imutáveis' using errcode = '42501', detail = jsonb_build_object('regra','meta_identidade_imutavel','campo','id')::text;
    end if;
    if new.status = 'Concluído' and (tg_op = 'INSERT' or old.status is distinct from new.status)
      and not integracao_atribuicoes_privado.permitido('metas', 'aprovar', integracao_metas_privado.gerencia()) then
      raise exception 'Aprovação de meta não autorizada' using errcode = '42501', detail = jsonb_build_object('regra','meta_aprovacao_nao_autorizada','campo','status')::text;
    end if;
    if tg_op = 'UPDATE' and not integracao_metas_privado.visivel(old.id, true)
      and not integracao_atribuicoes_privado.permitido('metas', 'editar', false) then
      if (to_jsonb(new) - array['status', 'updated_at', 'ordem_coluna'])
        is distinct from (to_jsonb(old) - array['status', 'updated_at', 'ordem_coluna']) then
        raise exception 'Somente a gestão ou o autor pode editar os dados da meta' using errcode = '42501', detail = jsonb_build_object('regra','meta_edicao_restrita','campo',NULL)::text;
      end if;
      if new.status is distinct from old.status
        and not coalesce(new.status = 'Aguardando aprovação' and old.status = 'Em andamento', false)
        and not integracao_atribuicoes_privado.permitido('metas', 'aprovar', false) then
        raise exception 'Transição de meta não autorizada' using errcode = '42501', detail = jsonb_build_object('regra','meta_transicao_nao_autorizada','campo','status')::text;
      end if;
    end if;
  elsif tg_table_name = 'meta_responsaveis' then
    if new is distinct from old then raise exception 'Use a operação de atribuição' using errcode = '42501', detail = jsonb_build_object('regra','meta_responsaveis_por_atribuicao','campo','responsaveis')::text; end if;
  elsif tg_table_name = 'meta_checklist' then
    if new.id is distinct from old.id or new.meta_id is distinct from old.meta_id or new.created_by is distinct from old.created_by
      or (new.concluido_por is distinct from old.concluido_por and new.concluido_por is distinct from auth.uid() and new.concluido_por is not null) then
      raise exception 'Identidade ou autoria do checklist inválida' using errcode = '42501', detail = jsonb_build_object('regra','checklist_identidade_invalida','campo','concluido_por')::text;
    end if;
  elsif tg_table_name = 'meta_comentarios' then
    if new.id is distinct from old.id or new.meta_id is distinct from old.meta_id or new.autor_id is distinct from old.autor_id then
      raise exception 'Identidade e autoria do comentário são imutáveis' using errcode = '42501', detail = jsonb_build_object('regra','comentario_identidade_imutavel','campo','autor_id')::text;
    end if;
  elsif tg_table_name = 'meta_arquivos' then
    if new.id is distinct from old.id or new.meta_id is distinct from old.meta_id or new.enviado_por is distinct from old.enviado_por
      or new.caminho_storage is distinct from old.caminho_storage then
      raise exception 'Identidade e vínculo do arquivo são imutáveis' using errcode = '42501', detail = jsonb_build_object('regra','arquivo_identidade_imutavel','campo','caminho_storage')::text;
    end if;
  end if;
  return new;
end;
$function$
;

COMMIT;
