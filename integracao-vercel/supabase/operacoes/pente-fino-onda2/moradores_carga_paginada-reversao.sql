-- Reversão de 20261130010650_moradores_carga_paginada.sql (BD-C2). Recria as duas
-- funções exatamente como lidas de pg_proc em produção em 29/11/2026, com as mesmas
-- permissões (authenticated e service_role). Não toca em dados.
-- Antes de reverter, publique de volta o app sem clientes_paginados; o app desta onda
-- também volta sozinho à carga antiga quando o parâmetro não existe (PGRST202).

begin;

drop function if exists public.integracao_moradores_pagina_v2(integer, text, boolean);
drop function if exists public.integracao_moradores_carga(text, boolean, integer, boolean);

CREATE OR REPLACE FUNCTION public.integracao_moradores_carga(municipio text DEFAULT NULL::text, resumo boolean DEFAULT true, inicio integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
DECLARE clientes jsonb; complementos jsonb; total bigint;
BEGIN
 IF NOT resumo AND municipio IS NULL THEN RAISE EXCEPTION 'Informe o município para abrir os moradores'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND ativo) THEN RAISE EXCEPTION 'Perfil ativo necessário' USING ERRCODE='42501'; END IF;
 IF inicio=0 THEN
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('id',c.id,'municipio_id',c.municipio_id,'remessa_id',c.remessa_id,'codigo',c.codigo,'nome',c.nome,'cpf_cnpj',c.cpf_cnpj,'ativo',c.ativo) ELSE to_jsonb(c) END ORDER BY c.id),'[]'::jsonb)
 INTO clientes FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id::text=municipio;
 ELSE clientes='[]'::jsonb; END IF;
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('colecao',e.colecao,'registro_id',e.registro_id,'referencia_id',e.referencia_id,'dados',
   public.integracao_pendencias_insumos(e.dados)
   ) ELSE to_jsonb(e) END ORDER BY e.registro_id),'[]'::jsonb)
 INTO complementos FROM (SELECT * FROM public.integracao_moradores e
 WHERE e.colecao='processos' AND (municipio IS NULL OR e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id::text=municipio) OR (e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio)) ORDER BY e.registro_id LIMIT 500 OFFSET greatest(inicio,0))e;
 IF inicio=0 THEN SELECT count(*) INTO total FROM public.integracao_moradores e WHERE e.colecao='processos' AND (municipio IS NULL OR e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id::text=municipio) OR (e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio)); END IF;
 RETURN jsonb_build_object('clientes',clientes,'complementos',complementos,'total',total);
END $function$;

REVOKE ALL ON FUNCTION public.integracao_moradores_carga(text, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_moradores_carga(text, boolean, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.integracao_moradores_pagina_v2(inicio integer DEFAULT 0, revisao text DEFAULT NULL::text)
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
 resultado:=public.integracao_moradores_carga(NULL,true,inicio);
 RETURN resultado||jsonb_build_object('revisao',atual);
END $function$;

REVOKE ALL ON FUNCTION public.integracao_moradores_pagina_v2(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_moradores_pagina_v2(integer, text) TO authenticated, service_role;

commit;
