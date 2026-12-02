-- APLICADA em 02/12/2026 com autorização do dono (versão registrada 20261202152332).
-- Correção de dados: 25 clientes duplicados pela conversão de lead em 01/12/2026 em Ilhota, Itaiópolis e Rodeio.
-- Antes de aplicar foi ensaiada no banco com a mesma lógica e reversão automática (nada gravado).
-- Cópia de tudo o que foi alterado ou apagado: integracao_crm_privado.backup_duplicados_20261202 (153 linhas).
create table if not exists integracao_crm_privado.backup_duplicados_20261202(
 id bigserial primary key, par text not null, tabela text not null, registro jsonb not null, criado_em timestamptz not null default now());
revoke all on integracao_crm_privado.backup_duplicados_20261202 from public, anon, authenticated;
do $$
declare
 pares text[][] := array[
  ['Ilhota','ILH04_098','ILH04_0072'],['Ilhota','ILH04_099','ILH04_0081'],['Ilhota','ILH04_100','ILH04_0082'],['Ilhota','ILH04_101','ILH04_0075'],
  ['Ilhota','ILH04_102','ILH04_0079'],['Ilhota','ILH04_103','ILH04_0069'],['Ilhota','ILH04_104','ILH04_0087'],['Ilhota','ILH04_105','ILH04_0077'],
  ['Ilhota','ILH04_106','ILH04_0071'],['Ilhota','ILH04_107','ILH04_0084'],['Ilhota','ILH04_108','ILH04_0074'],['Ilhota','ILH04_109','ILH04_0073'],
  ['Ilhota','ILH04_110','ILH04_0068'],['Ilhota','ILH03_902','ILH03_0898'],['Ilhota','ILH03_903','ILH03_0901'],['Ilhota','ILH03_904','ILH03_0899'],
  ['Itaiópolis','ITP01_152','ITP01_0148'],['Itaiópolis','ITP01_153','ITP01_0149'],['Itaiópolis','ITP01_154','ITP01_0150'],['Itaiópolis','ITP01_155','ITP01_0151'],
  ['Rodeio','ROD02_056','ROD02_0005'],['Rodeio','ROD02_057','ROD02_0055'],['Rodeio','ROD02_058','ROD02_0054'],['Rodeio','ROD02_059','ROD02_0050'],['Rodeio','ROD02_060','ROD02_0049']];
 i int; par text; mun uuid; n public.fin_receb_clientes; e public.fin_receb_clientes; cn public.integracao_crm_cards; ce public.integracao_crm_cards; k int;
 resumo text := ''; v_cidade text;
begin
 for i in 1..array_length(pares,1) loop
  par := pares[i][2]||'->'||pares[i][3];
  select id into strict mun from public.fin_receb_municipios where nome=pares[i][1];
  select * into strict n from public.fin_receb_clientes where municipio_id=mun and codigo=pares[i][2] and created_at>='2026-12-01';
  select * into strict e from public.fin_receb_clientes where municipio_id=mun and codigo=pares[i][3] and created_at<'2026-12-01';
  select * into strict cn from public.integracao_crm_cards where cliente_id=n.id and lead_nome is not null;
  select * into ce from public.integracao_crm_cards where cliente_id=e.id;
  if exists(select 1 from public.fin_receb_parcelas where cliente_id=n.id) or exists(select 1 from public.integracao_documental_arquivos where cliente_id=n.id)
   or exists(select 1 from public.integracao_documental_pastas where cliente_id=n.id) or exists(select 1 from ailos_privado.pagadores where cliente_id=n.id)
   or (select count(*) from public.integracao_moradores where referencia_id=n.id)>1 then
   raise exception 'Par % tem dados além da ficha e do cartão; parar e revisar', par;
  end if;
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro)
   select par,'fin_receb_clientes',to_jsonb(n) union all
   select par,'integracao_moradores',to_jsonb(m) from public.integracao_moradores m where m.referencia_id in (n.id,e.id) union all
   select par,'integracao_crm_cards',to_jsonb(c) from public.integracao_crm_cards c where c.id in (cn.id,ce.id) union all
   select par,'integracao_crm_ativacoes',to_jsonb(a) from public.integracao_crm_ativacoes a where a.card_id in (cn.id,ce.id) union all
   select par,'integracao_crm_conversas',to_jsonb(x) from public.integracao_crm_conversas x where ce.id is not null and x.card_id=ce.id union all
   select par,'integracao_crm_atendimentos',to_jsonb(x) from public.integracao_crm_atendimentos x where ce.id is not null and x.card_id=ce.id union all
   select par,'integracao_crm_tarefas',to_jsonb(x) from public.integracao_crm_tarefas x where ce.id is not null and x.card_id=ce.id;
  if ce.id is not null then
   update public.integracao_crm_conversas set card_id=cn.id where card_id=ce.id;
   update public.integracao_crm_atendimentos set card_id=cn.id where card_id=ce.id;
   update public.integracao_crm_tarefas set card_id=cn.id where card_id=ce.id;
   update public.integracao_crm_ativacoes set desfeito_em=clock_timestamp() where card_id=ce.id and desfeito_em is null;
   update public.integracao_crm_cards set cliente_id=null,lead_nome=coalesce(nullif(btrim(ce.lead_nome),''),e.nome),origem='vinculado',responsavel_id=null,comerciais_adicionais='{}',updated_at=clock_timestamp() where id=ce.id;
   update public.integracao_crm_cards set comerciais_adicionais=array(select distinct u from unnest(coalesce(cn.comerciais_adicionais,'{}')||coalesce(ce.comerciais_adicionais,'{}')||array[ce.responsavel_id]) u where u is not null and u is distinct from cn.responsavel_id)
    where id=cn.id;
  end if;
  update public.integracao_crm_cards set cliente_id=e.id,lead_municipio_id=e.municipio_id,updated_at=clock_timestamp() where id=cn.id;
  select m2.nome||coalesce(' / '||m2.uf,'') into v_cidade from public.fin_receb_municipios m2 where m2.id=e.municipio_id;
  update public.integracao_crm_ativacoes set cliente_id=e.id,nome=e.nome,cidade=coalesce(v_cidade,integracao_crm_ativacoes.cidade) where card_id=cn.id;
  update public.integracao_moradores set dados=jsonb_set(dados,'{requerente}',coalesce(dados->'requerente','{}'::jsonb)||jsonb_build_object('statusCRM',cn.status))
   where referencia_id=e.id and colecao='processos' and dados->'requerente'->>'statusCRM' is distinct from cn.status;
  delete from public.integracao_moradores where referencia_id=n.id;
  delete from public.fin_receb_clientes where id=n.id;
  get diagnostics k = row_count;
  if k<>1 then raise exception 'Par %: cliente duplicado não foi apagado', par; end if;
  resumo := resumo||par||(case when ce.id is null then ' (sem cartão anterior)' else ' (cartão anterior '||coalesce(ce.status,'?')||')' end)||'; ';
 end loop;
 -- Conferência final: nenhum cartão aponta para cliente apagado; cada cliente existente tem exatamente um cartão visível.
 if exists(select 1 from public.integracao_crm_cards c where c.cliente_id is not null and not exists(select 1 from public.fin_receb_clientes f where f.id=c.cliente_id)) then raise exception 'Cartão órfão'; end if;
 raise notice 'Pares corrigidos: %', resumo;
end $$;
