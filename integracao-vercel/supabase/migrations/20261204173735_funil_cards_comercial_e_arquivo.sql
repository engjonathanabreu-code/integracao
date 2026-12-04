-- Fluxo institucional do CRM: o Comercial passa a criar, mover e detalhar cards em Reserva, Preparação
-- e Venda, e a arquivar/restaurar municípios das Nuvens e da Prospecção.
-- APLICADA em 04/12/2026 às 14h37 (Brasília), versão remota 20261204173735, depois de ensaio em produção como
-- usuário Comercial (arquivar, criar card com detalhes e mover aceitos; apagar card recusado; tudo desfeito).
-- Prova logo depois: função nova ativa, gatilho habilitado, anon sem execução, fluxo intacto (6 municípios).
-- Reversão: supabase/operacoes/funil-institucional-20261204/funil-cards-comercial-e-arquivo-reversao.sql
--  (volta a função de 20261015234214).
--
-- Substitui só a função do gatilho proteger_funil_comercial (registro config/funilInstitucional).
-- Diretoria e demais perfis continuam como estão (o gatilho só age para o perfil Comercial ativo);
-- políticas, gatilhos e demais registros de configuração não mudam.
--
-- O Comercial pode:
--  municípios: cadastrar (id, nome, UF, etapa; sem vínculos externos); mudar a etapa; arquivar
--   (arquivado = {em, por}) se estiver nas Nuvens ou em Prospecção; restaurar (tirar arquivado).
--   Nunca apagar município nem mudar outros campos. Arquivado não conta no limite de 4 da Prospecção.
--  cards (núcleos do fluxo): criar com nucleoId, cidadeId, nome (título, 2 a 120), carteira e descricao
--   opcional (até 2000), ligado a município não arquivado que já passou pela Prospecção;
--   mudar carteira e descricao dos existentes. Nunca apagar card nem mudar outros campos.
--  histórico: só acrescentar.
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
   IF (nucleo-'carteira'-'descricao') IS DISTINCT FROM (antigo-'carteira'-'descricao') THEN RAISE EXCEPTION 'Preserve os dados do card ao mover ou detalhar' USING ERRCODE='42501'; END IF;
   IF nucleo IS NOT DISTINCT FROM antigo THEN CONTINUE; END IF;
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
