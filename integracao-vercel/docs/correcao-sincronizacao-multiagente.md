# Correção das pendências de sincronização — contratos multiagente (24/11/2026)

Branch de integração: `correcao/sincronizacao-pendencias` (deploy Vercel desativado em ambos os `vercel.json`).
Branches filhas `correcao/sync-<agente>` nunca são enviadas ao remoto. Sem merge, deploy ou `apply_migration`
sem autorização explícita. A migration/PR 97 não é tocada.

## Evidência de partida (produção, somente leitura)

- 16 de 39 aparelhos ativos em 14 dias relataram pendências (pendente_local, LEITURA_DIVERGENTE, PT409, 23514,
  23P01, P0001, TRANSPORTE).
- 24 h: 1 erro em 361 chamadas de `integracao_gravar`; ~3.300 cargas completas da base (~40 requisições cada);
  páginas de 500 linhas com 1–2 s; 36 statement timeouts; erros 500 em leituras.
- Leituras lentas por avaliação de regras de acesso linha a linha (`metas` com ~18 milhões de idx_scan); tratadas em entrega de banco separada.

## Garantias que nenhum agente pode afrouxar

1. Um pedido (`id`) por intenção; reenvio nunca usa outra identidade.
2. Resultado desconhecido após envio só se resolve com `integracao_consultar_pedido` (JSON `null` explícito = ausência).
3. "Salvo"/confirmado exige recibo do servidor + releitura do efeito.
4. O original da intenção é preservado até estado terminal; nada limpa IndexedDB/localStorage/filas reais.
5. Recusa comprovada pelo servidor (status recebido) continua exigindo revisão.

## C1 — Categorias de falha e efeito no item

| Categoria | Gatilhos | Efeito no item |
| --- | --- | --- |
| `transitoria` | TRANSPORTE, Abort/Timeout, TypeError de rede, 408, 429, 500, 502, 503, 504 | Mantém/ajusta estado (`resultado_desconhecido`/`falha_transitoria`, ou `confirmado_aguardando_leitura` se há recibo). `falhas++`. `proximaTentativa = agora + max(retryAfter, min(300000, 1000·2^min(falhas,9))·(0,5–1))`. **Nunca** `MAX_SAFE_INTEGER`. Com `falhas >= 8` a UI mostra "atrasado", sem exigir revisão. |
| `sessao` | 401, PGRST301–303, SESSAO_EXPIRADA, SESSAO_AUSENTE, "JWT expired" | Estado e `falhas` inalterados; registra `erro` informativo; aborta a passagem atual (`executar`) sem reservar outros itens. Retomada após `integracao:sessao` com `estado:'valida'`. |
| `conflito` | PT409/409 recebido do servidor; conflito local confirmado | `bloqueado_conflito` (revisão), como hoje. |
| `validacao` | P0001 (exceto registro indisponível), 400/404/422, SQLSTATE 22*/23*, INTENCAO_SEM_OPERACOES | `bloqueado_validacao` (revisão), com mensagem de campo/regra quando conhecida. |
| `permissao` | 403, 42501 | `bloqueado_validacao` (revisão), como hoje. |
| `registro_indisponivel` | P0001 "Registro indisponível ou sem permissão" / registro apagado ou oculto | Novo: `bloqueado_validacao` com `erro.categoria='registro_indisponivel'`; UI oferece recriar ou descartar. |
| `leitura` | LEITURA_DIVERGENTE | Mantém regras atuais de releitura limitada; a edição continua visível enquanto aguarda (ver C4). |
| `armazenamento` | PERSISTENCIA_*, QuotaExceededError, InvalidStateError | Como hoje. |

Migração de itens antigos (ao abrir a fila, idempotente): item não terminal com `proximaTentativa === MAX_SAFE_INTEGER`
e `erro.categoria` em `transitoria`/`sessao` e sem recusa comprovada volta a ser elegível (`proximaTentativa = agora`),
mantendo `id`, `payload`, `recibo` e fase. Itens enviados continuam passando pela consulta de pedido.

## C2 — Estado de sessão (`src/dados-compartilhados.js`, dono A2)

- `estadoSessao(): 'valida'|'renovando'|'invalida'|'ausente'`.
- `temSessao()` retorna `true` somente em `'valida'` ou `'renovando'`.
- `invalidarSessao(motivo)`: estado `'invalida'`, mantém o usuário para relogin, aborta requisições em voo.
- Evento `window` `integracao:sessao` com `detail:{estado}` em toda mudança.
- `requisicao`: ao receber 401/PGRST301–303/"JWT expired" do servidor, renova **uma vez** e repete; se a renovação
  falhar com 400/401/403, chama `invalidarSessao` e lança `SESSAO_EXPIRADA`.
- Expiração calculada com margem de 120 s sobre `expires_in` (tolerância a relógio).
- A fila (A1) não reserva itens se `estadoSessao()` não for `'valida'`/`'renovando'`.

## C3 — Leitura por escopo (dono A3)

- `escopoDaIntencao(intencao, aliases) -> {[tabela]: {coluna, ids:string[]}} | null` em `src/leitura-intencoes.js`.
  `null` = leitura completa (intenção não mapeada ou mista desconhecida).
- `lerBase({escopo, anterior, ...})`: com escopo, lê só as linhas (`coluna=in.(...)`, em lotes) e devolve `anterior`
  com essas linhas substituídas e as ausentes removidas, por tabela/coluna. Sem `anterior` completo, faz leitura completa.
- Concorrência máxima de 6 tabelas simultâneas; falha de uma tabela repete só essa tabela (até 2 vezes, backoff).
- Teste de equivalência por módulo: projeção por escopo == projeção completa para os registros da intenção.
- Implementado (A3): escopo para `metas` (metas + responsáveis/checklist/comentários/histórico/arquivos por `meta_id`;
  `integracao_metas`/`integracao_complementos` por `registro_id`, incluindo filhos lidos na mesma passagem),
  `ordensServico`, `setoresMeta`, edição/cancelamento de `eventos` e `agendas`, `auditoria` e `notificacoes`.
  Lidos inteiros junto do escopo: perfis/contrato/diretório, `integracao_usuarios`, `integracao_arquivos` e, com Metas,
  `meta_setores`. Em fallback (grupos ou leitura completa): criação de evento/agenda (identidade do servidor/série),
  clientes/moradores, núcleos, planos, usuários, conversas, configurações sem id e qualquer mistura com esses módulos.
  CRM, ponto, semanal e marketing não passam por `lerBase`. O escopo só é usado com base completa lida há menos de
  10 min; com base antiga, uma intenção mapeada faz uma leitura completa. Leituras completas consecutivas da mesma
  passagem da fila são reutilizadas por até 5 s e invalidadas por qualquer envio ou aviso de outra aba.

## C4 — Comparação de confirmação (dono A4)

- `igualSemantico` permanece estrita.
- Novo registro `adaptadoresCampo` com entradas `{colecao, campo|caminho, tipo}`; tipos:
  `conjunto` (arrays escalares de ids, sem ordem), `nulo_vazio` (null/''/undefined equivalentes),
  `numero` (número e texto numérico canônico), `gerado_servidor` (ignorado na comparação).
- `igualCampo(colecao, caminho, a, b)` aplica o adaptador ou cai em `igualSemantico`.
- Financeiro continua usando a projeção existente; nenhum adaptador novo em campos monetários.
- A mesma regra de conjunto vale na conciliação de três versões (`concorrencia.js`).

## C5 — Retomada e espera (dono A1; UI liga eventos: A5)

- `diario.retomarTransitorias(motivo)`: torna elegíveis já os itens transitórios/sessão; não toca em revisão.
  Chamado em `online`, `focus`/`visibilitychange`, `integracao:sessao` válido e no tick de 120 s.
- `motivoEspera(item) -> null | {tipo:'dependencia', itemId, causaRaiz:{estado, categoria, codigo}}`.

## C6 — Criação idempotente (dono A5)

- Formulário de criação gera `idOperacao` ao abrir; novo salvamento com o mesmo id retoma a confirmação existente
  (`aguardar`/`esperar` já rejeitam duplicata) em vez de criar outro registro.
- Após o timeout de 45 s, a UI mostra "enviando em segundo plano" (não erro) enquanto o item não exigir revisão.

## Posse de arquivos

| Agente | Arquivos |
| --- | --- |
| A1 Fila | `fila-intencoes.js`, `estado-sincronizacao.js`, `conexao-rede.js`, `diario-compartilhado.js` |
| A2 Sessão/transporte | `transporte-rest.js`; bloco de sessão/`requisicao` de `dados-compartilhados.js`; login em `App.jsx` (~5900–5950) |
| A3 Leitura | `leitura-intencoes.js`; `lerBase`/`lerMoradoresMunicipio` de `dados-compartilhados.js`; `sincronizacao-clientes.js`; `carregar()` em `use-dados-compartilhados.js` |
| A4 Confirmação/conflitos | `confirmacao-mutacoes.js` (comparação), `igualdade-semantica.js`, `concorrencia.js`, `intencoes-edicao.js`, `diagnostico-validacao.js` |
| A5 UI | `PendenciasSincronizacao.jsx`, `AvisoSincronizacao.jsx`, timeout em `confirmacao-mutacoes.js` (após A4), formulários Metas/Clientes em `App.jsx`, handlers de eventos em `use-dados-compartilhados.js` |
| A6 Banco | entrega separada, fora desta PR |
| A7 QA | `tests/` |

Ordem de integração: A1 → A2 → A3 → A4 → A5; A6 em separado.

## Adendo — pendências já registradas nos aparelhos (24/11/2026)

Causas levantadas pelo diagnóstico agregado dos aparelhos e corrigidas nesta entrega:

- **Arquivos do Campo offline:** cada gravação do pacote criava uma versão do mesmo arquivo, todas na mesma
  unidade da fila; uma versão em conflito prendia as seguintes. Versões só-de-arquivo superadas e nunca enviadas
  (ou comprovadamente recusadas) passam a `substituido` com decisão `versao_de_arquivo_superada`, com os bytes
  preservados; só a mais recente é enviada. Vale também para itens já presos (migração idempotente). Uma versão
  da qual depende um pedido de dados que carrega o mesmo arquivo permanece na cadeia (sem espera circular).
- **Arquivo sem gravação necessária / já presente no servidor:** encerram como `dispensado` com prova, em vez de
  revisão. "Manter minha versão" usa o ponteiro do servidor exibido na prévia.
- **Regras por versão (`VERSAO_REGRAS_CONFIRMACAO`):** itens antigos com leitura divergente ganham uma nova
  comparação por versão de regras (sem reenvio); conflitos detectados antes do envio ganham uma nova preparação
  por versão; se persistirem, continuam em revisão.
- **Adaptador `instante`:** o mesmo instante em formatos diferentes não é conflito (etapas de núcleo, horários de
  evento e conclusão de checklist).
- **Corte local de notificações:** remoção nunca enviada conta como satisfeita na confirmação.
- **Validação antes de salvar:** sobreposição e reserva de agenda no evento, condições de venda e código do
  morador; mensagens de pendência indicam a regra recusada.

Pendente de decisão de produto: o pacote de Campo é um registro por conta; contas usadas em vários aparelhos
continuam gerando um conflito por aparelho a cada ciclo. Tornar o pacote por aparelho elimina a causa, mas
remove a restauração do pacote em outro aparelho.

## Adendo — pente fino, onda 1 de sincronização (25/11/2026)

- **C3, leitura periódica (SYNC-M5):** com o tempo real `conectado` e uma leitura completa iniciada depois da
  conexão atual, o tick de 120 s e a troca de janela não releem a base (`src/releitura-periodica.js`); rede de
  segurança de 7 min, abaixo dos 10 min de validade da base do escopo. A retomada da fila (C5) continua em todo
  tick/foco. Reconexão, avisos do tempo real e atualização manual não mudam.
- **C3, escopo de Clientes (SYNC-C1):** a edição de uma ficha **existente** passa a ter escopo (complemento legado
  por `registro_id`; as linhas da ficha continuam sendo relidas por `lerFichaCliente`). Criação e remoção de
  cliente, núcleos e misturas não mapeadas seguem em leitura completa.
- **Garantia 5 / C1 `conflito` (SYNC-M4, SYNC-C2) — alteração de contrato, explícita:** a recusa de conflito
  comprovada no **envio** (HTTP 409 / `PT409`, sem recibo) continua levando o item a `bloqueado_conflito`. Em
  seguida, para Metas e fichas de Clientes sem anexos, a fila faz **uma única** conciliação automática por
  campo (`podeConciliarRecusaAutomaticamente`, marcador durável `conciliacaoAutomatica` gravado antes da
  tentativa): consulta `integracao_consultar_pedido` do pedido recusado (só `null` explícito prossegue), relê
  pelo escopo e aplica a mesma conciliação por campo da preparação. Sem conflito de campo, o pedido recusado
  vira `substituido` (original preservado) e um novo pedido segue o caminho já existente de "manter minha
  versão" (`substituirId`); esse novo pedido nunca é conciliado de novo. Com conflito no mesmo campo, recibo
  encontrado, consulta inconclusiva ou qualquer falha, o item permanece em revisão como antes. Conflitos achados
  na preparação, validação, permissão e os demais módulos não mudam.

## Adendo — pente fino, onda 2 de sincronização (29/11/2026)

- **C3, aviso por registro (SYNC-M6, SYNC-C7, USO-M4):** a coluna `integracao_revisoes.registros` (preparada,
  **não aplicada**, em `supabase/migrations/20261130011141_tempo_real_por_registro.sql`) leva os
  ids alterados pela transação (até 50; `null` = desconhecido). Metas: o aparelho relê só as metas avisadas pelo
  escopo C3 (`escopoDasMetas`), com a mesma regra de base completa recente (10 min). Clientes: só a edição de ficha
  existente, sem troca de município, remessa, situação, vínculo ou arquivamento, leva id; o aparelho relê só as
  fichas abertas citadas (`lerFichaCliente`) e não marca os municípios como desatualizados. Qualquer outra tabela
  do módulo na mesma transação, falha ao identificar, criação/remoção de cliente ou cliente antigo sem a coluna:
  releitura do grupo como antes. A releitura de confirmação da fila não muda.

## Adendo — pente fino, onda 4 de sincronização (01/12/2026)

- **Unidades da fila, anexo de meta (SYNC-M3):** a intenção que só acrescenta anexos ainda não enviados a uma meta
  existente (e o registro "Arquivo enviado" no histórico) deixa a unidade `["metas",id]` e passa a ter unidade e
  recursos próprios, `anexo-meta:[metaId,anexoId]` (`src/anexos-metas-fila.js`). Ela continua depois das gravações
  de dados da meta já enfileiradas (`original.apos`, dependências capturadas na mesma transação do enfileiramento),
  mas comentários, checklist e as demais gravações seguintes da meta não esperam por ela. Uma gravação que muda o
  anexo (remoção) ou o cita fora da lista de anexos recebe o mesmo recurso e espera por ele. Criação de meta com
  anexo e o formulário que mistura dados e anexos continuam na unidade da meta, como antes. Garantias 1–5, a
  ordem entre gravações de dados da mesma meta e a releitura de confirmação não mudam.
- **C3, histórico de metas sob demanda (USO-M4):** com o diário, `lerBase` nunca lê `meta_historico` inteiro
  (`historicoSobDemanda`). No lugar da tabela inteira vêm as linhas de conclusão (`acao ilike *conclus*`, usadas
  pelas contagens de recusas) e o histórico inteiro, por `meta_id`, das metas listadas em `base._historicoMetas`
  (abertas neste aparelho, relidas por escopo ou pedidas pela fila; até 100, as mais recentes ficam). A meta
  aberta lê o próprio histórico (`lerHistoricoMetas`) e a janela mostra "Carregando histórico…" até ele chegar.
  A preparação, a releitura de confirmação e a prova de "já presente" da fila sempre leem o histórico inteiro das
  metas da intenção: por escopo (como antes) ou, na leitura completa e na de grupo sem marca, por
  `historicoMetas` (a leitura completa reaproveitada da mesma passagem só serve se já o tiver). Como o histórico
  só recebe linhas novas (BD-M8), a conciliação por id entre histórico parcial e inteiro não apaga nem reenvia
  linhas. A leitura incremental por grupo (BD-M8) não muda. Base salva antes desta versão, sem
  `_historicoMetas`, continua tratada como inteira.

## Adendo — pendências de 30/11/2026, Fase 0

- **Ordem e C5, item com recibo (PEND-02):** a gravação que já tem recibo (`confirmado_aguardando_leitura`) deixa de
  segurar as seguintes da mesma unidade e as que dependem dela quando a própria releitura terminou como
  `LEITURA_DIVERGENTE`, ou quando não lhe resta tentativa automática (parada por categoria que não é `transitoria`
  nem `sessao`). A regra é `reciboLiberaSeguintes` (`src/estado-sincronizacao.js`), usada por `reservar`,
  `motivoEspera`, pelo diagnóstico e pelo agrupamento da tela de Pendências. A seguinte é preparada com leitura
  nova (junção por campo contra o servidor) e enviada com a própria comparação do valor anterior; as identidades
  criadas pela anterior vêm do recibo dela. O item com recibo continua pendente, com o mesmo pedido, payload e
  recibo, e segue com a própria releitura: nada é confirmado sem ela (garantia 3 inalterada).
  Continua segurando: item sem recibo, em qualquer estado; e item com recibo cuja releitura ainda pode conferir
  sozinha (primeira leitura em curso, inclusive em outra aba; falha de rede ou de sessão; recibo local ainda não
  conferido no servidor). Motivo: se a seguinte gravasse o mesmo campo antes dessa leitura, ela nunca mais
  conferiria e viraria pendência sem saída.
  Limite conhecido: depois de liberada, uma seguinte que grave o mesmo campo (ou o mesmo arquivo) deixa a
  releitura da anterior sem como conferir; ela só fecha por "Reconhecer valores atuais".
- **Base de arquivo (PEND-02):** em `arquivosDaIntencao`, a gravação de arquivo com recibo tipado (o recibo traz a
  linha canônica daquela transação) que ainda aguarda leitura entra na cadeia de gravações próprias, e o pedido com
  recibo cujo escopo congelado exclui o arquivo não a rompe. Recibo antigo (só `aliases`) só vale depois da
  releitura, como antes. A comparação do valor anterior no servidor continua recusando ponteiro gravado por outro.
