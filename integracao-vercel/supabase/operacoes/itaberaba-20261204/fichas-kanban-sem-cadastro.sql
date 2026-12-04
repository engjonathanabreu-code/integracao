-- Itaberaba (remessa ITA01-BA): arquivar as 16 fichas sem cadastro no Financeiro. PREPARADO, NÃO APLICADO.
-- Reversão: fichas-kanban-sem-cadastro-reversao.sql (mesma pasta).
--
-- PROBLEMA (04/12/2026)
--  A tela de Itaberaba mostra "504 clientes" e "520 de 520 clientes com pendências".
--  São 520 fichas ativas e 504 cadastros no Financeiro. As 16 fichas que sobram foram criadas pela
--  Topografia entre 19 e 22/10/2026 e ficaram ligadas ao cartão antigo do quadro de processos
--  (referencia_tabela = 'processos_kanban'), não a um cadastro do Financeiro. Não aparecem na lista
--  de clientes, mas entram no resumo de pendências. A varredura de 03/12
--  (20261203123216_fichas_sem_vinculo_20261203) procurou só fichas com referência nula e não as viu.
--
-- DECISÃO DO DONO (04/12/2026): vale só a lista de clientes que a equipe vê no Financeiro (504).
--  As 16 fichas são arquivadas como o botão Arquivar da Diretoria (dados.extras.arquivamento).
--  Nenhum cadastro é criado e nenhuma ficha de cliente é alterada.
--  Conferência feita antes: 3 delas são fichas repetidas de clientes que já existem com ficha
--  própria (mesmo CPF: ITA01_0458, ITA01_0459, ITA01_0494); as outras 13 não têm CPF nem nome
--  em nenhum cadastro do Financeiro. Todas estão na etapa 0.
--  Arquivar não apaga: a Diretoria pode desarquivar pelo aplicativo, e há cópia de cada ficha em
--  integracao_crm_privado.backup_duplicados_20261202 (par 'itaberaba-kanban-20261204:<ficha>').
--
-- TRAVAS
--  Recusa tudo (nada gravado) se: alguma ficha não estiver mais ligada a processos_kanban, tiver
--  mudado de código ou remessa, ou já estiver arquivada; ou se depois Itaberaba não ficar com
--  fichas ativas = cadastros. Modo de ensaio: set local correcao.ensaio='sim' (faz tudo e desfaz).
--
-- PROVA (antes: 504 | 520 | 16; depois: 504 | 504 | 16, as 16 arquivadas)
--  with mun as (select id from public.fin_receb_municipios where nome ilike 'Itaberaba%'),
--  f as (select m.* from public.integracao_moradores m left join public.fin_receb_clientes c on c.id=m.referencia_id
--        where m.colecao='processos' and (c.municipio_id in (select id from mun) or m.dados->>'municipioId' in (select id::text from mun)))
--  select (select count(*) from public.fin_receb_clientes where municipio_id in (select id from mun)) cadastros,
--   (select count(*) from f where coalesce(dados#>>'{extras,arquivamento,ativo}','false')<>'true') fichas_ativas,
--   (select count(*) from f where referencia_tabela='processos_kanban') presas_ao_quadro;
begin;
set local lock_timeout='5s';
do $$
declare
 fichas text[][] := array[
  ['77b2adab-cfb5-4214-9ac6-cf16307b8b98','ITA01_0463',''],
  ['d318bdfa-e5e6-4891-b3b5-d1b056d17feb','ITA01_469',''],
  ['e8656659-58ac-4907-b37e-7fdb0f6a1f28','ITA01_474',''],
  ['26653267-ce5a-4daa-99f6-4381f659bff9','ITA01_478',''],
  ['7212c483-4962-467b-a795-8af2a781ea23','ITA01_498',''],
  ['c9d0781e-c64c-4b02-b1a9-275dac54959b','ITA01_505',''],
  ['d16491e0-722d-442b-b42b-10fb365f3f1a','ITA01_0509',''],
  ['14b916ff-1c5f-44fb-ad76-334b4cc3ac78','ITA01_510',''],
  ['600390f1-5224-49ea-b2d9-01ce2774716f','ITA01_0515',''],
  ['659d769d-4895-4234-9f3a-5ed27848a0a8','ITA01_0503',''],
  ['17cdc0b0-7724-46e9-84f6-040764874801','ITA01_471',''],
  ['12693331-d440-47f5-9acc-2bb5d27c66ac','ITA01_473',''],
  ['7debf77d-b2e9-4edd-b88b-194bd7d63115','ITA01_478',''],
  ['d4383e61-6b39-49d3-b1f9-55f82b83b619','ITA01_458','ITA01_0458'],
  ['994751c0-2358-49b7-ac2f-c7ad3f4eca48','ITA01_459','ITA01_0459'],
  ['74f147de-a3f1-42ad-8eb0-a2e4b56e68db','ITA01_0494','ITA01_0494']];
 dono constant uuid := '0f5e3976-ab5f-427b-923b-781fa5eaf3f0';
 quem constant text := 'Jonathan Abreu (correção da auditoria)';
 agora timestamptz := now();
 rem public.fin_receb_remessas; m public.integracao_moradores; motivo text; i int; n int := 0; cad int; ativas int;
begin
 select * into strict rem from public.fin_receb_remessas where codigo='ITA01-BA';
 for i in 1..array_length(fichas,1) loop
  select * into m from public.integracao_moradores where colecao='processos' and registro_id=fichas[i][1] for update;
  if not found or m.referencia_tabela is distinct from 'processos_kanban' or m.dados->>'codigo' is distinct from fichas[i][2]
     or m.dados->>'remessaId' is distinct from rem.id::text or coalesce(m.dados#>>'{extras,arquivamento,ativo}','false')='true' then
   raise exception 'Ficha % mudou desde a conferência. Nada gravado.',fichas[i][1];
  end if;
  motivo := case when fichas[i][3]<>'' then 'Ficha repetida do cliente '||fichas[i][3]||', criada pela Topografia em outubro e ligada ao quadro antigo.'
                 else 'Ficha sem cadastro no Financeiro, criada pela Topografia em outubro e ligada ao quadro antigo. Decisão do dono em 04/12/2026: vale a lista de clientes do Financeiro.' end;
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro) values('itaberaba-kanban-20261204:'||m.registro_id,'integracao_moradores',to_jsonb(m));
  update public.integracao_moradores set updated_at=agora,
   dados=jsonb_set(dados,'{extras}',coalesce(dados->'extras','{}')||jsonb_build_object('arquivamento',
    coalesce(dados#>'{extras,arquivamento}','{}')||jsonb_build_object('ativo',true,'arquivadoEm',agora,'arquivadoPor',quem,'arquivadoPorId','erp_'||dono,
     'etapa',dados->'etapa','etapaProcesso',dados->'etapaProcesso','motivo',motivo)),true)
   where colecao='processos' and registro_id=m.registro_id;
  n := n+1;
 end loop;
 if n<>16 then raise exception 'Esperava 16 fichas arquivadas, foram %. Nada gravado.',n; end if;

 select count(*) into cad from public.fin_receb_clientes where municipio_id=rem.municipio_id;
 select count(*) into ativas from public.integracao_moradores x left join public.fin_receb_clientes c on c.id=x.referencia_id
  where x.colecao='processos' and (c.municipio_id=rem.municipio_id or x.dados->>'municipioId'=rem.municipio_id::text)
    and coalesce(x.dados#>>'{extras,arquivamento,ativo}','false')<>'true';
 if cad<>504 or ativas<>504 then raise exception 'Depois: esperava 504 cadastros e 504 fichas ativas, há % e %. Nada gravado.',cad,ativas; end if;
 if current_setting('correcao.ensaio',true)='sim' then raise exception 'ENSAIO OK (nada gravado): % fichas arquivadas; % cadastros e % fichas ativas',n,cad,ativas; end if;
 raise notice '% fichas arquivadas; % cadastros e % fichas ativas',n,cad,ativas;
end $$;
commit;
