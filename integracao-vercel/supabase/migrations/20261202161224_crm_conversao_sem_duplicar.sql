-- CRM: conversão de lead sem cadastro duplicado (02/12/2026).
--
-- APLICADA em 02/12/2026 com autorização do dono (versão registrada 20261202161224).
-- Reversão: supabase/operacoes/crm-duplicados-20261202/crm_conversao_sem_duplicar-reversao.sql.
-- Teste: tests/crm-conversao-sem-duplicar-sql.test.js (PGlite, sobre o recorte vigente
-- em tests/fixtures/crm-conversao-vigente.sql).
--
-- Defeito (produção, 01/12/2026): integracao_crm_privado.converter_lead sempre inseria um
-- cliente novo em fin_receb_clientes, mesmo quando a pessoa já estava cadastrada no
-- município (25 duplicados em Ilhota, Itaiópolis e Rodeio). O código novo usava 3 dígitos
-- (ILH04_098) em remessas com 4 (ILH04_0097).
--
-- Decisões do dono (02/12/2026):
--  * lead que é a mesma pessoa de um cliente já cadastrado: a venda é ligada ao cadastro
--    existente, sem cadastro novo;
--  * se esse cliente já tem cartão de outro comercial, o responsável do lead convertido fica
--    como principal e com a ativação; o responsável anterior vira comercial adicional; a
--    ativação anterior é desfeita (desfeito_em) para a venda não contar duas vezes;
--  * o vendedor pode dizer "é outro cliente" (ou nova unidade do mesmo cliente) e criar
--    cadastro novo.
--
-- O que este arquivo faz (parte da definição vigente conferida com pg_get_functiondef em
-- 02/12/2026):
--  1. integracao_crm_privado.candidatos_conversao + public.integracao_crm_candidatos_conversao:
--     clientes ativos do município que provavelmente são a pessoa do lead, com o motivo
--     (mesmo CPF/CNPJ; código do cliente citado no nome do lead; mesmo telefone pelos
--     últimos 8 dígitos, na ficha ou no cartão do cliente; mesmo nome sem acentos e sem o
--     prefixo de código/cidade). Até 10, do motivo mais forte para o mais fraco.
--  2. converter_lead recusa quando há candidato, salvo confirmação explícita, com
--     DETAIL {"regra":"cliente_ja_cadastrado","candidatos":[...]}. A confirmação vem de
--     public.integracao_crm_converter_lead_novo. A RPC antiga continua existindo
--     (aparelhos com versão antiga) e passa a recusar duplicados.
--  3. converter_lead usa a largura dos códigos existentes da remessa (4 se vazia).
--  4. converter_lead_existente + public.integracao_crm_converter_lead_existente: liga a
--     venda ao cadastro existente.
--
-- Efeito em dados: nenhum ao aplicar. Só muda as próximas conversões.
-- Risco: a versão antiga do app, diante de um duplicado, mostra a mensagem de recusa e
-- não converte (o vendedor precisa atualizar o app). Idempotente (create or replace).
-- Gatilhos que a ligação aciona: registrar_ativacao/exigir_conversao/sincronizar_status
-- (veem cliente_id junto com o status numa só UPDATE) e auditar (histórico).

begin;

-- Nome comparável: sem acentos, sem maiúsculas, só letras e números separados por um espaço.
create or replace function integracao_crm_privado.nome_comparavel(p text)
 returns text language sql immutable set search_path='' as $$
 select nullif(btrim(regexp_replace(lower(translate(coalesce(p,''),
  'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
  'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')),'[^a-z0-9]+',' ','g')),'')
$$;

-- Nome do lead sem textos entre parênteses e sem prefixo de código ou de cidade:
-- "ILH04_0082 Alex", "ILH_04_0079 Alex", "ITP01_0149 - Alex", "ILH - Alex" viram "Alex".
-- O prefixo só de letras exige maiúsculas e hífen ("ILH - "), para não cortar "Ana Silva".
create or replace function integracao_crm_privado.nome_do_lead(p text)
 returns text language sql immutable set search_path='' as $$
 select regexp_replace(regexp_replace(coalesce(p,''),'\([^)]*\)',' ','g'),
  '^\s*(?:[A-Za-z]{2,5}[\s_-]*[0-9]+(?:[\s_-]+[0-9]+)*|[A-Z]{2,5}\s*[-–:])\s*[-–:]?\s*','')
$$;

-- Código do cliente citado no nome do lead, comparado sem "_" e sem diferença de
-- maiúsculas, sem pegar pedaço de outro código (ILH04_008 não casa com ILH04_0082).
create or replace function integracao_crm_privado.codigo_citado(p_nome text, p_codigo text)
 returns boolean language sql immutable set search_path='' as $$
 select length(x.c)>=5 and strpos(x.n,x.c)>0
  and (strpos(x.n,x.c)=1 or substr(x.n,strpos(x.n,x.c)-1,1) !~ '[A-Z0-9]')
  and substr(x.n,strpos(x.n,x.c)+length(x.c),1) !~ '[0-9]'
 from (select upper(replace(coalesce(p_nome,''),'_','')) n,upper(replace(btrim(coalesce(p_codigo,'')),'_','')) c) x
$$;

revoke all on function integracao_crm_privado.nome_comparavel(text) from public;
revoke all on function integracao_crm_privado.nome_do_lead(text) from public;
revoke all on function integracao_crm_privado.codigo_citado(text,text) from public;

create or replace function integracao_crm_privado.candidatos_conversao(p_card uuid, p_municipio uuid)
 returns table(cliente_id uuid, codigo text, nome text, motivo text, motivos text[], comercial text, status_crm text)
 language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare c public.integracao_crm_cards; v_cpf text; v_tel text; v_nome text;
begin
 if not integracao_crm_privado.card_permitido(p_card) then raise exception 'Sem permissão'; end if;
 select * into c from public.integracao_crm_cards k where k.id=p_card;
 v_cpf:=regexp_replace(coalesce(c.lead_cpf,''),'[^0-9]','','g');
 if length(v_cpf) not in (11,14) then v_cpf:=null; end if;
 v_tel:=regexp_replace(coalesce(c.lead_telefone,''),'[^0-9]','','g');
 v_tel:=case when length(v_tel)>=8 then right(v_tel,8) end;
 v_nome:=integracao_crm_privado.nome_comparavel(integracao_crm_privado.nome_do_lead(c.lead_nome));
 if length(v_nome)<3 then v_nome:=null; end if;
 return query
 with base as (
  select f.id,f.codigo,f.nome,array_remove(array[
    case when v_cpf is not null and regexp_replace(coalesce(f.cpf_cnpj,''),'[^0-9]','','g')=v_cpf then 1 end,
    case when integracao_crm_privado.codigo_citado(c.lead_nome,f.codigo) then 2 end,
    case when v_tel is not null and (
      exists(select 1 from public.integracao_moradores m where m.colecao='processos' and m.referencia_id=f.id
        and right(regexp_replace(coalesce(m.dados#>>'{requerente,telefone}',''),'[^0-9]','','g'),8)=v_tel)
      or exists(select 1 from public.integracao_crm_cards k where k.cliente_id=f.id
        and right(regexp_replace(coalesce(k.lead_telefone,''),'[^0-9]','','g'),8)=v_tel)) then 3 end,
    case when v_nome is not null and integracao_crm_privado.nome_comparavel(f.nome)=v_nome then 4 end
   ]::integer[],null) m
  from public.fin_receb_clientes f
  where f.municipio_id=p_municipio and f.ativo and f.id is distinct from c.cliente_id)
 select b.id,b.codigo,b.nome,array_to_string(t.textos,', '),t.textos,p.nome,k.status
 from base b
 cross join lateral (select array(select case x when 1 then 'mesmo CPF/CNPJ' when 2 then 'código citado no nome do lead'
   when 3 then 'mesmo telefone' else 'mesmo nome' end from unnest(b.m) with ordinality u(x,i) order by i) textos) t
 left join public.integracao_crm_cards k on k.cliente_id=b.id
 left join public.profiles p on p.id=k.responsavel_id
 where cardinality(b.m)>0
 order by b.m[1],cardinality(b.m) desc,b.codigo nulls last,b.id
 limit 10;
end $$;
revoke all on function integracao_crm_privado.candidatos_conversao(uuid,uuid) from public;
grant execute on function integracao_crm_privado.candidatos_conversao(uuid,uuid) to authenticated;

create or replace function public.integracao_crm_candidatos_conversao(p_card uuid, p_municipio uuid)
 returns table(cliente_id uuid, codigo text, nome text, motivo text, motivos text[], comercial text, status_crm text)
 language sql stable set search_path='' as
 $$select * from integracao_crm_privado.candidatos_conversao(p_card,p_municipio)$$;
revoke all on function public.integracao_crm_candidatos_conversao(uuid,uuid) from public,anon;
grant execute on function public.integracao_crm_candidatos_conversao(uuid,uuid) to authenticated,service_role;

-- Vigente + recusa de duplicado + largura do código da remessa.
create or replace function integracao_crm_privado.converter_lead(p_card uuid, p_municipio uuid, p_remessa uuid, p_dados jsonb, p_anterior jsonb)
 returns uuid language plpgsql security definer set search_path='' as $function$
declare c public.integracao_crm_cards; cliente uuid; campo text; codigo_remessa text; proximo integer; largura integer;
 confirmado boolean; cand record; lista jsonb:='[]'; primeiro text; v_municipio text; begin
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
 -- Cadastro já existente no município: só segue com a confirmação explícita de
 -- integracao_crm_converter_lead_novo (vale para este cartão e uma única vez).
 confirmado:=coalesce(current_setting('integracao.conversao_nova',true),'')=p_card::text;
 perform set_config('integracao.conversao_nova','',true);
 for cand in select * from integracao_crm_privado.candidatos_conversao(p_card,p_municipio) loop
  lista:=lista||jsonb_build_array(jsonb_build_object('id',cand.cliente_id,'codigo',cand.codigo,'nome',cand.nome,'motivo',cand.motivo));
  if primeiro is null then primeiro:=coalesce(nullif(btrim(cand.codigo),''),'sem código')||' · '||cand.nome;end if;
 end loop;
 if jsonb_array_length(lista)>0 and not confirmado then
  select nome into v_municipio from public.fin_receb_municipios where id=p_municipio;
  raise exception using
   message=format('Este cliente já parece estar cadastrado em %s: %s. Ligue a venda ao cadastro existente ou confirme que é outro cliente.',coalesce(v_municipio,'este município'),primeiro),
   detail=jsonb_build_object('regra','cliente_ja_cadastrado','candidatos',lista)::text;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('cliente-remessa:'||p_remessa::text,0));
 -- Largura dos códigos já usados na remessa (maior sufixo numérico); 4 se a remessa estiver vazia.
 select coalesce(max(substring(codigo from '_([0-9]+)$')::integer),0)+1,coalesce(max(length(substring(codigo from '_([0-9]+)$'))),4)
  into proximo,largura from public.fin_receb_clientes where remessa_id=p_remessa;
 perform set_config('integracao.conversao_lead',p_card::text,true);
 insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj) values(p_municipio,p_remessa,codigo_remessa||'_'||lpad(proximo::text,greatest(largura,length(proximo::text)),'0'),c.lead_nome,c.lead_cpf) returning id into cliente;
 perform set_config('integracao.conversao_lead','',true);
 insert into public.integracao_moradores(colecao,registro_id,referencia_tabela,referencia_id,criado_por,dados)
 values('processos',cliente::text,'fin_receb_clientes',cliente,auth.uid(),jsonb_build_object('municipioId',p_municipio,'remessaId',p_remessa,'requerente',jsonb_build_object('telefone',c.lead_telefone))||case when c.lead_nucleo_id is null then '{}'::jsonb else jsonb_build_object('nucleoId',c.lead_nucleo_id::text) end);
 update public.integracao_crm_cards set status=p_dados->>'status',valor_total=(p_dados->>'valor_total')::numeric,forma_negociacao=p_dados->>'forma_negociacao',parcelas=(p_dados->>'parcelas')::integer,desconto_percentual=(p_dados->>'desconto_percentual')::numeric,entrada_percentual=(p_dados->>'entrada_percentual')::numeric,entrada_valor=case when p_dados ? 'entrada_valor' then (p_dados->>'entrada_valor')::numeric else null end,lead_municipio_id=p_municipio,updated_at=clock_timestamp() where id=p_card;
 if jsonb_array_length(lista)>0 then
  -- Registro no histórico do CRM: o vendedor confirmou que não era nenhum destes cadastros.
  insert into public.integracao_crm_auditoria(tabela,registro_id,acao,autor_id,anterior,atual)
  values('integracao_crm_cards',p_card,'CONFIRMAR_OUTRO_CLIENTE',auth.uid(),jsonb_build_object('candidatos',lista),jsonb_build_object('cliente_id',cliente));
 end if;
 return cliente;
end $function$;
revoke all on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) from public;
grant execute on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) to authenticated;

-- "Não é este cadastro: é outro cliente ou nova unidade": converte criando cadastro novo.
create or replace function public.integracao_crm_converter_lead_novo(p_card uuid, p_municipio uuid, p_remessa uuid, p_dados jsonb, p_anterior jsonb)
 returns uuid language plpgsql set search_path='' as $$
begin
 perform set_config('integracao.conversao_nova',p_card::text,true);
 return integracao_crm_privado.converter_lead(p_card,p_municipio,p_remessa,p_dados,p_anterior);
end $$;
revoke all on function public.integracao_crm_converter_lead_novo(uuid,uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.integracao_crm_converter_lead_novo(uuid,uuid,uuid,jsonb,jsonb) to authenticated,service_role;

-- "É este cliente — ligar a venda": converte o lead no cadastro existente.
create or replace function integracao_crm_privado.converter_lead_existente(p_card uuid, p_cliente uuid, p_dados jsonb, p_anterior jsonb)
 returns uuid language plpgsql security definer set search_path='' as $function$
declare c public.integracao_crm_cards; ce public.integracao_crm_cards; f public.fin_receb_clientes; campo text;
 adicionais uuid[]; desfeita boolean:=false; n integer; begin
 if not integracao_crm_privado.card_permitido(p_card) then raise exception 'Sem permissão';end if;
 select * into c from public.integracao_crm_cards where id=p_card for update;
 if c.origem='vinculado' then raise exception 'Este contato já foi vinculado';end if;
 if p_dados->>'status' not in ('Contrato','Cliente ativo') or p_dados->>'status' is null then raise exception 'Escolha Contrato para confirmar o cliente';end if;
 select * into f from public.fin_receb_clientes where id=p_cliente;
 if not found then raise exception 'Cadastro do cliente não encontrado. Atualize a tela e escolha de novo.';end if;
 if c.cliente_id is not null then
  if c.cliente_id=p_cliente and to_jsonb(c) @> p_dados then return p_cliente;end if;
  raise exception 'Lead já convertido. Atualize a ficha';end if;
 foreach campo in array array['status','valor_total','forma_negociacao','parcelas','desconto_percentual','entrada_percentual'] loop
 if not coalesce(p_anterior ? campo,false) or (to_jsonb(c)->campo) is distinct from p_anterior->campo then raise exception 'A negociação mudou. Reabra a ficha antes de confirmar';end if;end loop;
 if p_dados ? 'entrada_valor' and (not coalesce(p_anterior ? 'entrada_valor',false) or to_jsonb(c)->'entrada_valor' is distinct from p_anterior->'entrada_valor') then raise exception 'A negociação mudou. Reabra a ficha antes de confirmar';end if;
 if c.lead_municipio_id is not null and c.lead_municipio_id<>f.municipio_id then raise exception 'O cadastro escolhido é de outro município. Escolha um cliente do município do lead.';end if;
 if not f.ativo then raise exception 'Este cadastro está desativado. Escolha outro cadastro ou crie um cadastro novo.';end if;
 -- Uma ligação por cliente de cada vez: a segunda vê o cartão que a primeira deixou.
 perform pg_advisory_xact_lock(hashtextextended('cliente-crm:'||p_cliente::text,0));
 select * into ce from public.integracao_crm_cards where cliente_id=p_cliente for update;
 adicionais:=c.comerciais_adicionais;
 if ce.id is not null then
  -- O histórico do cartão anterior passa para o cartão do lead.
  update public.integracao_crm_conversas set card_id=p_card where card_id=ce.id;
  update public.integracao_crm_atendimentos set card_id=p_card where card_id=ce.id;
  update public.integracao_crm_tarefas set card_id=p_card where card_id=ce.id;
  -- Um só follow-up pendente por cartão: o do lead prevalece; o anterior fica como unificado.
  if exists(select 1 from public.integracao_crm_followups where card_id=p_card and status='pendente') then
   update public.integracao_crm_followups set status='unificado' where card_id=ce.id and status='pendente';
  end if;
  update public.integracao_crm_followups set card_id=p_card where card_id=ce.id;
  -- O responsável anterior e os adicionais continuam vendo o cliente, como adicionais.
  adicionais:=array(select distinct u from unnest(c.comerciais_adicionais||ce.comerciais_adicionais||array[ce.responsavel_id]) u
   where u is not null and u is distinct from c.responsavel_id order by u);
  -- A venda não conta duas vezes: a ativação do cartão anterior é desfeita.
  update public.integracao_crm_ativacoes set desfeito_em=clock_timestamp() where card_id=ce.id and desfeito_em is null;
  get diagnostics n=row_count;desfeita:=n>0;
  -- Cartão anterior fica oculto, como em vincular (lead_nome mantém a CHECK do cartão).
  update public.integracao_crm_cards set cliente_id=null,origem='vinculado',lead_nome=coalesce(nullif(btrim(ce.lead_nome),''),f.nome),
   responsavel_id=null,comerciais_adicionais='{}',updated_at=clock_timestamp() where id=ce.id;
 end if;
 -- Ficha do cliente: cria se faltar; telefone vazio recebe o do lead.
 if not exists(select 1 from public.integracao_moradores where colecao='processos' and referencia_id=p_cliente) then
  insert into public.integracao_moradores(colecao,registro_id,referencia_tabela,referencia_id,criado_por,dados)
  values('processos',p_cliente::text,'fin_receb_clientes',p_cliente,auth.uid(),jsonb_strip_nulls(jsonb_build_object('municipioId',f.municipio_id,'remessaId',f.remessa_id,'nucleoId',c.lead_nucleo_id::text))
   ||jsonb_build_object('requerente',jsonb_strip_nulls(jsonb_build_object('telefone',nullif(btrim(c.lead_telefone),'')))))
  on conflict (colecao,registro_id) do nothing;
 elsif nullif(btrim(c.lead_telefone),'') is not null then
  update public.integracao_moradores set dados=jsonb_set(dados,'{requerente}',
    coalesce(case when jsonb_typeof(dados->'requerente')='object' then dados->'requerente' end,'{}'::jsonb)||jsonb_build_object('telefone',btrim(c.lead_telefone))),updated_at=now()
   where colecao='processos' and referencia_id=p_cliente and coalesce(btrim(dados#>>'{requerente,telefone}'),'')='';
 end if;
 -- Uma só UPDATE: registrar_ativacao e exigir_conversao veem cliente_id junto com o status.
 update public.integracao_crm_cards set cliente_id=p_cliente,status=p_dados->>'status',valor_total=(p_dados->>'valor_total')::numeric,forma_negociacao=p_dados->>'forma_negociacao',parcelas=(p_dados->>'parcelas')::integer,desconto_percentual=(p_dados->>'desconto_percentual')::numeric,entrada_percentual=(p_dados->>'entrada_percentual')::numeric,entrada_valor=case when p_dados ? 'entrada_valor' then (p_dados->>'entrada_valor')::numeric else null end,lead_municipio_id=f.municipio_id,comerciais_adicionais=adicionais,updated_at=clock_timestamp() where id=p_card;
 insert into public.integracao_crm_auditoria(tabela,registro_id,acao,autor_id,anterior,atual)
 values('integracao_crm_cards',p_card,'LIGAR_CLIENTE_EXISTENTE',auth.uid(),
  jsonb_build_object('cartao_anterior',ce.id,'responsavel_anterior',ce.responsavel_id,'status_anterior',ce.status,'ativacao_desfeita',desfeita),
  jsonb_build_object('cliente_id',p_cliente,'codigo',f.codigo,'responsavel_id',c.responsavel_id,'comerciais_adicionais',to_jsonb(adicionais)));
 return p_cliente;
end $function$;
revoke all on function integracao_crm_privado.converter_lead_existente(uuid,uuid,jsonb,jsonb) from public;
grant execute on function integracao_crm_privado.converter_lead_existente(uuid,uuid,jsonb,jsonb) to authenticated;

create or replace function public.integracao_crm_converter_lead_existente(p_card uuid, p_cliente uuid, p_dados jsonb, p_anterior jsonb)
 returns uuid language sql set search_path='' as
 $$select integracao_crm_privado.converter_lead_existente(p_card,p_cliente,p_dados,p_anterior)$$;
revoke all on function public.integracao_crm_converter_lead_existente(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.integracao_crm_converter_lead_existente(uuid,uuid,jsonb,jsonb) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
