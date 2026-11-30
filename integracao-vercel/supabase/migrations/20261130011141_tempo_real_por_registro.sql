-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130011141).
-- Pente fino, onda 2 (SYNC-M6/USO-M4): o aviso de tempo real passa a dizer
-- quais registros mudaram, para que os aparelhos releiam só esses registros.
-- APLICADA em 30/11/2026. Reversão: tempo-real-por-registro-reversao.sql.
--
-- Contrato da coluna integracao_revisoes.registros (lida pelo navegador em
-- src/tempo-real.js e src/avisos-registros.js):
--   null        -> não se sabe o que mudou: o aparelho relê o módulo, como antes;
--   [] ou ids   -> a transação que gerou esta versão mudou só esses registros
--                  (texto, até 50). Para Metas, o id é o da meta; para Clientes,
--                  o id financeiro da ficha (ou o registro_id sem vínculo), só
--                  em edição de ficha existente sem troca de município, remessa,
--                  situação, vínculo ou arquivamento (SYNC-C7).
-- Dentro de uma transação os ids se acumulam (set_config local). Qualquer tabela
-- do módulo sem identificação (setores, ofícios, OS...) torna a transação
-- inteira "desconhecida" até o fim, para que nenhum aviso omita uma mudança.
-- Clientes antigos ignoram a coluna e continuam relendo o módulo inteiro.
begin;

alter table public.integracao_revisoes add column if not exists registros jsonb;
comment on column public.integracao_revisoes.registros is
 'Ids (texto) dos registros alterados pela transação desta versão; null = qualquer registro do módulo.';

-- Gatilho genérico existente: agora marca a transação como "desconhecida".
create or replace function integracao_crm_privado.sinalizar_revisao() returns trigger language plpgsql security definer set search_path='' as $$begin
 perform set_config('integracao.revisao_todos_'||tg_argv[0],'1',true);
 update public.integracao_revisoes set versao=versao+1,registros=null where modulo=tg_argv[0];return null;
end $$;
revoke all on function integracao_crm_privado.sinalizar_revisao() from public,anon,authenticated;

-- tg_argv: [0] módulo; [1] expressão do id sobre a linha; [2] e [3] (só UPDATE,
-- opcionais) junção antigos o / novos n e condição que torna a mudança
-- "desconhecida" (por exemplo, troca de município do cliente).
create or replace function integracao_crm_privado.sinalizar_revisao_registros() returns trigger language plpgsql security definer set search_path='' as $$
declare
 v_todos text:='integracao.revisao_todos_'||tg_argv[0];
 v_chave text:='integracao.revisao_ids_'||tg_argv[0];
 v_ids jsonb;v_nulos boolean;v_mudou boolean:=false;v_total jsonb;
begin
 if coalesce(current_setting(v_todos,true),'')<>'1' then
 -- Falha ao identificar nunca impede a gravação: vira aviso do módulo inteiro.
 begin
  execute format('select coalesce(jsonb_agg(distinct x) filter (where x is not null),''[]''::jsonb),coalesce(bool_or(x is null),false) from (%s) s(x)',
   case tg_op when 'INSERT' then format('select (%s)::text from novos',tg_argv[1])
              when 'DELETE' then format('select (%s)::text from antigos',tg_argv[1])
              else format('select (%1$s)::text from novos union all select (%1$s)::text from antigos',tg_argv[1]) end)
   into v_ids,v_nulos;
  if tg_op='UPDATE' and tg_nargs>3 then
   execute format('select exists(select 1 from antigos o join novos n on %1$s where %2$s) or (select count(*) from novos)<>(select count(*) from antigos o join novos n on %1$s)',tg_argv[2],tg_argv[3]) into v_mudou;
  end if;
  if v_nulos or v_mudou then perform set_config(v_todos,'1',true);
  else
   select coalesce(jsonb_agg(distinct e),'[]'::jsonb) into v_total from (
    select jsonb_array_elements_text(coalesce(nullif(current_setting(v_chave,true),'')::jsonb,'[]'::jsonb)) e
    union select jsonb_array_elements_text(v_ids)) s;
   if jsonb_array_length(v_total)>50 then perform set_config(v_todos,'1',true);
   else perform set_config(v_chave,v_total::text,true);end if;
  end if;
 exception when others then perform set_config(v_todos,'1',true);
 end;
 end if;
 update public.integracao_revisoes set versao=versao+1,
  registros=case when coalesce(current_setting(v_todos,true),'')='1' then null else coalesce(nullif(current_setting(v_chave,true),'')::jsonb,'[]'::jsonb) end
  where modulo=tg_argv[0];
 return null;
end $$;
revoke all on function integracao_crm_privado.sinalizar_revisao_registros() from public,anon,authenticated;

-- Transition tables exigem um gatilho por evento. O gatilho antigo
-- (integracao_revisao, insert/update/delete) dá lugar a três.
-- p_so_edicao: inserção e remoção continuam como aviso do módulo inteiro.
create or replace function pg_temp.revisao_por_registro(p_tabela text,p_modulo text,p_id text,p_juncao text default null,p_desconhecido text default null,p_so_edicao boolean default false) returns void language plpgsql as $$
declare v_args text:=format('%L,%L',p_modulo,p_id);
begin
 if to_regclass('public.'||p_tabela) is null then return;end if;
 execute format('drop trigger if exists integracao_revisao on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_inserir on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_atualizar on public.%I',p_tabela);
 execute format('drop trigger if exists integracao_revisao_excluir on public.%I',p_tabela);
 if p_so_edicao then
  execute format('create trigger integracao_revisao_inserir after insert on public.%I for each statement execute function integracao_crm_privado.sinalizar_revisao(%L)',p_tabela,p_modulo);
  execute format('create trigger integracao_revisao_excluir after delete on public.%I for each statement execute function integracao_crm_privado.sinalizar_revisao(%L)',p_tabela,p_modulo);
 else
  execute format('create trigger integracao_revisao_inserir after insert on public.%I referencing new table as novos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,v_args);
  execute format('create trigger integracao_revisao_excluir after delete on public.%I referencing old table as antigos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,v_args);
 end if;
 execute format('create trigger integracao_revisao_atualizar after update on public.%I referencing old table as antigos new table as novos for each statement execute function integracao_crm_privado.sinalizar_revisao_registros(%s)',p_tabela,
  case when p_juncao is null then v_args else format('%s,%L,%L',v_args,p_juncao,p_desconhecido) end);
end $$;

-- Metas: a meta e os filhos ligados por meta_id. Complementos sem a meta
-- canônica (ideias de planejamento) contam como desconhecidos.
select pg_temp.revisao_por_registro('metas','metas','id');
select pg_temp.revisao_por_registro('meta_responsaveis','metas','meta_id');
select pg_temp.revisao_por_registro('meta_checklist','metas','meta_id');
select pg_temp.revisao_por_registro('meta_comentarios','metas','meta_id');
select pg_temp.revisao_por_registro('meta_historico','metas','meta_id');
select pg_temp.revisao_por_registro('meta_arquivos','metas','meta_id');
select pg_temp.revisao_por_registro('integracao_metas','metas','case when referencia_tabela=''metas'' then referencia_id end');

-- Clientes (SYNC-C7): edição de ficha existente. Troca de município, remessa,
-- situação, vínculo financeiro ou arquivamento muda listas e contagens dos
-- outros aparelhos e continua como aviso do módulo inteiro.
select pg_temp.revisao_por_registro('fin_receb_clientes','clientes','id','n.id=o.id',
 'n.municipio_id is distinct from o.municipio_id or n.remessa_id is distinct from o.remessa_id or n.ativo is distinct from o.ativo',true);
select pg_temp.revisao_por_registro('integracao_moradores','clientes',
 'case when referencia_tabela=''fin_receb_clientes'' and referencia_id is not null then referencia_id::text else registro_id end',
 'n.colecao=o.colecao and n.registro_id=o.registro_id',
 'n.referencia_tabela is distinct from o.referencia_tabela or n.referencia_id is distinct from o.referencia_id or n.dados->>''municipioId'' is distinct from o.dados->>''municipioId'' or n.dados->>''remessaId'' is distinct from o.dados->>''remessaId'' or n.dados->''extras''->''arquivamento'' is distinct from o.dados->''extras''->''arquivamento''',true);

notify pgrst,'reload schema';
commit;
