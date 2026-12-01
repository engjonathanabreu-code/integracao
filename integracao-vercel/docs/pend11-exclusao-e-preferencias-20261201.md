# PEND-11 (parte pequena): exclusão, arquivamento e preferências de notificação — 01/12/2026

Complementa `docs/correcao-sincronizacao-multiagente.md` (contratos C1 a C6 e adendos) e
`docs/confirmacao-mutacoes.md`. Só o aplicativo muda; nenhum SQL. Garantias 1 a 5 inalteradas.
Testes: `tests/pend11-exclusao-sem-disputa.test.js`, `tests/pend11-preferencias-notificacoes.test.js`
e o caso novo em `tests/sync-a4-adaptadores.test.js`.

## Exclusão e arquivamento

`integracao_gravar` compara só as chaves enviadas em `expected`
(`supabase/migrations/20260930133924_concorrencia_global_segura.sql`, linhas 58 a 72): percorre
`jsonb_each(coalesce(anterior,'{}'))` e, na exclusão, qualquer chave diferente responde `PT409`
"O registro mudou antes da exclusão ou alteração". O aplicativo mandava a linha inteira, com
`updated_at`, então qualquer mudança alheia era conflito.

Agora (`src/exclusao-sem-disputa.js`):

| Tabela | Colunas conferidas na exclusão |
| --- | --- |
| `metas`, `planos_trabalho`, `etapas_plano` | `status` |
| `meta_checklist`, `entregaveis` | `concluido` |
| `fin_receb_clientes`, `meta_setores` | `ativo` |
| `processos_kanban` (arquivamento, `excluido_erp=true`) | `excluido_erp`, `ativo` |
| demais tabelas canônicas | nenhuma: só a chave |

- Complemento (`integracao_*`) de um registro que tem linha canônica: confere só
  `referencia_tabela` e `referencia_id`. Ele sai no mesmo pedido que a linha canônica, e a decisão é
  conferida nela.
- Registro que só existe como complemento (por exemplo `regrasIA`, `tiposDocumento`): continua
  conferindo `dados` inteiro. O servidor não compara parte de um JSON na exclusão.
- Arquivos (`integracao_arquivos`) não mudam.

A junção feita no aparelho antes de preparar o pedido (`conciliarEdicoes`, usada por
`aplicarIntencao`) tinha o mesmo efeito e segue a mesma regra, com o nome que o campo tem no
registro projetado: `metas` e `planos` (`status`), itens de `metas.checklist` e de
`planos.etapas.*.entregaveis` (`concluido`), `planos.etapas` (`status`), `processos` (`situacao`),
`nucleos` e `setoresMeta` (`ativo`); `municipios`, `remessas`, `ordensServico` e `agendas` só pela
identidade. Coleção ou lista fora dessa relação (anexos e comentários de meta, conversas, eventos,
coleções só de complemento) continua indo para revisão com qualquer diferença. Ficha em resumo
nunca prova a situação.

Consequência a conhecer: quem exclui deixa de ser avisado de mudanças alheias que não sejam a
situação, inclusive comentário, item de checklist ou anexo acrescentado por outra pessoa ao
registro excluído.

## Preferências de notificação

Cada ação grava `versao` aleatória e `alteradaEm` na entrada da notificação
(`alterarNotificacoes`). Dois aparelhos da mesma conta sempre diferiam nesses dois campos.

- Junção no aparelho (`juntarPreferenciaNotificacao`, em `src/notificacoes-usuario.js`): campos
  diferentes somam; no mesmo campo com valores diferentes vale, só nesse campo, o valor da ação
  mais recente (`alteradaEm`); no empate ou com data ilegível no servidor, a deste aparelho. Os
  outros campos continuam somando (revisão da Fase 1: a leitura feita no outro aparelho se perdia
  quando os dois arquivavam). `arquivadaEm` acompanha `arquivada`: vem do lado cujo `arquivada`
  valeu, e se os dois arquivaram fica o carimbo do servidor. Se o resultado é o que o servidor já
  tem, nada é gravado.
- "Desfazer" (`desfazerNotificacoes`) grava `alteradaEm` e `versao` novos (o instante do desfazer),
  em vez de restaurar os antigos: na junção ele é a ação mais recente que é.
- Conferência depois do recibo (C4): `versao` e `alteradaEm` têm adaptador `gerado_servidor` em
  `usuarios.notificacoesPreferencias.*`; `lida`, `arquivada` e `arquivadaEm` continuam estritos.

Limites conhecidos:

- A junção do servidor (`integracao_mesclar_json_seguro`) não conhece a regra. Se o outro
  aparelho gravar a mesma notificação entre a preparação e o envio, o servidor responde `PT409`.
  Preparado de novo com leitura nova, o pedido fecha sem conflito; hoje isso acontece pela
  revisão, e passa a ser automático quando a nova junção depois de recusa valer para `usuarios`.
- A prova "preferência já presente" (`src/reconciliacao-preferencias.js`) não foi estendida: ela
  exige pedido com uma edição e uma operação, e a ação de notificação leva também o registro de
  auditoria.
- Desfazer uma ação restaura a entrada anterior, com a data antiga: numa disputa com outro
  aparelho no mesmo campo, vale a ação do outro aparelho.
- A regra usa o relógio dos aparelhos.

## Versão de regras

`VERSAO_REGRAS_CONFIRMACAO` passa de 2 para 3. Efeito único: o pedido que parou em conflito antes
de qualquer envio (`conflitoPreEnvio`) é preparado mais uma vez na abertura da fila, com o mesmo
pedido e o original intacto; se o conflito persistir, volta à revisão com o marcador 3 e não é
tentado de novo. Uma exclusão parada por mudança alheia sem relação passa a ser enviada sozinha
nessa abertura.
