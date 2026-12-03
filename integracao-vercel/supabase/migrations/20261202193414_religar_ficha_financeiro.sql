-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193414), com autorização do dono.
-- PEND-16 (Fase 2, onda 2): ficha sem vínculo com o Financeiro (SVINC). Decisão D10 do dono (02/12/2026).
-- PREPARADO, NÃO APLICADO. Nada aqui foi executado no banco.
--
-- O QUE MUDA
-- Cria duas funções novas, só para a Diretoria (perfil ativo Administrador, Diretor Técnico,
-- Diretor de Projetos ou Diretor de Projeto; mesma regra de erp_collab_private.integracao_diretoria):
--
--  public.integracao_fichas_sem_vinculo()
--    Lista as fichas (integracao_moradores, coleção processos) que o aplicativo não consegue
--    gravar por falta de vínculo canônico com fin_receb_clientes (recusa local SVINC):
--      'sem_referencia'       referencia_tabela diferente de fin_receb_clientes ou referencia_id vazio;
--      'cliente_inexistente'  referencia_id aponta para cliente que não existe;
--      'referencia_duplicada' duas ou mais fichas apontam para o mesmo cliente.
--    Traz nome, código, município e remessa guardados na ficha e, quando há exatamente um
--    cliente com o mesmo código na mesma remessa e sem outra ficha, a sugestão desse cliente.
--    É SECURITY DEFINER porque a política de leitura de integracao_moradores esconde as fichas
--    que apontam para cliente inexistente e as sem referência criadas por outra pessoa.
--
--  public.integracao_religar_ficha(p_registro text, p_cliente uuid, p_motivo text)
--    Numa transação: confere a Diretoria e o motivo (mínimo de 10 caracteres, como mover
--    cliente de município); trava a ficha e o cliente; recusa ficha que já tem vínculo
--    íntegro, cliente que não existe e cliente que já tem outra ficha (inclusive ficha cujo
--    id é o id do cliente, que o aplicativo liga pelo id); grava referencia_tabela =
--    'fin_receb_clientes' e referencia_id = p_cliente na ficha; registra a ação em
--    integracao_auditoria (aparece no Histórico da ficha, como "Cliente movido para outro
--    município"), com o motivo e a referência anterior.
--    Toda recusa leva DETAIL com chave estável {"regra","campo"} (padrão do PEND-15).
--
-- O QUE NÃO MUDA
--  * Nenhuma função, gatilho, política ou tabela existente é alterada. Este SQL não redefine
--    nenhuma das 12 funções guardadas por md5 no SQL do PEND-15 e não depende dele: pode ser
--    aplicado antes ou depois.
--  * O campo dados da ficha não é tocado (os gatilhos de UPDATE OF dados não disparam); o
--    código, o município e a remessa exibidos passam a ser os do cliente ligado, como já é
--    para toda ficha com vínculo.
--  * Ninguém além da Diretoria passa a ler ou gravar algo novo.
--
-- RISCO
--  * Religar é uma decisão de identidade: a ficha passa a responder pelo cliente escolhido.
--    Escolher o cliente errado liga dados de uma pessoa ao cadastro financeiro de outra.
--    Por isso: só Diretoria, motivo obrigatório, linha na auditoria com a referência anterior,
--    e recusa de cliente que já tem ficha. Desfazer é outra religação (com motivo).
--  * O UPDATE passa pelos gatilhos atribuicoes_proteger/atribuicoes_auditar: um Diretor com
--    contrato de atribuições sem "editar clientes" recebe 42501 (comportamento já existente).
--  * integracao_revisao_atualizar sinaliza a revisão de clientes: os aparelhos releem a ficha.
--
-- QUANDO PODE SER APLICADO
--  A qualquer momento (só acrescenta funções; não endurece regra). Sem as funções, a tela da
--  Diretoria diz que a ação depende da atualização do banco e não altera nada.
--  Conferir antes:
--    select proname from pg_proc where proname in ('integracao_fichas_sem_vinculo','integracao_religar_ficha');
--    (deve voltar vazio, ou com a definição deste arquivo)
--    select tgname, pg_get_triggerdef(oid) from pg_trigger
--     where tgrelid = 'public.integracao_moradores'::regclass and not tgisinternal;
--    (em 02/12/2026: arquivamento_so_diretoria, atribuicoes_auditar, atribuicoes_proteger,
--     integracao_cadastro_status, integracao_revisao_atualizar/excluir/inserir,
--     projetos_campos, proteger_representantes)
--  Contagem em 02/12/2026 (só leitura): 23 sem referência (16 apontando para processos_kanban,
--  7 sem tabela), 20 com cliente inexistente, 1 referência duplicada; 2 fichas com sugestão
--  única por código e remessa, ambas para cliente que já tem outra ficha.
-- Idempotente. Reversão: religar_ficha_financeiro-reversao.sql (remove as funções; não desfaz
-- religações já feitas, que ficam na auditoria).

begin;

create or replace function public.integracao_fichas_sem_vinculo()
returns table(
  registro_id text,
  motivo text,
  nome text,
  codigo text,
  municipio_id text,
  remessa_id text,
  referencia_tabela text,
  referencia_id uuid,
  sugestao_cliente uuid,
  atualizado_em timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not erp_collab_private.integracao_diretoria() then
    raise exception 'Somente a Diretoria pode ver as fichas sem vínculo com o Financeiro.'
      using errcode = '42501', detail = jsonb_build_object('regra', 'religar_ficha_diretoria', 'campo', null)::text;
  end if;
  return query
  with fichas as (
    select m.registro_id, m.dados, m.referencia_tabela, m.referencia_id, m.updated_at,
           case
             when m.referencia_tabela is distinct from 'fin_receb_clientes' or m.referencia_id is null then 'sem_referencia'
             when not exists (select 1 from public.fin_receb_clientes c where c.id = m.referencia_id) then 'cliente_inexistente'
             when exists (select 1 from public.integracao_moradores o
                           where o.colecao = 'processos' and o.registro_id <> m.registro_id and o.referencia_id = m.referencia_id) then 'referencia_duplicada'
           end as motivo
      from public.integracao_moradores m
     where m.colecao = 'processos'
  )
  select f.registro_id, f.motivo,
         nullif(btrim(coalesce(f.dados #>> '{requerente,nome}', '')), ''),
         nullif(btrim(coalesce(f.dados ->> 'codigo', '')), ''),
         nullif(f.dados ->> 'municipioId', ''),
         nullif(f.dados ->> 'remessaId', ''),
         f.referencia_tabela, f.referencia_id,
         (select min(c.id::text)::uuid from public.fin_receb_clientes c
           where upper(btrim(c.codigo)) = upper(btrim(f.dados ->> 'codigo'))
             and c.remessa_id::text = f.dados ->> 'remessaId'
             and not exists (select 1 from public.integracao_moradores o
                              where o.colecao = 'processos' and o.registro_id <> f.registro_id
                                and (o.referencia_id = c.id or o.registro_id = c.id::text))
          having count(*) = 1),
         f.updated_at
    from fichas f
   where f.motivo is not null
   order by f.motivo, f.dados ->> 'codigo', f.registro_id;
end $$;

create or replace function public.integracao_religar_ficha(p_registro text, p_cliente uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  motivo text := btrim(coalesce(p_motivo, ''));
  agora timestamptz := clock_timestamp();
  f record;
  c record;
  quem record;
  auditoria_id text := 'a_vin_' || replace(gen_random_uuid()::text, '-', '');
begin
  if u is null or not erp_collab_private.integracao_diretoria() then
    raise exception 'Somente a Diretoria pode religar a ficha ao cliente do Financeiro.'
      using errcode = '42501', detail = jsonb_build_object('regra', 'religar_ficha_diretoria', 'campo', null)::text;
  end if;
  if char_length(motivo) < 10 then
    raise exception 'Informe o motivo da religação (mínimo de 10 caracteres).'
      using errcode = '22023', detail = jsonb_build_object('regra', 'religar_ficha_motivo', 'campo', 'motivo')::text;
  end if;
  if nullif(btrim(coalesce(p_registro, '')), '') is null or p_cliente is null then
    raise exception 'Escolha a ficha e o cliente do Financeiro.'
      using errcode = '22023', detail = jsonb_build_object('regra', 'religar_ficha_parametros', 'campo', case when p_cliente is null then 'cliente' else 'ficha' end)::text;
  end if;

  -- Duas religações para o mesmo cliente ficam em fila; a segunda vê a primeira.
  perform pg_advisory_xact_lock(hashtextextended('integracao-religar-cliente:' || p_cliente::text, 0));

  select m.registro_id, m.referencia_tabela, m.referencia_id into f
    from public.integracao_moradores m
   where m.colecao = 'processos' and m.registro_id = p_registro
   for update;
  if not found then
    raise exception 'Ficha não encontrada.'
      using errcode = 'P0002', detail = jsonb_build_object('regra', 'religar_ficha_inexistente', 'campo', 'ficha')::text;
  end if;
  if f.referencia_tabela = 'fin_receb_clientes' and f.referencia_id is not null
     and exists (select 1 from public.fin_receb_clientes x where x.id = f.referencia_id)
     and not exists (select 1 from public.integracao_moradores o
                      where o.colecao = 'processos' and o.registro_id <> f.registro_id and o.referencia_id = f.referencia_id) then
    raise exception 'Esta ficha já está ligada a um cliente do Financeiro. Atualize a lista.'
      using errcode = '22023', detail = jsonb_build_object('regra', 'religar_ficha_ja_vinculada', 'campo', 'ficha')::text;
  end if;

  select x.id, x.codigo into c from public.fin_receb_clientes x where x.id = p_cliente for update;
  if not found then
    raise exception 'Cliente do Financeiro não encontrado.'
      using errcode = 'P0002', detail = jsonb_build_object('regra', 'religar_ficha_cliente_inexistente', 'campo', 'cliente')::text;
  end if;
  -- O aplicativo liga a ficha ao cliente pela referência ou pelo mesmo id.
  if exists (select 1 from public.integracao_moradores o
              where o.colecao = 'processos' and o.registro_id <> p_registro
                and (o.referencia_id = p_cliente or o.registro_id = p_cliente::text))
     or exists (select 1 from public.integracao_complementos o
              where o.colecao = 'processos' and o.registro_id <> p_registro
                and (o.referencia_id = p_cliente or o.registro_id = p_cliente::text)) then
    raise exception 'Este cliente do Financeiro já tem outra ficha. Escolha outro cliente ou trate a outra ficha antes.'
      using errcode = '22023', detail = jsonb_build_object('regra', 'religar_ficha_cliente_com_ficha', 'campo', 'cliente')::text;
  end if;

  update public.integracao_moradores
     set referencia_tabela = 'fin_receb_clientes', referencia_id = p_cliente, updated_at = agora
   where colecao = 'processos' and registro_id = p_registro;

  select p.nome, p.tipo into quem from public.profiles p where p.id = u;
  insert into public.integracao_auditoria (colecao, registro_id, dados, criado_por, referencia_tabela, referencia_id, updated_at)
  values ('auditoria', auditoria_id,
          jsonb_build_object(
            'id', auditoria_id, 'data', agora, 'usuarioId', 'erp_' || u::text, 'usuario', coalesce(quem.nome, ''),
            'papel', coalesce(quem.tipo, ''), 'setor', 'diretoria',
            'acao', 'Ficha religada ao Financeiro',
            'processoId', p_registro,
            'referenciaAnterior', jsonb_build_object('tabela', f.referencia_tabela, 'id', f.referencia_id),
            'clienteId', p_cliente, 'motivo', motivo,
            'detalhe', format('Ficha ligada ao cliente %s do Financeiro. Motivo: %s', coalesce(nullif(btrim(c.codigo), ''), '(sem código)'), motivo)),
          u, 'fin_receb_clientes', p_cliente, agora);

  return jsonb_build_object(
    'registro_id', p_registro, 'cliente_id', p_cliente, 'codigo', c.codigo,
    'referencia_tabela_anterior', f.referencia_tabela, 'referencia_id_anterior', f.referencia_id,
    'auditoria_id', auditoria_id);
end $$;

revoke all on function public.integracao_fichas_sem_vinculo() from public, anon;
revoke all on function public.integracao_religar_ficha(text, uuid, text) from public, anon;
grant execute on function public.integracao_fichas_sem_vinculo() to authenticated;
grant execute on function public.integracao_religar_ficha(text, uuid, text) to authenticated;

commit;
