-- Reverte o acesso de colaboradores sem apagar observações, flags ou histórico.
begin;
revoke all on function public.integracao_documentos_observacoes_marcar(text,uuid,integer,text,boolean) from public,anon,authenticated;
alter policy documentos_observacoes_editar on public.integracao_documentos_observacoes
  using(integracao_documentos_observacoes_privado.pode_escrever(processo_id)
    and (autor_id=(select auth.uid()) or integracao_documentos_observacoes_privado.administrador()))
  with check(integracao_documentos_observacoes_privado.pode_escrever(processo_id)
    and (autor_id=(select auth.uid()) or integracao_documentos_observacoes_privado.administrador()));
notify pgrst,'reload schema';
commit;
