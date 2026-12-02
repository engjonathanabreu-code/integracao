# Fase 1 — PEND-12 (parte da fila): provas e saídas

Frente 4 da onda 1 (01/12/2026). Origem: `A-fila.md`, seção 5 e achados 8 e 10.
Regras em `src/saidas-pendencias.js`; a fila aplica dentro da própria transação (`src/fila-intencoes.js`) e o diário busca a prova (`src/diario-compartilhado.js`). Casos em `tests/pend12-saidas-fila.test.js`.

Esta frente não mexe na tela nem no hook: as saídas ficam prontas no diário para a frente 9 ligar os botões. O que o usuário já percebe sem a tela nova está em "Depois do descarte".

## Saídas

Toda saída encerra o item como `dispensado`, sem enviar nada e sem apagar nada: original, payload, último erro e contadores continuam guardados e saem na cópia exportada.

| Saída | Quem pode | Prova exigida | Rede |
| --- | --- | --- | --- |
| Descarte de item que nunca saiu do aparelho | Qualquer pendência sem payload fixado: a que só espera outra, conflito ou recusa achados na preparação, preparação que falhou, pausa por versão ainda não enviada | Nenhuma além do próprio item (`nuncaSaiuDoAparelho`) | Não usa; não exige prévia aberta |
| Descarte de recusa não comprovada | `bloqueado_validacao` ou `bloqueado_conflito` já enviado, com ou sem `rejeicaoConfirmada` | `integracao_consultar_pedido` responde `null` explícito, consultado na hora do descarte | Só a consulta do pedido; não lê a base |
| "Arquivar com cópia" | Qualquer pendência sem recibo criada há `DIAS_ARQUIVAR_COM_COPIA` dias ou mais (inclui resultado desconhecido) | A cópia baixada primeiro; depois a mesma prova das duas linhas acima | Só a consulta, quando o pedido já saiu |
| Dispensar aviso de rascunho antigo | Aviso `legado_revisao` | A cópia baixada | Não usa |

O descarte da recusa comprovada pela prévia (`revisaoDeRecusa`, com leitura do servidor) continua igual.

Sempre negadas, deixando o item exatamente como estava:

- item com recibo (foi gravado; a saída dele é a releitura, Fase 3);
- item com reserva ativa (outra aba pode estar enviando);
- resultado desconhecido ou aguardando nova tentativa, no descarte (a fila ainda consulta e reenvia sozinha); depois do prazo ele pode ser arquivado, com a consulta;
- consulta que devolve recibo, não responde ou responde qualquer coisa diferente de `null`;
- envio registrado por outra aba entre a consulta e o encerramento (`marcaDoPedido` mudou);
- cópia que falha ou não confirma o download (o retorno precisa ser `true`);
- pedido que leva arquivo (ver "Limites").

"Nunca saiu do aparelho" é mais estrito que `enviadoEm` vazio: exige que nenhum payload tenha sido fixado. A tentativa do protocolo 1 importada entra na fila com payload e sem `enviadoEm`, mas já tinha sido enviada pelo cliente antigo; ela só sai pela consulta do pedido.

O prazo do "Arquivar com cópia" conta da criação do pedido (`criadoEm`). `atualizadoEm` é regravado a cada falha e a cada conferência, então não diz há quanto tempo a pendência está parada.

### O que fica registrado

Item da fila: `decisao = {tipo:'manter_remoto', em, saida:'descarte'|'arquivar_com_copia', prova:'nunca_enviado'|'consulta_pedido_ausente', estadoAnterior}`; no arquivamento, também `copiaBaixada:true` e `diasLimite`. O tipo é o mesmo do descarte pela prévia, que grava só `{tipo, em}`.

Rascunho antigo: o registro em `originais` ganha `decisao = {tipo:'legado_dispensado_apos_copia', em, copiaBaixada:true}`. `texto` e `estado` não mudam. Na abertura, `migrar` não recria o aviso de um original com essa decisão.

## Depois do descarte

Cenário P2 da auditoria: a gravação A é recusada, o usuário corrige o mesmo campo (B) e descarta A. A base de B era o valor recusado, que nunca existiu no servidor, e B virava conflito.

Agora, para um pedido ainda sem payload, o diário lê a edição sobre a base do pedido descartado, campo a campo, onde a edição mudou exatamente o valor que o descartado tinha escrito (`basesDescartadas`). Essa leitura só é usada quando desfaz conflito contra o servidor e não cria nenhum outro (`edicoesSemBaseDescartada`); sem conflito, as duas bases dão o mesmo resultado. Vale na preparação, na prévia e no que a tela mostra (`materializar`).

- Campo que a edição seguinte não tocou não traz o valor descartado de volta.
- Se o servidor mudou para um terceiro valor, continua conflito, em revisão.
- O original guardado, o checksum e o pedido não são reescritos.
- Descartes em cadeia (A, depois B em cima de A) voltam até o último valor não descartado.
- Vale para qualquer descarte sem gravação: o da prévia, inclusive os já gravados nos aparelhos, e as saídas novas.

Fica fora, e segue para revisão como antes: edição feita em cima de um registro que só o pedido descartado criaria; edição parcial de objeto ou item de lista que só o descartado tinha criado; lista de valores simples (a junção por conjunto já cuida dela); pedido que é substituição de outro; pedido com payload fixado.

## Fila já gravada nos aparelhos

- Nenhum item no formato atual muda ao abrir a fila, com uma exceção: o conflito achado na preparação (`conflitoPreEnvio`) cuja edição foi feita em cima de um pedido depois descartado ganha uma nova preparação, uma única vez, com o marcador `baseDescartadaReavaliada` gravado antes. Se o conflito persistir, o item volta para revisão e não é preparado de novo.
- Decisões antigas (`{tipo:'manter_remoto', em}`) são lidas como descarte sem gravação.
- Campos novos só aparecem em itens encerrados pelas saídas novas.

## Para a tela (frente 9)

- `provaParaDescartar(item, Date.now())` e `provaParaArquivarComCopia(item, Date.now())` dizem se o botão cabe (`null` = não oferecer) e qual prova será pedida; a fila decide de novo, com o relógio dela, na hora de encerrar.
- `diario.descartar(id)`: sem prévia aberta de recusa comprovada, usa as saídas novas. Devolve o item encerrado ou rejeita com `REVISAO_NECESSARIA` (não pode) ou `RECIBO_INCONCLUSIVO` (sem resposta do servidor).
- `diario.arquivarComCopia(id, {baixarCopia})` e `diario.dispensarLegado(id, {baixarCopia})`: `baixarCopia` é chamado antes de qualquer mudança e precisa resolver `true`. Hoje `reopen` (a cópia completa) não devolve nada; quem ligar o botão precisa fazer a função devolver `true` só quando o download for entregue.
- Depois de qualquer saída, repetir o que `descartarPendencia` já faz no hook: publicar `materializar`, gravar o rascunho e chamar `flush`.
- `dispensarLegado` tira o aviso só desta aba; outra aba aberta deixa de mostrar na abertura seguinte.

## Números escolhidos sem decisão do dono

- `DIAS_ARQUIVAR_COM_COPIA = 15` (`src/saidas-pendencias.js`), decisão do dono na pergunta F1-B em 01/12/2026. É o único lugar do número; os testes leem a constante.

## Limites

- Pedido que leva arquivo fica fora das saídas novas. Inclui o anexo de meta acrescentado neste aparelho e ainda não enviado (frente 9): os bytes dele ficam no armazenamento local sob a chave do anexo, e a cópia de recuperação só os reúne enquanto o item está aberto (`levaAnexoMetaLocal`). Encerrar esse pedido também troca a cópia do arquivo no aparelho pela do servidor (`reconhecerArquivos`); no pacote offline do Campo e do Comercial isso tira da tela o trabalho não sincronizado, e sem rede não há cópia do servidor para pôr no lugar. Ele continua com o que já tinha: revisão da recusa comprovada e versão mais nova do mesmo arquivo. O pacote do Campo é da Fase 4.
- A junção automática depois de um PT409 no envio (SYNC-M4) não usa a base do item descartado, porque o pedido já tem payload: se outra pessoa gravar no registro entre a preparação e o envio da correção, ela vai para revisão manual.
- Sem data de criação (`criadoEm`) não há "Arquivar com cópia". Não achei caminho no código atual que crie item sem ela; o histórico do repositório não permite conferir versões antigas.
- `persistencia_falhou` (alteração que o navegador não conseguiu guardar) não entra: não está na fila.
