-- BD-C3 (pente fino, onda 4): trava no banco para código de cliente único por município.
--
-- PREPARADO, NÃO APLICADO.
-- ATENÇÃO: SÓ APLICAR DEPOIS QUE 20261201190100_relatorio_codigos_repetidos.sql VOLTAR
-- VAZIO. Com repetidos no banco este arquivo para no primeiro passo, sem criar nada
-- (em 30/11/2026 havia 100 grupos de códigos repetidos no mesmo município).
--
-- Decisão do dono (30/11/2026): trava só para o código do cliente, por município.
-- CPF/CNPJ repetido continua permitido (a tela só avisa).
--
-- O que já existe: o gatilho projetos_codigo (integracao_projetos_privado.proteger_codigo,
-- desde 06/11/2026) recusa, em toda inclusão ou troca de código, um código já usado em
-- qualquer município. Ele não vale para os casos antigos nem para cargas feitas com os
-- gatilhos desligados (session_replication_role = replica). O índice único abaixo
-- garante a regra por município em qualquer caminho de escrita, inclusive o do ERP.
-- O gatilho continua como está (mais restritivo, com a mensagem amigável); a tela da
-- ficha confere o código no servidor antes de gravar.
--
-- Mesma comparação do gatilho: sem espaços nas pontas e sem diferença de maiúsculas.
-- Código nulo ou vazio fica de fora, e cliente sem município também (o índice não
-- compara nulos; o relatório usa o mesmo critério). Recusa ao gravar: erro 23505, que o app já trata
-- como rejeição definitiva (não repete o envio).
--
-- CREATE INDEX comum (não CONCURRENTLY) para caber na transação com a conferência:
-- bloqueia gravações em fin_receb_clientes só durante a criação (cerca de 11,6 mil
-- linhas, frações de segundo). Idempotente. Reversão: codigo_cliente_unico_municipio-
-- reversao.sql (mesma pasta).

begin;

lock table public.fin_receb_clientes in share mode;

do $$
declare grupos integer;
begin
  select count(*) into grupos from (
    select 1 from public.fin_receb_clientes
     where nullif(btrim(codigo), '') is not null and municipio_id is not null
     group by municipio_id, upper(btrim(codigo))
    having count(*) > 1) x;
  if grupos > 0 then
    raise exception 'Há % código(s) de cliente repetido(s) no mesmo município. Rode 20261201190100_relatorio_codigos_repetidos.sql, corrija os casos e só então aplique esta trava.', grupos
      using errcode = '23505';
  end if;
end $$;

create unique index if not exists fin_receb_clientes_codigo_municipio_unico
  on public.fin_receb_clientes (municipio_id, upper(btrim(codigo)))
  where nullif(btrim(codigo), '') is not null;

comment on index public.fin_receb_clientes_codigo_municipio_unico is
  'BD-C3: código de cliente único por município (sem espaços nas pontas, sem diferença de maiúsculas).';

commit;
