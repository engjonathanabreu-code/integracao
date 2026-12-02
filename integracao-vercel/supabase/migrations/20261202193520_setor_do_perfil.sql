-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193520), com autorização do dono.
-- PEND-20 (Fase 2 das pendências de sincronização, 02/12/2026): setor do usuário.
-- Decisão D5 do dono: o setor é editado no Integração e profiles.setor passa a ficar
-- igual ao que o Integração grava.
--
-- PREPARADO, NÃO APLICADO. Nada em supabase/migrations/. Reversão:
-- supabase/operacoes/pendencias-20261130/setor_do_perfil-reversao.sql.
-- Teste: tests/pend20-setor-do-perfil-sql.test.js (PGlite).
--
-- Ponto de partida: definições vigentes em produção em 02/12/2026 (projeto
-- ycdsyilyvaxslkwbkxyo), lidas com pg_get_functiondef e pg_policies. A guarda abaixo
-- não aplica nada se alguma delas tiver mudado depois.
--
-- O QUE FOI CONFERIDO NO BANCO E NÃO PRECISA DE SQL: quem grava profiles. As políticas
-- profiles_admin_all (is_admin) e erp_admin_full_access (is_erp_admin) dão UPDATE só ao
-- Administrador ativo; integracao_gravar (SECURITY INVOKER) já aceita a tabela profiles.
-- O aplicativo (PEND-20) grava o setor por integracao_gravar, como já grava nome, e-mail e
-- situação. Nenhuma permissão nova é criada: Diretor Técnico e Diretor de Projetos
-- continuam sem gravar profiles (o formulário avisa antes). Abrir isso para eles
-- permitiria dar o setor Financeiro (acesso financeiro no banco) a si ou a outros; é
-- decisão do dono, não deste SQL.
--
-- O QUE MUDA: o banco passa a usar a mesma regra de setor do aplicativo
-- (setorDoPerfilERP em src/permissoes.js) onde hoje deriva o setor só do tipo:
--   Diretoria pelo tipo (Administrador, Diretor Técnico, Diretor de Projetos); senão, o
--   setor gravado em profiles.setor quando é um setor do Integração (Comercial,
--   Atendimentos, Topografia, Projeto/Projetos, Pós-protocolo, Jurídico, Financeiro,
--   Consulta; sem acento, maiúsculas, espaço ou hífen); senão, o tipo, como hoje.
-- 1. Nova função public.integracao_setor_do_perfil(tipo, setor), IMMUTABLE, sem leitura de
--    dados. EXECUTE só para authenticated e service_role.
-- 2. integracao_mailing_privado.setor(tipo, setor) passa a devolvê-la: caixas de setor do
--    Mailing (permite, integracao_mailing_salvar) seguem o setor editado no Integração.
-- 3. public.integracao_notificacao_visivel (política "marcar") e a política "ler" de
--    public.integracao_notificacoes usam a mesma regra para os avisos endereçados a um
--    setor. Hoje elas mapeiam o tipo Financeiro para "consulta", diferente da tela.
--
-- EFEITO NOS PERFIS DE HOJE (contagem agregada em 02/12/2026, 15 perfis, 13 ativos):
-- 11 ativos ficam com o mesmo setor. Mudam 2:
--   - 1 perfil tipo Financeiro: nos avisos passa de "consulta" para "financeiro" (o Mailing
--     e a tela já o tratavam como financeiro);
--   - 1 perfil tipo Topografia com profiles.setor = "Projetos": passa de "topografia" para
--     "projeto" no Mailing e nos avisos. O aplicativo do PEND-20 faz a mesma troca na tela.
--     DECISÃO DO DONO antes de publicar o aplicativo e aplicar este SQL: manter "Projetos"
--     (a pessoa vira Projeto no Integração) ou o Administrador trocar o setor dela para
--     Topografia em Configurações > Usuários (o banco deixa de tratá-la como Projetos em
--     ofícios, projetos e na visão do Diretor de Projetos).
-- Consulta que prova o efeito (só leitura, sem dados pessoais), antes de aplicar:
--   select p.ativo, integracao_mailing_privado.setor(p.tipo,p.setor) antes, count(*)
--   from public.profiles p group by 1,2 order by 1,2;
-- e, depois de aplicar, a mesma consulta mostra o setor novo.
--
-- O QUE NÃO MUDA: quem grava profiles; tabelas, colunas, dados e recibos; as demais
-- funções que já leem profiles.setor (Financeiro, ofícios, projetos, termos); o vínculo de
-- usuários de contrato (integracao_atribuicoes_privado.proteger_mutacao continua pelo
-- tipo); dono, ACL, volatilidade e search_path das funções redefinidas; as políticas
-- "criar" e "marcar". Não redefine nenhuma das 12 funções do PEND-15
-- (20261202193249_recusa_com_identidade.sql): os dois podem ser aplicados em qualquer
-- ordem.
--
-- RISCO: baixo. Não endurece regra nenhuma e não depende de versão dos aparelhos. Só
-- muda o setor de quem tem profiles.setor diferente do tipo (2 ativos hoje, acima). A
-- política "ler" é recriada na mesma transação (DROP + CREATE): não há janela sem ela.
--
-- QUANDO APLICAR: junto com a publicação do aplicativo do PEND-20, depois da decisão do
-- dono sobre o perfil Topografia/Projetos. Aplicado antes do aplicativo, só os 2 perfis
-- acima mudam; aplicado depois, a troca de setor feita no Integração passa a valer também
-- no Mailing e nos avisos.
BEGIN;
-- A expressão da política é comparada como pg_policies a mostra (nomes de public sem esquema).
SET LOCAL search_path TO public;

DO $guarda$
DECLARE f record; atual text;
BEGIN
 -- Cada função na definição vigente em 02/12/2026 ou já na desta frente (md5 de prosrc).
 FOR f IN SELECT * FROM (VALUES
  ('integracao_mailing_privado.setor(text,text)','acdbf5f3608e7de0b30ca24dbe0e0ab7','60a083f6a62d900e37e97a349d27c5a0'),
  ('public.integracao_notificacao_visivel(jsonb,uuid)','466f09be1a0ec78c76d81096e40854e7','4157dacc10c16701194e4202c33e723b')
 ) v(assinatura,vigente,pend20) LOOP
  SELECT md5(p.prosrc) INTO atual FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure(f.assinatura);
  IF atual IS NULL OR atual NOT IN (f.vigente,f.pend20) THEN
   RAISE EXCEPTION 'PEND-20: % mudou desde 02/12/2026 (md5 do corpo %). Refaça este SQL a partir da definição atual.',f.assinatura,coalesce(atual,'ausente');
  END IF;
 END LOOP;
 -- Política "ler": a vigente (md5 da expressão) ou já a desta frente.
 SELECT md5(pg_catalog.pg_get_expr(pol.polqual,pol.polrelid)) INTO atual FROM pg_catalog.pg_policy pol
  WHERE pol.polrelid='public.integracao_notificacoes'::regclass AND pol.polname='ler';
 IF atual IS NULL OR (atual<>'68e1447c8cb709375779d6d89deacd3d' AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy pol
   WHERE pol.polrelid='public.integracao_notificacoes'::regclass AND pol.polname='ler'
   AND pg_catalog.pg_get_expr(pol.polqual,pol.polrelid) LIKE '%integracao_setor_do_perfil%')) THEN
  RAISE EXCEPTION 'PEND-20: a política ler de integracao_notificacoes mudou desde 02/12/2026. Refaça este SQL a partir da definição atual.';
 END IF;
END $guarda$;

CREATE OR REPLACE FUNCTION public.integracao_setor_do_perfil(tipo text, setor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case
  when tipo in ('Administrador','Diretor Técnico','Diretor de Projetos') then 'diretoria'
  else coalesce(
   case regexp_replace(lower(translate(coalesce(setor,''),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç','AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')),'[[:space:]_-]','','g')
    when 'comercial' then 'comercial' when 'atendimentos' then 'comercial' when 'topografia' then 'topografia'
    when 'projeto' then 'projeto' when 'projetos' then 'projeto' when 'posprotocolo' then 'posprotocolo'
    when 'juridico' then 'juridico' when 'financeiro' then 'financeiro' when 'consulta' then 'consulta' end,
   case when lower(trim(tipo))='financeiro' then 'financeiro' when tipo in ('Comercial','Atendimentos') then 'comercial'
    when tipo='Topografia' then 'topografia' when tipo='Projetos' then 'projeto' when tipo='Pós-protocolo' then 'posprotocolo'
    when tipo='Jurídico' then 'juridico' else 'consulta' end)
 end
$function$;
REVOKE ALL ON FUNCTION public.integracao_setor_do_perfil(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integracao_setor_do_perfil(text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION integracao_mailing_privado.setor(tipo text, setor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select public.integracao_setor_do_perfil(tipo,setor)
$function$;

CREATE OR REPLACE FUNCTION public.integracao_notificacao_visivel(dados jsonb, dono uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.ativo AND (
 dono=p.id OR public.is_erp_admin() OR dados->'usuarios' ? ('erp_'||p.id::text) OR
 dados->'setores' ? public.integracao_setor_do_perfil(p.tipo,p.setor)));
$function$;

DROP POLICY ler ON public.integracao_notificacoes;
CREATE POLICY ler ON public.integracao_notificacoes AS PERMISSIVE FOR SELECT TO authenticated USING (
 ((SELECT public.integracao_setor_do_perfil(p.tipo,p.setor) FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.ativo) IS NOT NULL)
 AND ((criado_por=(SELECT auth.uid())) OR (SELECT public.is_erp_admin())
  OR ((dados->'usuarios') ? ('erp_'||((SELECT auth.uid()))::text))
  OR ((dados->'setores') ? (SELECT public.integracao_setor_do_perfil(p.tipo,p.setor) FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.ativo)))
);

COMMIT;
