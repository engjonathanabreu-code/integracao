-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193443), com autorização do dono.
-- PEND-18 (Fase 2 das pendências de sincronização, 02/12/2026): reserva do número do
-- cliente no servidor, por município e remessa.
--
-- PREPARADO, NÃO APLICADO. Nada em supabase/migrations/. Reversão:
-- supabase/operacoes/pendencias-20261130/codigo_cliente_reserva-reversao.sql.
-- Teste: tests/pend18-codigo-cliente-reserva-sql.test.js (PGlite).
--
-- Ponto de partida (produção, pg_get_functiondef em 02/12/2026, projeto
-- ycdsyilyvaxslkwbkxyo): o modelo é public.integracao_oficio_reservar_numero ->
-- integracao_projetos_privado.reservar_oficio (reserva por pedido, idempotente, sob
-- trava consultiva). O gatilho projetos_codigo (integracao_projetos_privado.proteger_codigo)
-- continua como está: recusa código fora do formato (23514) e código já usado em qualquer
-- município (23505), sob a trava consultiva 'integracao-codigo:'||código.
--
-- POR QUÊ: a tela calcula o próximo número com os dados do aparelho. Dois aparelhos que
-- cadastram cliente na mesma remessa calculam o mesmo número; o segundo é recusado
-- (23505) e fica parado em Pendências.
--
-- O QUE MUDA (só acrescenta):
-- 1. Duas tabelas novas no esquema privado, sem acesso direto (RLS ligado, sem política,
--    sem permissão para anon/authenticated):
--    - integracao_projetos_privado.clientes_numeracao: último número entregue por remessa;
--    - integracao_projetos_privado.clientes_reservas_numero: uma linha por pedido de
--      reserva (pedido, usuário, remessa, município, número, código). O código reservado
--      é único (sem diferença de maiúsculas).
-- 2. integracao_projetos_privado.reservar_numero_cliente (SECURITY DEFINER) e o acesso
--    público public.integracao_cliente_reservar_numero(p_pedido, p_remessa, p_prefixo,
--    p_largura, p_minimo), executável só por authenticated (e service_role).
--    Regra da reserva, sob trava consultiva por pedido e por remessa:
--    - sessão de perfil ativo (42501), como reservar_oficio; pedido e remessa ativa
--      obrigatórios (22023); prefixo no formato do código (letras, números, hífen e
--      sublinhado, até 48) e largura de 1 a 12 (22023);
--    - o mesmo pedido devolve a mesma reserva (reenvio depois de resposta perdida); o
--      mesmo pedido de outro usuário ou de outra remessa é recusado (42501);
--    - número = maior entre o último entregue nesta remessa e o maior número dos códigos
--      gravados nesta remessa (dígitos depois do último sublinhado, a mesma leitura de
--      integracao_crm_privado.converter_lead), mais 1. Se o aparelho informar p_minimo
--      (o próximo número calculado com os cadastros que ele ainda não enviou) até 999
--      acima disso, vale p_minimo;
--    - código = prefixo + número com zeros à esquerda até p_largura (o aplicativo manda o
--      prefixo e a largura que já usa: hoje 3 dígitos, ABC01_012). Se o código já
--      pertence a algum cliente (qualquer município, como o gatilho) ou a outra reserva,
--      passa ao número seguinte, até 1000 vezes; código com mais de 64 caracteres é
--      recusado (22023).
--
-- O QUE NÃO MUDA: nenhuma função existente é redefinida (nem as 12 do PEND-15 em
-- 20261202193249_recusa_com_identidade.sql, nem proteger_codigo, nem
-- integracao_crm_privado.converter_lead/novo_cliente); o que fin_receb_clientes aceita ou
-- recusa; nenhum dado existente é lido para fora ou alterado. A reserva não grava cliente:
-- o código só vale quando a ficha é gravada pela fila, e o gatilho continua sendo a
-- última palavra. Compatível com 20261201190200_codigo_cliente_unico_municipio.sql (BD-C3):
-- a reserva confere em todos os municípios, o que inclui o mesmo município.
--
-- LIMITES CONHECIDOS: número reservado e não usado (formulário fechado sem concluir) fica
-- como lacuna na sequência da remessa. converter_lead (CRM) não consulta as reservas: se
-- converter um lead no número que um aparelho reservou e ainda não gravou, o aparelho
-- recebe 23505 e o aplicativo renumera aquele cadastro uma vez (PEND-18, lado do app).
--
-- RISCO: baixo. Só objetos novos; a função roda apenas quando o aplicativo novo cadastra
-- cliente com internet. Aplicativo antigo não chama a função. Aplicativo novo sem este SQL
-- recebe "função ausente" e segue com o número calculado no aparelho, como hoje.
--
-- QUANDO APLICAR: a qualquer momento, antes ou depois de publicar o aplicativo. Não
-- endurece regra nenhuma, então não depende da consulta de versões dos aparelhos.
-- Independe da ordem em relação a 20261202193249_recusa_com_identidade.sql (não toca as
-- funções guardadas por md5 nele). Idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS integracao_projetos_privado.clientes_numeracao(
 remessa_id uuid PRIMARY KEY,
 ultimo bigint NOT NULL CHECK (ultimo>0),
 atualizado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS integracao_projetos_privado.clientes_reservas_numero(
 pedido uuid PRIMARY KEY,
 usuario_id uuid NOT NULL,
 remessa_id uuid NOT NULL,
 municipio_id uuid NOT NULL,
 numero bigint NOT NULL CHECK (numero>0),
 codigo text NOT NULL CHECK (codigo ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'),
 criado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS clientes_reservas_numero_codigo_unico
 ON integracao_projetos_privado.clientes_reservas_numero(codigo);
ALTER TABLE integracao_projetos_privado.clientes_numeracao ENABLE ROW LEVEL SECURITY;
ALTER TABLE integracao_projetos_privado.clientes_reservas_numero ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON integracao_projetos_privado.clientes_numeracao,integracao_projetos_privado.clientes_reservas_numero FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE integracao_projetos_privado.clientes_numeracao IS
 'PEND-18: último número de cliente entregue por remessa (reserva no servidor).';
COMMENT ON TABLE integracao_projetos_privado.clientes_reservas_numero IS
 'PEND-18: reservas de número/código de cliente, uma por pedido.';

CREATE OR REPLACE FUNCTION integracao_projetos_privado.reservar_numero_cliente(p_pedido uuid,p_remessa uuid,p_prefixo text,p_largura integer DEFAULT 3,p_minimo bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r integracao_projetos_privado.clientes_reservas_numero;u uuid:=auth.uid();municipio uuid;
 prefixo text:=upper(btrim(p_prefixo));maior bigint;proximo bigint;cod text;voltas integer:=0;
begin
 if u is null or not exists(select 1 from public.profiles where id=u and ativo) then raise exception 'Sessão ativa obrigatória' using errcode='42501';end if;
 if p_pedido is null or p_remessa is null then raise exception 'Informe o pedido e a remessa da reserva' using errcode='22023';end if;
 if prefixo is null or prefixo !~ '^[A-Z0-9][A-Z0-9_-]{0,47}$' or p_largura is null or p_largura not between 1 and 12 then
  raise exception 'Prefixo ou largura do código do cliente inválidos' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('cliente-reserva:'||p_pedido::text,0));
 select * into r from integracao_projetos_privado.clientes_reservas_numero where pedido=p_pedido;
 if found then
  if r.usuario_id<>u or r.remessa_id<>p_remessa then raise exception 'Pedido de reserva inválido' using errcode='42501';end if;
  return jsonb_build_object('pedido',r.pedido,'remessa_id',r.remessa_id,'municipio_id',r.municipio_id,'numero',r.numero,'codigo',r.codigo);
 end if;
 select m.municipio_id into municipio from public.fin_receb_remessas m where m.id=p_remessa and m.ativo;
 if municipio is null then raise exception 'Remessa não encontrada ou inativa' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('cliente-numeracao:'||p_remessa::text,0));
 select greatest(
  coalesce((select n.ultimo from integracao_projetos_privado.clientes_numeracao n where n.remessa_id=p_remessa),0),
  coalesce((select max(substring(btrim(c.codigo) from '_([0-9]{1,15})$')::bigint) from public.fin_receb_clientes c where c.remessa_id=p_remessa),0))
  into maior;
 proximo:=maior+1;
 if p_minimo between proximo and proximo+999 then proximo:=p_minimo;end if;
 loop
  cod:=prefixo||case when length(proximo::text)>=p_largura then proximo::text else lpad(proximo::text,p_largura,'0') end;
  if length(cod)>64 then raise exception 'O código do cliente passaria de 64 caracteres' using errcode='22023';end if;
  -- A mesma trava do gatilho proteger_codigo para este código.
  perform pg_advisory_xact_lock(hashtextextended('integracao-codigo:'||cod,0));
  exit when not exists(select 1 from public.fin_receb_clientes c where upper(btrim(c.codigo))=cod)
   and not exists(select 1 from integracao_projetos_privado.clientes_reservas_numero x where x.codigo=cod);
  voltas:=voltas+1;
  if voltas>=1000 then raise exception 'Não há número livre perto do último desta remessa. Confira os códigos da remessa.' using errcode='P0001';end if;
  proximo:=proximo+1;
 end loop;
 insert into integracao_projetos_privado.clientes_numeracao as n(remessa_id,ultimo) values(p_remessa,proximo)
  on conflict(remessa_id) do update set ultimo=greatest(n.ultimo,excluded.ultimo),atualizado_em=clock_timestamp();
 insert into integracao_projetos_privado.clientes_reservas_numero(pedido,usuario_id,remessa_id,municipio_id,numero,codigo)
  values(p_pedido,u,p_remessa,municipio,proximo,cod) returning * into r;
 return jsonb_build_object('pedido',r.pedido,'remessa_id',r.remessa_id,'municipio_id',r.municipio_id,'numero',r.numero,'codigo',r.codigo);
end $function$;
REVOKE ALL ON FUNCTION integracao_projetos_privado.reservar_numero_cliente(uuid,uuid,text,integer,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION integracao_projetos_privado.reservar_numero_cliente(uuid,uuid,text,integer,bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.integracao_cliente_reservar_numero(p_pedido uuid,p_remessa uuid,p_prefixo text,p_largura integer DEFAULT 3,p_minimo bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select integracao_projetos_privado.reservar_numero_cliente(p_pedido,p_remessa,p_prefixo,p_largura,p_minimo)$function$;
REVOKE ALL ON FUNCTION public.integracao_cliente_reservar_numero(uuid,uuid,text,integer,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.integracao_cliente_reservar_numero(uuid,uuid,text,integer,bigint) TO authenticated,service_role;
COMMENT ON FUNCTION public.integracao_cliente_reservar_numero(uuid,uuid,text,integer,bigint) IS
 'PEND-18: reserva o próximo número/código de cliente da remessa para um pedido (idempotente).';

COMMIT;
