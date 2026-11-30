-- Reversão de 20261201190000_relatorio_cadastros_desencontrados.sql (BD-C4).
--
-- Nada a reverter: o relatório é um SELECT numa transação read only e não cria nem
-- altera nenhum objeto ou dado. Este arquivo existe para manter o par
-- arquivo/reversão da pasta pente-fino-onda4.
select 'relatorio_cadastros_desencontrados: somente leitura, nada a reverter' as resultado;
