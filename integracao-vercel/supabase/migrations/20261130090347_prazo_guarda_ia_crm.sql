-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130090347). Prazo decidido pelo dono: 365 dias para as duas tabelas (em 30/11/2026 nada tinha mais de 365 dias).
-- BD-C11 (pente fino, onda 3): prazo de guarda dos eventos de IA e da auditoria do CRM.
-- APLICADA em 30/11/2026.
--
-- Hoje integracao_ia_eventos (cerca de 60 MB: o payload de cada mensagem recebida do
-- atendimento) e integracao_crm_auditoria (cerca de 26 MB) só crescem e já são maiores que
-- as tabelas de clientes.
--
-- Aplicar este arquivo NÃO apaga nada: só cria a função abaixo, sem EXECUTE para
-- anon/authenticated. Apagar exige alguém com acesso de administrador ao banco chamar a
-- função com o prazo escolhido.
--
-- DECISÃO DE PRODUTO PENDENTE: qual o prazo de cada tabela (o piso é 90 dias). Exemplo,
-- depois de decidido (cada chamada apaga no máximo p_lote linhas de cada tabela; repetir
-- até devolver zero):
--   select integracao_crm_privado.aplicar_prazo_guarda_ia_crm(
--     p_prazo_ia_eventos => interval '90 days',        -- null = não mexe nos eventos
--     p_prazo_crm_auditoria => interval '365 days');   -- null = não mexe na auditoria do CRM
--
-- Regras e efeitos:
--  * eventos de IA: só status 'done' com received_at mais antigo que o prazo. 'pending',
--    'processing' e 'review' (aguardando conferência) nunca são apagados. Um evento apagado
--    que o atendimento reenviasse seria processado de novo (a chave dele deixa de existir);
--  * auditoria do CRM: linhas com created_at mais antigo que o prazo. O painel do CRM
--    (integracao_crm_dashboard) e o agente comercial (integracao_agente_comercial) contam as
--    mudanças de status por período nesta tabela: períodos anteriores ao prazo passam a vir
--    sem essas movimentações. Por isso o prazo do CRM deve cobrir o maior período consultado;
--  * o apagado não volta: antes da primeira chamada, conferir o backup do projeto. O espaço
--    liberado é reaproveitado pelo próprio banco (autovacuum); o arquivo não encolhe.
-- Contagem prévia (só leitura), com o mesmo prazo que for usado:
--   select status, count(*) from public.integracao_ia_eventos where received_at < now() - interval '90 days' group by 1;
--   select tabela, count(*) from public.integracao_crm_auditoria where created_at < now() - interval '365 days' group by 1;
-- Idempotente. Reversão (remove a função; não devolve linhas): prazo_guarda_ia_crm-reversao.sql.

begin;

create or replace function integracao_crm_privado.aplicar_prazo_guarda_ia_crm(
  p_prazo_ia_eventos interval,
  p_prazo_crm_auditoria interval,
  p_lote integer default 5000)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_piso constant interval := interval '90 days';
  v_eventos bigint := 0;
  v_auditoria bigint := 0;
begin
  if p_lote is null or p_lote < 1 or p_lote > 50000 then
    raise exception 'Lote inválido: use de 1 a 50000 linhas.' using errcode = '22023';
  end if;
  if p_prazo_ia_eventos < v_piso or p_prazo_crm_auditoria < v_piso then
    raise exception 'Prazo de guarda menor que 90 dias.' using errcode = '22023';
  end if;
  if p_prazo_ia_eventos is not null then
    delete from public.integracao_ia_eventos e
     using (select chave, event_key from public.integracao_ia_eventos
             where status = 'done' and received_at < now() - p_prazo_ia_eventos
             order by received_at limit p_lote) antigos
     where e.chave = antigos.chave and e.event_key = antigos.event_key;
    get diagnostics v_eventos = row_count;
  end if;
  if p_prazo_crm_auditoria is not null then
    delete from public.integracao_crm_auditoria a
     where a.id in (select x.id from public.integracao_crm_auditoria x
                     where x.created_at < now() - p_prazo_crm_auditoria
                     order by x.created_at limit p_lote);
    get diagnostics v_auditoria = row_count;
  end if;
  return jsonb_build_object('integracao_ia_eventos', v_eventos, 'integracao_crm_auditoria', v_auditoria);
end
$$;

revoke all on function integracao_crm_privado.aplicar_prazo_guarda_ia_crm(interval, interval, integer) from public, anon, authenticated;
comment on function integracao_crm_privado.aplicar_prazo_guarda_ia_crm(interval, interval, integer) is
  'BD-C11: apaga eventos de IA concluídos e auditoria do CRM mais antigos que o prazo (piso 90 dias), em lotes. Só administrador do banco.';

commit;
