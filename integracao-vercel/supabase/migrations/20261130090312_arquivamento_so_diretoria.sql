-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130090312).
-- EDI-C11 (pente fino, onda 3): o banco passa a conferir quem arquiva ou restaura
-- município, remessa, núcleo ou cliente. APLICADA em 30/11/2026.
--
-- Antes: só a tela (src/arquivamento.js, podeArquivar) restringia o arquivamento à
-- Diretoria; qualquer perfil com permissão de editar o complemento podia gravar
-- dados.extras.arquivamento direto pela API.
--
-- Regra: em integracao_municipios, integracao_remessas, integracao_nucleos,
-- integracao_moradores e nas linhas legadas de integracao_complementos dessas
-- coleções, mudar dados.extras.arquivamento (arquivar, restaurar ou reescrever o
-- registro de quem arquivou) exige perfil ativo da Diretoria, pela mesma função
-- já usada no banco (erp_collab_private.integracao_diretoria: Administrador,
-- Diretor Técnico, Diretor de Projetos). Inserir um complemento já arquivado
-- também. Gravações que não tocam no arquivamento não mudam. Recusa com 42501:
-- a fila de envio trata como recusa definitiva de permissão (sem novas tentativas).
--
-- Fora do escopo: apagar a linha do complemento (DELETE) continua regido pelas
-- permissões de exclusão atuais.
--
-- Manutenção sem sessão (postgres/service_role, sem auth.uid()) continua livre,
-- como em integracao_projetos_privado.proteger_campos.
--
-- ANTES DE APLICAR: conferir se algum processo automático grava arquivamento com
-- sessão de usuário que não seja da Diretoria. Listagem só de leitura de quem
-- arquivou até hoje:
--   select dados#>>'{extras,arquivamento,arquivadoPor}' por, count(*)
--   from public.integracao_moradores where dados#>'{extras,arquivamento}' is not null group by 1;
-- Idempotente. Reversão: arquivamento_so_diretoria-reversao.sql (mesma pasta).

begin;

create or replace function erp_collab_private.integracao_arquivamento_diretoria()
returns trigger language plpgsql set search_path='' as $$
declare antes jsonb; depois jsonb;
begin
 if tg_table_name='integracao_complementos' and new.colecao not in ('municipios','remessas','nucleos','processos') then return new; end if;
 depois:=new.dados#>'{extras,arquivamento}';
 if tg_op='UPDATE' then
  antes:=old.dados#>'{extras,arquivamento}';
  if antes is not distinct from depois then return new; end if;
 elsif depois->'ativo' is distinct from 'true'::jsonb then
  return new;
 end if;
 if auth.uid() is null and current_user in ('postgres','service_role') then return new; end if;
 if erp_collab_private.integracao_diretoria() then return new; end if;
 raise exception 'Somente a Diretoria pode arquivar ou restaurar cadastros.' using errcode='42501';
end $$;
revoke all on function erp_collab_private.integracao_arquivamento_diretoria() from public, anon;

do $$declare t text; begin
 foreach t in array array['integracao_municipios','integracao_remessas','integracao_nucleos','integracao_moradores','integracao_complementos'] loop
  execute format('drop trigger if exists arquivamento_so_diretoria on public.%I', t);
  execute format('create trigger arquivamento_so_diretoria before insert or update of dados on public.%I for each row execute function erp_collab_private.integracao_arquivamento_diretoria()', t);
 end loop;
end $$;

commit;
