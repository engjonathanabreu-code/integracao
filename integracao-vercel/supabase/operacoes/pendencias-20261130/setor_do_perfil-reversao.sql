-- Reversão de supabase/operacoes/pendencias-20261130/20261202080000_setor_do_perfil.sql (PEND-20).
--
-- Devolve integracao_mailing_privado.setor, public.integracao_notificacao_visivel e a
-- política "ler" de public.integracao_notificacoes às definições vigentes em produção em
-- 02/12/2026 (setor derivado só do tipo) e remove public.integracao_setor_do_perfil.
-- Nenhum dado muda: o setor gravado em profiles.setor pelo Integração fica como está.
-- Idempotente. A guarda só deixa reverter o que estiver na definição de 02/12/2026 ou na
-- desta frente.
--
-- Efeito: Mailing e avisos voltam a seguir só o tipo do perfil; a troca de setor feita no
-- Integração continua valendo na tela, mas não nas caixas de setor nem nos avisos.
BEGIN;

DO $guarda$
DECLARE f record; atual text;
BEGIN
 FOR f IN SELECT * FROM (VALUES
  ('integracao_mailing_privado.setor(text,text)','acdbf5f3608e7de0b30ca24dbe0e0ab7','60a083f6a62d900e37e97a349d27c5a0'),
  ('public.integracao_notificacao_visivel(jsonb,uuid)','466f09be1a0ec78c76d81096e40854e7','4157dacc10c16701194e4202c33e723b')
 ) v(assinatura,vigente,pend20) LOOP
  SELECT md5(p.prosrc) INTO atual FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure(f.assinatura);
  IF atual IS NULL OR atual NOT IN (f.vigente,f.pend20) THEN
   RAISE EXCEPTION 'PEND-20 (reversão): % mudou (md5 do corpo %). Confira antes de reverter.',f.assinatura,coalesce(atual,'ausente');
  END IF;
 END LOOP;
END $guarda$;

-- Nomes sem esquema na expressão original da política (profiles, is_erp_admin).
SET LOCAL search_path TO public;
DROP POLICY IF EXISTS ler ON public.integracao_notificacoes;
CREATE POLICY ler ON public.integracao_notificacoes AS PERMISSIVE FOR SELECT TO authenticated USING (
((( SELECT
        CASE p.tipo
            WHEN 'Administrador'::text THEN 'diretoria'::text
            WHEN 'Diretor Técnico'::text THEN 'diretoria'::text
            WHEN 'Diretor de Projetos'::text THEN 'diretoria'::text
            WHEN 'Comercial'::text THEN 'comercial'::text
            WHEN 'Atendimentos'::text THEN 'comercial'::text
            WHEN 'Topografia'::text THEN 'topografia'::text
            WHEN 'Projetos'::text THEN 'projeto'::text
            WHEN 'Pós-protocolo'::text THEN 'posprotocolo'::text
            WHEN 'Jurídico'::text THEN 'juridico'::text
            ELSE 'consulta'::text
        END AS "case"
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo)) IS NOT NULL) AND ((criado_por = ( SELECT auth.uid() AS uid)) OR ( SELECT is_erp_admin() AS is_erp_admin) OR ((dados -> 'usuarios'::text) ? ('erp_'::text || (( SELECT auth.uid() AS uid))::text)) OR ((dados -> 'setores'::text) ? ( SELECT
        CASE p.tipo
            WHEN 'Administrador'::text THEN 'diretoria'::text
            WHEN 'Diretor Técnico'::text THEN 'diretoria'::text
            WHEN 'Diretor de Projetos'::text THEN 'diretoria'::text
            WHEN 'Comercial'::text THEN 'comercial'::text
            WHEN 'Atendimentos'::text THEN 'comercial'::text
            WHEN 'Topografia'::text THEN 'topografia'::text
            WHEN 'Projetos'::text THEN 'projeto'::text
            WHEN 'Pós-protocolo'::text THEN 'posprotocolo'::text
            WHEN 'Jurídico'::text THEN 'juridico'::text
            ELSE 'consulta'::text
        END AS "case"
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.ativo)))))
);
RESET search_path;

CREATE OR REPLACE FUNCTION public.integracao_notificacao_visivel(dados jsonb, dono uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.ativo AND (
 dono=p.id OR public.is_erp_admin() OR dados->'usuarios' ? ('erp_'||p.id::text) OR
 dados->'setores' ? CASE p.tipo WHEN 'Administrador' THEN 'diretoria' WHEN 'Diretor Técnico' THEN 'diretoria' WHEN 'Diretor de Projetos' THEN 'diretoria' WHEN 'Comercial' THEN 'comercial' WHEN 'Atendimentos' THEN 'comercial' WHEN 'Topografia' THEN 'topografia' WHEN 'Projetos' THEN 'projeto' WHEN 'Pós-protocolo' THEN 'posprotocolo' WHEN 'Jurídico' THEN 'juridico' ELSE 'consulta' END));
$function$;

CREATE OR REPLACE FUNCTION integracao_mailing_privado.setor(tipo text, setor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when tipo in ('Administrador','Diretor Técnico','Diretor de Projetos') then 'diretoria' when lower(trim(tipo))='financeiro' or lower(trim(setor))='financeiro' then 'financeiro' when tipo in ('Comercial','Atendimentos') then 'comercial' when tipo='Topografia' then 'topografia' when tipo='Projetos' then 'projeto' when tipo='Pós-protocolo' then 'posprotocolo' when tipo='Jurídico' then 'juridico' else 'consulta' end
$function$;

DROP FUNCTION IF EXISTS public.integracao_setor_do_perfil(text,text);

COMMIT;
