-- Reversão de 20261201140000_mover_cliente_municipio.sql (EDI-C9). Remove a função de mover
-- cliente para outro município; o app volta a mostrar que a ação depende da atualização do
-- banco. Não desfaz movimentos já feitos (código, município e remessa novos continuam, e o
-- histórico em extras.mudancasMunicipio e na auditoria fica guardado).

begin;

drop function if exists public.integracao_mover_cliente_municipio(uuid, uuid, text, text);
drop function if exists erp_collab_private.integracao_dados_mudanca_municipio(jsonb, jsonb, jsonb, numeric, text, uuid, uuid);

commit;
