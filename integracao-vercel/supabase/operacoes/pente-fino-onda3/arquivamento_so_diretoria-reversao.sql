-- Reversão de 20261130090312_arquivamento_so_diretoria.sql (EDI-C11). Remove a
-- conferência no banco; o arquivamento volta a ser restrito só pela tela. Não
-- toca em dados.

begin;

do $$declare t text; begin
 foreach t in array array['integracao_municipios','integracao_remessas','integracao_nucleos','integracao_moradores','integracao_complementos'] loop
  if to_regclass('public.'||t) is not null then
   execute format('drop trigger if exists arquivamento_so_diretoria on public.%I', t);
  end if;
 end loop;
end $$;
drop function if exists erp_collab_private.integracao_arquivamento_diretoria();

commit;
