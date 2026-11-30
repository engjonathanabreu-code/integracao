-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130132409).
-- EDI-C9 (pente fino, onda 4): mover cliente cadastrado no município errado.
-- APLICADO em 30/11/2026.
--
-- Antes: a ficha só aceita remessas do mesmo município e o código antigo permanece;
-- não havia como corrigir um cliente cadastrado no município errado.
--
-- Decisão do dono (30/11/2026): ação "Mover cliente para outro município", só para a
-- Diretoria (perfil ativo Administrador, Diretor Técnico ou Diretor de Projetos), com
-- motivo obrigatório. O cliente ganha código novo na sequência da remessa de destino; o
-- código antigo fica no histórico e na auditoria; documentos já emitidos não mudam; o
-- núcleo é desvinculado; Financeiro, CRM e Documental ficam marcados para revisão manual.
--
-- public.integracao_mover_cliente_municipio(p_cliente, p_remessa, p_motivo, p_codigo_atual)
-- faz tudo numa transação só:
--  1. confere a Diretoria pela mesma função do banco (erp_collab_private.integracao_diretoria)
--     e o motivo (mínimo de 10 caracteres, como a mudança de situação);
--  2. trava a linha do cliente e a remessa de destino (dois movimentos para a mesma
--     remessa ficam em fila); recusa remessa do mesmo município, remessa ou município
--     de destino arquivados e ficha cujo código mudou desde que foi aberta (PT409);
--  3. calcula o código novo como a tela (codigoCliente em src/App.jsx): prefixo do
--     município (ou MUN) + número da remessa com 2 dígitos + "_" + número com 3 dígitos,
--     o próximo depois do maior da remessa de destino e livre em todos os clientes
--     (mesma trava consultiva de integracao_projetos_privado.proteger_codigo);
--  4. grava municipio_id, remessa_id e codigo em fin_receb_clientes;
--  5. no complemento (integracao_moradores e linhas legadas de integracao_complementos):
--     nucleoId vazio, numeroCliente novo (se o complemento guarda), códigos/ids copiados
--     atualizados se existirem, extras.mudancasMunicipio (histórico com código anterior,
--     motivo, quem e quando) e extras.revisaoMudancaMunicipio (Financeiro, CRM e Documental
--     pendentes). Sem complemento, cria um em integracao_moradores ligado ao cliente;
--  6. registra a ação em integracao_auditoria (aparece no Histórico da ficha).
-- Documentos, cobranças, cartões do CRM e termos emitidos não são tocados.
--
-- ANTES DE APLICAR (no banco de destino; fin_receb_* são tabelas do ERP, não definidas aqui):
--   * conferir os gatilhos de fin_receb_clientes (o UPDATE muda municipio_id, remessa_id e
--     codigo) e se alguma outra tabela guarda cópia do município/remessa do cliente:
--       select tgname, pg_get_triggerdef(oid) from pg_trigger
--        where tgrelid = 'public.fin_receb_clientes'::regclass and not tgisinternal;
--   * conferir que não existe função com o mesmo nome.
-- ORDEM DE PUBLICAÇÃO: indiferente. Sem a função, o app mostra que a ação ainda depende
-- da atualização do banco e não altera nada.
-- Idempotente. Reversão: mover_cliente_municipio-reversao.sql (mesma pasta; remove a função,
-- não desfaz movimentos já feitos).

begin;

-- Transformação do complemento (só para a função abaixo; ninguém do app executa).
create or replace function erp_collab_private.integracao_dados_mudanca_municipio(
  d jsonb, historico jsonb, revisao jsonb, numero numeric, codigo text, municipio uuid, remessa uuid)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_set(
    base || jsonb_build_object('nucleoId', '')
         || case when base ? 'numeroCliente' then jsonb_build_object('numeroCliente', numero) else '{}'::jsonb end
         || case when base ? 'codigo' then jsonb_build_object('codigo', codigo) else '{}'::jsonb end
         || case when base ? 'municipioId' then jsonb_build_object('municipioId', municipio) else '{}'::jsonb end
         || case when base ? 'remessaId' then jsonb_build_object('remessaId', remessa) else '{}'::jsonb end,
    '{extras}',
    extras || jsonb_build_object(
      'mudancasMunicipio', case when jsonb_typeof(extras -> 'mudancasMunicipio') = 'array' then extras -> 'mudancasMunicipio' else '[]'::jsonb end || jsonb_build_array(historico),
      'revisaoMudancaMunicipio', revisao))
  from (select case when jsonb_typeof(d) = 'object' then d else '{}'::jsonb end base,
               case when jsonb_typeof(d -> 'extras') = 'object' then d -> 'extras' else '{}'::jsonb end extras) x
$$;

create or replace function public.integracao_mover_cliente_municipio(
  p_cliente uuid,
  p_remessa uuid,
  p_motivo text,
  p_codigo_atual text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  motivo text := btrim(coalesce(p_motivo, ''));
  agora timestamptz := clock_timestamp();
  c record;
  r record;
  m record;
  quem record;
  numero_remessa numeric;
  v_numero numeric;
  v_prefixo text;
  codigo_novo text;
  registro text;
  nucleo_anterior text;
  historico jsonb;
  revisao jsonb;
  atualizados integer := 0;
  n integer;
  pad text;
  auditoria_id text := 'a_mun_' || replace(gen_random_uuid()::text, '-', '');
begin
  if u is null or not erp_collab_private.integracao_diretoria() then
    raise exception 'Somente a Diretoria pode mover cliente para outro município.' using errcode = '42501';
  end if;
  if char_length(motivo) < 10 then
    raise exception 'Informe o motivo da mudança de município (mínimo de 10 caracteres).' using errcode = '22023';
  end if;
  if p_cliente is null or p_remessa is null then
    raise exception 'Informe o cliente e a remessa de destino.' using errcode = '22023';
  end if;

  select id, codigo, municipio_id, remessa_id into c
    from public.fin_receb_clientes where id = p_cliente for update;
  if not found then raise exception 'Cliente não encontrado.' using errcode = 'P0002'; end if;
  if p_codigo_atual is not null and upper(btrim(coalesce(c.codigo, ''))) <> upper(btrim(p_codigo_atual)) then
    raise exception 'O código deste cliente mudou desde que a ficha foi aberta. Recarregue a ficha e tente de novo.' using errcode = 'PT409';
  end if;

  select id, codigo, municipio_id into r
    from public.fin_receb_remessas where id = p_remessa for update;
  if not found then raise exception 'Remessa de destino não encontrada.' using errcode = 'P0002'; end if;
  if r.municipio_id is not distinct from c.municipio_id then
    raise exception 'A remessa escolhida é do mesmo município. Para trocar de remessa no mesmo município, use o campo Remessa da ficha.' using errcode = '22023';
  end if;
  select id, nome, prefixo into m from public.fin_receb_municipios where id = r.municipio_id;
  if not found then raise exception 'Município de destino não encontrado.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.integracao_remessas x where x.registro_id = r.id::text and x.dados #>> '{extras,arquivamento,ativo}' = 'true')
     or exists (select 1 from public.integracao_municipios x where x.registro_id = m.id::text and x.dados #>> '{extras,arquivamento,ativo}' = 'true')
     or exists (select 1 from public.integracao_complementos x where x.colecao in ('remessas','municipios') and x.registro_id in (r.id::text, m.id::text) and x.dados #>> '{extras,arquivamento,ativo}' = 'true') then
    raise exception 'A remessa ou o município de destino está arquivado. Restaure antes de mover o cliente.' using errcode = '22023';
  end if;

  -- Número da remessa como a tela: o guardado no complemento da remessa, senão os dígitos
  -- finais do código da remessa, senão 1.
  select nullif(x.dados ->> 'numero', '')::numeric into numero_remessa
    from public.integracao_remessas x
   where x.registro_id = r.id::text and x.dados ->> 'numero' ~ '^[1-9][0-9]*$' limit 1;
  numero_remessa := coalesce(numero_remessa, nullif(substring(coalesce(r.codigo, '') from '([0-9]+)$')::numeric, 0), 1);
  pad := numero_remessa::text;
  v_prefixo := upper(coalesce(nullif(btrim(m.prefixo), ''), 'MUN')) || case when length(pad) >= 2 then pad else lpad(pad, 2, '0') end;

  select coalesce(max(substring(x.codigo from '([0-9]+)$')::numeric), 0) + 1 into v_numero
    from public.fin_receb_clientes x where x.remessa_id = r.id and x.id <> c.id;
  for tentativa in 1..100000 loop
    pad := v_numero::text;
    codigo_novo := v_prefixo || '_' || case when length(pad) >= 3 then pad else lpad(pad, 3, '0') end;
    perform pg_advisory_xact_lock(hashtextextended('integracao-codigo:' || codigo_novo, 0));
    exit when not exists (select 1 from public.fin_receb_clientes x where x.id <> c.id and upper(btrim(x.codigo)) = codigo_novo);
    v_numero := v_numero + 1;
  end loop;

  update public.fin_receb_clientes
     set municipio_id = r.municipio_id, remessa_id = r.id, codigo = codigo_novo
   where id = c.id;

  select p.nome, p.tipo into quem from public.profiles p where p.id = u;

  select x.registro_id, x.dados ->> 'nucleoId' into registro, nucleo_anterior
    from public.integracao_moradores x
   where x.colecao = 'processos' and x.referencia_id = c.id
   order by x.updated_at desc limit 1;
  if registro is null then
    select x.registro_id, x.dados ->> 'nucleoId' into registro, nucleo_anterior
      from public.integracao_complementos x
     where x.colecao = 'processos' and (x.referencia_id = c.id or x.registro_id = c.id::text)
     limit 1;
  end if;

  historico := jsonb_build_object(
    'data', agora, 'por', coalesce(quem.nome, ''), 'porId', 'erp_' || u::text, 'motivo', motivo,
    'codigoAnterior', c.codigo, 'codigoNovo', codigo_novo,
    'municipioAnterior', c.municipio_id, 'municipioNovo', r.municipio_id,
    'remessaAnterior', c.remessa_id, 'remessaNova', r.id,
    'nucleoAnterior', nullif(nucleo_anterior, ''));
  revisao := jsonb_build_object(
    'pendente', true, 'desde', agora, 'codigoAnterior', c.codigo, 'codigoNovo', codigo_novo,
    'areas', jsonb_build_object('financeiro', null, 'crm', null, 'documental', null));

  -- Mesma transformação nas duas tabelas de complemento.
  update public.integracao_moradores x
     set dados = erp_collab_private.integracao_dados_mudanca_municipio(x.dados, historico, revisao, v_numero, codigo_novo, r.municipio_id, r.id),
         updated_at = agora
   where x.colecao = 'processos' and x.referencia_id = c.id;
  get diagnostics n = row_count; atualizados := atualizados + n;
  update public.integracao_complementos x
     set dados = erp_collab_private.integracao_dados_mudanca_municipio(x.dados, historico, revisao, v_numero, codigo_novo, r.municipio_id, r.id),
         updated_at = agora
   where x.colecao = 'processos' and (x.referencia_id = c.id or x.registro_id = c.id::text);
  get diagnostics n = row_count; atualizados := atualizados + n;
  if atualizados = 0 then
    registro := c.id::text;
    insert into public.integracao_moradores (colecao, registro_id, dados, criado_por, referencia_tabela, referencia_id, updated_at)
    values ('processos', registro,
            erp_collab_private.integracao_dados_mudanca_municipio('{}'::jsonb, historico, revisao, v_numero, codigo_novo, r.municipio_id, r.id),
            u, 'fin_receb_clientes', c.id, agora);
  end if;

  insert into public.integracao_auditoria (colecao, registro_id, dados, criado_por, referencia_tabela, referencia_id, updated_at)
  values ('auditoria', auditoria_id,
          jsonb_build_object(
            'id', auditoria_id, 'data', agora, 'usuarioId', 'erp_' || u::text, 'usuario', coalesce(quem.nome, ''),
            'papel', coalesce(quem.tipo, ''), 'setor', 'diretoria',
            'acao', 'Cliente movido para outro município',
            'processoId', registro, 'municipioId', r.municipio_id, 'remessaId', r.id,
            'detalhe', format('Código anterior %s, novo código %s, em %s. Motivo: %s', coalesce(c.codigo, '(sem código)'), codigo_novo, m.nome, motivo)),
          u, 'fin_receb_clientes', c.id, agora);

  return jsonb_build_object(
    'cliente_id', c.id, 'registro_id', registro,
    'codigo', codigo_novo, 'codigo_anterior', c.codigo, 'numero_cliente', v_numero,
    'municipio_id', r.municipio_id, 'municipio_anterior', c.municipio_id,
    'remessa_id', r.id, 'remessa_anterior', c.remessa_id,
    'nucleo_anterior', nullif(nucleo_anterior, ''));
end $$;

revoke all on function erp_collab_private.integracao_dados_mudanca_municipio(jsonb, jsonb, jsonb, numeric, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.integracao_mover_cliente_municipio(uuid, uuid, text, text) from public, anon;
grant execute on function public.integracao_mover_cliente_municipio(uuid, uuid, text, text) to authenticated;

commit;
