-- Reversão de 20261130010435_calendario_leitura_desempenho.sql (BD-M3).
-- Restaura as políticas e a função exatamente como lidas de produção em 29/11/2026.
-- Não toca em dados.

begin;

alter policy eventos_read on public.erp_eventos
  using (erp_collab_private.event_visible(id));

alter policy integracao_gestores_ler_evento on public.erp_eventos
  using (erp_collab_private.integracao_gestor_calendario());

CREATE OR REPLACE FUNCTION erp_collab_private.integracao_eventos()
 RETURNS SETOF erp_eventos
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo) THEN
  RAISE EXCEPTION 'Sessão inválida' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT e.* FROM public.erp_eventos e
 WHERE erp_collab_private.integracao_gestor_calendario() OR e.agenda_id IS NOT NULL
 OR e.created_by=auth.uid() OR auth.uid()=ANY(e.participantes);
END $function$;

commit;
