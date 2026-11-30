-- BD-M8 (pente fino, onda 3): prazo de guarda da auditoria e do histórico de metas.
-- PREPARADO, NÃO APLICADO.
--
-- Hoje integracao_auditoria e meta_historico só crescem (o app não pode alterar nem
-- apagar linhas delas). A parte do app (ler só o que mudou) já está no código
-- (src/leitura-incremental.js); este arquivo trata só do prazo de guarda.
--
-- Aplicar este arquivo NÃO apaga nada: só cria a função abaixo, que ninguém do app pode
-- chamar (sem EXECUTE para anon/authenticated). Apagar exige alguém com acesso de
-- administrador ao banco chamar a função com o prazo escolhido.
--
-- DECISÃO DE PRODUTO PENDENTE: qual o prazo de cada tabela (o piso é 180 dias). Exemplo,
-- depois de decidido (cada chamada apaga no máximo p_lote linhas de cada tabela; repetir
-- até devolver zero):
--   select integracao_crm_privado.aplicar_prazo_guarda_historico(
--     p_prazo_auditoria => interval '365 days',      -- null = não mexe na auditoria
--     p_prazo_meta_historico => interval '730 days'); -- null = não mexe no histórico
--
-- Regras:
--  * auditoria: apaga linhas com updated_at mais antigo que o prazo;
--  * histórico de metas: só de metas encerradas (Concluído ou Cancelado) ou já excluídas
--    (meta_id nulo). Meta em andamento mantém o histórico inteiro;
--  * o apagado não volta: antes da primeira chamada, conferir o backup do projeto.
-- Contagem prévia (só leitura), com o mesmo prazo que for usado:
--   select count(*) from public.integracao_auditoria where updated_at < now() - interval '365 days';
--   select count(*) from public.meta_historico h left join public.metas m on m.id = h.meta_id
--    where h.created_at < now() - interval '730 days' and (h.meta_id is null or m.status in ('Concluído','Cancelado'));
-- Idempotente. Reversão (remove a função; não devolve linhas): prazo_guarda_historico-reversao.sql.

begin;

create or replace function integracao_crm_privado.aplicar_prazo_guarda_historico(
  p_prazo_auditoria interval,
  p_prazo_meta_historico interval,
  p_lote integer default 5000)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_piso constant interval := interval '180 days';
  v_auditoria bigint := 0;
  v_historico bigint := 0;
begin
  if p_lote is null or p_lote < 1 or p_lote > 50000 then
    raise exception 'Lote inválido: use de 1 a 50000 linhas.' using errcode = '22023';
  end if;
  if p_prazo_auditoria < v_piso or p_prazo_meta_historico < v_piso then
    raise exception 'Prazo de guarda menor que 180 dias.' using errcode = '22023';
  end if;
  if p_prazo_auditoria is not null then
    delete from public.integracao_auditoria a
     using (select colecao, registro_id from public.integracao_auditoria
             where updated_at < now() - p_prazo_auditoria
             order by updated_at limit p_lote) antigas
     where a.colecao = antigas.colecao and a.registro_id = antigas.registro_id;
    get diagnostics v_auditoria = row_count;
  end if;
  if p_prazo_meta_historico is not null then
    delete from public.meta_historico h
     where h.id in (select x.id from public.meta_historico x
                     left join public.metas m on m.id = x.meta_id
                    where x.created_at < now() - p_prazo_meta_historico
                      and (x.meta_id is null or m.status in ('Concluído', 'Cancelado'))
                    order by x.created_at limit p_lote);
    get diagnostics v_historico = row_count;
  end if;
  return jsonb_build_object('integracao_auditoria', v_auditoria, 'meta_historico', v_historico);
end
$$;

revoke all on function integracao_crm_privado.aplicar_prazo_guarda_historico(interval, interval, integer) from public, anon, authenticated;
comment on function integracao_crm_privado.aplicar_prazo_guarda_historico(interval, interval, integer) is
  'BD-M8: apaga auditoria e histórico de metas encerradas mais antigos que o prazo (piso 180 dias), em lotes. Só administrador do banco.';

commit;
