-- APLICADA em 03/12/2026 no Supabase de produção (versão 20261203123210), com autorização do dono.
-- Depois: md5 do corpo de operar = 99a92b359d0e45bfc8209ae799d010cb; o aparelho recusado voltou a contatar às 09h32.
-- Reversão: operacoes/varredura-20261203/suporte_reconhece_novo_diagnostico-reversao.sql
-- PEND-34 (lado do servidor). O aparelho guarda o vínculo do suporte (instalação + prova) no IndexedDB e o
-- identificador de diagnóstico no localStorage. Quando só o localStorage é apagado, o aparelho volta com a mesma
-- instalação e a mesma prova, mas outro identificador de diagnóstico. O `contatar` exigia os dois iguais e recusava
-- para sempre com "Instalação indisponível" (110 recusas em 03/12, uma por minuto, do aparelho do Pedro Zwicker):
-- o suporte remoto não alcança o aparelho, nem para pedir a atualização do aplicativo.
-- Mudança: com a prova certa, o servidor aceita o novo identificador de diagnóstico e passa a mostrá-lo no painel.
-- A prova continua obrigatória; prova diferente continua recusada. Nada mais na função muda.
-- Guarda: md5 do corpo atual da função e âncora única; qualquer diferença aborta sem mudar nada.
begin;
set local lock_timeout='5s';
do $patch$
declare original text; novo text;
 ancora text := $a$   on conflict(usuario_id,instalacao_id) do update set versao=excluded.versao,protocolo=excluded.protocolo,ultimo_contato=excluded.ultimo_contato
   where integracao_suporte_privado.dispositivos.prova_hash=excluded.prova_hash
    and integracao_suporte_privado.dispositivos.diagnostico_instalacao_id=excluded.diagnostico_instalacao_id;$a$;
 substituto text := $b$   on conflict(usuario_id,instalacao_id) do update set versao=excluded.versao,protocolo=excluded.protocolo,ultimo_contato=excluded.ultimo_contato,
    diagnostico_instalacao_id=excluded.diagnostico_instalacao_id
   where integracao_suporte_privado.dispositivos.prova_hash=excluded.prova_hash;$b$;
begin
 if (select md5(prosrc) from pg_proc where oid='integracao_suporte_privado.operar(text,jsonb)'::regprocedure)<>'9c03f41ed9f855927366ca0076af0160' then
  raise exception 'Versão inesperada de integracao_suporte_privado.operar';
 end if;
 select pg_get_functiondef('integracao_suporte_privado.operar(text,jsonb)'::regprocedure) into original;
 if (length(original)-length(replace(original,ancora,'')))/length(ancora)<>1 then
  raise exception 'Âncora do contatar não encontrada exatamente uma vez';
 end if;
 novo:=replace(original,ancora,substituto);
 execute novo;
end $patch$;
commit;
