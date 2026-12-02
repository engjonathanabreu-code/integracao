-- Recorte do banco de produção para testar a conversão de lead do CRM (PGlite).
-- Estrutura conferida em information_schema/pg_constraint/pg_trigger e funções copiadas
-- com pg_get_functiondef em 02/12/2026 (projeto de produção, só leitura de catálogo).
-- Somente tabelas, colunas, restrições, gatilhos e funções que a conversão usa.
-- Ficam de fora os gatilhos de contrato/fluxo da ficha (atribuições, projetos,
-- representantes, arquivamento) e os sinais de revisão: não mudam a conversão.
-- Nenhum dado de produção.
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;
create schema integracao_crm_privado; create schema integracao_projetos_privado;
grant usage on schema integracao_crm_privado to authenticated,service_role;

create table public.profiles(id uuid primary key,nome text,tipo text not null,ativo boolean not null default true);
create table public.fin_receb_municipios(id uuid primary key,nome text not null,uf text);
create table public.fin_receb_remessas(id uuid primary key default gen_random_uuid(),municipio_id uuid not null references public.fin_receb_municipios(id),
 codigo text not null,nome text,ativo boolean not null default true,created_at timestamptz not null default now());
create unique index fin_receb_remessas_codigo_idx on public.fin_receb_remessas(codigo);
create table public.fin_receb_clientes(id uuid primary key default gen_random_uuid(),municipio_id uuid not null references public.fin_receb_municipios(id),
 remessa_id uuid references public.fin_receb_remessas(id),codigo text,nome text not null,cpf_cnpj text,ativo boolean not null default true,
 created_at timestamptz not null default now());
create table public.processos_kanban(id uuid primary key);
create table public.integracao_moradores(colecao text not null check(colecao='processos'),registro_id text not null,dados jsonb not null default '{}' check(jsonb_typeof(dados)='object'),
 criado_por uuid not null default auth.uid(),referencia_tabela text,referencia_id uuid,updated_at timestamptz not null default now(),primary key(colecao,registro_id));
create table public.integracao_crm_cards(id uuid primary key default gen_random_uuid(),cliente_id uuid unique references public.fin_receb_clientes(id),
 responsavel_id uuid references public.profiles(id),status text not null default 'Cliente novo',lead_nome text,lead_telefone text,lead_cidade text,
 origem text not null default 'manual',origem_id text unique,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 origem_dados jsonb,valor_total numeric,forma_negociacao text,parcelas integer,desconto_percentual numeric,entrada_percentual numeric,
 lead_municipio_id uuid references public.fin_receb_municipios(id),comerciais_adicionais uuid[] not null default '{}',arquivado_em timestamptz,
 lead_cpf text,lead_nucleo_id uuid references public.processos_kanban(id),entrada_valor numeric,
 constraint integracao_crm_cards_check check(cliente_id is not null or nullif(trim(both from lead_nome),'') is not null),
 constraint integracao_crm_cards_status_check check(status = any(array['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'])),
 constraint crm_lead_cpf_formato check(lead_cpf is null or lead_cpf ~ '^[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}$' or lead_cpf ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}$'),
 constraint crm_negociacao_valida check((((valor_total is null) and (forma_negociacao is null) and (parcelas is null) and (desconto_percentual is null) and (entrada_percentual is null) and (entrada_valor is null)) or ((valor_total > (0)::numeric) and (valor_total <= 999999999999.99) and (((forma_negociacao = 'avista'::text) and ((desconto_percentual >= (0)::numeric) and (desconto_percentual <= (100)::numeric)) and (parcelas is null) and (entrada_percentual is null) and (entrada_valor is null)) or ((forma_negociacao = 'parcelado'::text) and ((parcelas >= 1) and (parcelas <= 999)) and (desconto_percentual is null) and (entrada_percentual is null) and (entrada_valor is null)) or ((forma_negociacao = 'entrada_parcelas'::text) and ((parcelas >= 1) and (parcelas <= 999)) and (desconto_percentual is null) and (((entrada_valor > (0)::numeric) and (entrada_valor < valor_total) and (entrada_percentual is null)) or ((entrada_valor is null) and (entrada_percentual > (0)::numeric) and (entrada_percentual < (100)::numeric))))))) is true));
create table public.integracao_crm_conversas(id uuid primary key default gen_random_uuid(),card_id uuid not null references public.integracao_crm_cards(id),
 instalacao text not null,conta_id bigint not null,conversa_id bigint not null,contato_id bigint not null,identidade_confirmada boolean not null default false,
 created_at timestamptz not null default now(),unique(instalacao,conta_id,conversa_id));
create table public.integracao_crm_atendimentos(id uuid primary key default gen_random_uuid(),card_id uuid not null references public.integracao_crm_cards(id),
 data timestamptz not null,relato text not null check(length(trim(both from relato))>0),autor_id uuid default auth.uid(),origem text not null default 'manual',
 origem_id text unique,created_at timestamptz not null default now());
create table public.integracao_crm_tarefas(id uuid primary key default gen_random_uuid(),card_id uuid not null references public.integracao_crm_cards(id),
 responsavel_id uuid not null default auth.uid(),titulo text not null,prazo date not null,checklist jsonb not null default '[]',concluida boolean not null default false,
 created_at timestamptz not null default now(),origem_id text unique);
create table public.integracao_crm_followups(id uuid primary key default gen_random_uuid(),card_id uuid not null references public.integracao_crm_cards(id),
 pedido_id uuid unique,criado_por uuid,criado_em timestamptz not null default now(),previsto_em timestamptz,prazo_dias integer default 1 check(prazo_dias between 1 and 3650),
 status text not null default 'pendente' check(status = any(array['pendente','feito','unificado','arquivado'])),resumo text,concluido_por uuid,concluido_em timestamptz,
 check(status<>'pendente' or (concluido_em is null and concluido_por is null and resumo is null)));
create unique index crm_followup_pendente on public.integracao_crm_followups(card_id) where status='pendente';
create table public.integracao_crm_ativacoes(card_id uuid primary key references public.integracao_crm_cards(id),cliente_id uuid references public.fin_receb_clientes(id),
 nome text not null,cidade text,valor numeric,responsavel_id uuid references public.profiles(id),comerciais_adicionais uuid[] not null default '{}',
 ativado_em timestamptz not null,ativado_por uuid references public.profiles(id),desfeito_em timestamptz,origem text not null default 'registro'
 check(origem = any(array['registro','historico','estimado'])),etapa_anterior text);
create table public.integracao_crm_auditoria(id uuid primary key default gen_random_uuid(),tabela text not null,registro_id uuid not null,acao text not null,
 autor_id uuid,anterior jsonb,atual jsonb,created_at timestamptz not null default now());

CREATE OR REPLACE FUNCTION integracao_crm_privado.permite(modulo text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and exists(select 1 from public.profiles p where p.id=auth.uid() and p.ativo and
 (p.tipo in ('Administrador','Diretor Técnico','Diretor de Projetos') or
 (modulo='crm' and p.tipo='Comercial') or (modulo='semanal' and p.tipo='Pós-protocolo') or
 (modulo='marketing' and p.tipo in ('Marketing','Pós-protocolo'))))
$function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.card_permitido(card uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select integracao_crm_privado.permite('crm') and exists(select 1 from public.integracao_crm_cards c where c.id=card and (integracao_crm_privado.permite('admin') or (c.arquivado_em is null and (c.responsavel_id=auth.uid() or auth.uid()=any(c.comerciais_adicionais)))))
$function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.etapa_do_status(valor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case lower(btrim(coalesce(valor,'')))
  when 'cliente novo' then 'Cliente novo'
  when 'novo' then 'Cliente novo'
  when 'contato feito' then 'Cliente novo'
  when 'negociação' then 'Negociação'
  when 'proposta enviada' then 'Negociação'
  when 'contrato' then 'Contrato'
  when 'cliente ativo' then 'Cliente ativo'
  when 'perdido' then 'Perdido'
 end
$function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.auditar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 insert into public.integracao_crm_auditoria(tabela,registro_id,acao,autor_id,anterior,atual)
 values(tg_table_name,new.id,tg_op,auth.uid(),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new)); return new;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.compatibilizar_entrada()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.entrada_valor is not distinct from old.entrada_valor and new.entrada_percentual is distinct from old.entrada_percentual and new.entrada_percentual is not null then new.entrada_valor:=null;end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.exigir_conversao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$begin
 if new.cliente_id is null and new.status in ('Contrato','Cliente ativo') and new.status is distinct from old.status then raise exception 'Confirme o município e a remessa para converter o lead em cliente';end if;return new;end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.proteger_arquivado()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$begin
 if old.arquivado_em is not null and new.arquivado_em is not null and auth.uid() is not null then raise exception 'Restaure o lead no Arquivo do CRM antes de alterá-lo';end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.meta_venda_origem()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.status='Cliente ativo' and (tg_op='INSERT' or old.status is distinct from new.status) then
 update public.integracao_crm_ativacoes set etapa_anterior=case when tg_op='UPDATE' then old.status else null end where card_id=new.id;
 end if;return null;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.registrar_ativacao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_nome text; v_cidade text;begin
 if new.status='Cliente ativo' and (tg_op='INSERT' or old.status is distinct from 'Cliente ativo') then
  select f.nome,m.nome||coalesce(' / '||m.uf,'') into v_nome,v_cidade from public.fin_receb_clientes f left join public.fin_receb_municipios m on m.id=f.municipio_id where f.id=new.cliente_id;
  if v_cidade is null then select m.nome||coalesce(' / '||m.uf,'') into v_cidade from public.fin_receb_municipios m where m.id=new.lead_municipio_id;end if;
  insert into public.integracao_crm_ativacoes(card_id,cliente_id,nome,cidade,valor,responsavel_id,comerciais_adicionais,ativado_em,ativado_por,desfeito_em,origem)
  values(new.id,new.cliente_id,coalesce(nullif(trim(v_nome),''),nullif(trim(new.lead_nome),''),'Cliente'),coalesce(v_cidade,new.lead_cidade),new.valor_total,new.responsavel_id,new.comerciais_adicionais,clock_timestamp(),auth.uid(),null,'registro')
  on conflict(card_id) do update set cliente_id=excluded.cliente_id,nome=excluded.nome,cidade=excluded.cidade,valor=excluded.valor,responsavel_id=excluded.responsavel_id,comerciais_adicionais=excluded.comerciais_adicionais,ativado_em=excluded.ativado_em,ativado_por=excluded.ativado_por,desfeito_em=null,origem='registro';
 elsif tg_op='UPDATE' and old.status='Cliente ativo' and new.status is distinct from 'Cliente ativo' then
  -- Ativação desfeita: o registro permanece para consulta, mas deixa de contar no desempenho.
  update public.integracao_crm_ativacoes set desfeito_em=clock_timestamp() where card_id=new.id and desfeito_em is null;
 elsif tg_op='UPDATE' and new.status='Cliente ativo' and new.valor_total is distinct from old.valor_total then
  update public.integracao_crm_ativacoes set valor=new.valor_total where card_id=new.id;
 end if;
 return null;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.sincronizar_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare card uuid; etapa text;
begin
 if tg_table_name='integracao_crm_cards' then
   if new.status is distinct from old.status and new.cliente_id is not null then
     update public.integracao_moradores set dados=jsonb_set(dados,'{requerente}',coalesce(dados->'requerente','{}'::jsonb)||jsonb_build_object('statusCRM',new.status))
     where referencia_id=new.cliente_id and colecao='processos'
       and integracao_crm_privado.etapa_do_status(dados->'requerente'->>'statusCRM') is distinct from new.status;
   end if;
 else
   if new.dados->'requerente'->>'statusCRM' is distinct from old.dados->'requerente'->>'statusCRM' then
     etapa=integracao_crm_privado.etapa_do_status(new.dados->'requerente'->>'statusCRM');
     if etapa is null then return new;end if;
     select c.id into card from public.integracao_crm_cards c
       where c.cliente_id=new.referencia_id and c.status is distinct from etapa;
     if card is not null then
       if not integracao_crm_privado.card_permitido(card) then
         -- Recorte: a produção também confere integracao_atribuicoes_privado.permitido('clientes','editar').
         if auth.uid() is not null and not coalesce(integracao_crm_privado.permite('crm'),false) then return new;end if;
         update public.integracao_crm_cards set status=etapa
           where id=card and cliente_id=new.referencia_id and arquivado_em is null;
         if not found then raise exception 'Ficha comercial indisponível para sincronizar o status';end if;
       else
         update public.integracao_crm_cards set status=etapa where id=card;
       end if;
     end if;
   end if;
 end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION integracao_crm_privado.novo_cliente()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare lead uuid:=nullif(current_setting('integracao.conversao_lead',true),'')::uuid;begin
 if integracao_crm_privado.permite('crm') then
 if lead is not null and integracao_crm_privado.card_permitido(lead) then
 update public.integracao_crm_cards set cliente_id=new.id where id=lead and cliente_id is null;
 if not found then raise exception 'Lead já convertido';end if;
 else insert into public.integracao_crm_cards(cliente_id,responsavel_id) values(new.id,auth.uid());end if;
 end if;return new;
end $function$;
CREATE OR REPLACE FUNCTION integracao_projetos_privado.proteger_codigo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare codigo_normalizado text:=upper(btrim(new.codigo));
begin
 if tg_op='UPDATE' and new.codigo is not distinct from old.codigo then return new;end if;
 if codigo_normalizado is null or codigo_normalizado='' then return new;end if;
 if codigo_normalizado !~ '^[A-Z0-9][A-Z0-9_-]{0,63}$' then raise exception 'Use até 64 letras, números, hífens ou sublinhados no código' using errcode='23514';end if;
 perform pg_advisory_xact_lock(hashtextextended('integracao-codigo:'||codigo_normalizado,0));
 if exists(select 1 from public.fin_receb_clientes c where c.id<>new.id and upper(btrim(c.codigo))=codigo_normalizado) then
  raise exception 'Este código já pertence a outro morador. Revise o código informado.' using errcode='23505';
 end if;
 return new;
end $function$;
-- Definição vigente em 02/12/2026 (a migration nova substitui esta).
CREATE OR REPLACE FUNCTION integracao_crm_privado.converter_lead(p_card uuid, p_municipio uuid, p_remessa uuid, p_dados jsonb, p_anterior jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.integracao_crm_cards; cliente uuid; campo text; codigo_remessa text; proximo integer; begin
 if not integracao_crm_privado.card_permitido(p_card) then raise exception 'Sem permissão';end if;
 select * into c from public.integracao_crm_cards where id=p_card for update;
 if c.origem='vinculado' then raise exception 'Este contato já foi vinculado';end if;
 if p_dados->>'status' not in ('Contrato','Cliente ativo') or p_dados->>'status' is null then raise exception 'Escolha Contrato para confirmar o cliente';end if;
 if c.cliente_id is not null then
 if exists(select 1 from public.fin_receb_clientes where id=c.cliente_id and municipio_id=p_municipio and remessa_id=p_remessa) and to_jsonb(c) @> p_dados then return c.cliente_id;end if;
 raise exception 'Lead já convertido. Atualize a ficha';end if;
 foreach campo in array array['status','valor_total','forma_negociacao','parcelas','desconto_percentual','entrada_percentual'] loop
 if not coalesce(p_anterior ? campo,false) or (to_jsonb(c)->campo) is distinct from p_anterior->campo then raise exception 'A negociação mudou. Reabra a ficha antes de confirmar';end if;end loop;
 if p_dados ? 'entrada_valor' and (not coalesce(p_anterior ? 'entrada_valor',false) or to_jsonb(c)->'entrada_valor' is distinct from p_anterior->'entrada_valor') then raise exception 'A negociação mudou. Reabra a ficha antes de confirmar';end if;
 if c.lead_municipio_id is not null and c.lead_municipio_id<>p_municipio then raise exception 'A remessa deve pertencer ao município do lead';end if;
 select codigo into codigo_remessa from public.fin_receb_remessas where id=p_remessa and municipio_id=p_municipio and ativo;
 if not found then raise exception 'Confirme uma remessa ativa do município';end if;
 perform pg_advisory_xact_lock(hashtextextended('cliente-remessa:'||p_remessa::text,0));
 select coalesce(max(substring(codigo from '_([0-9]+)$')::integer),0)+1 into proximo from public.fin_receb_clientes where remessa_id=p_remessa;
 perform set_config('integracao.conversao_lead',p_card::text,true);
 insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj) values(p_municipio,p_remessa,codigo_remessa||'_'||lpad(proximo::text,greatest(3,length(proximo::text)),'0'),c.lead_nome,c.lead_cpf) returning id into cliente;
 perform set_config('integracao.conversao_lead','',true);
 insert into public.integracao_moradores(colecao,registro_id,referencia_tabela,referencia_id,criado_por,dados)
 values('processos',cliente::text,'fin_receb_clientes',cliente,auth.uid(),jsonb_build_object('municipioId',p_municipio,'remessaId',p_remessa,'requerente',jsonb_build_object('telefone',c.lead_telefone))||case when c.lead_nucleo_id is null then '{}'::jsonb else jsonb_build_object('nucleoId',c.lead_nucleo_id::text) end);
 update public.integracao_crm_cards set status=p_dados->>'status',valor_total=(p_dados->>'valor_total')::numeric,forma_negociacao=p_dados->>'forma_negociacao',parcelas=(p_dados->>'parcelas')::integer,desconto_percentual=(p_dados->>'desconto_percentual')::numeric,entrada_percentual=(p_dados->>'entrada_percentual')::numeric,entrada_valor=case when p_dados ? 'entrada_valor' then (p_dados->>'entrada_valor')::numeric else null end,lead_municipio_id=p_municipio,updated_at=clock_timestamp() where id=p_card;
 return cliente;
end $function$;
CREATE OR REPLACE FUNCTION public.integracao_crm_converter_lead(p_card uuid, p_municipio uuid, p_remessa uuid, p_dados jsonb, p_anterior jsonb)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$select integracao_crm_privado.converter_lead(p_card,p_municipio,p_remessa,p_dados,p_anterior)$function$;
revoke all on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) from public;
grant execute on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) to authenticated;
revoke all on function public.integracao_crm_converter_lead(uuid,uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.integracao_crm_converter_lead(uuid,uuid,uuid,jsonb,jsonb) to authenticated,service_role;

create trigger auditoria after insert or update on public.integracao_crm_cards for each row execute function integracao_crm_privado.auditar();
create trigger auditoria after insert or update on public.integracao_crm_conversas for each row execute function integracao_crm_privado.auditar();
create trigger auditoria after insert or update on public.integracao_crm_atendimentos for each row execute function integracao_crm_privado.auditar();
create trigger auditoria after insert or update on public.integracao_crm_tarefas for each row execute function integracao_crm_privado.auditar();
create trigger auditoria after insert or update on public.integracao_crm_followups for each row execute function integracao_crm_privado.auditar();
create trigger crm_entrada_compatibilidade before update on public.integracao_crm_cards for each row execute function integracao_crm_privado.compatibilizar_entrada();
create trigger crm_exigir_conversao before update on public.integracao_crm_cards for each row execute function integracao_crm_privado.exigir_conversao();
create trigger integracao_crm_status after update of status on public.integracao_crm_cards for each row execute function integracao_crm_privado.sincronizar_status();
create trigger proteger_arquivado before update on public.integracao_crm_cards for each row execute function integracao_crm_privado.proteger_arquivado();
create trigger registrar_ativacao after insert or update of status, valor_total on public.integracao_crm_cards for each row execute function integracao_crm_privado.registrar_ativacao();
create trigger z_meta_venda_origem after insert or update of status on public.integracao_crm_cards for each row execute function integracao_crm_privado.meta_venda_origem();
create trigger integracao_crm_novo_cliente after insert on public.fin_receb_clientes for each row execute function integracao_crm_privado.novo_cliente();
create trigger projetos_codigo before insert or update of codigo on public.fin_receb_clientes for each row execute function integracao_projetos_privado.proteger_codigo();
create trigger integracao_cadastro_status after update of dados on public.integracao_moradores for each row execute function integracao_crm_privado.sincronizar_status();

alter table public.integracao_crm_cards enable row level security;
create policy crm on public.integracao_crm_cards for all to authenticated using(integracao_crm_privado.card_permitido(id));
grant select,update on public.integracao_crm_cards to authenticated;
