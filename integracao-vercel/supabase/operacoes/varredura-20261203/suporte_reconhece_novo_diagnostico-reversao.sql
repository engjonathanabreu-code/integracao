-- Reversão de suporte_reconhece_novo_diagnostico.sql: volta a exigir o mesmo identificador de diagnóstico.
begin;
set local lock_timeout='5s';
do $patch$
declare original text;
 ancora text := $b$   on conflict(usuario_id,instalacao_id) do update set versao=excluded.versao,protocolo=excluded.protocolo,ultimo_contato=excluded.ultimo_contato,
    diagnostico_instalacao_id=excluded.diagnostico_instalacao_id
   where integracao_suporte_privado.dispositivos.prova_hash=excluded.prova_hash;$b$;
 substituto text := $a$   on conflict(usuario_id,instalacao_id) do update set versao=excluded.versao,protocolo=excluded.protocolo,ultimo_contato=excluded.ultimo_contato
   where integracao_suporte_privado.dispositivos.prova_hash=excluded.prova_hash
    and integracao_suporte_privado.dispositivos.diagnostico_instalacao_id=excluded.diagnostico_instalacao_id;$a$;
begin
 select pg_get_functiondef('integracao_suporte_privado.operar(text,jsonb)'::regprocedure) into original;
 if (length(original)-length(replace(original,ancora,'')))/length(ancora)<>1 then
  raise exception 'Âncora da versão nova não encontrada exatamente uma vez';
 end if;
 execute replace(original,ancora,substituto);
end $patch$;
commit;
