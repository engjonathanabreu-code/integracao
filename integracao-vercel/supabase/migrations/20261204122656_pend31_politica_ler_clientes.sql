-- APLICADA em 04/12/2026 no Supabase de produção (versão 20261204122656), com autorização do dono.
-- Conferência de equivalência passou. Prova: 10 perfis (9 tipos ativos + 1 inativo) x 14 tabelas = 140 contagens,
-- todas iguais antes e depois; 14 políticas com clientes_ids_leitura(), 0 com o ramo antigo. Custo de partida da
-- página de moradores (Topografia, EXPLAIN sem ANALYZE): 37.146 antes, 536 depois.
-- Aplicada pelo apply_migration sem o begin/commit (a migration já roda numa transação).
-- Reversão: supabase/operacoes/fase-final/pend31-politica-ler-clientes-reversao.sql.

-- PEND-31 — política "ler" dos complementos sem reavaliar a RLS de
-- fin_receb_clientes a cada leitura.
--
-- PROBLEMA
--  As 14 tabelas de complemento (integracao_arquivos, _auditoria, _calendario,
--  _chat, _complementos, _configuracoes, _metas, _moradores, _municipios,
--  _nucleos, _ordens_servico, _planos, _remessas, _usuarios) têm a política de
--  leitura com um CASE por referencia_tabela. O ramo de clientes é
--    referencia_id IN (SELECT origem.id FROM fin_receb_clientes origem)
--  e esse SELECT passa pela RLS de fin_receb_clientes (5 políticas permissivas,
--  com subconsulta em integracao_crm_cards). O Postgres monta essa lista
--  (11,6 mil clientes) com varredura sequencial filtrada em TODA consulta às 14
--  tabelas, inclusive em cada página de 500 da carga de moradores.
--
-- EXPLAIN (sem ANALYZE, só plano) em 03/12/2026, como authenticated com um
-- perfil ativo de Topografia, de uma página da carga de moradores:
--   select * from integracao_moradores where registro_id>'' order by colecao,registro_id limit 500
--  ANTES : Limit cost=37145.83..37393.68
--          SubPlan (fin_receb_clientes origem) Seq Scan cost=4.52..36671.52 rows=11408
--          -> 98,7% do custo de partida é montar a lista de clientes visíveis.
--  DEPOIS: a lista vem da função abaixo, cujo corpo (sem RLS, dono da função) é
--          Index Only Scan using fin_receb_clientes_pkey cost=2.49..322.12 rows=11776
--          -> custo estimado de partida ~ 37146 - 36672 + 322 = ~800 (cerca de 46x menor).
--  A função é STABLE e sem parâmetros: roda uma vez por consulta e vira um
--  "hashed SubPlan" como antes (ROWS 12000 mantém a estimativa).
--
-- EQUIVALÊNCIA (por que a lista é a mesma)
--  A política "ler" já exige perfil ativo (primeiro EXISTS). Em fin_receb_clientes,
--  a política permissiva integracao_financeiro_consulta deixa qualquer perfil
--  ativo ver TODOS os clientes. Logo, para quem passa no primeiro EXISTS, o ramo
--  antigo sempre devolveu todos os ids de fin_receb_clientes. A função devolve
--  todos os ids só para perfil ativo (e nada para os demais). O bloco abaixo
--  confere, antes de alterar, que integracao_financeiro_consulta continua igual
--  e que não há política RESTRICTIVE de leitura em fin_receb_clientes; se isso
--  mudar no futuro, a função tem de mudar junto (está no COMMENT dela).
--
-- EFEITO: as 14 tabelas devolvem as mesmas linhas; a leitura fica mais barata
-- para o banco (sobretudo a carga de moradores, página a página).
-- RISCO: médio-baixo. Muda política de leitura; um erro aqui esconderia ou
-- mostraria complementos de clientes. Mitigação: o texto de cada política é
-- trocado só no ramo de clientes, com conferência de 1 ocorrência por política
-- e de 14 políticas; a prova abaixo compara contagens por usuário.
-- REVERSÃO: pend31-politica-ler-clientes-reversao.sql.
--
-- PROVA (antes e depois; só leitura). Para alguns perfis ativos de tipos
-- diferentes, e um inativo, as contagens têm de ser iguais antes e depois:
--   begin;
--   select set_config('request.jwt.claims',json_build_object('sub','<uuid do perfil>','role','authenticated')::text,true);
--   set local role authenticated;
--   select 'moradores',count(*) from public.integracao_moradores
--   union all select 'arquivos',count(*) from public.integracao_arquivos
--   union all select 'auditoria',count(*) from public.integracao_auditoria
--   union all select 'municipios',count(*) from public.integracao_municipios;
--   rollback;
--  E o plano: explain (sem analyze) da página de moradores acima deve mostrar
--  "hashed SubPlan" sobre integracao_crm_privado.clientes_ids_leitura() no
--  lugar de "Seq Scan on fin_receb_clientes origem".
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=public,extensions;

do $$
declare v_qual text;
begin
 select qual into v_qual from pg_policies
  where schemaname='public' and tablename='fin_receb_clientes' and policyname='integracao_financeiro_consulta'
    and permissive='PERMISSIVE' and cmd='SELECT' and roles='{authenticated}';
 if v_qual is null or regexp_replace(v_qual,'\s+',' ','g')<>'(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = ( SELECT auth.uid() AS uid)) AND profiles.ativo)))' then
  raise exception 'PEND-31: integracao_financeiro_consulta mudou (%); revisar a equivalência antes de aplicar',v_qual;
 end if;
 if exists(select 1 from pg_policies where schemaname='public' and tablename='fin_receb_clientes' and permissive='RESTRICTIVE' and cmd in ('SELECT','ALL')) then
  raise exception 'PEND-31: há política RESTRICTIVE de leitura em fin_receb_clientes; revisar a equivalência';
 end if;
end $$;

create or replace function integracao_crm_privado.clientes_ids_leitura() returns setof uuid
 language sql stable security definer set search_path='' rows 12000 as $$
 select c.id from public.fin_receb_clientes c
  where exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.ativo)
$$;
comment on function integracao_crm_privado.clientes_ids_leitura() is
 'PEND-31: ids de fin_receb_clientes visíveis para o perfil ativo, usados no ramo de clientes da política "ler" das 14 tabelas de complemento. Equivale à RLS de fin_receb_clientes enquanto integracao_financeiro_consulta deixar todo perfil ativo ver todos os clientes; se essa política mudar, mudar esta função junto.';
revoke all on function integracao_crm_privado.clientes_ids_leitura() from public,anon;
grant execute on function integracao_crm_privado.clientes_ids_leitura() to authenticated;

do $$
declare
 r record;v_novo text;v_total int:=0;
 v_antigo constant text:='WHEN (referencia_tabela = ''fin_receb_clientes''::text) THEN (referencia_id IN ( SELECT origem.id FROM fin_receb_clientes origem))';
 v_troca constant text:='WHEN (referencia_tabela = ''fin_receb_clientes''::text) THEN (referencia_id IN ( SELECT integracao_crm_privado.clientes_ids_leitura() AS clientes_ids_leitura))';
begin
 for r in select tablename,policyname,regexp_replace(qual,'\s+',' ','g') qual from pg_policies
   where schemaname='public' and cmd='SELECT' and policyname in ('ler','integracao_ler')
     and tablename in ('integracao_arquivos','integracao_auditoria','integracao_calendario','integracao_chat','integracao_complementos','integracao_configuracoes','integracao_metas','integracao_moradores','integracao_municipios','integracao_nucleos','integracao_ordens_servico','integracao_planos','integracao_remessas','integracao_usuarios')
 loop
  if (length(r.qual)-length(replace(r.qual,v_antigo,'')))/length(v_antigo)<>1 then
   raise exception 'PEND-31: política %.% não tem exatamente um ramo de clientes no formato esperado',r.tablename,r.policyname;
  end if;
  v_novo:=replace(r.qual,v_antigo,v_troca);
  execute format('alter policy %I on public.%I using (%s)',r.policyname,r.tablename,v_novo);
  v_total:=v_total+1;
 end loop;
 if v_total<>14 then raise exception 'PEND-31: esperadas 14 políticas, alteradas %',v_total;end if;
end $$;

notify pgrst,'reload schema';
commit;
