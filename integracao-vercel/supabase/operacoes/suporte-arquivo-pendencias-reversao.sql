-- Reversão de 20261207160000_suporte_arquivo_pendencias.sql.
-- Apaga o canal do arquivo de pendências do suporte e TODOS os arquivos guardados.
-- O suporte remoto (integracao_suporte_operar) não é alterado.
-- Com o aplicativo novo publicado e este SQL aplicado, a consulta do aparelho passa
-- a falhar em silêncio (o aplicativo trata como canal indisponível).
begin;
drop function if exists public.integracao_suporte_pendencias(text,jsonb);
drop function if exists integracao_suporte_privado.arquivo_pendencias(text,jsonb);
drop function if exists integracao_suporte_privado.arquivo_visivel(integracao_suporte_privado.arquivos_pendencias);
drop table if exists integracao_suporte_privado.arquivos_pendencias;
commit;
