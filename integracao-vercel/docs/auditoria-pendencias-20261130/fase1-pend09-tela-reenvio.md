# Fase 1 — PEND-09 (tela e reenvio): "Corrigir e reenviar" e uma nova tentativa por build

Frente 6 da onda 2 (01/12/2026), sobre a composição da frente 5 (`fase1-pend09-composicao.md`).

## 1. "Corrigir e reenviar"

Antes: na revisão de uma recusa de validação a ação de envio era "Confirmar retomada deste item", que reenvia o
mesmo valor que o servidor recusou.

Agora (`src/PendenciasSincronizacao.jsx`, regra em `src/correcao-pendencia.js`):

- A prévia mostra "Corrigir e reenviar" como ação principal quando `correcaoPelaTela(item)` devolve uma rota:
  `bloqueado_validacao`, categoria `validacao`, que a composição aceita (`provaParaCompor`: recusa comprovada sem
  recibo, ou nunca enviada), de um registro só (`registroUnico`), que continua existindo depois da edição, numa
  coleção com formulário. Rotas: fichas → `{pag:'processo',id}`, metas → `{pag:'metas',id}`, eventos →
  `{pag:'calendario',id}`, planos → `{pag:'plano',id}`.
- O botão fecha a prévia e chama `abrirRegistro(rota)`; no aplicativo é o `ir` do `App.jsx`. Salvar no formulário
  cria a edição nova e a passagem seguinte com internet consulta o pedido recusado, compõe e envia. A tela não chama
  nada da fila.
- "Confirmar retomada deste item" continua, sem destaque, com o aviso de que reenvia o valor recusado.
- Se a correção já está guardada atrás da recusa (`correcaoJaGuardada`, por `composicoesPendentes`), a prévia diz
  que ela será juntada e não mostra o botão.
- A confirmação do descarte de um pedido composto (`original.compoe` com mais de um) diz que todas as gravações
  juntadas serão descartadas e que os originais ficam na cópia.

Sem o botão: gravação de vários registros (onda 3), permissão, registro indisponível, conflito, pausa por versão
esgotada (corrigir o valor não cria a coluna ausente), ficha em retomada de vínculo, rascunho antigo, remoção do
registro e coleções sem formulário conhecido (notificações, remessas, núcleos, municípios e outras). Nesses casos a
revisão fica como estava.

Na fila fictícia: `recusa-anexo`, `recusa-crm` e `recusa-evento` teriam o botão; nas três a correção já está
guardada (`corr-anexo`, `corr-crm`, `dep-evento`), então a prévia mostra o aviso.

## 2. Reenvio por build

Antes: a recusa comprovada só voltava a sair pela tela. As únicas tentativas automáticas eram a do espelho do
status do CRM (PEND-01) e a da pausa por versão (PEND-07).

Agora (`podeReenviarPorVersao` e `marcarReenvioVersao` em `src/estado-sincronizacao.js`; abertura da fila em
`src/fila-intencoes.js`, logo depois do PEND-01):

- Na abertura da fila, uma recusa comprovada no envio, sem recibo, com carga fixada, cujo marcador não é do build
  atual (`VERSAO_CLIENTE`), volta a `resultado_desconhecido` com o mesmo id e a mesma carga. A passagem consulta o
  pedido antes de qualquer reenvio: recibo encerra sem reenviar; sem resposta, não reenvia.
- Marcador `reenvioVersao` `{versao, reenvios, em}`. `registrarFalha` grava `versao` em toda recusa comprovada de
  validação, então o build que viu a recusa nunca reenvia. Teto `LIMITE_REENVIOS_VERSAO` = 5; depois, só pela tela.
- A fila aceita o build por opção (`abrirFilaIntencoes({versaoCliente})`, padrão `VERSAO_CLIENTE`), usada também
  pela retomada do PEND-07; em produção nada muda nela.

Não alcança, de propósito:

| Item | Quem cuida |
| --- | --- |
| Recusa do espelho do status do CRM com o rearme do PEND-01 ainda valendo | PEND-01 |
| Falha de versão em pausa, esgotada ou do cliente antigo | PEND-07 |
| Conflito PT409 (qualquer número de junções gastas) | junção automática, PEND-11 (frente 7) |
| Permissão negada (42501) e registro indisponível: um build novo não muda isso (ajuste da integração da onda 2) | revisão pela tela |
| Recusa com edição mais nova do mesmo registro esperando composição | composição, frente 5 |
| Recusa na preparação, pedido nunca enviado, rascunho antigo, ficha em retomada de vínculo | revisão |

Um item nunca sai por dois caminhos no mesmo build: a abertura aplica no máximo uma regra por item, e a recusa
seguinte grava o build no marcador (teste (h) de `tests/fase0-integracao.test.js`).

### Efeito na fila dos aparelhos

Nenhum item gravado tem o marcador: na primeira abertura do código novo, toda recusa comprovada no envio que não
seja dos casos acima ganha uma tentativa. Na fila fictícia: `recusa-varios`, `recusa-notificacao`,
`recusa-permissao` e `recusa-indisponivel` (`MUDANCAS_AO_ABRIR` em `tests/fila-ficticia-fase1.test.js`).
Enquanto a consulta e o reenvio não terminam, elas ficam como resultado desconhecido: não aceitam descarte e
voltam a segurar quem tinha passado à frente pelo PEND-10 (dep-c, na fila fictícia). Recusadas de novo, voltam à
revisão e dep-c volta a andar.

## Números escolhidos sem decisão do dono

- 5 builds por item: veio da especificação da fase, não do dono.
- Coleções com formulário para "Corrigir e reenviar": fichas, metas, eventos e planos.
