# Fase 1 — linha de base (antes de publicar)

Medição feita em 01/12/2026, às 14:11 UTC (11:11 de Brasília), no banco `ycdsyilyvaxslkwbkxyo`. Só leitura: as duas consultas da seção "Como provar" do `PROMPT-fase1.md` e a contagem agregada dos erros do Postgres em 24 h. Nenhum identificador de pessoa ou de aparelho foi lido para este arquivo. As consultas foram rodadas pelo orquestrador da Fase 1; este arquivo só organiza os números e compara com `fase0-antes.md` (30/11, 15:01 UTC).

A Fase 0 foi publicada em 01/12 às 01:27 UTC (commit `f0ef086`), e os dois SQL dela foram aplicados em 30/11 às 23:28 UTC. Esta medição é de 12 h 44 min depois da publicação, não das 24 h que a Fase 0 pede. Por isso ela vale como "antes" da Fase 1, e só em parte como "depois" da Fase 0 (seção 5).

"Ativo" = último contato nas últimas 48 h.

## 1. Totais

| Medida | Fase 0 (30/11) | Fase 1 (01/12) |
|---|---|---|
| Instalações que já relataram | 39 | 41 |
| Usuários | 16 | 17 |
| Instalações ativas (48 h) | 19 | 22 |
| Instalações com alguma pendência | 13 | 13 |
| Instalações ativas com alguma pendência | 7 | 7 |
| Itens pendentes, todas as instalações | 373 | 375 |
| Itens pendentes nas instalações ativas | 71 | 72 ou 73 |

O total de itens é a soma da consulta 1. O número das instalações ativas sai da mesma consulta: 71 itens estão em grupos em que todos os aparelhos são ativos, 301 em grupos em que nenhum é, e os 3 de `usuarios/LEITURA_DIVERGENTE` estão em dois aparelhos, um ativo e um parado, sem que o agregado diga quantos em cada (na Fase 0 eram 2 no ativo e 1 no parado, o que daria 73).

Continua igual: 4 de cada 5 itens (301 ou 302 de 375) estão em aparelhos sem contato há mais de 48 h.

## 2. Consulta 1 — pendências por estado, módulo e código

Consulta da seção "Como provar", sem alteração. A coluna "Fase 0" é a contagem de itens em `fase0-antes.md`.

| Estado | Módulo | Código | Itens | Aparelhos | Aparelhos ativos | Fase 0 |
|---|---|---|---|---|---|---|
| pendente_local | arquivos | SEM_ERRO | 295 | 4 | 0 | 295 |
| pendente_local | processos | SEM_ERRO | 37 | 3 | 3 | 36 |
| bloqueado_validacao | processos | 23514 | 11 | 2 | 2 | 10 |
| pendente_local | metas | SEM_ERRO | 10 | 1 | 1 | 10 |
| bloqueado_conflito | arquivos | PT409 | 3 | 3 | 0 | 3 |
| bloqueado_validacao | processos | SVINC | 3 | 1 | 1 | 3 |
| confirmado_aguardando_leitura | usuarios | LEITURA_DIVERGENTE | 3 | 2 | 1 | 3 |
| pendente_local | outros | SEM_ERRO | 3 | 1 | 1 | 3 |
| bloqueado_validacao | processos | OUTRO | 2 | 1 | 1 | 2 |
| bloqueado_validacao | outros | P0001 | 1 | 1 | 1 | 1 |
| bloqueado_validacao | processos | P0001 | 1 | 1 | 1 | 1 |
| confirmado_aguardando_leitura | arquivos | TRANSPORTE | 1 | 1 | 0 | 1 |
| confirmado_aguardando_leitura | outros | LEITURA_DIVERGENTE | 1 | 1 | 1 | 1 |
| bloqueado_conflito | metas | PT409 | 1 | 1 | 1 | 1 |
| pendente_local | remessas | SEM_ERRO | 1 | 1 | 0 | 1 |
| bloqueado_validacao | eventos | 23P01 | 1 | 1 | 1 | 1 |
| bloqueado_validacao | metas | SEM_ERRO | 1 | 1 | 0 | 1 |

Soma dos itens: 375.

Os mesmos 17 grupos da Fase 0, com os mesmos aparelhos. Só dois números mudaram, os dois para cima e em aparelhos ativos: `pendente_local/processos` (36 para 37) e `bloqueado_validacao/processos/23514` (10 para 11). Nenhum grupo diminuiu.

## 3. Consulta 2 — versão relatada

Consulta da seção "Como provar", sem alteração.

| Versão | Aparelhos | Último contato (UTC) | Fase 0 |
|---|---|---|---|
| `f0ef086-20261201T0127Z` | 13 | 01/12 14:11 | não existia |
| `8784e27-sync-v4` | 27 | 01/12 14:11 | 38 aparelhos |
| `db0342f-sync-v1` | 1 | 11/11 16:25 | 1 aparelho |

O identificador real do build (PEND-05) está chegando: 13 das 41 instalações já relataram com a versão publicada. Como toda instalação nessa versão teve contato depois de 01/12 01:27, as 13 estão entre as 22 ativas: 13 de 22 ativos na versão nova, 9 ativos ainda relatando a antiga.

O último contato da versão antiga é 14:11 de 01/12, o mesmo minuto da medição. Há, portanto, pelo menos uma instalação em contato agora que ainda relata `8784e27-sync-v4`. A causa provável é uma aba aberta desde antes da publicação: o build antigo não se atualiza sozinho, só o novo. Isso é hipótese; a consulta não mostra o motivo.

## 4. Logs do Postgres, 24 h

Janela: 30/11 14:12 UTC a 01/12 14:11 UTC. A janela começa antes dos SQL da Fase 0 (30/11 23:28) e da publicação (01/12 01:27).

| Mensagem | SQLSTATE | Vezes | Fase 0 (24 h até 30/11 15:01) | Observação |
|---|---|---|---|---|
| Instalação indisponível | 42501 | 609 | 360 | contínuo, o dia todo |
| invalid column for filter modulo (Realtime) | P0001 | 5 | 2 | |
| O conjunto mudou durante a leitura. Atualize e tente novamente. | não informado | 4 | 0 | 01/12 12:58; carga paginada de moradores, o aplicativo repete a leitura |
| Use até 64 letras, números, hífens ou sublinhados no código | 23514 | 2 | 0 | 01/12 13:14; regra do código do cliente |
| `integracao_crm_cards` viola `integracao_crm_cards_status_check` | 23514 | 2 | 7 | a última em 30/11 16:01; nenhuma depois de 30/11 23:28 |
| operator is not unique | 42725 | 2 | 3 | API de gestão, papel `postgres` |
| could not identify an equality operator | 42883 | 1 | 1 | API de gestão, papel `postgres` |
| coluna inexistente | 42703 | 1 | 2 | API de gestão, papel `postgres` |

Os três últimos são de consultas avulsas pela API de gestão e não entram na comparação, como na Fase 0. O SQLSTATE foi anotado nesta medição para "Instalação indisponível" e para as duas mensagens `23514`; nas outras linhas é o da Fase 0 para a mesma mensagem.

"Instalação indisponível" cresceu 69% (360 para 609) e segue contínuo. Vem do suporte remoto, fora da fila de intenções, e não é assunto da Fase 0 nem da Fase 1; fica registrado porque é o erro mais frequente do banco.

## 5. O que a Fase 0 esperava, e o que esta medição permite dizer

| Esperado 24 h depois da Fase 0 | Antes (30/11) | Agora (01/12, 12 h 44 min depois) | Dá para concluir? |
|---|---|---|---|
| zero `bloqueado_validacao/processos/23514` | 10 itens em 2 aparelhos ativos | 11 itens em 2 aparelhos ativos | Não. Ver abaixo |
| zero `confirmado_aguardando_leitura/usuarios` | 3 itens em 2 aparelhos | 3 itens em 2 aparelhos | Não. Sem mudança |
| nenhum `pendente_local` atrás de item com recibo | 0 aparelhos ativos com os dois estados | não medido nesta rodada | Não |
| aparelhos ativos na versão nova | 0 de 19 | 13 de 22 | Em parte: 9 ainda não |
| zero `integracao_crm_cards_status_check` nos logs | 7 em 24 h | 2 na janela, nenhuma depois do SQL | Em parte. Ver abaixo |

O que mudou de fato:

- O identificador de build passou a distinguir quem já tem as correções: 13 instalações.
- Nenhuma violação de `integracao_crm_cards_status_check` desde que o gatilho tolerante foi aplicado (14 h 43 min sem ocorrência, contra 7 em 24 h antes). É o resultado esperado, mas a ausência de erro também se explica por ninguém ter mudado status do CRM nesse período: a consulta não distingue.
- A fila não encolheu em lugar nenhum. Cresceu em 2 itens.

O que ainda não dá para concluir, e por quê:

- **O relato de um aparelho só muda quando ele abre o sistema.** Os números da consulta 1 são o último relato de cada instalação. Um aparelho que não abriu depois da publicação continua mostrando o estado de antes, mesmo que a correção já o resolvesse.
- **A consulta 1 não cruza pendência com versão.** Não se sabe se os 2 aparelhos com `23514` e os 2 com `usuarios/LEITURA_DIVERGENTE` estão entre os 13 que já abriram a versão nova. Se estão, a Fase 0 não resolveu esses itens; se não estão, ainda não teve a chance. A decisão sobre isso depende de uma consulta a mais (seção 7).
- **O `23514` é mais de uma regra.** O rearme da Fase 0 (PEND-01) só vale para a recusa do espelho do status do CRM. Os logs mostram outra regra com o mesmo código, a do código do cliente, recusada duas vezes em 01/12 13:14. O item a mais em `processos/23514` pode ser dela; é hipótese, porque o relato não leva o nome da regra.
- **Os 3 de `usuarios/LEITURA_DIVERGENTE` dependem da consulta do pedido responder `null`** (PEND-03), o que só acontece numa passagem da fila com rede, na versão nova.
- **Faltam pouco mais de 11 h para as 24 h** que o critério da Fase 0 pede, e 9 aparelhos ativos ainda não relataram com a versão nova.

A comparação "depois da Fase 0" só fica válida se for repetida a partir de 02/12 01:27 UTC, com o cruzamento por versão.

## 6. Ponto de partida da Fase 1

Os três critérios da seção "Como provar" do `PROMPT-fase1.md`, com o valor de hoje nos aparelhos ativos:

| Esperado depois da Fase 1 | Hoje |
|---|---|
| nenhum `bloqueado_validacao` nem `bloqueado_conflito` há mais de 24 h | 19 `bloqueado_validacao` (11 `processos/23514`, 3 `SVINC`, 2 `OUTRO`, 1 `processos/P0001`, 1 `outros/P0001`, 1 `eventos/23P01`) e 1 `bloqueado_conflito` (`metas/PT409`), em aparelhos ativos |
| `pendente_local` por aparelho perto do número de bloqueados | 50 `pendente_local` (37 `processos`, 10 `metas`, 3 `outros`) para 20 bloqueados, somando os aparelhos ativos |
| zero `legado_revisao` | 0 relatados |

Limites desta linha de base:

- O relato não traz a idade de cada pendência (achado 9 de `A-fila.md`). "Há mais de 24 h" só se prova comparando duas medições: um grupo bloqueado que aparece igual nas duas, no mesmo aparelho ativo, está parado há pelo menos o intervalo entre elas. Pelo par 30/11 e 01/12 (23 h de intervalo), todos os grupos bloqueados de aparelhos ativos aparecem nas duas medições, com o mesmo número de aparelhos e nenhum com menos itens. Que sejam os mesmos itens é inferência: o agregado não identifica item nem aparelho.
- A relação entre `pendente_local` e bloqueados é a soma dos aparelhos ativos, não a conta por aparelho (o cruzamento não foi rodado nesta medição; na Fase 0 eram 49 `pendente_local` em 4 aparelhos ativos que também tinham item bloqueado).
- `legado_revisao` é um aviso recriado a cada abertura a partir do rascunho antigo guardado no aparelho. Zero relatado quer dizer que nenhum aparelho o relatou no último contato.

Fora do alcance da Fase 1 e que deve continuar igual: os 295 `pendente_local/arquivos` e os 3 `bloqueado_conflito/arquivos/PT409` dos aparelhos parados da Topografia (Fase 4) e o `confirmado_aguardando_leitura` que nunca fecha (Fase 3).

## 7. O que conferir depois

Repetir as duas consultas 24 h depois de a Fase 1 ser publicada e de os aparelhos ativos abrirem. Para que o "depois" seja conclusivo, rodar junto três contagens agregadas que esta medição não teve (só leitura, sem identificador de pessoa ou de aparelho):

1. A consulta 1 restrita às instalações que já relatam a versão publicada. É ela que responde se uma correção funcionou nos aparelhos que a receberam.
2. Aparelhos ativos por versão (a consulta 2 com o filtro de 48 h).
3. O cruzamento da seção 4 de `fase0-antes.md`: aparelhos que têm ao mesmo tempo item bloqueado e `pendente_local`, e quantos `pendente_local` há neles, separando ativos de parados.

## 8. Fila fictícia de referência

Os testes da Fase 1 usam uma fila inventada no formato do commit `f0ef086`: `tests/fixtures/fila-ficticia-fase1.json`, gerada por `tests/fixtures/gerar-fila-ficticia.mjs` e carregada por `tests/apoio-fila-ficticia.js`. Ela tem pelo menos um item de cada grupo da consulta 1, com duas diferenças de nome no relato do aplicativo atual: o rascunho antigo recusado, que os aparelhos antigos relatam como `metas/SEM_ERRO`, hoje sai como `LEGAD`; e as recusas locais relatadas como `OUTRO` hoje têm nome próprio (`SVINC`, entre outros).

Ela não substitui uma fila real: os valores são inventados e o servidor é fictício. O que ela garante é o formato dos itens, que saiu do código do aplicativo, e não de montagem à mão.
