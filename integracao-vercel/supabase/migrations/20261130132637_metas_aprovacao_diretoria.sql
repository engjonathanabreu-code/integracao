-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130132637).
-- USO-M3 (pente fino, onda 4): qualquer diretor aprova qualquer meta aguardando aprovação.
-- APLICADO em 30/11/2026.
--
-- Decisão do dono (30/11/2026): qualquer perfil ativo da Diretoria (Administrador,
-- Diretor Técnico, Diretor de Projetos) pode aprovar qualquer meta, sem substituto indicado.
--
-- Hoje o banco libera a aprovação (status passa a Concluído) por
-- integracao_atribuicoes_privado.permitido('metas','aprovar', ...), chamada nos gatilhos
-- integracao_metas_privado.proteger_identidades (tabela metas) e
-- integracao_atribuicoes_privado.proteger_mutacao (metas e complementos de metas). Um
-- contrato específico com metas.aprovar = false, ou um contrato desatualizado em relação
-- ao perfil, tiraria a aprovação de um diretor. Em 30/11/2026 nenhum perfil de Diretoria
-- tinha contrato específico (consulta só de leitura), então nada muda para quem usa hoje:
-- o arquivo só impede que um contrato futuro tire a aprovação de um diretor, como o app
-- passa a fazer (src/recusas-metas.js, aprovaConclusaoMetas).
--
-- O que muda: permitido('metas','aprovar', ...) responde verdadeiro para perfil ativo da
-- Diretoria; qualquer outro recurso, ação ou perfil segue exatamente a regra de antes
-- (contrato, senão o herdado). Pós-protocolo continua como estava no banco (herdado pela
-- gerência de Metas). Aprovar continua sendo uma edição da meta: um contrato que negue
-- metas.editar a um diretor ainda bloqueia a gravação.
--
-- Idempotente. Reversão: metas_aprovacao_diretoria-reversao.sql.

begin;

create or replace function integracao_metas_privado.diretoria()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(integracao_metas_privado.papel() in ('Administrador', 'Diretor Técnico', 'Diretor de Projetos', 'Diretor de Projeto'), false);
$$;
revoke execute on function integracao_metas_privado.diretoria() from public, anon;
grant execute on function integracao_metas_privado.diretoria() to authenticated;

create or replace function integracao_atribuicoes_privado.permitido(recurso text, acao text, herdado boolean default true)
returns boolean language sql stable set search_path = '' as $$
  select case
    when recurso = 'metas' and acao = 'aprovar' and integracao_metas_privado.diretoria() then true
    else coalesce(integracao_atribuicoes_privado.escolha(recurso, acao), herdado)
  end
$$;

commit;
