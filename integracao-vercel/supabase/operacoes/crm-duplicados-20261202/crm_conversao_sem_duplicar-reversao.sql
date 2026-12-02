-- Reversão de supabase/migrations/20261202161224_crm_conversao_sem_duplicar.sql (CRM, 02/12/2026).
--
-- PREPARADO, NÃO APLICADO. Volta integracao_crm_privado.converter_lead à definição vigente
-- em 02/12/2026 (conferida com pg_get_functiondef) e remove as funções novas.
-- ATENÇÃO: antes, volte o app para a versão que chama integracao_crm_converter_lead;
-- a versão nova chama integracao_crm_converter_lead_novo/_existente e
-- integracao_crm_candidatos_conversao, que deixam de existir aqui.
-- Não desfaz conversões já feitas: cartões ligados a cadastro existente continuam ligados
-- e os cartões anteriores continuam ocultos (origem 'vinculado'); o histórico fica em
-- integracao_crm_auditoria (acao LIGAR_CLIENTE_EXISTENTE / CONFIRMAR_OUTRO_CLIENTE).
-- Idempotente.

begin;

drop function if exists public.integracao_crm_converter_lead_existente(uuid,uuid,jsonb,jsonb);
drop function if exists integracao_crm_privado.converter_lead_existente(uuid,uuid,jsonb,jsonb);
drop function if exists public.integracao_crm_converter_lead_novo(uuid,uuid,uuid,jsonb,jsonb);
drop function if exists public.integracao_crm_candidatos_conversao(uuid,uuid);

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
revoke all on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) from public;
grant execute on function integracao_crm_privado.converter_lead(uuid,uuid,uuid,jsonb,jsonb) to authenticated;

drop function if exists integracao_crm_privado.candidatos_conversao(uuid,uuid);
drop function if exists integracao_crm_privado.codigo_citado(text,text);
drop function if exists integracao_crm_privado.nome_do_lead(text);
drop function if exists integracao_crm_privado.nome_comparavel(text);

notify pgrst,'reload schema';
commit;
