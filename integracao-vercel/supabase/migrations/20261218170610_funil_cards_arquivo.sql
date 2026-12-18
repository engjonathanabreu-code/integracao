-- Fluxo institucional do CRM: o Comercial passa a arquivar e restaurar cards de Reserva, Preparação e Venda.
-- APLICADA em 18/12/2026 às 14h06 (Brasília), versão remota 20261218170610, com autorização do dono, depois de
-- ensaio em produção como usuário Comercial no mesmo dia (arquivar e restaurar card aceitos; mover card arquivado e
-- apagar card recusados; tudo desfeito). Prova logo depois: função nova ativa, gatilho habilitado, anon sem execução,
-- fluxo intacto (24 municípios, 15 cards).
-- Reversão: supabase/operacoes/funil-institucional-20261204/funil-cards-arquivo-reversao.sql
--  (volta a função de 20261204173735).
--
-- Substitui só a função do gatilho proteger_funil_comercial (registro config/funilInstitucional).
-- Diretoria e demais perfis continuam como estão (o gatilho só age para o perfil Comercial ativo);
-- políticas, gatilhos e demais registros de configuração não mudam.
--
-- Tudo da versão 20261204173735 continua igual. Acrescenta, para cards existentes:
--  arquivar: grava arquivado = {em, por} (só essas chaves; em com data, por com nome), sem mudar etapa
--   nem detalhes na mesma gravação;
--  restaurar: tira arquivado, sem mudar etapa nem detalhes na mesma gravação;
--  card arquivado: não muda etapa, detalhes nem o registro do arquivamento (restaure antes).
--  Card novo continua sem arquivado (lista fechada de chaves). Apagar card continua proibido.
CREATE OR REPLACE FUNCTION public.integracao_proteger_funil_comercial() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE anterior jsonb; atual jsonb; cidade jsonb; antiga jsonb; nucleo jsonb; antigo jsonb; dono jsonb;
BEGIN
 IF NEW.colecao<>'config' OR NEW.registro_id<>'funilInstitucional'
 OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo AND tipo='Comercial') THEN RETURN NEW; END IF;
 anterior:=CASE WHEN TG_OP='INSERT' THEN '{"versao":1,"cidades":[],"nucleos":[],"historico":[]}'::jsonb ELSE OLD.dados->'valor' END;
 anterior:=jsonb_set(anterior,'{nucleos}',coalesce(anterior->'nucleos','[]'::jsonb),true);
 atual:=NEW.dados->'valor';
 IF jsonb_typeof(atual->'cidades') IS DISTINCT FROM 'array' OR jsonb_typeof(atual->'historico') IS DISTINCT FROM 'array'
 OR jsonb_typeof(atual->'nucleos') IS DISTINCT FROM 'array'
 OR (atual-'cidades'-'historico'-'nucleos') IS DISTINCT FROM (anterior-'cidades'-'historico'-'nucleos')
 OR (NEW.dados-'valor') IS DISTINCT FROM (CASE WHEN TG_OP='INSERT' THEN '{"id":"funilInstitucional"}'::jsonb ELSE OLD.dados-'valor' END) THEN
 RAISE EXCEPTION 'O Comercial pode cadastrar, mover e arquivar municípios e criar e detalhar cards, preservando os demais dados do fluxo' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND (NEW.colecao,NEW.registro_id,NEW.criado_por,NEW.referencia_tabela,NEW.referencia_id) IS DISTINCT FROM (OLD.colecao,OLD.registro_id,OLD.criado_por,OLD.referencia_tabela,OLD.referencia_id) THEN
 RAISE EXCEPTION 'Preserve a identidade do fluxo' USING ERRCODE='42501'; END IF;
 -- Municípios
 IF (SELECT count(*) FROM jsonb_array_elements(atual->'cidades') c WHERE c->>'etapa'='prospeccao' AND c->'arquivado' IS NULL)>4 THEN RAISE EXCEPTION 'Prospecção já acompanha quatro municípios'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(atual->'cidades') c GROUP BY c->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Município repetido no fluxo'; END IF;
 FOR antiga IN SELECT value FROM jsonb_array_elements(anterior->'cidades') LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(atual->'cidades') c WHERE c->>'id'=antiga->>'id') THEN RAISE EXCEPTION 'Preserve os municípios existentes' USING ERRCODE='42501'; END IF;
 END LOOP;
 FOR cidade IN SELECT value FROM jsonb_array_elements(atual->'cidades') LOOP
  antiga:=NULL;
  SELECT value INTO antiga FROM jsonb_array_elements(anterior->'cidades') c WHERE c->>'id'=cidade->>'id';
  IF antiga IS NOT NULL THEN
   IF (cidade-'etapa'-'arquivado') IS DISTINCT FROM (antiga-'etapa'-'arquivado') THEN RAISE EXCEPTION 'Preserve os dados do município ao mover' USING ERRCODE='42501'; END IF;
   IF antiga->'arquivado' IS NOT NULL AND cidade->'arquivado' IS NOT NULL AND (cidade->'arquivado') IS DISTINCT FROM (antiga->'arquivado') THEN RAISE EXCEPTION 'Preserve o registro do arquivamento' USING ERRCODE='42501'; END IF;
   IF antiga->'arquivado' IS NOT NULL AND cidade->'arquivado' IS NOT NULL AND (cidade->>'etapa') IS DISTINCT FROM (antiga->>'etapa') THEN RAISE EXCEPTION 'Restaure o município antes de mudar a etapa'; END IF;
   IF antiga->'arquivado' IS NULL AND cidade->'arquivado' IS NOT NULL THEN
    IF jsonb_typeof(cidade->'arquivado') IS DISTINCT FROM 'object' OR ((cidade->'arquivado')-'em'-'por')<>'{}'
     OR length(coalesce(cidade->'arquivado'->>'em',''))<10 OR length(trim(coalesce(cidade->'arquivado'->>'por','')))<2 THEN RAISE EXCEPTION 'Arquivamento inválido'; END IF;
    IF (antiga->>'etapa') NOT IN ('nuvens','prospeccao') OR (cidade->>'etapa') IS DISTINCT FROM (antiga->>'etapa') THEN RAISE EXCEPTION 'Somente municípios nas Nuvens ou em Prospecção podem ser arquivados'; END IF;
   END IF;
  ELSIF nullif(cidade->>'id','') IS NULL OR length(trim(cidade->>'nome'))<2 OR coalesce(cidade->>'uf','')!~'^[A-Z]{2}$'
    OR (cidade-'id'-'nome'-'uf'-'etapa')<>'{}' THEN RAISE EXCEPTION 'Informe município e UF sem vínculos externos'; END IF;
  IF coalesce(cidade->>'etapa','') NOT IN ('nuvens','prospeccao','carteiras') THEN RAISE EXCEPTION 'Etapa municipal inválida'; END IF;
 END LOOP;
 -- Cards (núcleos do fluxo)
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(atual->'nucleos') n GROUP BY n->>'nucleoId' HAVING count(*)>1) THEN RAISE EXCEPTION 'Card repetido no fluxo'; END IF;
 FOR antigo IN SELECT value FROM jsonb_array_elements(anterior->'nucleos') LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(atual->'nucleos') n WHERE n->>'nucleoId'=antigo->>'nucleoId') THEN RAISE EXCEPTION 'Preserve os cards existentes' USING ERRCODE='42501'; END IF;
 END LOOP;
 FOR nucleo IN SELECT value FROM jsonb_array_elements(atual->'nucleos') LOOP
  antigo:=NULL;
  SELECT value INTO antigo FROM jsonb_array_elements(anterior->'nucleos') n WHERE n->>'nucleoId'=nucleo->>'nucleoId';
  IF antigo IS NOT NULL THEN
   IF (nucleo-'carteira'-'descricao'-'arquivado') IS DISTINCT FROM (antigo-'carteira'-'descricao'-'arquivado') THEN RAISE EXCEPTION 'Preserve os dados do card ao mover ou detalhar' USING ERRCODE='42501'; END IF;
   IF nucleo IS NOT DISTINCT FROM antigo THEN CONTINUE; END IF;
   IF antigo->'arquivado' IS NOT NULL AND nucleo->'arquivado' IS NOT NULL THEN
    IF (nucleo->'arquivado') IS DISTINCT FROM (antigo->'arquivado') THEN RAISE EXCEPTION 'Preserve o registro do arquivamento' USING ERRCODE='42501'; END IF;
    RAISE EXCEPTION 'Restaure o card antes de alterar';
   END IF;
   IF antigo->'arquivado' IS NULL AND nucleo->'arquivado' IS NOT NULL THEN
    IF jsonb_typeof(nucleo->'arquivado') IS DISTINCT FROM 'object' OR ((nucleo->'arquivado')-'em'-'por')<>'{}'
     OR length(coalesce(nucleo->'arquivado'->>'em',''))<10 OR length(trim(coalesce(nucleo->'arquivado'->>'por','')))<2 THEN RAISE EXCEPTION 'Arquivamento inválido'; END IF;
    IF (nucleo-'arquivado') IS DISTINCT FROM antigo THEN RAISE EXCEPTION 'Arquive o card sem alterar etapa ou detalhes'; END IF;
   END IF;
   IF antigo->'arquivado' IS NOT NULL AND nucleo->'arquivado' IS NULL AND nucleo IS DISTINCT FROM (antigo-'arquivado') THEN RAISE EXCEPTION 'Restaure o card sem alterar etapa ou detalhes'; END IF;
  ELSE
   IF nullif(nucleo->>'nucleoId','') IS NULL OR (nucleo-'nucleoId'-'cidadeId'-'nome'-'carteira'-'descricao')<>'{}'
    OR length(trim(coalesce(nucleo->>'nome','')))<2 OR length(trim(nucleo->>'nome'))>120 THEN RAISE EXCEPTION 'Informe o título do card sem vínculos externos'; END IF;
   dono:=NULL;
   SELECT value INTO dono FROM jsonb_array_elements(atual->'cidades') c WHERE c->>'id'=nucleo->>'cidadeId';
   IF dono IS NULL OR dono->'arquivado' IS NOT NULL OR (dono->>'etapa') IS DISTINCT FROM 'carteiras' THEN RAISE EXCEPTION 'O município do card precisa ter passado pela Prospecção'; END IF;
  END IF;
  IF coalesce(nucleo->>'carteira','') NOT IN ('reserva','preparacao','venda') THEN RAISE EXCEPTION 'Etapa do card inválida'; END IF;
  IF nucleo ? 'descricao' AND (jsonb_typeof(nucleo->'descricao') IS DISTINCT FROM 'string' OR length(nucleo->>'descricao')>2000) THEN RAISE EXCEPTION 'Detalhes do card aceitam até 2000 caracteres'; END IF;
 END LOOP;
 IF NOT (atual->'historico') @> (anterior->'historico') THEN RAISE EXCEPTION 'Preserve o histórico do fluxo' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.integracao_proteger_funil_comercial() FROM PUBLIC,anon;
