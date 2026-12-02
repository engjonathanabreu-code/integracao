-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202170634), com autorização do dono.
-- 3 fichas de Ilhota criadas em 24/11/2026 sem cadastro no Financeiro (SVINC no aparelho do Luis Muller).
-- Decisão do dono em 02/12/2026: cadastro novo na remessa ILH04 para cada uma (Ademir como nova unidade) e ficha ligada.
-- Cópia das fichas antes da mudança em integracao_crm_privado.backup_duplicados_20261202 (par 'luis-svinc:<ficha>').
-- Os códigos criados aqui (próximo livre) foram trocados em seguida por 20261202171814_codigos_ilh04_luis_20261202.
do $$
declare
 fichas text[] := array['3a252854-61ba-40a8-a031-16665a841198','650520c0-21d5-45d2-a436-5c7d7eb5576b','1d6dd2b7-66a8-41ad-ac5d-1aae6a2f90a8'];
 rem public.fin_receb_remessas; m public.integracao_moradores; prox int; novo uuid; cod text; resumo text:=''; i int;
begin
 select * into strict rem from public.fin_receb_remessas where id='81d7359e-e4c5-470d-83a3-984469a9f532';
 perform pg_advisory_xact_lock(hashtextextended('cliente-remessa:'||rem.id::text,0));
 for i in 1..3 loop
  select * into strict m from public.integracao_moradores where registro_id=fichas[i] and colecao='processos' and referencia_id is null;
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro) values('luis-svinc:'||fichas[i],'integracao_moradores',to_jsonb(m));
  select coalesce(max(substring(codigo from '_([0-9]+)$')::int),0)+1 into prox from public.fin_receb_clientes where remessa_id=rem.id;
  cod := rem.codigo||'_'||lpad(prox::text,4,'0');
  insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj)
   values(rem.municipio_id,rem.id,cod,btrim(m.dados#>>'{requerente,nome}'),nullif(btrim(m.dados#>>'{requerente,cpf}'),'')) returning id into novo;
  update public.integracao_moradores set referencia_tabela='fin_receb_clientes',referencia_id=novo where registro_id=fichas[i] and colecao='processos';
  resumo:=resumo||cod||' <- '||(m.dados#>>'{requerente,nome}')||'; ';
 end loop;
 raise notice '%',resumo;
end $$;
