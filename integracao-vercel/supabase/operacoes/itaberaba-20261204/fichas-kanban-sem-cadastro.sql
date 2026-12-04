-- Itaberaba (remessa ITA01-BA): 13 fichas da Integração sem cadastro no Financeiro.
-- APLICADO em 04/12/2026 por volta de 12h10 (Brasília), por execute_sql, depois de ensaio OK. Fica em operacoes/
-- (não em migrations/) porque não foi registrado como migração no Supabase.
-- Prova logo depois: 517 cadastros | 520 fichas ativas | 3 presas ao quadro; 13 cópias; 13 registros de histórico.
-- Códigos: A = 0463, 0469, 0474, 0478, 0498, 0505, 0509, 0510, 0515; B = 0503 -> 0516, 471 -> 0517, 473 -> 0518,
--  segunda 478 -> 0519.
-- Reversão: fichas-kanban-sem-cadastro-reversao.sql (mesma pasta).
--
-- PROBLEMA (04/12/2026)
--  A tela de Itaberaba mostra "504 clientes" e "520 de 520 clientes com pendências".
--  16 fichas criadas pela Topografia entre 19 e 22/10/2026 ficaram ligadas ao cartão antigo do quadro
--  de processos (referencia_tabela = 'processos_kanban'), não a um cadastro do Financeiro, e não
--  aparecem na lista de clientes. A varredura de 03/12 (20261203123216_fichas_sem_vinculo_20261203)
--  procurou só fichas com referência nula e não as viu.
--
-- DECISÃO DO DONO (04/12/2026): a prioridade são as pessoas cadastradas na Integração. Nada é
--  arquivado nem excluído; quem está na Integração e não aparece no Financeiro passa a aparecer, e a
--  equipe ajusta manualmente.
--
-- O QUE FAZ (13 fichas de pessoas sem nenhum cadastro no Financeiro, por CPF e por nome, em qualquer
-- cidade; identificadas pelo registro_id; nenhum dado pessoal neste arquivo)
--  A. 9 fichas cujo código está livre: cadastro no Financeiro com o código da ficha no formato de
--     4 dígitos (ITA01_469 -> ITA01_0469) e ficha ligada ao cadastro.
--  B. 4 fichas cujo código já pertence a OUTRA pessoa (0503, 0471, 0473) ou se repete entre duas
--     fichas (0478): cadastro com o próximo número livre da remessa e ficha ligada. O código antigo
--     fica no histórico. A equipe pode trocar o código pela tela.
--  As outras 3 fichas soltas (repetidas de ITA01_0458, ITA01_0459 e ITA01_0494, mesmo CPF) NÃO são
--  tocadas: a pessoa já aparece no Financeiro com a própria ficha.
--  Cada ficha ganha um registro "Cadastro alterado" no histórico (integracao_auditoria).
--  Cópia de cada ficha antes da mudança em integracao_crm_privado.backup_duplicados_20261202
--  (par 'itaberaba-kanban-20261204:<ficha>').
--
-- TRAVAS
--  Recusa tudo (nada gravado) se alguma ficha não estiver mais ligada a processos_kanban ou o código
--  dela tiver mudado, ou se um código do grupo A estiver em uso. Modo de ensaio:
--  set local correcao.ensaio='sim' (faz tudo e desfaz).
--
-- RESULTADO ESPERADO: Itaberaba com 517 cadastros e 520 fichas ativas (3 soltas ficam para a equipe).
--
-- PROVA (antes: 504 | 520 | 16; depois: 517 | 520 | 3)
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
 grupo_a text[][] := array[
  ['77b2adab-cfb5-4214-9ac6-cf16307b8b98','ITA01_0463'],
  ['d318bdfa-e5e6-4891-b3b5-d1b056d17feb','ITA01_0469'],
  ['e8656659-58ac-4907-b37e-7fdb0f6a1f28','ITA01_0474'],
  ['26653267-ce5a-4daa-99f6-4381f659bff9','ITA01_0478'],
  ['7212c483-4962-467b-a795-8af2a781ea23','ITA01_0498'],
  ['c9d0781e-c64c-4b02-b1a9-275dac54959b','ITA01_0505'],
  ['d16491e0-722d-442b-b42b-10fb365f3f1a','ITA01_0509'],
  ['14b916ff-1c5f-44fb-ad76-334b4cc3ac78','ITA01_0510'],
  ['600390f1-5224-49ea-b2d9-01ce2774716f','ITA01_0515']];
 grupo_b text[] := array[
  '659d769d-4895-4234-9f3a-5ed27848a0a8',  -- ficha com ITA01_0503 (código de outra pessoa)
  '17cdc0b0-7724-46e9-84f6-040764874801',  -- ficha com ITA01_471 (ITA01_0471 é de outra pessoa)
  '12693331-d440-47f5-9acc-2bb5d27c66ac',  -- ficha com ITA01_473 (ITA01_0473 é de outra pessoa)
  '7debf77d-b2e9-4edd-b88b-194bd7d63115']; -- segunda ficha com ITA01_478
 codigo_b text[] := array['ITA01_0503','ITA01_471','ITA01_473','ITA01_478'];
 codigo_a_original text[] := array['ITA01_0463','ITA01_469','ITA01_474','ITA01_478','ITA01_498','ITA01_505','ITA01_0509','ITA01_510','ITA01_0515'];
 dono constant uuid := '0f5e3976-ab5f-427b-923b-781fa5eaf3f0';
 quem constant text := 'Jonathan Abreu (correção da auditoria)';
 agora timestamptz := now();
 rem public.fin_receb_remessas; m public.integracao_moradores;
 novo uuid; cod text; prox int; i int; aid uuid;
 alt jsonb; resumo text := ''; na int := 0; nb int := 0;
begin
 select * into strict rem from public.fin_receb_remessas where codigo='ITA01-BA';
 perform pg_advisory_xact_lock(hashtextextended('cliente-remessa:'||rem.id::text,0));

 -- A: código da ficha, em 4 dígitos.
 for i in 1..array_length(grupo_a,1) loop
  select * into m from public.integracao_moradores where colecao='processos' and registro_id=grupo_a[i][1] for update;
  if not found or m.referencia_tabela is distinct from 'processos_kanban' or m.dados->>'codigo' is distinct from codigo_a_original[i]
     or m.dados->>'remessaId' is distinct from rem.id::text then
   raise exception 'Ficha % mudou desde a conferência. Nada gravado.',grupo_a[i][1];
  end if;
  cod := grupo_a[i][2];
  if exists(select 1 from public.fin_receb_clientes where codigo=cod) then raise exception 'Código % já existe. Nada gravado.',cod; end if;
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro) values('itaberaba-kanban-20261204:'||m.registro_id,'integracao_moradores',to_jsonb(m));
  insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj)
   values(rem.municipio_id,rem.id,cod,btrim(m.dados#>>'{requerente,nome}'),nullif(btrim(m.dados#>>'{requerente,cpf}'),'')) returning id into novo;
  update public.integracao_moradores set referencia_tabela='fin_receb_clientes',referencia_id=novo,
   dados=jsonb_set(dados,'{codigo}',to_jsonb(cod)),updated_at=agora where colecao='processos' and registro_id=m.registro_id;
  alt := jsonb_build_array(jsonb_build_object('campo','Cadastro no Financeiro','de','(sem cadastro; ligada ao quadro antigo de processos)','para',cod));
  if m.dados->>'codigo'<>cod then alt := alt||jsonb_build_object('campo','Código','de',m.dados->>'codigo','para',cod); end if;
  aid := gen_random_uuid();
  insert into public.integracao_auditoria(colecao,registro_id,dados,criado_por,referencia_tabela,referencia_id,updated_at)
  values('auditoria',aid::text,jsonb_build_object('id',aid,'data',agora,'usuarioId','erp_'||dono,'usuario',quem,'papel','Diretor, Diretoria','setor','diretoria',
   'acao','Cadastro alterado','processoId',m.registro_id,'detalhe','Ficha de Itaberaba sem cadastro no Financeiro: cadastro criado com o código da ficha.','alteracoes',alt),
   dono,'fin_receb_clientes',novo,agora);
  resumo := resumo||'A '||cod||'; '; na := na+1;
 end loop;

 -- B: próximo número livre da remessa (mesma regra da reserva de código do aplicativo).
 for i in 1..array_length(grupo_b,1) loop
  select * into m from public.integracao_moradores where colecao='processos' and registro_id=grupo_b[i] for update;
  if not found or m.referencia_tabela is distinct from 'processos_kanban' or m.dados->>'codigo' is distinct from codigo_b[i]
     or m.dados->>'remessaId' is distinct from rem.id::text then
   raise exception 'Ficha % mudou desde a conferência. Nada gravado.',grupo_b[i];
  end if;
  select greatest(
    coalesce((select n.ultimo from integracao_projetos_privado.clientes_numeracao n where n.remessa_id=rem.id),0),
    coalesce((select max(substring(btrim(c.codigo) from '_([0-9]{1,15})$')::int) from public.fin_receb_clientes c where c.remessa_id=rem.id),0))+1
   into prox;
  cod := 'ITA01_'||lpad(prox::text,4,'0');
  insert into integracao_crm_privado.backup_duplicados_20261202(par,tabela,registro) values('itaberaba-kanban-20261204:'||m.registro_id,'integracao_moradores',to_jsonb(m));
  insert into public.fin_receb_clientes(municipio_id,remessa_id,codigo,nome,cpf_cnpj)
   values(rem.municipio_id,rem.id,cod,btrim(m.dados#>>'{requerente,nome}'),nullif(btrim(m.dados#>>'{requerente,cpf}'),'')) returning id into novo;
  insert into integracao_projetos_privado.clientes_numeracao as n(remessa_id,ultimo) values(rem.id,prox)
   on conflict(remessa_id) do update set ultimo=greatest(n.ultimo,excluded.ultimo),atualizado_em=clock_timestamp();
  update public.integracao_moradores set referencia_tabela='fin_receb_clientes',referencia_id=novo,
   dados=jsonb_set(dados,'{codigo}',to_jsonb(cod)),updated_at=agora where colecao='processos' and registro_id=m.registro_id;
  aid := gen_random_uuid();
  insert into public.integracao_auditoria(colecao,registro_id,dados,criado_por,referencia_tabela,referencia_id,updated_at)
  values('auditoria',aid::text,jsonb_build_object('id',aid,'data',agora,'usuarioId','erp_'||dono,'usuario',quem,'papel','Diretor, Diretoria','setor','diretoria',
   'acao','Cadastro alterado','processoId',m.registro_id,
   'detalhe','Ficha de Itaberaba sem cadastro no Financeiro. O código '||codigo_b[i]||' já era de outra pessoa ou se repetia: cadastro criado com código novo.',
   'alteracoes',jsonb_build_array(jsonb_build_object('campo','Cadastro no Financeiro','de','(sem cadastro; ligada ao quadro antigo de processos)','para',cod),
                                  jsonb_build_object('campo','Código','de',codigo_b[i],'para',cod))),
   dono,'fin_receb_clientes',novo,agora);
  resumo := resumo||'B '||codigo_b[i]||'->'||cod||'; '; nb := nb+1;
 end loop;

 if na<>9 or nb<>4 then raise exception 'Esperava 9/4, fez %/%. Nada gravado.',na,nb; end if;
 if (select count(*) from public.fin_receb_clientes where municipio_id=rem.municipio_id)<>517 then
  raise exception 'Depois: esperava 517 cadastros em Itaberaba, há %. Nada gravado.',(select count(*) from public.fin_receb_clientes where municipio_id=rem.municipio_id);
 end if;
 if current_setting('correcao.ensaio',true)='sim' then raise exception 'ENSAIO OK (nada gravado): %',resumo; end if;
 raise notice '%',resumo;
end $$;
commit;
