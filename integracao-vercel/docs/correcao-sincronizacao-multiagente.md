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
3. "Salvo"/confirmado exige recibo do servidor. **PEND-21 (decisão D2, 03/12):** o recibo tipado
   (`protocoloRecibo:1`) do mesmo pedido, válido para todas as operações, já é o comprovante; a releitura
   seguinte só atualiza a tela e um valor mais novo ou canônico nela não segura o item
   (`reciboComprovaGravacao`, `src/recibo-operacoes.js`). Recibo antigo (sem `protocoloRecibo`) continua
   exigindo a releitura do efeito, campo a campo.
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
| `leitura` | LEITURA_DIVERGENTE | Com recibo e as imagens de comparação (PEND-04): **nunca** `MAX_SAFE_INTEGER` e nunca revisão; só a leitura é repetida, com espera `1000·2^divergencias·(0,5–1)` até 30 min e depois a cada 6 h (`divergencias` conta só as leituras divergentes deste recibo, não `falhas`, que soma rede, sessão e versão desde a criação do item), antecipada por aviso do tempo real do mesmo grupo, foco e reconexão (piso de 5 min após a última comparação). A tela mostra "Gravado; conferindo". Sem recibo ou sem as imagens, mantém a releitura limitada anterior. A edição continua visível enquanto aguarda (ver C4). |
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
- **Regras por versão (`VERSAO_REGRAS_CONFIRMACAO`):** conflitos detectados antes do envio ganham uma nova
  preparação por versão; se persistirem, continuam em revisão. Itens antigos com leitura divergente parados por
  versão anterior são reabertos sem limite por versão (PEND-04, sem reenvio) e seguem a espera longa da
  categoria `leitura` (C1).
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
  **Alterado pelo PEND-11 (01/12/2026):** todos os módulos, até 3 tentativas com espera, e nova preparação do
  conflito pré-envio por sinal do servidor. Regra vigente em `docs/pend11-juncao-automatica-20261201.md`.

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

## Adendo — Fase 0 das pendências, PEND-06 (30/11/2026)

- **C5, agenda da próxima passagem:** ao fim de cada passagem o hook pergunta a `atrasoProximaPassagem`
  (`src/agenda-passagem.js`) quando voltar, em vez de repetir a cada 3 s enquanto existisse item não bloqueado.
  Só agenda o item que pode andar sozinho, no vencimento dele (`proximaTentativa` ou fim da reserva), com piso
  de 3 s. Item que espera outro (`motivoEspera`) não agenda nada: é atendido pela passagem que muda o estado da
  raiz (revisão, suporte, aviso de outra aba, foco, reconexão, sessão válida) ou pelo tick de 120 s. As
  garantias 1 a 5 e o recuo de C1 não mudam. A espera vem de `motivoEspera`: quem mudar a regra em `reservar`
  muda as duas juntas, senão um item liberado na fila fica sem agenda própria.
- **Consequência conhecida:** a prova periódica de conflito "já está no servidor" (a cada 120 s) deixa de pegar
  carona no relógio de 3 s quando há dependentes e passa a depender do tick de 120 s, como já acontecia com um
  conflito sem dependentes.

## Adendo — Fase 1 das pendências, PEND-10, passo imediato (01/12/2026)

Auditoria: `docs/auditoria-pendencias-20261130/A-fila.md`, seção 2 e achado 6. Regra em
`src/liberacao-dependentes.js`; casos em `tests/pend-10-dependente-liberado.test.js`. Fica junto do PEND-06
porque muda a mesma espera (C5).

- **Antes:** a espera era transitiva. Com A recusada, B (edita o registro de A e mais outro, na mesma gravação)
  esperava A, e C (edita só o outro registro) esperava B, sem prazo.
- **Agora — alteração explícita da ordem:** um item passa à frente de outro que o segura quando, ao mesmo tempo:
  1. o que segura nunca saiu do aparelho (`pendente_local`, sem carga fixada, sem envio, sem recibo, fora de
     reserva) e tudo o que o segura, direta ou indiretamente, é recusa comprovada sem recibo (`bloqueado_*` com
     `erro.rejeicaoConfirmada===true`, sem recibo, fora de reserva: nada foi gravado) ou outro item nessa mesma
     situação;
  2. os dois são edições comuns de registros que já existem: preparadas contra leitura nova, sem operações
     fixas, sem anexo, sem dependência explícita, sem `apos`, e nenhum cita identidade que o outro criaria;
  3. em cada registro que os dois editam, as edições não se cruzam: a junção por campo da preparação
     (`conciliarEdicoes`) dá o mesmo resultado nas duas ordens, sem conflito (`edicoesComutam`).
- **Continua esperando:** quem divide registro, arquivo ou identidade criada com a própria recusa (ela é
  dependência direta e nunca é ultrapassada); quem regrava ou desfaz um campo do item à frente; qualquer cadeia
  que passe por resultado desconhecido, item em envio ou em reserva, recusa não comprovada, item com recibo ou
  dependência ausente; item com anexo, coleção sem identidade de registro, criação ou remoção de registro; e
  listas com identidade (checklist, comentários) em que os dois acrescentam itens, porque a ordem final muda.
- **Ordem entre gravações do mesmo registro:** passa a ser garantida por campo nesses casos. Quando as edições
  não se cruzam, a ordem de chegada ao servidor pode inverter e o resultado final é o mesmo; quando se cruzam,
  a ordem de criação continua valendo. Garantias 1 a 5 não mudam: nenhum pedido novo, nenhum reenvio, nenhuma
  composição, original intacto.
- **Registro no item (`ultrapassados`, campo novo e opcional):** ids dos itens à frente dos quais ele passou,
  gravado na mesma transação da reserva. Com a carga já fixada, o item não volta a esperar por eles (vale
  também para o substituto de um deles); e eles, enquanto não saírem do aparelho, esperam o resultado dele,
  salvo recusa comprovada: dois pedidos do mesmo registro não ficam em curso ao mesmo tempo. Item gravado por
  versão anterior, sem o campo, segue a regra de sempre.
- **Onde vale:** `reservar`, `motivoEspera` (agora recebe o relógio; a agenda do PEND-06 passa a marcar passagem
  para o item liberado), o diagnóstico (`pronto_para_verificacao` e `dependencia`; nenhum motivo novo, os
  validadores do banco não mudam) e o agrupamento por causa da tela de Pendências.
- **Limites conhecidos:** só destrava cadeia que passa por uma gravação de vários registros; a divisão em um
  pedido por registro é da onda 3. Uma aba ainda aberta na versão anterior ignora `ultrapassados`: nela o item
  que passou à frente volta a esperar e o ultrapassado pode sair ao lado dele; o pior caso é um conflito
  `PT409` comprovado no envio, nunca gravação perdida (a comparação do valor anterior continua no servidor).

## Adendo — pendências de 30/11/2026, Fase 0: classificação de erros (PEND-07)

Auditoria em `docs/auditoria-pendencias-20261130/` (`A-fila.md` seção 4 e achado 7; `B-validacao.md` L10, L11 e L13).
Tabela inteira, um caso por linha, em `tests/pend07-classificacao-erros.test.js`.

- **C1 `validacao`, classe 23 pelo SQLSTATE:** `23503` e `23505` chegam do PostgREST com HTTP 409 e eram
  classificados como `conflito` (revisão de três versões sem campo para escolher). A classe 23 inteira passa a
  ser decidida pelo SQLSTATE antes do status: `bloqueado_validacao`, em revisão. `PT409` e 409 sem código
  continuam `conflito`.
- **C1 `versao` (categoria nova) — alteração da garantia 5, explícita:** coluna, função ou tabela ausente
  (`42703`, `42P01`, `PGRST202`, `PGRST204`, `PGRST205`, e `42883` só quando o texto do servidor diz que uma
  função não existe) é o cliente e o banco em versões diferentes, não uma recusa do pedido. `42883` de operador
  ("operator does not exist", "could not identify an equality operator") depende do dado enviado e continua
  sendo recusa (`validacao`, em revisão). Na falha de versão, mesmo com status recebido, o item **não** vai
  para revisão: fica em
  `pendente_local`, `resultado_desconhecido` ou `confirmado_aguardando_leitura` (conforme já tenha payload ou
  recibo), com `erro.categoria='versao'`, `erro.versaoCliente` e nova tentativa (contada em `falhasVersao`, não em `falhas`) em 1, 2, 4, 8, 16 e depois a
  cada 30 min. `retomarTransitorias` (foco, reconexão, sessão, tick) não encurta essa espera. Ao abrir a fila
  em outra versão do aplicativo (`VERSAO_CLIENTE`), o item volta na hora; o que um cliente anterior deixou em
  `bloqueado_validacao` por esses códigos é rearmado uma única vez. Garantias 1 a 4 não mudam: mesmo pedido,
  consulta de `integracao_consultar_pedido` antes de qualquer reenvio, original preservado, e o pedido seguinte
  da mesma unidade continua esperando. A pausa é do item (e de quem depende dele), não da fila inteira: toda
  espera fica em `proximaTentativa`, visível para quem agenda as passagens.
  **Saída da pausa:** o pedido sem recibo que recebe o mesmo código de versão por `LIMITE_PAUSA_VERSAO_MS`
  (3 dias, contados em `versaoDesde`; falha de rede no meio não recomeça a contagem) volta para
  `bloqueado_validacao` com `erro.versaoEsgotada` e a `rejeicaoConfirmada` que teria antes desta categoria: pode
  ser refeito ou descartado pela prévia e deixa de segurar o registro para sempre. Não é reaberto no mesmo
  build; outro build do aplicativo tenta mais uma vez (com a consulta do pedido antes) e, com a mesma falha,
  volta direto à revisão. Gravação que já tem recibo não sai da pausa por esse limite.
- **C1 `transitoria`, teto do tempo-limite do banco:** `57014` e `55P03` respondidos no envio, repetidos 5 vezes
  ao longo de 10 min ou mais (mesmos contadores do 500 determinístico), marcam `erro.tempoLimiteRepetido`. O item
  continua `resultado_desconhecido`, sem revisão, com uma tentativa por hora que `retomarTransitorias` não
  adianta. A retomada pela tela (`retomar`) zera o teto. O 500 determinístico continua indo para revisão.
- **Relato dos aparelhos:** códigos locais têm apelido de 5 caracteres (lista em
  `src/diagnostico-sincronizacao.js`), `PGRSTnnn` vira `PGnnn`, o teto do tempo-limite é `TLREP` e o rascunho do
  protocolo 1 importado como rejeitado (único `bloqueado_validacao` sem `erro`) é `LEGAD`, com orientação
  própria. Nenhum estado nem motivo de espera novo: os validadores do banco não mudam por isso.

  | Código no relato | Código guardado no item | O que é |
  | --- | --- | --- |
  | `SVINC` | `CLIENTE_SEM_VINCULO_CANONICO` | ficha sem vínculo confirmado com o cliente no servidor |
  | `SEMOP` | `INTENCAO_SEM_OPERACOES` | a preparação não gerou nenhuma operação de gravação |
  | `LOCSV` | `CADASTRO_LOCAL_SEM_VINCULO` | registro criado só no aparelho, sem identidade no banco |
  | `MUNNE` | `MUNICIPIO_NAO_ENCONTRADO` | município da alteração não existe mais |
  | `EDINV` | `EDICAO_LOCAL_INVALIDA` | edição que o ERP não aceita por esta via (conversas, mensagens) |
  | `RECIN` / `RECIV` | `RECIBO_INCONCLUSIVO` / `RECIBO_INVALIDO` | consulta do recibo sem resposta útil / recibo que não cobre as operações |
  | `CAMLI` / `CAMDP` | `CAMPO_COPIA_LEITURA_INCONCLUSIVA` / `CAMPO_COPIA_COM_DEPENDENTES` | cópia do pacote de Campo que não pôde ser encerrada |
  | `REVNE` | `REVISAO_NECESSARIA` | o item mudou durante uma verificação |
  | `CLIND` / `CARAL` | `CLIENTE_INDISPONIVEL` / `CARGA_ALTERADA` | leitura de cliente negada ou alterada no meio da carga |
  | `STORD` / `STOUP` | `STORAGE_READ` / `STORAGE_UPLOAD` | leitura ou envio de arquivo recusado pelo armazenamento |
  | `PGnnn` | `PGRSTnnn` | código do PostgREST (por exemplo `PG202`, função ausente) |
  | `TLREP` | `57014` ou `55P03` com `tempoLimiteRepetido` | tempo-limite do banco repetido, no teto de uma tentativa por hora |
  | `LEGAD` | (sem erro guardado) | rascunho do protocolo 1 importado como rejeitado |
- **Módulo `notificacoes`:** continua relatado como `outros`. O SQL que o inclui no validador foi aplicado em
  30/11/2026 (`supabase/migrations/20261130232806_diagnostico_modulo_notificacoes.sql`);
  a lista do cliente muda numa versão seguinte do aplicativo.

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

## Adendo — Fase 0 das pendências, frentes juntas (30/11/2026)

Casos em `tests/fase0-integracao.test.js`.

- **Espera longa e agenda (PEND-04 com PEND-06):** a conferência da leitura divergente com recibo não tem
  tratamento próprio no fim da passagem. A agenda (`atrasoProximaPassagem`) marca uma única passagem para o
  vencimento dela, seja 2 s ou 6 h; não existe mais relógio de 3 s para manter fora.
- **Recibo e espera longa (PEND-02 com PEND-04):** `leituraDivergenteComRecibo` implica `reciboLiberaSeguintes`
  (a categoria `leitura` só existe com o código `LEITURA_DIVERGENTE`), então o item "Gravado; conferindo" nunca
  segura as seguintes. Se uma conferência posterior cair por rede ou sessão, o erro deixa de ser de leitura e o
  item volta a segurar as seguintes até a próxima leitura (recuo de até 5 min); não pede ação de ninguém.
  Na tela (`materializar`, contrato C4), a edição desse item continua sobreposta à leitura do servidor só até
  uma gravação posterior do mesmo registro ser comprovada (confirmada, ou encerrada como já presente): daí em
  diante vale a leitura do servidor para aquele registro. Sem isso, desfazer um campo depois de uma gravação que
  segue conferindo trazia o valor antigo de volta à tela (servidor igual à base da edição pendente).
- **Recibo local de lote vazio (PEND-03 com PEND-02 e PEND-04):** não entra na espera longa (o lote vazio fica
  fora de `leituraDivergenteComRecibo`) e continua em revisão até ser encerrado pela consulta do pedido. As
  seguintes da mesma unidade não esperam por esse encerramento.
- **Rearme do status do CRM (PEND-01):** `VERSAO_REGRAS_STATUS_CRM` (`src/estado-sincronizacao.js`) é a versão
  do rearme do pedido recusado por `integracao_crm_cards_status_check`: na abertura da fila, mesmo pedido, com a
  consulta do recibo antes. A ordem de publicação não importa: se o servidor recusar de novo com a mesma regra
  (o SQL do espelho tolerante ainda não entrou), `registrarFalha` devolve o rearme, o pedido volta à revisão e a
  abertura seguinte da fila tenta mais uma vez (no máximo um reenvio por abertura, sem laço). Qualquer outra
  recusa gasta o rearme, e o pedido só volta a ser tentado sozinho se a constante subir. O mesmo rearme alcança
  as outras duas recusas do espelho, que chegam sem nome de regra e são reconhecidas pelo payload que muda o
  status de uma ficha existente: `23502` (status vazio) e `P0001` (quem edita a ficha sem acesso ao CRM). A
  recusa `23502` do status do cartão devolve o rearme como a `23514`. A `P0001` "Status comercial exige
  permissão no CRM…" só devolve durante `JANELA_REARME_P0001_MS` (7 dias) a contar do primeiro rearme, porque o
  espelho tolerante continua respondendo assim a quem tem CRM mas não pode editar o cartão.
- **Versão do aplicativo (PEND-05 com PEND-07):** `VERSAO_CLIENTE` é o identificador de cada build. A pausa por
  falha de versão guarda esse valor e retoma ao abrir a fila em outro build. Item em pausa, em conferência,
  rearmado ou aguardando encerramento é pendência: com qualquer um deles o aparelho não recarrega sozinho, só
  mostra o aviso com "Atualizar agora". O botão aceita o que já está gravado no aparelho,
  inclusive arquivo aguardando envio (foto ou pacote do Campo sem rede, arquivo em conflito): o ponto seguro
  só exige que a fila de arquivos guardada (`integracao-fila-arquivos-<conta>`) seja exatamente a que está em
  memória (`arquivosPendentesGravados`). A recarga automática continua exigindo fila encerrada e nenhum arquivo
  pendente. A versão publicada só vale, para o aviso e para a recarga, quando duas leituras seguidas de
  `/version.json` trazem a mesma: o service worker instalado antes desta publicação responde esse arquivo com a
  cópia da checagem anterior até todas as abas fecharem, e uma leitura isolada fazia o aparelho recarregar
  sozinho sem haver versão nova. O custo é um tique (120 s) a mais para perceber a publicação.

## Adendo — Fase 1 das pendências, onda 1: frentes juntas (01/12/2026)

Regra de cada frente: adendo do PEND-10 acima (junto do PEND-06), `docs/pend11-exclusao-e-preferencias-20261201.md`
(PEND-11) e `docs/auditoria-pendencias-20261130/fase1-pend12-fila.md` (PEND-12). Casos das frentes juntas em
`tests/fase0-integracao.test.js`, itens (e), (f) e (g). Garantias 1 a 5 não mudam; nada aqui cria envio ou reenvio.

- **Campos novos gravados na fila** (todos opcionais; item sem eles segue a regra de sempre e o cliente
  publicado os ignora):
  - `ultrapassados` (PEND-10), no item: ids dos itens à frente dos quais ele passou. Gravado por `reservar`,
    na transação da reserva, só enquanto o item não tem carga; a cada nova reserva sem carga é recalculado ou
    removido. Com a carga fixada não muda mais.
  - `baseDescartadaReavaliada` (PEND-12), no item: `true` depois da nova preparação sobre a base de um pedido
    descartado.
  - `decisao` do item encerrado pelas saídas novas (PEND-12): `{tipo:'manter_remoto', em, saida, prova,
    estadoAnterior}` e, no arquivamento, `copiaBaixada` e `diasLimite`. O descarte pela prévia continua
    gravando só `{tipo, em}`; os dois valem como "descartado sem gravar" (`descartadaSemGravar`).
  - `decisao` no registro de `originais` (PEND-12): `{tipo:'legado_dispensado_apos_copia', em, copiaBaixada}`.
    O texto do rascunho antigo continua guardado e exportável.
- **Marcadores e tetos:**
  - `VERSAO_REGRAS_CONFIRMACAO` vale 3 (PEND-11): uma nova preparação, na abertura da fila, para cada conflito
    achado antes de qualquer envio; o item guarda `conflitoRegrasVersao`.
  - `baseDescartadaReavaliada`: uma nova preparação para o conflito pré-envio feito em cima de um pedido
    descartado. Quando as duas regras valem para o mesmo item na mesma abertura, é uma preparação só: a da
    versão das regras grava também este marcador. Descarte feito depois ainda dá direito a uma reavaliação.
  - `DIAS_ARQUIVAR_COM_COPIA` vale 15, decisão F1-B do dono em 01/12/2026 (`src/saidas-pendencias.js`, único lugar), contados de `criadoEm`. Número
    escolhido sem decisão do dono (pergunta F1-B).
  - PEND-10 não tem contador: só muda quem pode ser reservado. Quem altera a espera muda juntos `reservar`,
    `motivoEspera`, o diagnóstico e a tela, todos por `liberacaoDependentes`.
- **Liberação com descarte (PEND-10 com PEND-12):** descartada a raiz recusada, quem esperava por ela sai com
  leitura nova e não leva o valor recusado. Se quem passou à frente ainda está em curso, o ultrapassado espera
  o resultado dele. Quem passou à frente e ficou com resultado desconhecido não aceita descarte, e o
  arquivamento dele depende do `null` da consulta do pedido, como qualquer outro. Descartado o item do meio
  (nunca enviado, sem rede), o seguinte deixa de esperar e não leva o valor descartado.
- **`motivoEspera(item, itens, agora)`:** a espera passou a depender de quem está em reserva. Sem o terceiro
  argumento vale `Date.now()`; teste com relógio simulado sempre informa o relógio.
- **Fila fictícia de referência:** `tests/fixtures/fila-ficticia-fase1.json` é o formato do commit `f0ef086`,
  o que os aparelhos têm. Não regenerar com `src/` alterado (`gerar-fila-ficticia.mjs --conferir` já acusa
  diferença com o código desta onda, como esperado). Mudança no que a fila faz ao abrir entra em
  `MUDANCAS_AO_ABRIR` (`tests/fila-ficticia-fase1.test.js`), com o motivo. Hoje são três: o rearme do status do
  CRM (PEND-01), a fusão das versões do pacote de Campo e a nova preparação do conflito pré-envio (PEND-11).
- **Sem saída pela fila, por enquanto:** item com recibo, item em reserva, pedido que leva arquivo
  (`intencao.arquivos` ou `preparado.sent`) e resultado desconhecido com menos de 15 dias. A lista por item da
  fila fictícia está no caso (g). O anexo de meta ainda não preparado (SYNC-M3) não leva arquivo na intenção
  (os bytes ficam no armazenamento local, sob a `chave` do anexo) e por isso aceita o descarte de "nunca
  enviado", ao contrário do que a frente 4 relatou. Depois de encerrado, a cópia de recuperação deixa de reunir
  esses bytes (`recuperarAnexosMetas` pula item encerrado). Fica para a revisão decidir se esse item entra na
  regra de "leva arquivo".

## Adendo — Fase 1 das pendências, PEND-09 (fila): composição (01/12/2026)

Regra completa em `docs/auditoria-pendencias-20261130/fase1-pend09-composicao.md`; código em
`src/composicao-intencoes.js`; casos em `tests/pend09-composicao.test.js`.

- **Garantia 5 — alteração de contrato, explícita:** a recusa comprovada continua em revisão enquanto não houver
  edição mais nova do mesmo registro. Havendo, a edição mais nova é composta com as anteriores do mesmo registro
  que o servidor nunca aceitou (nunca saíram do aparelho, ou recusadas com prova e sem recibo) num pedido novo,
  que é enviado sem revisão. Garantias 1 a 4 não mudam: identidade nova para o pedido novo, nenhum composto é
  reenviado, e pedido que já saiu do aparelho só é arquivado depois do `null` explícito de
  `integracao_consultar_pedido`.
- **Não compõe:** recibo, resultado desconhecido, nova tentativa de envio marcada, recusa não comprovada, reserva,
  outro registro, gravação de vários registros, rascunho antigo, ficha em retomada de vínculo, nem por cima de um
  pedido vivo do mesmo registro que não entra.
- **Onde:** na passagem do diário (`comporRecusas`), antes de enviar. No enfileiramento só quando pedido
  (`compor:true`) e só com anteriores que nunca saíram do aparelho; o hook não pede. A abertura da fila não compõe.
- **Campos novos, opcionais:** `original.compoe` no pedido novo; `decisao.tipo` `composta_em_pedido_novo` (com
  `por`, `prova`, `estadoAnterior`) nos arquivados e `composicao_sem_mudanca` na edição encerrada sem envio.
  Quem esperava um composto passa a esperar o pedido novo por `substituidaPor`.
- **Sem laço:** os compostos ficam terminais; o pedido novo recusado de novo fica em revisão. Pausa de 1 minuto
  depois de uma consulta sem resposta (número escolhido sem decisão do dono).

## Adendo — Fase 1 das pendências, PEND-09 (tela e reenvio): "Corrigir e reenviar" e reenvio por build (01/12/2026)

Regra completa em `docs/auditoria-pendencias-20261130/fase1-pend09-tela-reenvio.md`; código em
`src/estado-sincronizacao.js` (`podeReenviarPorVersao`), `src/fila-intencoes.js` (abertura da fila e
`registrarFalha`) e `src/correcao-pendencia.js`; casos em `tests/pend09-reenvio-versao.test.js`,
`tests/pend09-corrigir-reenviar.test.js` e `tests/diario-corrigir-reenviar.browser.cjs`.

- **Garantia 5 — segunda alteração, explícita:** a recusa comprovada no envio, sem recibo, deixa de esperar só
  pela revisão: a cada build novo do aplicativo ganha uma nova tentativa do mesmo pedido (mesmo id e carga), com a
  consulta do pedido antes, até 5 builds por item; depois, só pela tela. Garantias 1 a 4 não mudam.
- **Marcador:** `reenvioVersao` `{versao, reenvios, em}`. `registrarFalha` grava o build de cada recusa
  comprovada; a abertura num build diferente rearma e soma um. Item gravado pelo código anterior não tem marcador
  e ganha a tentativa na primeira abertura do código novo.
- **Um caminho por build:** não alcança o que o PEND-01 (espelho do status do CRM) ou o PEND-07 (pausa por versão)
  reenviam, conflito PT409 (junção automática do PEND-11), recusa na preparação, pedido nunca enviado, rascunho
  antigo, ficha em retomada de vínculo, recusa de permissão (42501) ou de registro indisponível (um build novo não
  muda isso), nem recusa com correção do mesmo registro esperando composição.
- **Tela:** a prévia de uma recusa de validação de um registro com formulário oferece "Corrigir e reenviar" em
  destaque; salvar a correção aciona a composição. "Confirmar retomada" continua, sem destaque.

## Adendo — Fase 1, onda 2 (01/12/2026)

Frentes 5 (composição, PEND-09), 7 (junção automática, PEND-11) e 6 (reenvio por build, PEND-09) juntas.
Regras de cada uma nos adendos acima e em `docs/pend11-juncao-automatica-20261201.md`; interações em
`tests/fase0-integracao.test.js`, itens (h) a (l). Fila já gravada: a abertura do código novo só muda o que o
reenvio por build alcança (registrado em `MUDANCAS_AO_ABRIR`); composição e junção acontecem na passagem.

- **Campos novos gravados nos itens** (todos opcionais; item sem eles segue a regra de sempre):
  - `original.compoe` (ids, em ordem) no pedido novo da composição. Ele não leva `original.substitui`.
  - `decisao` `{tipo:'composta_em_pedido_novo', por, prova, estadoAnterior}` em cada composto arquivado
    (`substituido`, com `substituidaPor`); `{tipo:'composicao_sem_mudanca', compoe, estadoAnterior}` na edição
    encerrada sem envio; `{tipo:'ja_presente_no_servidor', origem:'conciliacao_automatica', estadoAnterior}` no
    item que a junção encerrou sem nada a gravar.
  - `conciliacaoAutomatica` `{em, tentativas, de}`: gravado antes de cada tentativa de junção depois de PT409 no
    envio; o pedido novo da junção herda a contagem, com `de` = pedido substituído. Marcador antigo `{em}` vale 1.
  - `conflitoReavaliacoes`: quantas vezes o conflito achado na preparação foi preparado de novo por sinal do
    servidor (tempo real do grupo, reconexão, foco).
  - `reenvioVersao` `{versao, reenvios, em}`: `registrarFalha` grava `versao` (o build) em toda recusa
    comprovada de validação; a abertura em outro build soma `reenvios` e volta o item a resultado desconhecido.
- **Tetos:** junção, 3 tentativas por cadeia, esperas de 0, 1 e 5 min (`LIMITE_CONCILIACOES_AUTOMATICAS`,
  `ESPERAS_CONCILIACAO_MS`); reavaliação do conflito da preparação, 5 por item, piso de 5 min dobrando
  (`LIMITE_REAVALIACOES_CONFLITO`, `PISO_REAVALIACAO_CONFLITO_MS`); reenvio por build, 5 por item
  (`LIMITE_REENVIOS_VERSAO`); composição sem teto numérico: cada uma arquiva o que compôs e só uma nova edição do
  usuário produz outra. Consulta do pedido para compor: uma por pedido e por abertura, pausa de 1 min sem resposta.
- **Quem reenvia o quê, um caminho só:** a abertura da fila aplica, nesta ordem e com `continue`, a pausa por
  versão (PEND-07), o rearme do espelho do CRM (PEND-01) e o reenvio por build; este exclui os dois anteriores,
  PT409 e categoria conflito, e qualquer recusa com correção do mesmo registro esperando composição (a composição
  tem preferência). Na passagem: primeiro a composição (`comporRecusas`), depois os envios, por fim a junção
  (`conciliarRecusas`). A junção só pega `bloqueado_conflito` PT409 do envio; a composição só arquiva com o
  `null` da consulta. Nenhum dos três reenvia pedido com recibo ou com resultado desconhecido.
- **Decisão da integração — pedido composto e junção:** o pedido composto nasce sem `conciliacaoAutomatica` e não
  herda as tentativas da recusada (a cadeia recomeça porque traz uma edição nova do usuário); o PT409 dele é
  juntado como o de qualquer pedido (caso (j)). Conflito real no mesmo campo continua em revisão.
- **Contagens por item, não por cadeia:** o pedido novo da junção ou da composição começa sem `reenvioVersao`.
  Não há laço (cada reenvio exige um build novo; cada pedido novo exige junção, limitada a 3, ou edição do usuário).
- **Limite conhecido:** o pedido novo da junção não leva `original.compoe`; se ele substituir um pedido composto
  e voltar à revisão, a confirmação do descarte não diz que ele junta várias gravações (os originais continuam na
  cópia exportada).

## Adendo — Fase 1, onda 3 (01/12/2026)

Frentes 8 (um pedido por registro, PEND-10 completo) e 9 (toda pendência com ação, PEND-12 tela) juntas, sem
conflito de merge. Lista dos grupos atômicos em `docs/auditoria-pendencias-20261130/fase1-gravacoes-varios-registros.md`;
regras em `src/divisao-intencoes.js` e `src/acoes-pendencias.js`; interações em `tests/fase0-integracao.test.js`,
itens (m) a (p). Garantias 1 a 4 não mudam. A garantia de "tudo ou nada" entre registros diferentes passa a valer só
dentro dos grupos G1 a G4 (resposta F1-A do dono).

- **Divisão, só no enfileiramento de gravação nova** (`diario.adicionar`, inclusive a diferença da abertura e o
  rascunho antigo): uma parte por registro, com a linha de auditoria no pedido do primeiro registro da gravação (G1;
  a tela mantém cada registro com pendência no seu lugar da lista, `aplicarIntencao`, para essa escolha não depender
  das pendências; não é necessariamente a primeira parte a sair, e o "Salvo" confere os registros dela), quem cita
  o mesmo arquivo junto com o arquivo (G2) e ficha com núcleo num pedido só (G3/G4). O aviso (`notificacoes`) vai
  por último, num pedido próprio. Não dividem: tentativa congelada do rascunho antigo, `substituirId`,
  `retomadaRemota` e chamada com `opcoes.edicoes`. Item já gravado nos aparelhos nunca é dividido.
- **Campos novos gravados nos itens** (opcionais; item sem eles segue a regra de antes):
  - `original.divisao` `{gravacao, parte, partes, origens?}` em cada parte; `gravacao` é o id da primeira parte;
    `origens` (ids dos cadastros da gravação) no aviso, que também os declara em `dependencias`; e na parte que
    cita, em qualquer campo de texto (por exemplo `tipos` da regra da IA), um cadastro criado por outra parte da
    mesma gravação (item 16: tipo de documento novo antes da regra): `origens` e `dependencias` são as partes que
    criam esse cadastro.
  - `decisao` `{tipo:'aviso_sem_cadastro_gravado', em, origem, estadoAnterior}` no aviso encerrado como
    `dispensado` porque um cadastro de origem (seguindo `substituidaPor`) terminou sem gravar. Só vale para aviso que
    nunca saiu do aparelho e não está em reserva; é feito por `reservar`, na transação da reserva. Origem confirmada,
    com recibo ou já presente no servidor libera o aviso. O original continua guardado e exportável. A parte que
    cita um cadastro criado por outra parte é encerrada pela mesma regra, com `tipo:'parte_sem_cadastro_gravado'`.
  - Parte do rascunho antigo: id calculado do conteúdo (`idDaParte`, nunca o id da gravação inteira), para a
    reimportação a cada abertura não duplicar.
- **Marcadores e tetos:** nenhum novo. A divisão não cria tentativa automática; o encerramento do aviso é terminal
  e acontece uma vez. Lote de recusas iguais só com 2 ou mais (mesmo módulo, código, categoria e regra ou restrição conhecida; recusa sem regra nem restrição identificada fica fora do lote).
- **Com as outras frentes:** parte de um registro só tem `registroUnico` e entra na composição e em "Corrigir e
  reenviar"; grupo G2/G3/G4 e aviso não (o aviso tem dependência declarada, então também não passa à frente pela
  liberação do PEND-10). Reenvio por build e pausa por versão valem por parte, cada uma por um caminho só (item (p)).
  A composição sem mudança encerra também o aviso da gravação recusada.
- **Tela (frente 9), o que toca a fila:** nenhuma saída nova na fila; os botões usam as de onda 1 (descartar,
  arquivar com cópia, dispensar rascunho antigo), sempre com a prova da fila. O anexo de meta ainda não enviado
  (`levaAnexoMetaLocal`) passa a contar como "leva arquivo": fica fora do descarte e do arquivamento. "Enviar agora"
  é a passagem da fila inteira (`flush`), não o envio de um item. A composição sem mudança conclui a espera do
  formulário na hora (`concluirSemEnvio`), sem envio.
- **"Salvo" do formulário:** numa gravação dividida confere só os registros do pedido que leva a linha de auditoria;
  o que for recusado nas outras partes aparece em Pendências.
- **Recarga:** nenhuma dessas regras chama a recarga; com edição aberta o verificador de versão só avisa (item (o)).

## Adendo — Fase 2, onda 1 (02/12/2026)

Frentes 1 (PEND-13, validadores), 2 (PEND-14, contrato app × banco) e 3 (PEND-15, recusa com identidade) juntas,
sem conflito de merge. Interações em `tests/fase0-integracao.test.js`, itens (q) a (s). Garantias 1 a 4 não mudam.

- **Registro único de validadores** (`src/validadores.js`): funções puras por coleção da fila (`VALIDADORES`), cada
  problema `{campo, regra, mensagem}`. Validação nova na tela entra aqui, com a chave em `REGRAS_VALIDADORES` (sem ela
  o diagnóstico descarta a regra) e teste que passa e que recusa. Em registro existente só o campo alterado nesta
  gravação é conferido: valor antigo já gravado nunca impede outra alteração.
- **Barreira só na gravação da tela:** `diario.adicionar(antes, depois, arquivos, {validar:true})`, passado apenas
  pelo `mutate` do hook, lança `VALIDACAO_LOCAL` de forma síncrona, antes de guardar ou dividir; o hook devolve a tela
  ao valor anterior. Abertura, rascunho antigo, retomada e substituição não passam pela barreira. Quem chamar com
  `validar:true` em outro lugar precisa capturar o erro na hora.
- **Preparação só anota:** `prepararItem` grava `preparado.validacaoLocal` (regra e campo, sem valores); o item segue
  para o servidor como antes. `diagnosticoOperacao` mostra isso em `validacao` (local; o suporte remoto não leva).
- **Contrato app × banco** (`tests/pend14-contrato-app-banco.test.js`, roda no `npm test`): lista nova que vai para
  coluna com CHECK entra em `CONTRATOS`; SQL aplicado que cria, troca ou remove CHECK exige regenerar
  `tests/fixtures/catalogo-checks-banco.json` (`scripts/gerar-catalogo-checks.mjs`). "quinzenal" do evento é
  divergência conhecida (PEND-19) e sai de `DIVERGENCIAS_CONHECIDAS` quando for resolvida. O item (q) exige que as
  listas do validador (status de meta, status do CRM) sejam *iguais* às do banco, não só contidas.
- **Recusa com identidade:** com o SQL do PEND-15 aplicado, `regraDaFalha` lê a chave do `DETAIL`
  (`{"regra","campo"}`) antes do texto; chave desconhecida é ignorada e o texto antigo continua valendo.
  "Pedido já utilizado" (`PEDUS`, ou o texto antigo) é a categoria `pedido_utilizado`: resultado desconhecido, nunca
  recusa comprovada e sem reenvio automático. Regra nova do validador que o banco também recusa usa a **mesma chave**
  em `REGRAS_VALIDACAO` (`src/diagnostico-validacao.js`), com o mesmo campo: assim a recusa que chega (texto hoje,
  `DETAIL` depois) aparece com o nome que a tela usa. Na integração entraram `codigo_cliente_formato` (23514 sem nome
  de CHECK de `proteger_codigo`) e `evento_recorrencia_periodo`/`evento_recorrencia_limite` (P0001 de
  `erp_collab_private.mutate`). As regras do lead do CRM ficam fora: a gravação vai pela função do CRM, não pela fila.
- **SQL preparado, não aplicado:** `supabase/migrations/20261202193249_recusa_com_identidade.sql`
  (e a reversão). Só muda a forma da recusa; pode ser aplicado a qualquer momento. A guarda por md5 recusa aplicar se
  uma das 12 funções já tiver mudado: SQL da onda 2 que mexa nelas precisa partir da definição aplicada.

## Adendo — Fase 2, onda 2 (02/12/2026)

Frentes 5 (PEND-17), 4 (PEND-16), 6 (PEND-18), 7 (PEND-19) e 8 (PEND-20) juntas. Os conflitos de merge foram só de
linhas acrescentadas pelos dois lados (imports, `VALIDADORES`, `REGRAS_VALIDADORES`, `REGRAS_VALIDACAO`, item (r)).
Interações em `tests/fase0-integracao.test.js`, itens (t) a (w). SQL, efeito, risco e ordem em
`docs/auditoria-pendencias-20261130/fase2-sql-ordem.md`. As garantias 1 a 4 não mudam.

- **Validador com contexto da tela:** `validarRegistro(colecao, depois, antes, contexto)` e
  `diario.adicionar(..., {validar:true, contexto})`.
  - `contexto` traz o que só a tela sabe pelo estado lido do servidor. Hoje é `fichaSemVinculo`, do PEND-16.
  - Sem contexto (preparação da fila, testes de regra), o validador que depende dele não confere nada.
  - Outra frente que precise de contexto acrescenta a chave no mesmo objeto, em `use-dados-compartilhados.js`.
- **Ordem de `VALIDADORES.processos`:** `vinculoFicha`, `codigoCliente`, `documentoCliente`,
  `documentoGravadoForaDoTamanho`, `statusClienteCRM`. As jornadas de navegador que dependem do primeiro problema
  mostrado contam com essa ordem.
- **Coleções com validador:** `eventos` ganhou `recorrenciaAceita` e `usuarios` ganhou `setorDiretoriaPeloTipo`.
- **Exceção deliberada (PEND-17):** "valor antigo já gravado nunca impede outra alteração" não vale para o CPF/CNPJ
  fora da regra.
  - Enquanto `BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO` for `true`, a tela recusa mudar uma coluna da linha do
    cliente (código, município, remessa, situação, nome, condições de venda) de quem tem documento antigo inválido.
    É o que a CHECK `NOT VALID` faz hoje no banco.
  - Corrigir ou apagar o documento na mesma gravação libera a mudança.
  - "Mover cliente para outro município" não passa pela fila (RPC `integracao_mover_cliente_municipio`), mas grava
    código, município e remessa na mesma linha: `erroMovimentoMunicipio` recusa com a mensagem do validador, e uma
    recusa 23514 do banco é mostrada pela regra conhecida, não pelo texto cru da CHECK.
  - Desde 02/12/2026 a constante é `false`: o SQL `20261202193505` (preparado como `20261202050000`) foi aplicado e o banco só confere o documento
    quando ele muda. A ficha continua avisando o documento antigo. Os testes do caminho com a regra ligada usam
    `simularBancoConfereDocumentoEmTodaGravacao(true)`. Se o SQL for revertido antes de o Financeiro corrigir os
    documentos, a constante volta para `true`.
- **Regras locais e regras de recusa:**
  - `ficha_sem_vinculo`, `usuario_setor_diretoria_tipo` e `usuario_perfil_so_administrador` estão em
    `REGRAS_VALIDADORES`, mas não em `REGRAS_VALIDACAO`. O banco não manda essas chaves: SVINC vem da preparação, e
    a falta de permissão chega como `sem_permissao_registro`.
  - `codigo_cliente_repetido` (23505 do gatilho ou do índice do BD-C3) é só regra de recusa: está em
    `REGRAS_VALIDACAO`, com campo `codigo`, e não tem validador.
  - `erp_eventos_recorrencia_check` está dos dois lados, e "Recorrência inválida" (P0001 do `mutate`) também a
    identifica.
  - O item (r) confere as duas listas.
  - `validarEdicaoPerfil` (só o Administrador muda o perfil de quem entra pela conta do ERP) depende de quem edita.
    Por isso fica fora de `VALIDADORES` e só o formulário de usuário a chama.
- **Rearme do SVINC (`rearmarVinculo`, fila e diário):** o quarto rearme único, ao lado de status do CRM, cadastro
  e reenvio por build.
  - Roda em `flushDiario`, antes de `executar`.
  - Volta a `pendente_local` a edição presa por `CLIENTE_SEM_VINCULO_CANONICO` que nunca saiu do aparelho, quando o
    estado lido mostra a ficha com vínculo confirmado.
  - A marca durável é `vinculoReligadoRearmado`. Pedido, original, erro e contadores ficam.
  - O reenvio por build exclui SVINC. O rearme do status do CRM exige payload, e o de cadastro exige `TRANSPORTE`:
    nenhum dos dois pega o mesmo item (item (v)).
  - A retomada antiga do vínculo (`vinculoCanonicoReavaliado`) continua. Um item que já a gastou e é rearmado depois
    da religação passa de novo pela conferência estrita de `vinculoConfirmadoParaRetomada`.
- **Renumeração do código (PEND-18, `useRenumeracaoCodigoCliente`):** grava a troca do código como uma gravação
  nova da ficha, com histórico "Código do cliente renumerado", e a composição da Fase 1 junta a troca à recusa.
  - Vale só para cadastro novo recusado com `codigo_cliente_repetido`, sem recibo e sem troca de código já guardada
    atrás dele. Outra gravação da ficha que não mexe no código (a pessoa continuou preenchendo) não impede.
  - Fica de fora pedido que substitui outro e pedido composto que já junta uma renumeração (histórico "Código do
    cliente renumerado"). Assim é uma vez só. O composto da criação com a gravação seguinte, sem renumeração, entra.
  - Se um build novo rearmou a recusa (reenvio por build), a renumeração espera ela voltar recusada. Com a correção
    guardada, a abertura do build seguinte não rearma: a composição tem preferência (item (u)).
- **Usuário (PEND-20):**
  - O setor vai para `profiles.setor`, pelo rótulo de `rotuloPerfilDoSetor`. `complementos` não grava mais setor,
    setorERP, tipoERP, erpRef, id nem origem de usuário ligado ao perfil.
  - O login de quem já está ligado muda só `online` e `ultimaAtividade` (`registrarEntrada`).
  - A projeção prefere a linha `erp_<id>`.
- **Calendário (PEND-19):** a edição de reserva ativa confere o horário no servidor (até 8 s) antes de entrar na
  fila. Sem rede ou sem resposta, grava "a confirmar"; o banco continua barrando. A série nova é conferida em todas
  as ocorrências com os eventos do aparelho.
- **Nenhum campo novo em item antigo:** os campos novos (`vinculoReligadoRearmado`, a regra
  `codigo_cliente_repetido` em `erro`) só nascem em passagem nova. A fila fictícia abre igual (item (w)).

## Adendo — Fase 3 (03/12/2026): confirmação, recibo local, grafias e sessão

- **PEND-21 (decisão D2):** o recibo tipado (`protocoloRecibo:1`) do mesmo pedido, válido para todas as operações,
  comprova a gravação (`reciboComprovaGravacao`, `src/recibo-operacoes.js`). A releitura seguinte só atualiza a
  tela; um valor mais novo de outra pessoa ou a forma canônica do servidor não seguram mais o item como
  `LEITURA_DIVERGENTE` (`confirmar` em `src/use-dados-compartilhados.js` e `confirmacoes.confirmar` com
  `comprovado`). Arquivo lido diferente depois de gravação comprovada é reconhecido (`reconhecerArquivos`), sem
  consumir versão local mais nova. Recibo antigo continua com a comparação campo a campo (garantia 3).
- **PEND-22:** recibo antigo guardado só no aparelho (sem `protocoloRecibo`, com operações) que a consulta do pedido
  responde com `null` explícito em duas passagens separadas é guardado à parte (`reciboLocalDescartado`) e o item
  volta a `resultado_desconhecido`/fase `recibo`; a passagem seguinte consulta de novo e, com `null`, envia o mesmo
  pedido e a mesma carga. Recibo tipado, consulta inconclusiva ou recibo diferente nunca descartam nada.
- **PEND-23:** na preparação e na junção automática, grafias do status do CRM que diferem da atual só por
  maiúsculas, acentos ou espaços ("Cliente Ativo") viram a grafia atual ("Cliente ativo") na cópia de comparação
  (`src/status-crm-equivalente.js`). `VERSAO_REGRAS_CONFIRMACAO` passa a 4; a recusa que gastou as junções
  automáticas com regras antigas ganha uma tentativa imediata, uma vez (`conciliacaoAutomatica.regras/extras`).
  Situação da ficha: um codificador (`situacaoAtiva`) na criação e na edição.
- **PEND-24 (decisão D7):** a sessão confirmada fica guardada no aparelho (`localStorage`,
  `integracao-sessao-aparelho`: conta, token de acesso, token de renovação e validade), em todos os aparelhos.
  Abas do mesmo aparelho renovam uma de cada vez (Web Locks) e adotam a sessão já renovada por outra, em vez de
  reusar um token já trocado. Ao abrir conectado, o app entra sozinho; sessão recusada com a tela aberta mostra
  "Entre novamente" por cima da mesma tela (só a mesma conta; tela, rascunho e fila ficam). Renovação recusada,
  Sair, conta inativa e 2 horas sem uso esquecem a sessão guardada. Sem rede ao abrir, vale a entrada offline de
  antes.
- **PEND-25 (Fase 3, parte 2; decisão do dono de 02/12):** pedido antigo recusado que junta vários cadastros (de
  antes do PEND-10, como o do aparelho do Marcelo) é dividido uma vez pelas regras de uma gravação nova
  (`partesDaRecusa` em `src/divisao-intencoes.js`, `dividirIntencao`). Só divide com recusa comprovada, sem recibo,
  fora de reserva e com a consulta do pedido respondendo `null` explícito depois de tomada a marca do pedido
  (`marcaDoPedido`); a fila confere a marca de novo na mesma transação (`dividirRecusada`). As partes ficam no
  lugar do pedido na ordem, mantêm as esperas dele, levam `original.divisao.dividida` e são preparadas de novo
  contra a leitura atual; quem esperava o pedido passa a esperar só as partes do mesmo cadastro, arquivo ou
  identidade. O pedido fica `substituido` com `decisao.tipo='dividido_em_partes'` e o original guardado. Uma
  parte nunca é dividida de novo. Recibo encontrado, consulta recusada ou sem resposta não dividem nada.
- **Nova unidade do mesmo cliente (Fase 3, parte 2; decisão do dono de 02/12):** cliente que contrata outro lote em
  outra remessa do mesmo município entra nela como CÓPIA do cadastro, com código novo (`src/nova-unidade.js`). Vão
  para a cópia: requerente (status do CRM começa "Cliente novo", status do Financeiro não vai), cônjuge,
  corequerentes, endereço residencial, dados sociais e os documentos pessoais (marcados `copiadoDe`); ficam em branco
  os dados do lote, do andamento e do contrato. A cópia guarda `novaUnidadeDe` e não tem vínculo com a origem. Três
  entradas: botão "Nova unidade em outra remessa" na ficha (abre o Novo cliente já preenchido, só com as outras
  remessas); no Novo cliente, o CPF achado em outra remessa do município oferece "Nova unidade: copiar o cadastro";
  no CRM, cada candidato da conversão tem "É este cliente, em outro lote — nova unidade", que converte criando o
  cadastro novo na remessa escolhida e copia os dados por uma gravação comum da ficha. Outra unidade na MESMA remessa
  continua sendo a letra no código (Adicionar unidade).
- **Leitura de documentos pela IA (Fase 3, parte 2; pedido do dono de 03/12):** a leitura estava em 4/10, com
  naturalidade vinda do comprovante de posse. Causas achadas: a resposta tinha um único bloco de campos para o arquivo
  inteiro (um PDF com união estável, renda e declarações escolares dos filhos punha o "natural de" do filho no
  requerente); qualquer tipo de documento podia sugerir qualquer campo; o endereço do contrato de posse ia para o
  endereço de residência; no documento do cônjuge, o "nome do cônjuge" (o próprio requerente) virava sugestão para o
  cônjuge; e a leitura rodava com raciocínio mínimo. Correção (`src/documentos-ia-linhas.js`): cada tipo só sugere o
  que comprova (naturalidade, filiação, nascimento e RG só de identidade ou certidão; posse só área, histórico e
  endereço do imóvel; "outro" não sugere); a IA devolve `outrasPessoas` e o cônjuge lido na certidão vai para o
  cônjuge (filhos, vendedores e testemunhas ficam de fora); campos novos sexo, nacionalidade, UF do RG, empregador e
  data da separação; "SSP/SC" vira órgão "SSP" + UF "SC"; regras no pedido para arquivos combinados e escrita à mão;
  raciocínio médio na leitura (`OPENAI_DOCUMENT_EFFORT` troca na Vercel; a transcrição segue leve); versão
  `documentos-cliente-v3` (análises guardadas na sessão da versão anterior não são reaproveitadas).
- **Abas internas (Fase 3, parte 2; pedido do dono de 03/12):** no computador (a partir de 1100 px), uma barra de abas
  abaixo do topo: "+ Nova aba" ou Ctrl/⌘+clique em qualquer item que navega abre a tela numa aba nova (até 6). Cada
  aba fica montada o tempo todo, então a leitura da IA e o rascunho da ficha continuam quando se troca de aba; a barra
  marca a aba com leitura da IA em andamento e a com alterações não salvas. Para não gerar pendências: cada tela (a
  mesma ficha, núcleo, remessa, CRM...) abre em uma aba só — pedir de novo leva para a aba onde ela está, então nunca
  há dois rascunhos da mesma ficha; não há caminho novo de gravação (tudo segue por `mutar` e o diário). A aba fora
  de vista fica num nó fora da página (portal do React): não repete identificadores de campos nem entra nas
  conferências de saída da aba ativa. Voltar é de cada aba. Fechar uma aba com rascunho, observação ou leitura da IA
  em andamento pergunta antes; sair do sistema e o encerramento por inatividade conferem todas as abas. No celular
  segue a navegação numa tela só. Regras em `src/abas-internas.js`; telas em `src/AbasInternas.jsx` e
  `src/abas-internas-dom.js`; testes em `tests/abas-internas.test.js` e `tests/abas-internas.browser.cjs`.
