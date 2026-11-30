# Fase 0 — linha de base (antes de publicar)

Medição feita em 30/11/2026, entre 15:01 e 15:02 UTC, no banco `ycdsyilyvaxslkwbkxyo`. Só leitura: `SELECT` com contagens agregadas e consulta agregada aos logs. Nenhum identificador de pessoa ou de aparelho foi lido para este arquivo.

Serve para comparar com a mesma medição 24 h depois de o aplicativo ser publicado e de os aparelhos ativos abrirem. "Ativo" = último contato nas últimas 48 h.

## 1. Totais

| Medida | Antes |
|---|---|
| Instalações que já relataram | 39 |
| Usuários | 16 |
| Instalações ativas (48 h) | 19 |
| Instalações com contato em 24 h | 19 |
| Instalações com alguma pendência | 13 |
| Instalações ativas com alguma pendência | 7 |
| Itens pendentes, todas as instalações | 373 |
| Itens pendentes nas instalações ativas | 71 |

302 dos 373 itens (81%) estão em instalações sem contato há mais de 48 h.

## 2. Consulta 1 — pendências por estado, módulo e código

Consulta da seção "Como provar" do `PROMPT-fase0-9-agentes.md`, sem alteração.

| Estado | Módulo | Código | Itens | Aparelhos | Aparelhos ativos |
|---|---|---|---|---|---|
| pendente_local | arquivos | SEM_ERRO | 295 | 4 | 0 |
| pendente_local | processos | SEM_ERRO | 36 | 3 | 3 |
| bloqueado_validacao | processos | 23514 | 10 | 2 | 2 |
| pendente_local | metas | SEM_ERRO | 10 | 1 | 1 |
| bloqueado_conflito | arquivos | PT409 | 3 | 3 | 0 |
| bloqueado_validacao | processos | SVINC | 3 | 1 | 1 |
| confirmado_aguardando_leitura | usuarios | LEITURA_DIVERGENTE | 3 | 2 | 1 |
| pendente_local | outros | SEM_ERRO | 3 | 1 | 1 |
| bloqueado_validacao | processos | OUTRO | 2 | 1 | 1 |
| confirmado_aguardando_leitura | arquivos | TRANSPORTE | 1 | 1 | 0 |
| confirmado_aguardando_leitura | outros | LEITURA_DIVERGENTE | 1 | 1 | 1 |
| bloqueado_conflito | metas | PT409 | 1 | 1 | 1 |
| bloqueado_validacao | metas | SEM_ERRO | 1 | 1 | 0 |
| bloqueado_validacao | eventos | 23P01 | 1 | 1 | 1 |
| bloqueado_validacao | outros | P0001 | 1 | 1 | 1 |
| pendente_local | remessas | SEM_ERRO | 1 | 1 | 0 |
| bloqueado_validacao | processos | P0001 | 1 | 1 | 1 |

Soma dos itens: 373.

## 3. Consulta 2 — versão relatada

Consulta da seção "Como provar", sem alteração.

| Versão | Aparelhos | Ativos (48 h) | Último contato (UTC) |
|---|---|---|---|
| `8784e27-sync-v4` | 38 | 19 | 30/11 15:00 |
| `db0342f-sync-v1` | 1 | 0 | 11/11 16:25 |

Atenção para a leitura do "depois": já existem dois valores em `versao` hoje, mas o segundo é de um aparelho parado desde 11/11. Os 19 aparelhos ativos relatam todos `8784e27-sync-v4`. O critério útil depois da Fase 0 é: aparelhos ativos com versão diferente de `8784e27-sync-v4`.

## 4. Itens esperando atrás de outro item

O relato do aparelho não traz a dependência entre itens, só a contagem por estado. O que dá para medir é quantos aparelhos têm, ao mesmo tempo, os dois estados:

| Situação no mesmo aparelho | Aparelhos ativos | `pendente_local` neles | Aparelhos parados | `pendente_local` neles |
|---|---|---|---|---|
| Item com recibo (`confirmado_aguardando_leitura`) e `pendente_local` | 0 | 0 | 1 | 2 |
| Item bloqueado e `pendente_local` | 4 | 49 | 4 | 294 |

Todos os 49 `pendente_local` das instalações ativas estão em aparelhos que também têm item bloqueado. Isso é coincidência de estados no mesmo aparelho, não prova de que um espera o outro: a prova por item só sai do diagnóstico remoto.

## 5. Logs do Postgres, 24 h

Janela: 29/11 15:04 UTC a 30/11 15:01 UTC. 2.390 linhas no total. Erros (`ERROR`; não houve `FATAL` nem `PANIC`):

| Mensagem | SQLSTATE | Vezes | Primeira | Última | Origem |
|---|---|---|---|---|---|
| Instalação indisponível | 42501 | 360 | 30/11 10:41 | 30/11 15:01 | aplicativo (PostgREST) |
| `integracao_crm_cards` viola `integracao_crm_cards_status_check` | 23514 | 7 | 30/11 11:23 | 30/11 14:41 | aplicativo (PostgREST) |
| operator is not unique | 42725 | 3 | 29/11 22:29 | 30/11 14:23 | API de gestão, papel `postgres` |
| invalid column for filter modulo | P0001 | 2 | 30/11 10:42 | 30/11 13:22 | Realtime |
| coluna inexistente | 42703 | 2 | 30/11 01:14 | 30/11 14:18 | API de gestão, papel `postgres` |
| could not identify an equality operator | 42883 | 1 | 30/11 14:25 | 30/11 14:25 | API de gestão, papel `postgres` |

Os três erros pela API de gestão vêm de consultas avulsas feitas com o papel `postgres` (a origem está no log; que sejam das sessões de auditoria é hipótese). Não são do aplicativo e não entram na comparação.

Em relação à medição das ~14 h do `evidencias.md`: a violação de `integracao_crm_cards_status_check` passou de 6 para 7 (uma nova às 14:41) e "Instalação indisponível" de 256 para 360.

## 6. Envio de arquivos (PEND-08)

Contagem em `storage.objects`:

| Bucket | Objetos | Criados em 24 h | Criados em 7 dias | Mediana | Maior | Acima de 6 MB |
|---|---|---|---|---|---|---|
| `integracao` | 401 | 0 | 19 | 178 KB | 5.511 KB | 0 |
| `documentos` | 222 | 0 | 19 | 438 KB | 15.222 KB | 12 |

Nenhum arquivo subiu nas últimas 24 h em nenhum dos dois buckets, e as 63.603 requisições do log da borda em 24 h são só `/rest` (63.326), `/auth` (190) e `/realtime` (87), nenhuma ao Storage. Por isso não existe, nos dados de produção, medida de envio pendurado: a causa do PEND-08 está confirmada no código e a ocorrência continua hipótese.

Com o tempo-limite novo (60 s + 1 ms a cada 50 bytes, teto de 10 min), o arquivo mediano do bucket `integracao` tem cerca de 64 s para subir e o maior já gravado, cerca de 173 s.

## 7. O que conferir depois

Nos aparelhos ativos, 24 h depois de publicado:

| Esperado | Antes |
|---|---|
| zero `bloqueado_validacao/processos/23514` | 10 itens em 2 aparelhos, os 2 ativos |
| zero `confirmado_aguardando_leitura/usuarios` | 3 itens em 2 aparelhos: 2 itens no aparelho ativo e 1 no parado |
| nenhum `pendente_local` atrás de item com recibo | 0 aparelhos ativos com os dois estados (seção 4) |
| aparelhos ativos na versão nova | 19 de 19 ativos em `8784e27-sync-v4` |
| zero `integracao_crm_cards_status_check` nos logs de 24 h | 7 |

Fora do alcance da Fase 0 e que deve continuar igual: os 295 `pendente_local/arquivos` e os 3 `bloqueado_conflito/arquivos/PT409` dos aparelhos parados da Topografia, e os 3 `bloqueado_validacao/processos/SVINC`.
