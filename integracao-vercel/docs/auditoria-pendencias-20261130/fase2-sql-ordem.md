# Fase 2: SQL preparados, efeito, risco e ordem de aplicação

Situação em 02/12/2026, na integração da onda 2 (branch `fase2/integrada`). Nenhum destes
arquivos foi aplicado. Todos estão em `supabase/operacoes/pendencias-20261130/`, cada um com a
reversão `<nome>-reversao.sql` e teste em PGlite. Nada entrou em `supabase/migrations/`.

## Lista

| Arquivo | Frente | Efeito | Risco | Endurece regra? |
|---|---|---|---|---|
| `20261202193249_recusa_com_identidade.sql` | PEND-15 | As 12 funções listadas no cabeçalho passam a mandar DETAIL `{"regra","campo"}` em cada recusa; `integracao_gravar` ganha ERRCODE próprio (42501, 22023, PEDUS) e separa "sem permissão" de "registro indisponível". O que é aceito ou recusado não muda. | Baixo. A guarda por md5 recusa aplicar se alguma das 12 funções tiver mudado. | Não |
| `20261202193414_religar_ficha_financeiro.sql` | PEND-16 | Cria `integracao_fichas_sem_vinculo()` e `integracao_religar_ficha(ficha, cliente, motivo)`, só para a Diretoria. Exige motivo de 10 caracteres ou mais e grava linha em `integracao_auditoria`. Recusa ficha já ligada, cliente inexistente e cliente com outra ficha. | Identidade: religar ao cliente errado liga os dados de uma pessoa ao cadastro de outra. O risco é reduzido por quatro travas: só Diretoria, motivo obrigatório, auditoria com a referência anterior e recusa de cliente que já tem ficha. | Não (só acrescenta) |
| `20261202193505_cpf_cnpj_confere_so_quando_muda.sql` | PEND-17 | Troca a CHECK `NOT VALID` `fin_receb_clientes_cpf_cnpj_tamanho_check` pelo gatilho `validar_cpf_cnpj_tamanho`. A regra é a mesma, mas na alteração só é conferida quando `cpf_cnpj` muda. A recusa continua igual: 23514, mesmo texto, mesmo nome de restrição, com DETAIL do PEND-15. | `DROP CONSTRAINT` pede trava exclusiva por um instante (`lock_timeout` de 5 s; se estourar, nada muda). Gatilho não dispara com `session_replication_role=replica`. Pendências antigas dos 22 clientes passam a ser aceitas quando reenviadas. | Não (tolera mais) |
| `20261202193443_codigo_cliente_reserva.sql` | PEND-18 | Cria duas tabelas privadas, `clientes_numeracao` e `clientes_reservas_numero`, e as funções `reservar_numero_cliente` e `public.integracao_cliente_reservar_numero`. A reserva é do número do cliente, por remessa, e o mesmo pedido devolve a mesma reserva. | Baixo. Número reservado e não usado vira lacuna. `converter_lead` não consulta as reservas: se colidir, o aparelho renumera uma vez. | Não (só acrescenta) |
| `20261202193520_setor_do_perfil.sql` | PEND-20 | Cria `integracao_setor_do_perfil(tipo, setor)`. `integracao_mailing_privado.setor`, `integracao_notificacao_visivel` e a política `ler` de `integracao_notificacoes` passam a seguir o setor gravado em `profiles.setor`, com a mesma regra da tela. A guarda confere o md5 das definições de 02/12. | Muda o setor de 2 perfis ativos nos avisos e no Mailing (contagem do cabeçalho). Um deles, tipo Topografia com `profiles.setor = Projetos`, depende de decisão do dono. | Não, mas muda quem vê o quê |

A frente 7 (PEND-19, calendário) não tem SQL. A tela deixou de oferecer "A cada 15 dias".

## Colisões conferidas

- Nenhuma função, política, gatilho ou tabela é definida por duas frentes. Os objetos das
  ondas 1 e 2 são disjuntos: as 12 funções do PEND-15; duas do PEND-16; uma função e um
  gatilho do PEND-17; duas tabelas e duas funções do PEND-18; uma função nova, duas
  redefinidas e uma política do PEND-20.
- Nenhum SQL da onda 2 redefine uma das 12 funções guardadas por md5 no PEND-15, nem
  `proteger_codigo`, `converter_lead` ou `novo_cliente`.
- `integracao_notificacao_visivel` e a política `ler` (PEND-20) já tinham definição em
  migrations antigas (`20260914142328`, `20261124120000`). O SQL parte da definição vigente
  em produção, conferida por md5.
- O PEND-17 mexe em `fin_receb_clientes`, junto com o índice do BD-C3
  (`pente-fino-onda4/20261201190200_codigo_cliente_unico_municipio.sql`) e o gatilho
  `projetos_codigo`. São regras independentes. O nome do gatilho começa por "v", então ele
  dispara depois de `projetos_codigo`, e as recusas saem na mesma ordem de antes.
- A religação do PEND-16 grava em `integracao_moradores`, não em `fin_receb_clientes`, e
  por isso não esbarra na regra do documento (PEND-17).
- Numeração: 03, 04, 05, 06 e 08, sem repetição. O 07 ficou livre porque a frente 7 não
  tem SQL.

## Ordem de aplicação

Nenhum destes SQL endurece regra, então nenhum depende da consulta de versões dos aparelhos.

1. **A qualquer momento, em qualquer ordem entre si:** `20261202030000` (PEND-15),
   `20261202040000` (PEND-16) e `20261202060000` (PEND-18). O aplicativo novo funciona sem
   eles. Sem o 04, a aba "Fichas sem vínculo" diz que a ação depende da atualização do
   banco. Sem o 06, o Novo cliente segue com o número calculado no aparelho.
2. **`20261202050000` (PEND-17): a qualquer momento, coordenado com o aplicativo.** O
   aplicativo é publicado com `BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO = true`
   (`src/validadores.js`), que retrata o banco de hoje.
   - Se o SQL for aplicado **antes** da publicação, troque a constante para `false` antes de
     publicar.
   - Se for aplicado **depois**, publique uma versão com `false` logo em seguida.
   - Enquanto a constante e o banco não combinam, a tela fica mais restrita que o banco só
     para os 22 clientes. Ela nunca fica mais permissiva.
   - Depois que o Financeiro corrigir os 22: rodar a reversão e
     `VALIDATE CONSTRAINT` (no cabeçalho).
3. **`20261202080000` (PEND-20): junto com a publicação do aplicativo**, depois da decisão
   do dono sobre o perfil Topografia/Projetos. Aplicado antes, só os 2 perfis do cabeçalho
   mudam. Aplicado depois, a troca de setor feita no Integração passa a valer também no
   Mailing e nos avisos.

Se um destes SQL for aplicado depois de outro que mexa na mesma função (não é o caso
hoje), a guarda por md5 recusa e ele precisa partir da definição já aplicada.

## Aplicação (02/12/2026)

Com o ok do dono, os SQL desta lista foram aplicados em 02/12/2026 e registrados em
`supabase/migrations/` com o cabeçalho "APLICADA em", com a versão que o banco deu a cada um:

| Preparado como | Aplicado como |
|---|---|
| `20261202030000` (PEND-15) | `20261202193249_recusa_com_identidade.sql` |
| `20261202040000` (PEND-16) | `20261202193414_religar_ficha_financeiro.sql` |
| `20261202060000` (PEND-18) | `20261202193443_codigo_cliente_reserva.sql` |
| `20261202050000` (PEND-17) | `20261202193505_cpf_cnpj_confere_so_quando_muda.sql` |
| `20261202080000` (PEND-20) | `20261202193520_setor_do_perfil.sql` |

Depois de cada um, o md5 do corpo de cada função no banco foi conferido contra o arquivo
(todas iguais), além do gatilho do CPF, da CHECK removida e da política `ler`. Antes de aplicar, a guarda por md5 de
cada um foi conferida de novo: as mudanças do CRM do mesmo dia (`20261202161224`) não
mexeram em nenhuma função guardada.

- O aplicativo da Fase 2 foi publicado com `BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO = true`
  (mais restrito que o banco só para os 22 clientes). A versão seguinte troca para `false`.
- PEND-20: o dono decidiu que o perfil tipo Topografia com setor "Projetos" é da
  Topografia. O setor foi trocado para Topografia antes do SQL
  (`20261202193025_setor_perfil_topografia_20261202.sql`), e nenhum perfil mudou de setor
  no Integração. Nos avisos, o único que muda é o perfil tipo Financeiro (de "consulta"
  para "financeiro"), como previsto.

