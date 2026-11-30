-- Reversão de 20261130132648_moradores_carga_indices.sql (USO-C5).
--
-- Recria integracao_moradores_carga(text, boolean, integer, boolean) exatamente como
-- está em produção desde 30/11/2026 (texto idêntico ao de
-- 20261130010650_moradores_carga_paginada.sql; md5 do corpo conferido em pg_proc:
-- 338400ec9de0b5b83930c7cb5b192e54). Mesma assinatura: CREATE OR REPLACE mantém as
-- permissões (authenticated e service_role). Não toca em dados nem no app.
-- Idempotente.

begin;

CREATE OR REPLACE FUNCTION public.integracao_moradores_carga(municipio text DEFAULT NULL::text, resumo boolean DEFAULT true, inicio integer DEFAULT 0, clientes_paginados boolean DEFAULT false)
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

commit;
