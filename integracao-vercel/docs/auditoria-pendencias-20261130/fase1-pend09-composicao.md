# Fase 1 — PEND-09 (fila): composição da correção com a gravação recusada

Frente 5 da onda 2 (01/12/2026). Origem: `A-fila.md`, achado 2.
Regras em `src/composicao-intencoes.js`; a fila aplica dentro da própria transação (`fila.compor`, em `src/fila-intencoes.js`) e o diário busca a prova (`comporRecusas`, em `src/diario-compartilhado.js`). Casos em `tests/pend09-composicao.test.js`; com IndexedDB real e duas abas, em `tests/fila-intencoes.browser.cjs`; com o hook real (recusa, correção pela tela, pendência fechada), em `tests/diario-composicao.browser.cjs`.

Esta frente não mexe na tela. O botão "Corrigir e reenviar" e o reenvio por versão são da frente 6.

## O que muda

Antes: a gravação recusada não podia ser editada. A correção do mesmo registro entrava atrás dela e nunca era enviada.

Agora: a edição mais nova de um registro é composta com as anteriores do mesmo registro que o servidor nunca aceitou, num pedido novo.

- O pedido novo tem identidade própria (`id` e `pedido` novos), vai para o fim da fila e guarda em `original.compoe` os pedidos que compôs, em ordem.
- Os compostos, inclusive a edição mais nova, ficam arquivados como `substituido`, com `substituidaPor` apontando para o pedido novo e `decisao = {tipo:'composta_em_pedido_novo', em, por, prova, estadoAnterior}`. Original, carga, último erro e contadores não mudam e continuam na cópia exportada.
- Nenhum pedido arquivado é reenviado. O que foi gravado no aparelho na hora de salvar continua gravado como foi salvo.

### Como as edições são juntadas

`comporEdicoes` aplica as edições em ordem, registro a registro, pela mesma junção por campo da preparação (`conciliarEdicoes`).

- Edição feita em cima da anterior (o caso comum): sai a base da primeira e o resultado da última.
- A tela da edição seguinte não era o resultado da anterior (outra aba, valor mais novo do servidor, pedido descartado no meio): num campo que a anterior não mudou, a base e o valor são os da seguinte; num campo que ela mudou, a base é a dela.
- As duas mudam o mesmo campo para valores diferentes, sem que a seguinte tenha partido do valor da anterior: não há composição. Os pedidos seguem um atrás do outro, como antes.
- As linhas de auditoria de todas as gravações compostas seguem no pedido novo. A confirmação de cada formulário é por elas.
- Criação seguida de edição vira uma criação com o valor final, e o pedido novo continua dono da identidade criada (`criadas`).
- De cada arquivo vale a versão mais nova.

### Quem entra

Só pedido de um registro: uma edição de dados com identidade, na unidade desse registro, mais linhas de auditoria, anexos e arquivos (`registroUnico`).

| Pedido anterior | Entra? | Prova |
| --- | --- | --- |
| Nunca saiu do aparelho (sem carga fixada, sem envio, sem recibo), em qualquer estado | Sim | Nenhuma além do próprio item (`nunca_enviado`) |
| Recusado com prova (`rejeicaoConfirmada===true`), sem recibo, já com carga fixada | Sim | `integracao_consultar_pedido` responde `null` explícito (`consulta_pedido`) |
| Com recibo; resultado desconhecido; aguardando nova tentativa de envio; recusa não comprovada | Não | — |
| Em reserva | Não | — |
| De outro registro; gravação de vários registros; rascunho antigo importado; com dependência explícita ou `apos` (anexo de meta) | Não | — |
| Ficha em retomada de vínculo (`CLIENTE_SEM_VINCULO_CANONICO`, `vinculoCanonicoReavaliado`, `vinculoFixadoReavaliado`) | Não | — |

A cadeia é contígua. O primeiro pedido vivo do mesmo registro que não entra encerra a composição: o que veio antes dele não é composto por cima. A edição mais nova (o alvo) precisa nunca ter saído do aparelho, não estar em revisão nem em reserva, e ser a última que toca o registro.

Também não há composição quando:

- o pedido novo esperaria por um dependente que passaria a esperar por ele (arquivo ou identidade em comum): ninguém andaria;
- não há recusa no caminho e algum pedido leva arquivo: a composição só pouparia um envio e guardaria os mesmos bytes mais uma vez;
- o resultado volta à base e há arquivo, ou o registro seria criado pela própria cadeia.

### Sem mudança contra a base

Se a composição não muda nada (o usuário desfez a gravação), nenhum pedido é criado: a edição mais nova é encerrada como `dispensado`, com `decisao = {tipo:'composicao_sem_mudanca', em, compoe, estadoAnterior}`, e as anteriores ficam `substituido` apontando para ela. Nada é enviado, nem as linhas de auditoria.

## Quando acontece

1. **Na passagem do diário** (`comporRecusas`, antes de enviar): para cada edição que espera atrás de uma recusa do mesmo registro. O diário consulta o pedido de cada composto que já saiu do aparelho e só chama `fila.compor` com o `null` de todos. Vale também para a correção que já estava gravada nos aparelhos pela versão anterior.
2. **No enfileiramento**, só quando quem enfileira pede (`fila.enfileirar({compor:true})`, `diario.adicionar(antes, depois, arquivos, {compor:true})`) e só com anteriores que nunca saíram do aparelho. **O hook não pede**: `mutate` continua criando um pedido por gravação. Ver "Decisões para o orquestrador".

A abertura da fila não compõe nada.

### A consulta do pedido

- `fila.compor(conta, id, {ausencias})` exige, para cada composto que saiu do aparelho, `ausencias[idDele] = {ausencia:null, visto}`; `visto` é `marcaDoPedido` tirada antes da consulta. Resposta diferente de `null`, prova de outro momento do pedido (novo envio registrado, retomada) ou pedido em reserva: nada é arquivado, nada é criado.
- O diário pergunta uma vez por pedido enquanto ele continuar como está, por abertura do sistema. Recibo encontrado ou resposta sem valor: não compõe e não pergunta de novo nessa abertura. Sem resposta (rede, sessão): pergunta de novo depois de 1 minuto (`ESPERA_CONSULTA_COMPOSICAO_MS`).
- A fila calcula o plano duas vezes: antes do checksum do pedido novo (o cálculo não pode rodar dentro da transação do IndexedDB) e de novo dentro dela, onde precisa dar o mesmo. Se outra aba mudou a fila no meio, não compõe.

### Sem laço

A composição arquiva o que compôs; os arquivados são terminais. Se o pedido novo for recusado de novo, fica em revisão como qualquer recusa, e só uma nova edição do usuário produz outra composição. Teste de 30 dias de passagens: 2 envios (o original e o composto) e 1 consulta.

## Ordem e dependentes

- O pedido novo espera tudo o que os compostos esperavam, menos eles mesmos (`dependencias`), e os pedidos vivos anteriores da mesma unidade, como sempre.
- Quem esperava um composto passa a esperar o pedido novo, por `substituidaPor` (`reservar`, `motivoEspera`, liberação de dependentes, diagnóstico).
- PEND-10: quem passou à frente (`ultrapassados`) não é composto enquanto o resultado dele é desconhecido. O ultrapassado é sempre gravação de vários registros e por isso nunca é arquivado por esta regra. Todo arquivado por composição tem `substituidaPor`.
- PEND-12: o pedido novo herda a ligação com o pedido descartado, então a correção composta parte da base dele (`basesDescartadas`). O marcador `baseDescartadaReavaliada` de um composto passa para o pedido novo: a nova preparação já gasta não é dada de novo.
- Arquivo: pedido arquivado por composição não responde mais pelos arquivos dele. A versão que o pedido novo deixou fora do escopo (anexo removido pela correção) ganha o pedido só-de-arquivo de sempre, na passagem seguinte.

## Contrato

- Garantias 1 a 4 de `docs/correcao-sincronizacao-multiagente.md` não mudam: o pedido novo tem identidade nova e os compostos nunca são reenviados; resultado desconhecido só se resolve pela consulta; nada vira "salvo" sem recibo e releitura; nenhum original é apagado.
- **Garantia 5, alteração explícita:** a recusa comprovada continua em revisão enquanto não houver edição mais nova do mesmo registro. Havendo, as duas são compostas e o pedido novo é enviado sem passar pela revisão.
- Campos novos, todos opcionais: `original.compoe` (pedido novo), os dois tipos de `decisao` acima, e o parâmetro `compor` de `enfileirar`. Item sem eles segue a regra de sempre; uma aba ainda aberta na versão anterior trata o pedido novo como um pedido comum e segue `substituidaPor` como já seguia.

## Para a tela (frente 6 e frente 9)

- "Corrigir e reenviar" não precisa chamar nada da fila: salvar pelo formulário cria a edição nova, e a passagem seguinte (250 ms depois, com rede) consulta, compõe e envia. Sem rede a edição espera atrás da recusa, como hoje, e é composta na primeira passagem com rede.
- Se a correção já estava na fila (gravada antes da recusa ser vista), não é preciso salvar de novo: a primeira passagem com rede compõe.
- `composicoesPendentes(itens, Date.now())` diz quais edições seriam compostas e quais pedidos seriam consultados, sem gravar nada.
- `pedidoDaAuditoria(itens, id)` devolve o pedido vivo que leva a linha de auditoria de uma gravação. O hook já usa para a espera do formulário.
- Descartar o pedido composto descarta todas as edições que ele compôs. Antes era possível descartar só a recusa e manter a edição seguinte; depois da composição não é. Os originais continuam na cópia exportada.
- Composição sem mudança: a espera do formulário (`mutateConfirmed`) não recebe confirmação e termina em "enviando em segundo plano" depois de 45 s, como já acontece com o pedido encerrado por "já está no servidor".

## Limites conhecidos

- Só registro único. Recusa de gravação de vários registros continua sem correção pela tela até a onda 3.
- Gravação que também cria notificações (ou qualquer segundo registro) conta como vários registros.
- Rascunho antigo importado recusado (`legado-tentativa-recusada` na fila fictícia) não é composto.
- O prazo do "Arquivar com cópia" (PEND-12) conta de `criadoEm`; o pedido novo nasce na composição, então o prazo recomeça.
- As retomadas próprias de ficha (vínculo, suporte remoto do CRM) reconhecem o pedido pela forma "ficha + uma linha de auditoria". O pedido composto leva mais de uma linha e não é reconhecido por elas; o rearme do espelho do status do CRM (PEND-01) continua valendo, porque olha a carga.
- A conciliação automática depois de `PT409` no envio (frente 7) e a composição não disputam o mesmo item: o pedido novo é um item novo, com os marcadores zerados.

## Números escolhidos sem decisão do dono

- 1 minuto de pausa depois de uma consulta do pedido sem resposta (`ESPERA_CONSULTA_COMPOSICAO_MS`, em `src/diario-compartilhado.js`).

## Decisões para o orquestrador

- **Composição no enfileiramento desligada no hook.** Está pronta e testada na fila e no diário. Ligar é passar `{compor:true}` no `diario.current.adicionar` de `mutate` (`src/use-dados-compartilhados.js`). Não liguei porque muda o envio de toda gravação repetida do mesmo registro antes da passagem, não só da recusada: duas gravações viram um pedido, e uma regra do servidor que valide a passagem por um valor intermediário deixaria de vê-lo. O objetivo da fase (corrigir a recusada pela tela) não depende disso: com recusa no caminho a passagem compõe.
- **Fila fictícia:** nada muda ao abrir, e `MUDANCAS_AO_ABRIR` não foi alterado. Na primeira passagem com rede, `corr-anexo` e `dep-evento` são compostas com `recusa-anexo` e `recusa-evento` (teste próprio). `corr-crm` não, enquanto `recusa-crm` estiver rearmada pelo PEND-01.
