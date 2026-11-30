-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011318).
-- IA-M6 (pente-fino onda 2): limite diário de chamadas pagas à IA por usuário.
-- APLICADA em 30/11/2026. reversão em ia_limite_diario-reversao.sql.
-- A rota /api/ia chama integracao_ia_consumir_cota com a sessão do próprio usuário antes de cada
-- chamada à OpenAI. Enquanto esta função não existir, a rota segue sem limite (e registra no log).
-- O dia é o dia civil de São Paulo. Cada linha guarda só usuário, dia e contagem; nenhum conteúdo.

CREATE TABLE IF NOT EXISTS public.integracao_ia_uso_diario (
 usuario_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 dia date NOT NULL,
 chamadas integer NOT NULL DEFAULT 0 CHECK (chamadas >= 0),
 atualizado_em timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (usuario_id, dia)
);
ALTER TABLE public.integracao_ia_uso_diario ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.integracao_ia_uso_diario FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.integracao_ia_uso_diario IS 'IA-M6: contagem diária de chamadas à IA por usuário. Acesso só pela função integracao_ia_consumir_cota.';

-- Soma uma chamada ao dia do usuário da sessão, se ainda estiver abaixo do limite.
-- Devolve {permitido, usadas, limite}. Chamar com outro limite só muda a resposta para o próprio usuário.
CREATE OR REPLACE FUNCTION public.integracao_ia_consumir_cota(p_limite integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
 v_uid uuid := auth.uid();
 v_dia date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
 v_usadas integer;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sessão ausente.' USING ERRCODE = '28000'; END IF;
 IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100000 THEN RAISE EXCEPTION 'Limite inválido.' USING ERRCODE = '22023'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.ativo IS TRUE) THEN
  RETURN jsonb_build_object('permitido', false, 'usadas', 0, 'limite', p_limite);
 END IF;
 INSERT INTO public.integracao_ia_uso_diario AS u (usuario_id, dia, chamadas)
 VALUES (v_uid, v_dia, 1)
 ON CONFLICT (usuario_id, dia) DO UPDATE SET chamadas = u.chamadas + 1, atualizado_em = now()
  WHERE u.chamadas < p_limite
 RETURNING u.chamadas INTO v_usadas;
 IF v_usadas IS NULL THEN
  SELECT u.chamadas INTO v_usadas FROM public.integracao_ia_uso_diario u WHERE u.usuario_id = v_uid AND u.dia = v_dia;
  RETURN jsonb_build_object('permitido', false, 'usadas', v_usadas, 'limite', p_limite);
 END IF;
 RETURN jsonb_build_object('permitido', true, 'usadas', v_usadas, 'limite', p_limite);
END
$$;
REVOKE ALL ON FUNCTION public.integracao_ia_consumir_cota(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_ia_consumir_cota(integer) TO authenticated;
