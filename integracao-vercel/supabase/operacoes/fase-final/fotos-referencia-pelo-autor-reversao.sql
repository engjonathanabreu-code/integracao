-- Reversão de supabase/migrations/20261204122426_fotos_referencia_pelo_autor.sql: volta a referência de integracao_arquivos a ser só do INSERT.
-- As ligações feitas enquanto a regra valeu continuam (não há como distingui-las de um INSERT já referenciado);
-- para desfazer as do D9 use fotos-campo-ligar-fichas-d9-reversao.sql.
begin;
set local lock_timeout='5s';
drop function if exists public.integracao_arquivo_referenciar(text,text,uuid);
revoke update (referencia_tabela, referencia_id) on public.integracao_arquivos from authenticated;
drop trigger if exists integracao_arquivos_referencia_uma_vez on public.integracao_arquivos;
drop function if exists public.integracao_arquivos_referencia_uma_vez();
notify pgrst, 'reload schema';
commit;
