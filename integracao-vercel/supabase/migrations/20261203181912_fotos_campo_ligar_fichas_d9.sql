-- APLICADA em 03/12/2026 no Supabase de produção (versão 20261203181912), com autorização do dono (D9).
-- Antes: 258 fotos de campo sem ficha (de 290); ensaio confirmou 258 sem gravar nada.
-- Depois: 0 sem ficha; 258 ligadas a 128 fichas; as 258 conferem com integracao_crm_privado.backup_fotos_d9_20261203.
-- Aplicada pelo apply_migration sem o begin/commit e sem o modo de ensaio (a migration já roda numa transação).
-- Reversão: supabase/operacoes/fase-final/fotos-campo-ligar-fichas-d9-reversao.sql.

-- D9 / PEND-27: liga à ficha as fotos de campo que estão no servidor sem referência.
-- Revisão antes de aplicar: supabase/operacoes/fase-final/fotos-campo-ligar-fichas-d9-revisao.sql.
--
-- Efeito: as fotos do critério "uma_ficha" (ver o arquivo de revisão) recebem a referência da ficha que as
-- cita (referencia_tabela/referencia_id). Em 03/12/2026: 258 fotos, 128 fichas, todas para fin_receb_clientes,
-- nenhuma ambígua. Daí em diante quem lê a ficha também lê a foto: acaba o "Carregando foto" eterno para
-- Projetos, Diretoria de Projetos e os demais perfis (hoje só o autor e os administradores leem).
-- dados, criado_por e updated_at não mudam; o caminho no Storage é o mesmo; nenhum arquivo é copiado.
-- Cada ligação é registrada em integracao_crm_privado.backup_fotos_d9_20261203 (sem dados pessoais:
-- só registro_id e a referência), que a reversão usa.
--
-- Risco: baixo. 258 UPDATEs numa tabela pequena (380 linhas), sem gatilho de linha (só o de revisão por
-- comando, que avisa os aparelhos para reler `auxiliar`). Abre a leitura das fotos para quem já lê a ficha,
-- que é a regra das 32 fotos que já nasceram ligadas.
-- Trava: falha (e nada é gravado) se o número de fotos ligadas for diferente do esperado.
-- O esperado é 258; para outro valor conferido na revisão: set correcao.fotos_esperadas='N' antes.
-- Ensaio (nada gravado, mostra a contagem): set correcao.ensaio='sim' antes.
--
-- Prova (antes: 258 | 0; depois: 0 | 258):
--   select count(*) filter (where referencia_tabela is null) sem_ref,
--          (select count(*) from integracao_crm_privado.backup_fotos_d9_20261203) ligadas
--   from public.integracao_arquivos where colecao='arquivos' and registro_id like 'integracao-foto-v4-%';
--   (antes de aplicar a tabela de backup não existe: rode só a primeira coluna.)
begin;
set local lock_timeout='5s';
create table if not exists integracao_crm_privado.backup_fotos_d9_20261203(
 registro_id text primary key,
 referencia_tabela text not null,
 referencia_id uuid not null,
 ligado_em timestamptz not null default now()
);
alter table integracao_crm_privado.backup_fotos_d9_20261203 enable row level security;
revoke all on table integracao_crm_privado.backup_fotos_d9_20261203 from public, anon, authenticated;

do $$
declare n int; esperado int := coalesce(nullif(current_setting('correcao.fotos_esperadas',true),'')::int,258);
begin
 lock table public.integracao_arquivos in share row exclusive mode;
 with fotos as (
  select a.registro_id
  from public.integracao_arquivos a
  where a.colecao='arquivos' and a.registro_id like 'integracao-foto-v4-%'
    and a.referencia_tabela is null and a.referencia_id is null
 ), citacoes as (
  select f->>'chave' chave, m.registro_id ficha, m.referencia_tabela rt, m.referencia_id rid
  from public.integracao_moradores m,
   lateral jsonb_array_elements(case when jsonb_typeof(m.dados->'campo'->'fotos')='array' then m.dados->'campo'->'fotos' else '[]'::jsonb end) f
  where m.colecao='processos' and f->>'chave' like 'integracao-foto-v4-%'
 ), por_foto as (
  select f.registro_id, count(distinct c.ficha) fichas, count(distinct (c.rt, c.rid)) refs,
   min(c.rt) rt, (array_agg(c.rid))[1] rid, bool_or(c.rid is null or c.rt is null) ref_nula
  from fotos f join citacoes c on c.chave=f.registro_id
  group by 1
 ), alvos as (
  select p.registro_id, p.rt, p.rid from por_foto p
  where p.fichas=1 and p.refs=1 and not p.ref_nula and (
   (p.rt='fin_receb_clientes' and exists(select 1 from public.fin_receb_clientes x where x.id=p.rid)) or
   (p.rt='processos_kanban' and exists(select 1 from public.processos_kanban x where x.id=p.rid)))
 ), ligadas as (
  update public.integracao_arquivos a set referencia_tabela=t.rt, referencia_id=t.rid
  from alvos t
  where a.colecao='arquivos' and a.registro_id=t.registro_id and a.referencia_tabela is null and a.referencia_id is null
  returning a.registro_id, a.referencia_tabela, a.referencia_id
 )
 insert into integracao_crm_privado.backup_fotos_d9_20261203(registro_id,referencia_tabela,referencia_id)
 select registro_id, referencia_tabela, referencia_id from ligadas;
 get diagnostics n=row_count;
 if n<>esperado then raise exception 'D9: esperava % fotos ligadas, o critério achou %. Nada foi gravado; rode a revisão.',esperado,n; end if;
 if current_setting('correcao.ensaio',true)='sim' then raise exception 'ENSAIO OK (nada gravado): % fotos ligadas',n; end if;
 raise notice 'D9: % fotos ligadas à ficha',n;
end $$;
commit;
