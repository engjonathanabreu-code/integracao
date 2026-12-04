-- Reversão de fichas-kanban-sem-cadastro.sql (Itaberaba, 04/12/2026).
-- Volta as 16 fichas arquivadas ao estado da cópia
-- (integracao_crm_privado.backup_duplicados_20261202, par 'itaberaba-kanban-20261204:<ficha>').
-- Para uma ficha só, a Diretoria também pode desarquivar pelo aplicativo.
-- Edições feitas nessas fichas depois do arquivamento são perdidas: confira antes de rodar.
begin;
set local lock_timeout='5s';
do $$
declare n int;
begin
 update public.integracao_moradores m set dados=(b.registro->'dados'),referencia_tabela=b.registro->>'referencia_tabela',
   referencia_id=(b.registro->>'referencia_id')::uuid,updated_at=now()
 from integracao_crm_privado.backup_duplicados_20261202 b
 where b.par like 'itaberaba-kanban-20261204:%' and m.colecao='processos' and m.registro_id=b.registro->>'registro_id';
 get diagnostics n=row_count;
 if n<>16 then raise exception 'Esperava 16 fichas restauradas, foram %',n; end if;
 raise notice 'Revertido.';
end $$;
commit;
