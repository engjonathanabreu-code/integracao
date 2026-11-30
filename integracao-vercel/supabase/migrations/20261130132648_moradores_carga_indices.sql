-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130132648).
-- USO-C5 (pente fino, onda 4): carga do município mais leve para o banco, sem mudar
-- o contrato. APLICADO em 30/11/2026.
--
-- Hoje cada página de integracao_moradores_carga(municipio, ...) com município:
--  - filtra os clientes por c.municipio_id::text = municipio, o que impede o índice
--    fin_receb_clientes_municipio_idx (varre os cerca de 11,6 mil clientes);
--  - filtra as fichas por "referencia_id IN (clientes do município) OR (referencia_id
--    IS NULL AND municipioId)": o OR faz o banco percorrer todas as fichas da coleção
--    processos (cerca de 11,5 mil) aplicando a RLS de integracao_moradores em cada
--    uma, em toda página e de novo na contagem da página 0.
-- Em pg_stat_statements (desde 25/11/2026) a chamada antiga tem média de 338 ms e
-- máximo de 7,3 s, perto do limite de 8 s; houve 13 falhas por tempo esgotado em 24 h.
--
-- Esta versão compara o município como uuid (usa o índice de clientes) e troca o OR
-- por duas leituras separadas pelo índice integracao_financeiro_cliente_idx
-- (referencia_id, registro_id) da coleção processos, juntadas na mesma ordem
-- (registro_id) com o mesmo LIMIT/OFFSET. Sem município (resumo geral) nada muda.
-- Plano conferido com EXPLAIN (sem executar) em produção: Bitmap Index Scan em
-- fin_receb_clientes_municipio_idx + Index Scan em integracao_financeiro_cliente_idx.
--
-- Mesmo contrato: mesma assinatura, parâmetros, resposta, ordem, paginação de 500,
-- revisao_clientes, total e total_clientes. Município que não é um uuid em minúsculas
-- continua sem resultado (antes a comparação de texto também não achava nada).
-- Mesma segurança: SECURITY INVOKER (RLS de quem chama), perfil ativo obrigatório.
-- CREATE OR REPLACE com a mesma assinatura mantém as permissões atuais
-- (authenticated e service_role, sem anon). Não toca em dados. Nenhuma mudança de app
-- é necessária: a carga do município, api/resumo-moradores.js e
-- server/contatos-nucleo.js passam a usar esta versão sozinhos.
-- Idempotente. Reversão: moradores_carga_indices-reversao.sql (mesma pasta).

begin;

CREATE OR REPLACE FUNCTION public.integracao_moradores_carga(municipio text DEFAULT NULL::text, resumo boolean DEFAULT true, inicio integer DEFAULT 0, clientes_paginados boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
DECLARE clientes jsonb; complementos jsonb; total bigint; total_clientes bigint; revisao_clientes text; mun uuid;
BEGIN
 IF NOT resumo AND municipio IS NULL THEN RAISE EXCEPTION 'Informe o município para abrir os moradores'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND ativo) THEN RAISE EXCEPTION 'Perfil ativo necessário' USING ERRCODE='42501'; END IF;
 -- Mesmo critério de antes (municipio_id::text = municipio): só um uuid em minúsculas acha clientes.
 IF municipio ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN mun:=municipio::uuid; END IF;
 IF clientes_paginados THEN
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('id',c.id,'municipio_id',c.municipio_id,'remessa_id',c.remessa_id,'codigo',c.codigo,'nome',c.nome,'cpf_cnpj',c.cpf_cnpj,'ativo',c.ativo) ELSE to_jsonb(c) END ORDER BY c.id),'[]'::jsonb)
 INTO clientes FROM (SELECT * FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id=mun ORDER BY c.id LIMIT 500 OFFSET greatest(inicio,0)) c;
 ELSIF inicio=0 THEN
 SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('id',c.id,'municipio_id',c.municipio_id,'remessa_id',c.remessa_id,'codigo',c.codigo,'nome',c.nome,'cpf_cnpj',c.cpf_cnpj,'ativo',c.ativo) ELSE to_jsonb(c) END ORDER BY c.id),'[]'::jsonb)
 INTO clientes FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id=mun;
 ELSE clientes='[]'::jsonb; END IF;
 IF municipio IS NULL THEN
  SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('colecao',e.colecao,'registro_id',e.registro_id,'referencia_id',e.referencia_id,'dados',
    public.integracao_pendencias_insumos(e.dados)
    ) ELSE to_jsonb(e) END ORDER BY e.registro_id),'[]'::jsonb)
  INTO complementos FROM (SELECT * FROM public.integracao_moradores e WHERE e.colecao='processos' ORDER BY e.registro_id LIMIT 500 OFFSET greatest(inicio,0))e;
  IF inicio=0 THEN SELECT count(*) INTO total FROM public.integracao_moradores e WHERE e.colecao='processos'; END IF;
 ELSE
  -- As duas partes são disjuntas (referencia_id preenchido / nulo), como as do OR anterior.
  SELECT coalesce(jsonb_agg(CASE WHEN resumo THEN jsonb_build_object('colecao',e.colecao,'registro_id',e.registro_id,'referencia_id',e.referencia_id,'dados',
    public.integracao_pendencias_insumos(e.dados)
    ) ELSE to_jsonb(e) END ORDER BY e.registro_id),'[]'::jsonb)
  INTO complementos FROM (SELECT * FROM (
    SELECT * FROM public.integracao_moradores e WHERE e.colecao='processos' AND e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id=mun)
    UNION ALL
    SELECT * FROM public.integracao_moradores e WHERE e.colecao='processos' AND e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio
  ) u ORDER BY u.registro_id LIMIT 500 OFFSET greatest(inicio,0))e;
  IF inicio=0 THEN SELECT (SELECT count(*) FROM public.integracao_moradores e WHERE e.colecao='processos' AND e.referencia_id IN (SELECT c.id FROM public.fin_receb_clientes c WHERE c.municipio_id=mun))
    +(SELECT count(*) FROM public.integracao_moradores e WHERE e.colecao='processos' AND e.referencia_id IS NULL AND e.dados->>'municipioId'=municipio) INTO total; END IF;
 END IF;
 IF NOT clientes_paginados THEN RETURN jsonb_build_object('clientes',clientes,'complementos',complementos,'total',total); END IF;
 IF inicio=0 THEN SELECT count(*) INTO total_clientes FROM public.fin_receb_clientes c WHERE municipio IS NULL OR c.municipio_id=mun; END IF;
 SELECT r.versao::text INTO revisao_clientes FROM public.integracao_revisoes r WHERE r.modulo='clientes';
 RETURN jsonb_build_object('clientes',clientes,'complementos',complementos,'total',total,'total_clientes',total_clientes,'revisao_clientes',revisao_clientes);
END $function$;

commit;
