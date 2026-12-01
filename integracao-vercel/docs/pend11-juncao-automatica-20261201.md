# PEND-11 (parte grande): junção automática em todos os módulos — 01/12/2026

Complementa `docs/correcao-sincronizacao-multiagente.md` (o parágrafo "Garantia 5 / C1 `conflito` (SYNC-M4,
SYNC-C2)" descreve a regra anterior) e `docs/pend11-exclusao-e-preferencias-20261201.md`. Só o aplicativo
muda; nenhum SQL. Garantias 1 a 5 inalteradas: idempotência por pedido, nada gravado fora da fila, ordem entre
gravações do mesmo registro, original de todo item encerrado exportável. Nenhum pedido é reenviado: a junção
sempre cria um pedido novo, depois de a consulta do pedido recusado responder `null` explícito.
Testes: `tests/pend11-juncao-automatica.test.js`, `tests/sync-m4-conciliacao-recusa-metas.test.js`,
`tests/sync-c2-conciliacao-recusa-clientes.test.js`.

## 1. Conflito recusado no envio (PT409 comprovado, sem recibo)

Antes: uma única junção por campo, só para Metas e fichas de Clientes sem anexo, e só para o item recusado
naquela mesma passagem da fila. Qualquer outro módulo, a segunda recusa ou o item que já estava parado ficavam
em revisão.

Agora (`conciliacaoAutomaticaPendente`, `podeConciliarRecusaAutomaticamente` em `src/estado-sincronizacao.js`;
`conciliarRecusas` em `src/diario-compartilhado.js`):

- **Todos os módulos.** A junção é a mesma da preparação (`aplicarIntencao`), que já vale para todas as
  coleções, inclusive as de valor único (sem id) e as gravações de vários registros.
- **Até 3 tentativas por cadeia de pedidos** (`LIMITE_CONCILIACOES_AUTOMATICAS`), com espera contada da
  tentativa anterior (`ESPERAS_CONCILIACAO_MS`): a 1ª na hora, a 2ª depois de 1 min, a 3ª depois de 5 min.
- **Qualquer passagem completa da fila** faz a tentativa que estiver vencida, também para o conflito que já
  estava parado ao abrir (item recusado por versão anterior, por envio dirigido ou por passagem interrompida).
  A agenda (`src/agenda-passagem.js`) marca uma passagem para o fim da espera e nunca para "agora": com a espera
  vencida, quem faz a tentativa é a primeira passagem que houver (relógio de 120 s, foco, aviso, edição).
- Cada tentativa, nesta ordem: grava o marcador; consulta o pedido recusado (só `null` explícito prossegue);
  relê o registro; junta por campo.
  - Sem conflito e com algo a gravar: o recusado vira `substituido` e um pedido novo segue pelo caminho de
    "manter minha versão" (`substituirId`), com a mesma ordem e as mesmas dependências.
  - Sem conflito e sem nada a gravar (o servidor já tem tudo o que a alteração queria): o recusado é encerrado
    como `dispensado`, decisão `{tipo:'ja_presente_no_servidor', origem:'conciliacao_automatica',
    estadoAnterior}` (`encerrarConciliadaJaPresente`). É o que fecha a mesma ação de notificação feita em dois
    aparelhos da mesma conta.
  - Conflito no mesmo campo, recibo encontrado, consulta sem resposta ou falha de leitura: o item continua em
    revisão; a tentativa foi gasta.
- A junção lê a edição sobre a base do pedido descartado nos casos em que a preparação já tinha lido assim
  (PEND-12, `basesDescartadas` com `recusado`).

### Campos gravados na fila

- `conciliacaoAutomatica` no item recusado: `{em, tentativas}`. Gravado antes de cada tentativa, nunca
  removido. O marcador antigo, só `{em}`, vale uma tentativa gasta: o item que estava em revisão com a junção
  antiga já usada ganha as duas restantes.
- `conciliacaoAutomatica` no pedido novo criado pela junção: `{em, tentativas, de}`, com a contagem herdada
  (`herdarConciliacaoAutomatica`). `de` é o pedido que ele substituiu, e é só por ele que um pedido com
  `original.substitui` pode ser juntado de novo. Substituição feita pelo usuário na revisão não tem `de` e
  nunca entra na junção automática. Substituição automática criada pela versão anterior também não tem.
- Nada muda ao abrir a fila: nenhuma entrada nova em `MUDANCAS_AO_ABRIR`.

### Fica fora (continua em revisão)

- Pedido que leva arquivo (`intencao.arquivos` ou `preparado.sent`) e edição que muda a lista de anexos de
  um registro. Ver "Com anexo" abaixo.
- Pedido só de arquivo (pacote de Campo e do Comercial, fotos): não tem campo para juntar; mantém as provas
  que já tinha (`arquivo_ja_presente_no_servidor`, fusão de versões).
- Recusa não comprovada, resultado desconhecido, item com recibo, item em reserva, rascunho do protocolo 1,
  retomada de vínculo de ficha.

## 2. Conflito achado na preparação (antes de qualquer envio)

Antes: uma nova preparação por versão das regras de comparação, ao abrir a fila.

Agora, além disso (`podeReavaliarConflito`, `reavaliarConflitos`): nova preparação quando o servidor pode
ter mudado o registro.

- Sinais: aviso do tempo real de um grupo em que a intenção grava (`gruposDaIntencao`, pela tabela própria de
  cada coleção; coleção sem tabela própria aceita qualquer aviso), reconexão do tempo real, foco e reconexão
  de rede. O relógio de 120 s não é sinal.
- Piso: 5 min (`PISO_REAVALIACAO_CONFLITO_MS`) depois da última vez em que o conflito foi achado (`falhouEm`),
  dobrando a cada reavaliação (5, 10, 20, 40, 80 min).
- Teto: 5 reavaliações por item (`LIMITE_REAVALIACOES_CONFLITO`), contador `conflitoReavaliacoes` gravado no
  item. Depois disso, só a revisão (e a regra por versão, uma vez).
- É o mesmo pedido, que nunca saiu do aparelho. Enquanto é preparado de novo, o item aparece como pendente;
  se o conflito continuar, volta para a revisão.

## Com anexo

Não foi estendido. Motivo: a recusa `PT409` não diz qual operação do lote foi recusada, e o pedido novo
teria de levar os mesmos arquivos com a base de cada um comprovada.

- Arquivo de valor inteiro junto de uma gravação de dados (foto da ficha, KML do núcleo): a base pode ser
  provada (ponteiro de `integracao_arquivos` lido na mesma leitura da junção igual a
  `preparado.sent[id].expected`; a leitura por escopo lê essa tabela inteira, `tabelasCompletasDoEscopo`). Fica
  para uma próxima etapa: o caminho de reenvio dos bytes e da fila auxiliar de arquivos só é exercido hoje pela
  revisão manual, e não há jornada de navegador para a versão automática.
- Anexo de meta (`meta_arquivos`): é uma inserção com envio de bytes, sem ponteiro anterior a comparar.
  Continua na revisão.

## Números escolhidos sem decisão do dono

| Número | Valor | Onde |
| --- | --- | --- |
| Tentativas de junção por cadeia de pedidos | 3 (pedido da fase) | `LIMITE_CONCILIACOES_AUTOMATICAS` |
| Espera antes da 2ª e da 3ª tentativa | 1 min e 5 min | `ESPERAS_CONCILIACAO_MS` |
| Piso da reavaliação do conflito da preparação | 5 min, dobrando | `PISO_REAVALIACAO_CONFLITO_MS` |
| Teto de reavaliações do conflito da preparação | 5 por item | `LIMITE_REAVALIACOES_CONFLITO` |

## Limites conhecidos

- Enquanto restam tentativas, o item recusado continua contado como "aguardando revisão" na barra de estado
  (`requerRevisaoFila`). A orientação da pendência diz que a junção ainda será tentada.
- Uma falha de rede no meio da tentativa (consulta do pedido ou leitura) gasta a tentativa.
