-- APLICADA em 04/12/2026 no Supabase de produção (versão 20261204122349), com autorização do dono.
-- Antes: 0 | null | 0. Depois: coluna ambiente 1; tabela integracao_sincronizacao_descartes criada com as 2 políticas;
-- service_role sem UPDATE/DELETE nela. O PostgREST foi recarregado (notify pgrst) logo depois, em comando separado.
-- Aplicada pelo apply_migration sem o begin/commit (a migration já roda numa transação).
-- Reversão: supabase/operacoes/fase-final/pend26_aparelhos_parados-reversao.sql.

-- PEND-26 — aparelho parado gera aviso. Preparado na fase final (03/12/2026).
--
-- EFEITO
--  1. public.integracao_sincronizacao_dispositivos ganha a coluna opcional `ambiente`
--     (jsonb): pendência mais antiga, raízes e dependentes, plataforma, navegador,
--     instalado ou não, armazenamento persistente ou não, uso de disco. Um gatilho
--     próprio (validar_ambiente_diagnostico) aceita só essas chaves e esses tipos; o
--     validador existente (validar_diagnostico) não muda.
--  2. Tabela nova public.integracao_sincronizacao_descartes: o registro de "este
--     aparelho não existe mais". Só acréscimo (sem UPDATE/DELETE para nenhum papel de
--     API). O banco preenche quem (auth.uid()) e quando, guarda o último contato, a
--     versão e o total de pendências do aparelho no momento, e recusa aparelho com
--     contato nas últimas 48 h. Pode descartar: o dono do aparelho e a Diretoria
--     (mesmos tipos da política ler_diagnostico).
--  Nenhum dado existente muda. Nenhuma função existente é alterada.
--
-- ORDEM
--  Indiferente. O aplicativo da fase final funciona sem este arquivo: manda o relato
--  sem `ambiente` (PGRST204), não mostra o botão de descarte (PGRST205) e a rotina
--  diária (api/aparelhos-parados.js) lê sem a coluna e sem os descartes. Depois de
--  aplicado, tudo passa a ser usado sem nova publicação (o aparelho revê a cada 6 h).
--
-- RISCO
--  Baixo. ALTER TABLE ... ADD COLUMN sem default é só catálogo (trava curta; lock_timeout
--  de 5 s aborta sem mudar nada). Relato com `ambiente` inválido é recusado inteiro
--  (22023 "Ambiente inválido"); o aplicativo então reenvia sem `ambiente`.
--  Os descartes passam a esconder o aparelho dos avisos até ele voltar a fazer contato.
--
-- REVERSÃO
--  supabase/operacoes/fase-final/pend26_aparelhos_parados-reversao.sql (apaga a coluna e
--  a tabela, com os descartes registrados: exporte antes se quiser guardá-los).
--
-- PROVA (antes: 0 | null | 0; depois: 1 | integracao_sincronizacao_descartes | cresce
-- conforme os aparelhos abrem a versão nova)
--  select (select count(*) from information_schema.columns where table_schema='public'
--          and table_name='integracao_sincronizacao_dispositivos' and column_name='ambiente') coluna_ambiente,
--         to_regclass('public.integracao_sincronizacao_descartes') tabela_descartes,
--         (select count(*) from public.integracao_sincronizacao_dispositivos d where to_jsonb(d)->'ambiente' is not null
--            and to_jsonb(d)->'ambiente'<>'null'::jsonb) relatos_com_ambiente;
--  -- e, só depois de aplicado, os aparelhos parados sem descarte vigente:
--  select count(*) from public.integracao_sincronizacao_dispositivos d
--   where d.ultimo_contato < now()-interval '48 hours' and jsonb_array_length(d.resumo)>0
--     and not exists(select 1 from public.integracao_sincronizacao_descartes x
--                    where x.usuario_id=d.usuario_id and x.instalacao_id=d.instalacao_id and x.descartado_em>=d.ultimo_contato);
--  (03/12/2026, antes: 7 aparelhos parados com pendência.)

begin;
set local lock_timeout='5s';

alter table public.integracao_sincronizacao_dispositivos add column if not exists ambiente jsonb;
comment on column public.integracao_sincronizacao_dispositivos.ambiente is
 'PEND-26: ambiente do aparelho no último relato (sem conteúdo da fila nem dados pessoais). Chaves fixas, validadas por validar_ambiente_diagnostico.';

create or replace function integracao_sincronizacao_privado.validar_ambiente() returns trigger
 language plpgsql security invoker set search_path='' as $$
declare a jsonb:=new.ambiente;
begin
 if a is null or a='null'::jsonb then new.ambiente:=null;return new;end if;
 if jsonb_typeof(a)<>'object' or octet_length(a::text)>1024
  or a-array['pendenciaMaisAntiga','raizes','dependentes','plataforma','navegador','instalado','persistente','discoUsadoMb','discoCotaMb']<>'{}'::jsonb
  or (a ? 'pendenciaMaisAntiga' and a->'pendenciaMaisAntiga'<>'null'::jsonb
      and (jsonb_typeof(a->'pendenciaMaisAntiga')<>'string' or a->>'pendenciaMaisAntiga' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$'))
  or exists(select 1 from unnest(array['raizes','dependentes','discoUsadoMb','discoCotaMb']) k
            where a ? k and a->k<>'null'::jsonb and (jsonb_typeof(a->k)<>'number' or a->>k !~ '^[0-9]{1,9}$'))
  or exists(select 1 from unnest(array['instalado','persistente']) k
            where a ? k and a->k<>'null'::jsonb and jsonb_typeof(a->k)<>'boolean')
  or (a ? 'plataforma' and (jsonb_typeof(a->'plataforma')<>'string' or a->>'plataforma' not in ('android','ios','windows','macos','linux','chromeos','outra')))
  or (a ? 'navegador' and (jsonb_typeof(a->'navegador')<>'string' or a->>'navegador' not in ('chrome','edge','firefox','safari','samsung','opera','outro'))) then
  raise exception 'Ambiente inválido' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function integracao_sincronizacao_privado.validar_ambiente() from public,anon,authenticated;
drop trigger if exists validar_ambiente_diagnostico on public.integracao_sincronizacao_dispositivos;
create trigger validar_ambiente_diagnostico before insert or update of ambiente on public.integracao_sincronizacao_dispositivos
 for each row execute function integracao_sincronizacao_privado.validar_ambiente();

create table if not exists public.integracao_sincronizacao_descartes (
 id bigint generated always as identity primary key,
 usuario_id uuid not null references public.profiles(id),
 instalacao_id uuid not null,
 motivo text check (motivo is null or char_length(motivo) between 1 and 200),
 descartado_por uuid not null references public.profiles(id),
 descartado_em timestamptz not null default clock_timestamp(),
 ultimo_contato_aparelho timestamptz not null,
 versao_aparelho text,
 pendencias_no_ultimo_relato integer not null default 0
);
create index if not exists integracao_sincronizacao_descartes_alvo
 on public.integracao_sincronizacao_descartes(usuario_id,instalacao_id,descartado_em desc);
comment on table public.integracao_sincronizacao_descartes is
 'PEND-26: registro de "este aparelho não existe mais". Só acréscimo. Vale enquanto o aparelho não fizer contato depois do descarte.';

create or replace function integracao_sincronizacao_privado.registrar_descarte() returns trigger
 language plpgsql security invoker set search_path='' as $$
declare d public.integracao_sincronizacao_dispositivos;
begin
 new.descartado_por:=auth.uid();
 new.descartado_em:=clock_timestamp();
 -- Lido com a RLS de quem chama: só o dono do aparelho e a Diretoria enxergam a linha.
 select * into d from public.integracao_sincronizacao_dispositivos x
  where x.usuario_id=new.usuario_id and x.instalacao_id=new.instalacao_id;
 if not found then raise exception 'Aparelho indisponível' using errcode='42501';end if;
 if d.ultimo_contato>clock_timestamp()-interval '48 hours' then
  raise exception 'Aparelho com contato recente não pode ser descartado' using errcode='22023';
 end if;
 new.ultimo_contato_aparelho:=d.ultimo_contato;
 new.versao_aparelho:=d.versao;
 new.pendencias_no_ultimo_relato:=coalesce((select sum((g->>'quantidade')::integer) from jsonb_array_elements(d.resumo) g),0);
 return new;
end $$;
revoke all on function integracao_sincronizacao_privado.registrar_descarte() from public,anon,authenticated;
drop trigger if exists registrar_descarte on public.integracao_sincronizacao_descartes;
create trigger registrar_descarte before insert on public.integracao_sincronizacao_descartes
 for each row execute function integracao_sincronizacao_privado.registrar_descarte();

alter table public.integracao_sincronizacao_descartes enable row level security;
revoke all on public.integracao_sincronizacao_descartes from public,anon,authenticated;
grant select on public.integracao_sincronizacao_descartes to authenticated;
grant insert(usuario_id,instalacao_id,motivo) on public.integracao_sincronizacao_descartes to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='service_role') then
  execute 'revoke update,delete,truncate on public.integracao_sincronizacao_descartes from service_role';
 end if;
end $$;
drop policy if exists ler_descartes on public.integracao_sincronizacao_descartes;
create policy ler_descartes on public.integracao_sincronizacao_descartes for select to authenticated
 using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.ativo
  and (usuario_id=p.id or p.tipo in ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto'))));
drop policy if exists registrar_descartes on public.integracao_sincronizacao_descartes;
create policy registrar_descartes on public.integracao_sincronizacao_descartes for insert to authenticated
 with check (descartado_por=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.ativo
  and (usuario_id=p.id or p.tipo in ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto'))));

commit;
