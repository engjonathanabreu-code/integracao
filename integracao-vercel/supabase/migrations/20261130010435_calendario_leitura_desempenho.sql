-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130010435).
-- BD-M3 (pente fino, onda 2): Calendário — regra de leitura avaliada uma vez por
-- consulta. APLICADA em 30/11/2026.
--
-- Hoje a leitura do Calendário (rpc/integracao_eventos) chama
-- integracao_gestor_calendario() e auth.uid() para cada evento, e a política
-- eventos_read de erp_eventos chama event_visible(id) linha a linha, que por sua vez
-- relê o próprio evento e o perfil. Com (select f()) o perfil é lido uma vez.
-- A regra é a mesma:
--   event_visible(id) = active_user() e (manager() ou agenda_id não nulo ou
--                       created_by = uid ou uid entre os participantes) — sobre a
--                       própria linha, que é a mesma lida por id (chave primária).
-- event_visible() é mantida (pode ser usada por outras regras do ERP).
-- Idempotente. Reversão: calendario_leitura_desempenho-reversao.sql (mesma pasta).

begin;

alter policy eventos_read on public.erp_eventos
  using ((select erp_collab_private.active_user())
    and ((select erp_collab_private.manager())
      or agenda_id is not null
      or created_by = (select auth.uid())
      or (select auth.uid()) = any(participantes)));

alter policy integracao_gestores_ler_evento on public.erp_eventos
  using ((select erp_collab_private.integracao_gestor_calendario()));

-- Mesmo corpo, com as funções do usuário avaliadas uma vez. CREATE OR REPLACE mantém
-- dono e permissões.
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
 WHERE (SELECT erp_collab_private.integracao_gestor_calendario()) OR e.agenda_id IS NOT NULL
 OR e.created_by=(SELECT auth.uid()) OR (SELECT auth.uid())=ANY(e.participantes);
END $function$;

commit;
