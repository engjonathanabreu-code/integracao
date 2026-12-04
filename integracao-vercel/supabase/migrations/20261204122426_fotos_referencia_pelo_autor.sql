-- APLICADA em 04/12/2026 no Supabase de produção (versão 20261204122426), com autorização do dono.
-- Antes: gatilho 0; authenticated sem UPDATE em referencia_tabela/referencia_id; função ausente.
-- Depois: gatilho 1; UPDATE nas duas colunas; integracao_arquivo_referenciar executável por authenticated (anon não).
-- Aplicada pelo apply_migration sem o begin/commit (a migration já roda numa transação).
-- Reversão: supabase/operacoes/fase-final/fotos-referencia-pelo-autor-reversao.sql.

-- PEND-27: o autor liga à ficha o arquivo que nasceu sem referência.
-- Reversão: fotos-referencia-pelo-autor-reversao.sql.
--
-- Efeito:
--  * `authenticated` passa a poder alterar referencia_tabela/referencia_id de integracao_arquivos
--    (antes só dados e updated_at). O gatilho abaixo limita isso a um único caso: a linha ainda
--    sem referência (as duas colunas nulas), criada por quem chama, que não é cópia privada
--    (registro_id sem "|", como `<conta>|integracao-campo-offline-v1`), indo para uma tabela de
--    negócio (nunca integracao_config). Uma vez ligada, a referência não muda mais.
--  * A política `editar` já existente continua valendo: o WITH CHECK roda
--    integracao_acesso(nova tabela, novo id, criado_por) com a RLS de quem chama, então só se liga
--    a um registro que a pessoa enxerga (o mesmo que a política `criar` exige num INSERT).
--  * public.integracao_arquivo_referenciar(registro, tabela, referencia): entrada do aplicativo,
--    SECURITY INVOKER (passa pela RLS e pelo gatilho). Devolve true quando ligou, false quando a
--    linha não existe, não é do autor ou já tem referência (repetir é inofensivo).
--  * integracao_gravar não muda: pela fila, a identidade continua imutável (identidade_imutavel).
--  * Funções SECURITY DEFINER e manutenção (postgres, service_role) não passam pela regra nova:
--    ela só vale para o papel `authenticated`.
--
-- Risco: baixo. Uma permissão de coluna a mais, travada por gatilho; nenhuma linha muda ao aplicar.
-- Ao ligar, a linha passa a ser lida por quem lê a ficha (é o objetivo: hoje só autor e
-- administradores veem). O gatilho de revisão `auxiliar` já existente avisa os outros aparelhos.
-- Sem o SQL, o aplicativo novo segue funcionando: a chamada falha com função ausente e é ignorada.
--
-- Prova (antes: 0 linhas e "update" ausente; depois: 1 linha e "UPDATE" nas duas colunas):
--   select tgname from pg_trigger where tgname='integracao_arquivos_referencia_uma_vez';
--   select privilege_type, column_name from information_schema.column_privileges
--    where table_schema='public' and table_name='integracao_arquivos' and grantee='authenticated'
--      and privilege_type='UPDATE' order by 2;
--   select has_function_privilege('authenticated','public.integracao_arquivo_referenciar(text,text,uuid)','execute');
begin;
set local lock_timeout='5s';

create or replace function public.integracao_arquivos_referencia_uma_vez() returns trigger
language plpgsql set search_path='' as $f$
begin
 if (new.referencia_tabela,new.referencia_id) is not distinct from (old.referencia_tabela,old.referencia_id) then return new; end if;
 -- Só o papel da API passa por aqui; funções do próprio banco e manutenção seguem as regras delas.
 if current_user<>'authenticated' then return new; end if;
 if old.referencia_tabela is not null or old.referencia_id is not null then
  raise exception 'Identidade do registro não pode ser alterada' using errcode='22023',
   detail=jsonb_build_object('regra','identidade_imutavel','campo','referencia_tabela','tabela','integracao_arquivos')::text;
 end if;
 if old.criado_por is distinct from auth.uid() then
  raise exception 'Só quem enviou o arquivo pode ligá-lo a um registro' using errcode='42501',
   detail=jsonb_build_object('regra','arquivo_referencia_autor','campo','referencia_tabela','tabela','integracao_arquivos')::text;
 end if;
 if old.colecao<>'arquivos' or position('|' in old.registro_id)>0 or new.referencia_tabela is null or new.referencia_id is null
    or new.referencia_tabela='integracao_config' then
  raise exception 'Referência inválida para este arquivo' using errcode='22023',
   detail=jsonb_build_object('regra','arquivo_referencia_invalida','campo','referencia_tabela','tabela','integracao_arquivos')::text;
 end if;
 return new;
end $f$;
revoke all on function public.integracao_arquivos_referencia_uma_vez() from public, anon, authenticated;

drop trigger if exists integracao_arquivos_referencia_uma_vez on public.integracao_arquivos;
create trigger integracao_arquivos_referencia_uma_vez
 before update of referencia_tabela, referencia_id on public.integracao_arquivos
 for each row execute function public.integracao_arquivos_referencia_uma_vez();

grant update (referencia_tabela, referencia_id) on public.integracao_arquivos to authenticated;

create or replace function public.integracao_arquivo_referenciar(p_registro_id text, p_tabela text, p_referencia uuid)
returns boolean language plpgsql security invoker set search_path='' as $f$
declare n int;
begin
 if auth.uid() is null then return false; end if;
 update public.integracao_arquivos set referencia_tabela=p_tabela, referencia_id=p_referencia
  where colecao='arquivos' and registro_id=p_registro_id and criado_por=auth.uid()
    and referencia_tabela is null and referencia_id is null;
 get diagnostics n=row_count;
 return n=1;
end $f$;
revoke all on function public.integracao_arquivo_referenciar(text,text,uuid) from public, anon;
grant execute on function public.integracao_arquivo_referenciar(text,text,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
