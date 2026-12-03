-- APLICADA em 03/12/2026 no Supabase de produção (versão 20261203123216), com autorização do dono.
-- Criados ITA01_0464, ITA01_0483, ITA01_0512 (remessa ITA01-BA) e LDN01_0068 (LDN01); nenhuma ficha ficou sem cadastro.
-- Aplicada selecionando as fichas pelo nome do requerente; aqui elas aparecem pelo identificador, para não guardar dados pessoais no repositório.
-- 4 fichas ativas sem cadastro no Financeiro desde outubro (referencia_id nulo), achadas na varredura de 03/12:
-- 3 de Itaberaba (remessa ITA01-BA, criadas pela Topografia em 21 e 22/10) e 1 de Londrina (LDN01, Luis Muller, 30/10).
-- Nenhum cliente do Financeiro tem o mesmo CPF ou o mesmo nome; os códigos das fichas estão livres.
-- Mesmo caminho de 20261202170634 ("ligar e criar"), usando o código que a ficha já tem.
-- Cópia de cada ficha antes da mudança em integracao_crm_privado.backup_duplicados_20261202 (par 'sem-vinculo-20261203:<ficha>').
begin;
set local lock_timeout='5s';
do $$
declare
 fichas text[] := array[
  'a64f522d-b90e-4463-9b65-35787fcee856','c362902d-253a-4f69-8318-362b215ad43b','14663fce-1518-42d0-b3ee-d1f71cef2f2a','b13ad283-2a25-4f3f-bf2b-31535dd9370a'];
 m public.integracao_moradores; rem public.fin_receb_remessas; novo uuid; cod text; resumo text:=''; n int:=0;
begin
 for m in select * from public.integracao_moradores where colecao='processos' and referencia_id is null
   and registro_id = any(fichas) order by dados->>'codigo' for update loop
  select * into strict rem from public.fin_receb_remessas where id::text=m.dados->>'remessaId';
  perform pg_advisory_xact_lock(hashtextextended('cliente-remessa:'||rem.id::text,0));
  cod := m.dados->>'codigo';
  if cod is null or cod !~ '^[A-Z0-9]+_[0-9]+$' then raise exception 'Ficha % sem código válido',m.registro_id; end if;
  if exists(select 1 from public.fin_receb_clientes where codigo=cod) then raise exception 'Código % já existe',cod; end if;
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro) values('sem-vinculo-20261203:'||m.registro_id,'integracao_moradores',to_jsonb(m));
  insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj)
   values(rem.municipio_id,rem.id,cod,btrim(m.dados#>>'{requerente,nome}'),nullif(btrim(m.dados#>>'{requerente,cpf}'),'')) returning id into novo;
  update public.integracao_moradores set referencia_tabela='fin_receb_clientes',referencia_id=novo where registro_id=m.registro_id and colecao='processos';
  resumo:=resumo||cod||' ('||rem.codigo||') <- ficha '||m.registro_id||'; ';
  n:=n+1;
 end loop;
 if n<>4 then raise exception 'Esperava 4 fichas, achou %',n; end if;
 if current_setting('correcao.ensaio',true)='sim' then raise exception 'ENSAIO OK (nada gravado): %',resumo; end if;
 raise notice '%',resumo;
end $$;
commit;
