-- Suporte remoto: o operador pede o arquivo de pendências de um aparelho.
--
-- PEDIDO DO DONO (07/12/2026): poder ver o arquivo de pendências de um aparelho sem
-- pedir à pessoa que baixe e envie. Só o operador do suporte (config.operador) lê;
-- o arquivo fica guardado por 15 dias.
--
-- O QUE MUDA:
-- 1. Tabela nova integracao_suporte_privado.arquivos_pendencias: um pedido do operador
--    para uma instalação e, quando o aparelho responde, o arquivo (jsonb) dentro do
--    próprio esquema privado. Não há bucket nem política de Storage: ninguém lê a
--    tabela diretamente (RLS ligada, sem política, sem privilégio).
-- 2. Função integracao_suporte_privado.arquivo_pendencias(acao,args) e o invólucro
--    public.integracao_suporte_pendencias(acao,args):
--    operador: listar, solicitar, cancelar, baixar, apagar;
--    aparelho: receber, enviar, recusar (com a mesma prova de instalação do suporte).
-- 3. Guarda: o conteúdo é apagado 15 dias depois do envio (estado "apagado"); a linha,
--    sem o conteúdo, sai junto com a retenção do suporte (config.retencao_dias).
--    A limpeza roda em toda chamada da função (os aparelhos consultam a cada minuto).
--
-- O QUE NÃO MUDA: integracao_suporte_privado.operar, as solicitações de suporte, a
-- auditoria e os resultados delas (que continuam sem conteúdo cadastral). Este é um
-- canal separado, com conteúdo, de leitura exclusiva do operador.
--
-- REVERSÃO: supabase/operacoes/suporte-arquivo-pendencias-reversao.sql
-- (apaga a função, o invólucro e a tabela, com os arquivos guardados).

create table integracao_suporte_privado.arquivos_pendencias (
 id uuid primary key,
 operador uuid not null references public.profiles(id), operador_sessao uuid not null,
 usuario_id uuid not null, instalacao_id uuid not null,
 estado text not null default 'pedido' check(estado in ('pedido','enviado','recusado','vencido','cancelado','apagado')),
 motivo text check(motivo in ('ARQUIVO_GRANDE','FALHA_LOCAL','EXPIRADO','OPERADOR_REVOGADO','SUPORTE_DESATIVADO','CANCELAMENTO_SOLICITADO','APAGADO_PELO_OPERADOR','PRAZO_DE_GUARDA')),
 criado_em timestamptz not null default clock_timestamp(), expira_em timestamptz not null,
 enviado_em timestamptz, apagar_em timestamptz,
 tamanho integer check(tamanho between 0 and 4194304), pendencias integer check(pendencias between 0 and 100000),
 versao text check(versao ~ '^[a-zA-Z0-9._-]{1,64}$'),
 conteudo jsonb, baixado_em timestamptz, baixados integer not null default 0 check(baixados>=0),
 foreign key(usuario_id,instalacao_id) references integracao_suporte_privado.dispositivos(usuario_id,instalacao_id),
 check(conteudo is null or estado='enviado'),
 check(estado<>'enviado' or (conteudo is not null and enviado_em is not null and apagar_em is not null))
);
create unique index suporte_arquivo_um_pedido_aparelho on integracao_suporte_privado.arquivos_pendencias(usuario_id,instalacao_id) where estado='pedido';
create index suporte_arquivo_historico on integracao_suporte_privado.arquivos_pendencias(criado_em desc);
alter table integracao_suporte_privado.arquivos_pendencias enable row level security;
revoke all on integracao_suporte_privado.arquivos_pendencias from public,anon,authenticated,service_role;

-- Linha sem o conteúdo, para o painel do operador.
create function integracao_suporte_privado.arquivo_visivel(a integracao_suporte_privado.arquivos_pendencias) returns jsonb
 language sql immutable security invoker set search_path='' as $$
 select to_jsonb(a)-array['conteudo','operador','operador_sessao']
$$;

create function integracao_suporte_privado.arquivo_pendencias(acao text,args jsonb) returns jsonb
 language plpgsql volatile security definer set search_path='' as $$
declare c integracao_suporte_privado.config; a integracao_suporte_privado.arquivos_pendencias;
 usuario uuid:=auth.uid();sessao uuid;agora timestamptz:=clock_timestamp();nonce uuid;alvo uuid;instalacao uuid;prova bytea;
 permitidos text[];lista jsonb;texto_motivo text;bytes integer;
 -- Prazo de guarda do conteúdo, decidido pelo dono em 07/12/2026.
 guarda constant interval:=interval '15 days';
 limite constant integer:=4194304;
begin
 if acao is null or acao not in ('listar','solicitar','cancelar','baixar','apagar','receber','enviar','recusar') then raise exception 'Ação de suporte inválida' using errcode='22023';end if;
 permitidos:=case acao when 'listar' then array[]::text[] when 'solicitar' then array['id','usuario_id','instalacao_id']
  when 'receber' then array['instalacao_id','prova_instalacao'] when 'enviar' then array['id','instalacao_id','prova_instalacao','conteudo','pendencias','versao']
  when 'recusar' then array['id','instalacao_id','prova_instalacao','motivo'] else array['id'] end;
 -- Mesma regra de integracao_suporte_privado.args_validos, sem o teto de 64 KiB: o
 -- arquivo tem o próprio teto, conferido abaixo.
 if args is null or jsonb_typeof(args)<>'object' or args-permitidos<>'{}'::jsonb or not(args ?& permitidos) then raise exception 'Argumentos de suporte inválidos' using errcode='22023';end if;
 if acao<>'enviar' and octet_length(args::text)>65536 then raise exception 'Argumentos de suporte inválidos' using errcode='22023';end if;
 select * into c from integracao_suporte_privado.config where id for share;
 begin sessao:=nullif(auth.jwt()->>'session_id','')::uuid;exception when invalid_text_representation then sessao:=null;end;
 if not integracao_suporte_privado.sessao_valida(usuario,sessao) then raise exception 'Suporte não autorizado' using errcode='42501';end if;

 -- Limpeza, em toda chamada: pedidos vencidos ou de operador revogado, conteúdo
 -- com o prazo de guarda vencido e linhas além da retenção do suporte.
 update integracao_suporte_privado.arquivos_pendencias q set estado='vencido',
   motivo=case when not coalesce(c.habilitado,false) then 'SUPORTE_DESATIVADO'
    when c.operador is distinct from q.operador or not integracao_suporte_privado.sessao_valida(q.operador,q.operador_sessao) then 'OPERADOR_REVOGADO' else 'EXPIRADO' end
  where q.estado='pedido' and (q.expira_em<=agora or not coalesce(c.habilitado,false) or c.operador is distinct from q.operador
   or not integracao_suporte_privado.sessao_valida(q.operador,q.operador_sessao));
 update integracao_suporte_privado.arquivos_pendencias q set estado='apagado',motivo='PRAZO_DE_GUARDA',conteudo=null
  where q.estado='enviado' and q.apagar_em<=agora;
 delete from integracao_suporte_privado.arquivos_pendencias q where q.estado<>'pedido' and q.criado_em<agora-make_interval(days=>coalesce(c.retencao_dias,90));

 if acao in ('listar','solicitar','cancelar','baixar','apagar') then
  -- Somente o operador único do suporte. Listar, cancelar, baixar e apagar continuam
  -- possíveis com o suporte desativado, como a revisão do histórico em `operar`.
  if c.operador is null or c.operador<>usuario then raise exception 'Suporte não autorizado' using errcode='42501';end if;
  if acao='listar' then
   select coalesce(jsonb_agg(integracao_suporte_privado.arquivo_visivel(t)||jsonb_build_object('nome',p.nome) order by t.criado_em desc),'[]') into lista
    from (select * from integracao_suporte_privado.arquivos_pendencias order by criado_em desc limit 100)t left join public.profiles p on p.id=t.usuario_id;
   return jsonb_build_object('arquivos',lista,'guarda_dias',extract(day from guarda)::integer,'limite_bytes',limite);
  elsif acao='solicitar' then
   if not coalesce(c.habilitado,false) then raise exception 'Suporte desativado' using errcode='42501';end if;
   nonce:=integracao_suporte_privado.uuid_arg(args->'id');alvo:=integracao_suporte_privado.uuid_arg(args->'usuario_id');instalacao:=integracao_suporte_privado.uuid_arg(args->'instalacao_id');
   perform pg_advisory_xact_lock(hashtextextended('integracao-suporte-operador:'||usuario::text,0));
   select * into a from integracao_suporte_privado.arquivos_pendencias where id=nonce;
   if found then
    if a.operador<>usuario or a.usuario_id<>alvo or a.instalacao_id<>instalacao then raise exception 'Identidade de solicitação já utilizada' using errcode='22023';end if;
    return integracao_suporte_privado.arquivo_visivel(a);
   end if;
   if not exists(select 1 from integracao_suporte_privado.dispositivos n join public.profiles p on p.id=n.usuario_id
    where n.usuario_id=alvo and n.instalacao_id=instalacao and p.ativo and n.protocolo=1 and n.ultimo_contato>agora-interval '120 seconds') then
    raise exception 'Aparelho indisponível ou incompatível' using errcode='22023';end if;
   if exists(select 1 from integracao_suporte_privado.arquivos_pendencias q where q.usuario_id=alvo and q.instalacao_id=instalacao and q.estado='pedido') then
    raise exception 'Aguarde a solicitação anterior' using errcode='55000';end if;
   insert into integracao_suporte_privado.arquivos_pendencias(id,operador,operador_sessao,usuario_id,instalacao_id,expira_em)
    values(nonce,usuario,sessao,alvo,instalacao,agora+make_interval(secs=>c.ttl_segundos)) returning * into a;
   return integracao_suporte_privado.arquivo_visivel(a);
  end if;
  nonce:=integracao_suporte_privado.uuid_arg(args->'id');
  select * into a from integracao_suporte_privado.arquivos_pendencias where id=nonce for update;
  if not found then raise exception 'Solicitação indisponível' using errcode='42501';end if;
  if acao='cancelar' then
   if a.estado='pedido' then update integracao_suporte_privado.arquivos_pendencias set estado='cancelado',motivo='CANCELAMENTO_SOLICITADO' where id=a.id returning * into a;end if;
   return integracao_suporte_privado.arquivo_visivel(a);
  elsif acao='apagar' then
   if a.estado='enviado' then update integracao_suporte_privado.arquivos_pendencias set estado='apagado',motivo='APAGADO_PELO_OPERADOR',conteudo=null where id=a.id returning * into a;end if;
   return integracao_suporte_privado.arquivo_visivel(a);
  end if;
  -- baixar: única saída do conteúdo. Fica registrado quando e quantas vezes.
  if a.estado<>'enviado' or a.conteudo is null then raise exception 'Arquivo indisponível' using errcode='22023';end if;
  update integracao_suporte_privado.arquivos_pendencias set baixado_em=coalesce(baixado_em,agora),baixados=baixados+1 where id=a.id returning * into a;
  return integracao_suporte_privado.arquivo_visivel(a)||jsonb_build_object('conteudo',a.conteudo,'nome',(select p.nome from public.profiles p where p.id=a.usuario_id));
 end if;

 -- Aparelho. Suporte desativado nunca entrega nem aceita arquivo.
 if not coalesce(c.habilitado,false) or c.operador is null then
  if acao='receber' then return jsonb_build_object('pedido',null,'habilitado',false);end if;
  raise exception 'Suporte desativado' using errcode='42501';
 end if;
 instalacao:=integracao_suporte_privado.uuid_arg(args->'instalacao_id');prova:=integracao_suporte_privado.prova_hash(args->'prova_instalacao');
 if not exists(select 1 from integracao_suporte_privado.dispositivos n where n.usuario_id=usuario and n.instalacao_id=instalacao and n.prova_hash=prova) then
  raise exception 'Instalação indisponível' using errcode='42501';end if;
 if acao='receber' then
  select * into a from integracao_suporte_privado.arquivos_pendencias q where q.usuario_id=usuario and q.instalacao_id=instalacao and q.estado='pedido' and q.expira_em>agora;
  return jsonb_build_object('habilitado',true,'pedido',case when found then jsonb_build_object('id',a.id,'expira_em',a.expira_em,'limite_bytes',limite) else null end);
 end if;
 nonce:=integracao_suporte_privado.uuid_arg(args->'id');
 select * into a from integracao_suporte_privado.arquivos_pendencias where id=nonce and usuario_id=usuario and instalacao_id=instalacao for update;
 if not found then raise exception 'Solicitação indisponível' using errcode='42501';end if;
 if a.estado<>'pedido' or a.expira_em<=agora then return jsonb_build_object('aceito',false,'estado',a.estado);end if;
 if acao='recusar' then
  texto_motivo:=args->>'motivo';
  if jsonb_typeof(args->'motivo')<>'string' or texto_motivo not in ('ARQUIVO_GRANDE','FALHA_LOCAL') then raise exception 'Motivo inválido' using errcode='22023';end if;
  update integracao_suporte_privado.arquivos_pendencias set estado='recusado',motivo=texto_motivo where id=a.id;
  return jsonb_build_object('aceito',true,'estado','recusado');
 end if;
 -- enviar
 bytes:=octet_length((args->'conteudo')::text);
 if jsonb_typeof(args->'conteudo')<>'object' or bytes>limite
  or jsonb_typeof(args->'pendencias')<>'number' or args->>'pendencias' !~ '^[0-9]{1,6}$' or (args->>'pendencias')::integer>100000
  or jsonb_typeof(args->'versao')<>'string' or args->>'versao' !~ '^[a-zA-Z0-9._-]{1,64}$' then
  raise exception 'Arquivo de pendências inválido' using errcode='22023';end if;
 update integracao_suporte_privado.arquivos_pendencias set estado='enviado',conteudo=args->'conteudo',tamanho=bytes,pendencias=(args->>'pendencias')::integer,
  versao=args->>'versao',enviado_em=agora,apagar_em=agora+guarda where id=a.id;
 return jsonb_build_object('aceito',true,'estado','enviado');
end $$;

create function public.integracao_suporte_pendencias(acao text,args jsonb default '{}'::jsonb) returns jsonb
 language sql volatile security invoker set search_path='' as $$
 select integracao_suporte_privado.arquivo_pendencias(acao,args)
$$;
revoke all on function integracao_suporte_privado.arquivo_visivel(integracao_suporte_privado.arquivos_pendencias) from public,anon,authenticated,service_role;
revoke all on function integracao_suporte_privado.arquivo_pendencias(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function integracao_suporte_privado.arquivo_pendencias(text,jsonb) to authenticated;
revoke all on function public.integracao_suporte_pendencias(text,jsonb) from public,anon,service_role;
grant execute on function public.integracao_suporte_pendencias(text,jsonb) to authenticated;
comment on table integracao_suporte_privado.arquivos_pendencias is 'Arquivo de pendências pedido pelo operador do suporte a um aparelho. Contém dados cadastrais das alterações em aberto; leitura só pelo operador, por integracao_suporte_pendencias(''baixar''); conteúdo apagado 15 dias após o envio.';
