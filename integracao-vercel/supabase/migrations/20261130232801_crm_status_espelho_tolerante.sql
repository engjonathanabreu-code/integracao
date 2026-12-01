-- PEND-01 (pendências de sincronização, 30/11/2026): espelho tolerante do status do CRM.
--
-- APLICADA em 30/11/2026 (20h28 de Brasília) com autorização do dono (versão registrada 20261130232801).
--
-- Antes: integracao_crm_privado.sincronizar_status() copiava dados.requerente.statusCRM
-- da ficha para integracao_crm_cards.status sem conferir o valor. Com cartão no CRM, um
-- valor fora das cinco etapas ("Novo", "Contato feito", "Proposta enviada",
-- "Cliente Ativo", vazio) estourava a CHECK integracao_crm_cards_status_check (23514) ou
-- o NOT NULL (23502), e quem editava a ficha sem acesso ao CRM recebia P0001. Nos três
-- casos a gravação inteira da ficha era desfeita e o pedido ficava preso no aparelho.
--
-- Depois (parte da definição vigente em 30/11/2026, igual à migration 20261125184230):
-- 1. O valor da ficha é convertido para a etapa do funil antes de espelhar: sem espaços
--    nas pontas, sem diferença de maiúsculas, e com o mapeamento decidido pelo dono em
--    30/11/2026 (D3): "Novo" e "Contato feito" -> "Cliente novo"; "Proposta enviada" ->
--    "Negociação"; "Cliente Ativo" -> "Cliente ativo".
-- 2. Valor nulo, vazio ou fora da lista não é espelhado: a ficha é gravada e o cartão
--    fica como está.
-- 3. Quem está autenticado e não tem acesso ao CRM grava a ficha; o cartão não muda.
-- 4. No sentido cartão -> ficha, a ficha só é reescrita quando a etapa dela é outra.
--    Assim, a ficha gravada com "Cliente Ativo" continua com o texto enviado (o
--    aparelho confere exatamente esse valor na releitura) e o cartão recebe
--    "Cliente ativo".
--
-- O que não muda: a CHECK do cartão (cinco etapas), as políticas, a exigência de
-- permissão para quem tem CRM mas não é responsável pelo cartão, a recusa quando o
-- cartão está arquivado e a recusa para gravação sem usuário (auth.uid() nulo).
-- Nenhum dado é alterado por este arquivo; as fichas com valor antigo continuam como
-- estão. Idempotente. Compatível com o aplicativo publicado hoje.
--
-- Ordem: pode ser aplicado antes ou depois de publicar o aplicativo que rearma os
-- pedidos presos. Se o aparelho tentar antes deste SQL, a recusa da própria CHECK
-- (integracao_crm_cards_status_check) não gasta o rearme: o pedido volta à revisão e é
-- tentado de novo uma vez a cada abertura do aplicativo, até este SQL estar aplicado.
-- O mesmo vale para o NOT NULL do status do cartão (23502) e, por 7 dias a contar do
-- primeiro rearme, para a P0001 "Status comercial exige permissão no CRM…" (que este
-- SQL continua devolvendo a quem tem CRM mas não pode editar o cartão). Qualquer outra
-- recusa gasta o rearme (src/estado-sincronizacao.js).
--
-- Reversão: supabase/operacoes/pendencias-20261130/crm_status_espelho_tolerante-reversao.sql.

begin;

-- Etapa do funil correspondente ao status gravado na ficha; nulo quando não há etapa.
create or replace function integracao_crm_privado.etapa_do_status(valor text) returns text
language sql immutable set search_path='' as $$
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
$$;
revoke all on function integracao_crm_privado.etapa_do_status(text) from public,anon,authenticated;

create or replace function integracao_crm_privado.sincronizar_status() returns trigger
language plpgsql security definer set search_path='' as $$
declare card uuid; etapa text;
begin
 if tg_table_name='integracao_crm_cards' then
   if new.status is distinct from old.status and new.cliente_id is not null then
     -- A record whose own status already maps to this stage keeps its text.
     update public.integracao_moradores set dados=jsonb_set(dados,'{requerente}',coalesce(dados->'requerente','{}'::jsonb)||jsonb_build_object('statusCRM',new.status))
     where referencia_id=new.cliente_id and colecao='processos'
       and integracao_crm_privado.etapa_do_status(dados->'requerente'->>'statusCRM') is distinct from new.status;
   end if;
 else
   if new.dados->'requerente'->>'statusCRM' is distinct from old.dados->'requerente'->>'statusCRM' then
     etapa=integracao_crm_privado.etapa_do_status(new.dados->'requerente'->>'statusCRM');
     -- A status that is not a funnel stage belongs to the record only: it is
     -- saved, never mirrored, and never fails the card CHECK.
     if etapa is null then return new;end if;
     select c.id into card from public.integracao_crm_cards c
       where c.cliente_id=new.referencia_id and c.status is distinct from etapa;
     if card is not null then
       if not integracao_crm_privado.card_permitido(card) then
         -- An authenticated editor without CRM access changes the record only.
         if auth.uid() is not null and not coalesce(integracao_crm_privado.permite('crm'),false) then return new;end if;
         if not coalesce(
           auth.uid() is not null
           and tg_table_schema='public' and tg_table_name='integracao_moradores' and tg_op='UPDATE'
           and old.colecao='processos' and new.colecao='processos'
           and old.registro_id=new.registro_id
           and old.referencia_tabela='fin_receb_clientes' and new.referencia_tabela='fin_receb_clientes'
           and old.referencia_id=new.referencia_id
           and not exists(select 1 from public.integracao_moradores m
             where m.colecao='processos' and m.referencia_id=new.referencia_id and m.registro_id<>new.registro_id)
           and integracao_crm_privado.permite('crm')
           and integracao_atribuicoes_privado.permitido('clientes','editar'), false)
         then raise exception 'Status comercial exige permissão no CRM e para editar este cadastro';end if;

         -- The original UPDATE already passed its row access checks. The
         -- definer only mirrors this field; no general CRM write is exposed.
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
end $$;
revoke all on function integracao_crm_privado.sincronizar_status() from public,anon,authenticated;

commit;
