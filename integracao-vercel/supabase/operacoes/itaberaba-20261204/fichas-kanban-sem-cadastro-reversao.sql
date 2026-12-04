-- Reversão de fichas-kanban-sem-cadastro.sql (Itaberaba, 04/12/2026).
-- Volta as 16 fichas e as 3 fichas de cliente completadas ao estado da cópia
-- (integracao_crm_privado.backup_duplicados_20261202, par 'itaberaba-kanban-20261204:<ficha>'),
-- apaga os 13 cadastros criados (só se nenhum tiver parcela) e os registros de histórico desta correção.
-- A numeração da remessa (clientes_numeracao) não volta: os números usados ficam pulados, o que é inofensivo.
-- Edições feitas nessas fichas depois da correção são perdidas: confira antes de rodar.
begin;
set local lock_timeout='5s';
do $$
declare criados uuid[]; n int;
begin
 select array_agg(distinct m.referencia_id) into criados
 from integracao_crm_privado.backup_duplicados_20261202 b
 join public.integracao_moradores m on m.colecao='processos' and m.registro_id=b.registro->>'registro_id'
 where b.par like 'itaberaba-kanban-20261204:%' and b.registro->>'referencia_tabela'='processos_kanban'
   and m.referencia_tabela='fin_receb_clientes' and (b.registro->>'dados')::jsonb#>>'{extras,arquivamento,ativo}' is null
   and m.dados#>>'{extras,arquivamento,ativo}' is null;
 if exists(select 1 from public.fin_receb_parcelas where cliente_id = any(criados)) then
  raise exception 'Algum cadastro criado já tem parcela. Reverter à mão.';
 end if;
 update public.integracao_moradores m set dados=(b.registro->'dados'),referencia_tabela=b.registro->>'referencia_tabela',
   referencia_id=(b.registro->>'referencia_id')::uuid,updated_at=now()
 from integracao_crm_privado.backup_duplicados_20261202 b
 where b.par like 'itaberaba-kanban-20261204:%' and m.colecao='processos' and m.registro_id=b.registro->>'registro_id';
 get diagnostics n=row_count;
 if n<>19 then raise exception 'Esperava 19 fichas restauradas, foram %',n; end if;
 delete from public.fin_receb_clientes where id = any(criados);
 get diagnostics n=row_count;
 if n<>13 then raise exception 'Esperava 13 cadastros apagados, foram %',n; end if;
 delete from public.integracao_auditoria where colecao='auditoria' and dados->>'usuario'='Jonathan Abreu (correção da auditoria)'
   and (dados->>'detalhe' like 'Ficha de Itaberaba sem cadastro no Financeiro%' or dados->>'detalhe' like 'Ficha repetida deste cliente%');
 raise notice 'Revertido.';
end $$;
commit;
