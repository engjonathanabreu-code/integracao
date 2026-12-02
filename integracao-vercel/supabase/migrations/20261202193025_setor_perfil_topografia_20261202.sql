-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202193025), com autorização do dono.
-- PEND-20, decisão do dono em 02/12/2026: o perfil tipo Topografia que tinha setor "Projetos" é da Topografia.
-- Feito antes do SQL 20261202193520_setor_do_perfil, para nenhum perfil mudar de setor no Integração.
do $$
declare n int;
begin
 update public.profiles set setor='Topografia' where id='606ed01a-f517-4001-96d6-d5278ba00ca5' and tipo='Topografia' and setor='Projetos';
 get diagnostics n=row_count;
 if n<>1 then raise exception 'Perfil não alterado (esperado 1, alterados %)', n; end if;
end $$;
