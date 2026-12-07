-- Habilita marcar um item de checklist por colaboradores com escrita na ficha.
-- A edição, exclusão e restauração de observação alheia continuam autor/diretoria.
-- Instalar depois de 20261106170046_documentos_observacoes e antes do frontend.
begin;

create function integracao_documentos_observacoes_privado.um_check_alterado(anterior jsonb, novo jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  -- Comparação do documento inteiro: nem texto, formatação, identidade de
  -- bloco, ordem, campo extra ou segundo checkbox pode mudar junto.
  select exists (
    select from jsonb_array_elements(anterior->'blocks') with ordinality a(bloco,pos)
    cross join lateral (select array['blocks',(a.pos-1)::text,'checked'] caminho) chave
    where a.bloco->>'type'='check'
      and jsonb_typeof(novo #> chave.caminho)='boolean'
      and a.bloco->'checked' is distinct from (novo #> chave.caminho)
      and jsonb_set(anterior,chave.caminho,novo #> chave.caminho,false)=novo
  );
$$;
revoke all on function integracao_documentos_observacoes_privado.um_check_alterado(jsonb,jsonb) from public,anon;
grant execute on function integracao_documentos_observacoes_privado.um_check_alterado(jsonb,jsonb) to authenticated;

-- O gatilho preserva a proteção de identidade, autoria, versão e conteúdo.
-- Abrimos a RLS apenas para passar pelo gatilho sob as MESMAS permissões da ficha.
alter policy documentos_observacoes_editar on public.integracao_documentos_observacoes
  using(integracao_documentos_observacoes_privado.pode_escrever(processo_id))
  with check(integracao_documentos_observacoes_privado.pode_escrever(processo_id));

create or replace function integracao_documentos_observacoes_privado.proteger()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id=auth.uid() and ativo;
  if not found or not integracao_documentos_observacoes_privado.pode_escrever(new.processo_id) then
    raise exception 'Sem autorização para alterar observações deste morador' using errcode='42501';
  end if;
  perform integracao_documentos_observacoes_privado.conteudo_valido(new.conteudo);
  if tg_op='INSERT' then
    new.versao:=1; new.autor_id:=auth.uid(); new.autor_nome:=coalesce(p.nome,'Equipe'); new.autor_setor:=coalesce(nullif(p.setor,''),p.tipo,'');
    new.criado_em:=clock_timestamp(); new.atualizado_em:=new.criado_em; new.excluido_em:=null; new.ultima_acao:='criar';
  else
    if row(new.id,new.processo_id,new.autor_id,new.autor_nome,new.autor_setor,new.criado_em)
      is distinct from row(old.id,old.processo_id,old.autor_id,old.autor_nome,old.autor_setor,old.criado_em) then
      raise exception 'Identidade e autoria da observação são imutáveis' using errcode='42501';
    end if;
    -- Para quem não é autor/diretoria, a única escrita permitida nessa
    -- observação ativa é mudar exatamente um checked. A regra vale também no REST.
    if old.autor_id<>auth.uid() and not integracao_documentos_observacoes_privado.administrador()
      and (old.excluido_em is not null or new.excluido_em is not null
        or not integracao_documentos_observacoes_privado.um_check_alterado(old.conteudo,new.conteudo)) then
      raise exception 'Você só pode marcar um item do checklist de outra pessoa' using errcode='42501';
    end if;
    if new.versao<>old.versao+1 then
      raise exception 'Conflito de versão. A observação foi alterada em outra sessão' using errcode='40001';
    end if;
    if old.excluido_em is not null and new.excluido_em is not null then
      raise exception 'Restaure a observação antes de editar' using errcode='22023';
    end if;
    if (old.excluido_em is null) is distinct from (new.excluido_em is null) then
      if new.conteudo is distinct from old.conteudo then
        raise exception 'Exclusão e restauração não alteram o conteúdo' using errcode='22023';
      end if;
      new.ultima_acao:=case when new.excluido_em is null then 'restaurar' else 'excluir' end;
      if new.excluido_em is not null then new.excluido_em:=clock_timestamp(); end if;
    else new.ultima_acao:='editar'; end if;
    new.atualizado_em:=clock_timestamp();
  end if;
  new.ultimo_editor_id:=auth.uid();
  return new;
end $$;
-- Uma intenção, um item. Mesmo lock e trilha de auditoria do RPC anterior;
-- executa como o solicitante, sem service role e sem contornar RLS.
create function public.integracao_documentos_observacoes_marcar(
  p_processo_id text,p_id uuid,p_versao integer,p_item_id text,p_marcado boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare r public.integracao_documentos_observacoes;
  caminho text[]; anterior jsonb; desejado jsonb;
begin
  if auth.uid() is null or not integracao_documentos_observacoes_privado.pode_escrever(p_processo_id) then
    raise exception 'Sem autorização para marcar o checklist deste morador' using errcode='42501';
  end if;
  if p_id is null or coalesce(p_versao,0) < 1 or p_marcado is null
    or not coalesce(p_item_id ~ '^[A-Za-z0-9_-]{1,64}$',false) then
    raise exception 'Item ou versão inválida' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('documentos-observacao:'||p_id::text,0));
  select * into r from public.integracao_documentos_observacoes
    where id=p_id and processo_id=p_processo_id and excluido_em is null for update;
  if not found then raise exception 'Observação indisponível ou sem autorização' using errcode='42501'; end if;
  select array['blocks',(a.pos-1)::text,'checked'] into caminho
    from jsonb_array_elements(r.conteudo->'blocks') with ordinality a(bloco,pos)
    where a.bloco->>'id'=p_item_id and a.bloco->>'type'='check';
  if not found then raise exception 'Item do checklist não encontrado' using errcode='22023'; end if;
  anterior:=r.conteudo #> caminho; desejado:=to_jsonb(p_marcado);
  if anterior=desejado and (
    r.versao=p_versao or (r.versao::bigint=p_versao::bigint+1 and r.ultimo_editor_id=auth.uid() and r.ultima_acao='editar')
  ) then return to_jsonb(r); end if;
  if r.versao<>p_versao then
    raise exception 'Conflito de versão. Confira a observação atual' using errcode='40001';
  end if;
  update public.integracao_documentos_observacoes
    set conteudo=jsonb_set(conteudo,caminho,desejado,false),versao=versao+1
    where id=p_id and processo_id=p_processo_id and versao=p_versao and excluido_em is null
    returning * into r;
  if not found then raise exception 'Conflito de versão. Confira a observação atual' using errcode='40001'; end if;
  return to_jsonb(r);
end $$;
revoke all on function public.integracao_documentos_observacoes_marcar(text,uuid,integer,text,boolean) from public,anon;
grant execute on function public.integracao_documentos_observacoes_marcar(text,uuid,integer,text,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
