-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130010650).
-- BD-C2 (pente fino, onda 2): a carga de clientes passa a poder vir em páginas.
-- APLICADA em 30/11/2026.
--
-- Hoje integracao_moradores_carga devolve na página 0 todos os clientes do filtro numa
-- chamada só (no resumo geral via integracao_moradores_pagina_v2: os 11.605 clientes,
-- cerca de 3,5 MB), perto do limite de 8 s por consulta; os complementos já vêm de 500 em
-- 500. Com o novo parâmetro clientes_paginados = true, os clientes também vêm de 500 em
-- 500 (mesma ordem por id, mesmo contador "inicio" dos complementos) e a página 0 traz
-- total_clientes, além de total (complementos). Quem chama lê até
-- inicio >= max(total, total_clientes).
-- Cada página paginada traz também revisao_clientes (versão do módulo 'clientes' em
-- integracao_revisoes, que sobe a cada mudança em fin_receb_clientes e
-- integracao_moradores), lida no mesmo instante das linhas. Quem chama compara a
-- revisão de todas as páginas e recomeça a leitura se ela mudou: uma exclusão e uma
-- inclusão entre duas páginas deslocam o OFFSET sem mudar o total.
--
-- Compatível: sem o parâmetro (padrão false) a resposta é idêntica à de hoje, para o app
-- já publicado, server/contatos-nucleo.js e chamadas posicionais. Mesma segurança: sem
-- SECURITY DEFINER (RLS do chamador), perfil ativo obrigatório, mesmas permissões.
-- integracao_moradores_pagina_v2 ganha o mesmo parâmetro e o repassa; a conferência de
-- revisão não muda.
--
-- A função é recriada (DROP + CREATE) em vez de sobrecarregada: duas versões com os
-- mesmos parâmetros nomeados deixariam o PostgREST sem saber qual chamar (PGRST203).
-- ORDEM DE PUBLICAÇÃO: aplicar este arquivo ANTES de publicar o app que envia
-- clientes_paginados. Se o app chegar antes, ele volta sozinho à carga antiga (PGRST202).
-- Idempotente. Reversão: moradores_carga_paginada-reversao.sql (mesma pasta).

begin;

drop function if exists public.integracao_moradores_carga(text, boolean, integer);
drop function if exists public.integracao_moradores_carga(text, boolean, integer, boolean);

CREATE FUNCTION public.integracao_moradores_carga(municipio text DEFAULT NULL::text, resumo boolean DEFAULT true, inicio integer DEFAULT 0, clientes_paginados boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
DECLARE clientes jsonb; complementos jsonb; total bigint; total_clientes bigint; revisao_clientes text;
BEGIN
 IF NOT resumo AND municipio IS NULL THEN RAISE EXCEPTION 'Informe o município para abrir os moradores'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND ativo) THEN RAISE EXCEPTION 'Perfil ativo necessário' USING ERRCODE='42501'; END IF;
 IF clientes_paginados THEN
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('id',c.id,'municipio_id',c.municipio_id,'remessa_id',c.remessa_id,'codigo',c.codigo,'nome',c.nome,'cpf_cnpj',c.cpf_cnpj,'ativo',c.ativo) ELSE to_jsonb(c) END ORDER BY c.id),'[]'::jsonb)
 INTO clientes FROM (SELECT * FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id::text=municipio ORDER BY c.id LIMIT 500 OFFSET greatest(inicio,0)) c;
 ELSIF inicio=0 THEN
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('id',c.id,'municipio_id',c.municipio_id,'remessa_id',c.remessa_id,'codigo',c.codigo,'nome',c.nome,'cpf_cnpj',c.cpf_cnpj,'ativo',c.ativo) ELSE to_jsonb(c) END ORDER BY c.id),'[]'::jsonb)
 INTO clientes FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id::text=municipio;
 ELSE clientes='[]'::jsonb; END IF;
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('colecao',e.colecao,'registro_id',e.registro_id,'referencia_id',e.referencia_id,'dados',
   public.integracao_pendencias_insumos(e.dados)
   ) ELSE to_jsonb(e) END ORDER BY e.registro_id),'[]'::jsonb)
 INTO complementos FROM (SELECT * FROM public.integracao_moradores e
 WHERE e.colecao='processos' AND (municipio IS NULL OR e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id::text=municipio) OR (e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio)) ORDER BY e.registro_id LIMIT 500 OFFSET greatest(inicio,0))e;
 IF inicio=0 THEN SELECT count(*) INTO total FROM public.integracao_moradores e WHERE e.colecao='processos' AND (municipio IS NULL OR e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id::text=municipio) OR (e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio)); END IF;
 IF NOT clientes_paginados THEN RETURN jsonb_build_object('clientes',clientes,'complementos',complementos,'total',total); END IF;
 IF inicio=0 THEN SELECT count(*) INTO total_clientes FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id::text=municipio; END IF;
 SELECT r.versao::text INTO revisao_clientes FROM public.integracao_revisoes r WHERE r.modulo='clientes';
 RETURN jsonb_build_object('clientes',clientes,'complementos',complementos,'total',total,'total_clientes',total_clientes,'revisao_clientes',revisao_clientes);
END $function$;

REVOKE ALL ON FUNCTION public.integracao_moradores_carga(text, boolean, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_moradores_carga(text, boolean, integer, boolean) TO authenticated, service_role;

drop function if exists public.integracao_moradores_pagina_v2(integer, text);
drop function if exists public.integracao_moradores_pagina_v2(integer, text, boolean);

CREATE FUNCTION public.integracao_moradores_pagina_v2(inicio integer DEFAULT 0, revisao text DEFAULT NULL::text, clientes_paginados boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
DECLARE atual text; resultado jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND ativo) THEN
  RAISE EXCEPTION 'Perfil ativo necessário' USING ERRCODE='42501';
 END IF;
 IF inicio IS NULL OR inicio<0 OR inicio%500<>0 OR inicio>1000000 THEN
  RAISE EXCEPTION 'Página inválida' USING ERRCODE='PT422';
 END IF;
 -- STABLE: version and rows share the same statement snapshot, including nested RPC.
 SELECT md5(coalesce(jsonb_object_agg(modulo,versao ORDER BY modulo),'{}')::text)
 INTO atual FROM public.integracao_revisoes;
 IF inicio>0 AND revisao IS NULL OR revisao IS NOT NULL AND revisao<>atual THEN
  RAISE EXCEPTION 'O conjunto mudou durante a leitura. Atualize e tente novamente.' USING ERRCODE='PT409';
 END IF;
 resultado:=public.integracao_moradores_carga(NULL,true,inicio,coalesce(clientes_paginados,false));
 RETURN resultado||jsonb_build_object('revisao',atual);
END $function$;

REVOKE ALL ON FUNCTION public.integracao_moradores_pagina_v2(integer, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_moradores_pagina_v2(integer, text, boolean) TO authenticated, service_role;

commit;
