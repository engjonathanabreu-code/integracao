# Frente C — Confirmação da gravação (envio → recibo → releitura) e estados de resultado incerto

Auditoria somente de leitura, 30/11/2026. Nada foi alterado no repositório nem no banco. No Supabase, só `SELECT` em catálogo e contagens agregadas. Caminhos relativos a `/home/user/integracao/integracao-vercel/`.

Legenda: **[confirmado]** = visto no código atual e reproduzido por experimento ou conferido nos dados agregados de produção. **[hipótese]** = coerente com o código, sem prova direta (os aparelhos não são acessíveis; todos relatam o mesmo `VITE_BUILD_ID`, então não dá para saber que versão do cliente cada um roda).

Experimentos (importam o código real do repositório, usam o IndexedDB em memória dos próprios testes, sem rede):
`(pasta de rascunho da auditoria, não versionada) c-experimentos.mjs`, `c-experimento-b2.mjs`, `c-experimento-fila.mjs`, `c-experimento-situacao.mjs`, `c-experimento-entregavel.mjs` (mesma pasta; rodar com `node <arquivo>`).

---

## 0. Conclusão em uma página

1. **O sistema confunde duas perguntas.** "Minha gravação foi aplicada?" (o recibo responde, de forma definitiva e atômica) e "meu valor ainda é o valor atual do servidor?" (muda com o tempo, com outro usuário, com gatilho, com a projeção). A pendência só fecha quando a segunda é verdadeira (`src/use-dados-compartilhados.js:191-200`), embora o recibo canônico, que responde a primeira, exista desde 12/11 e seja deliberadamente ignorado como prova (`src/recibo-operacoes.js:5-7`; `supabase/migrations/20261112173052_recibos_canonicos_operacoes.sql:1-3`). **[confirmado]**
2. **A releitura divergente desiste em ~30 s e nunca mais tenta.** Cinco falhas com espera de 2, 4, 8, 16 s e o item vai para `proximaTentativa = MAX_SAFE_INTEGER` (`src/fila-intencoes.js:387`), que o diagnóstico chama de `retomada_manual` (`src/diagnostico-sincronizacao.js:61`). Há só uma nova comparação por versão de regras (`src/estado-sincronizacao.js:128-140`). **[confirmado, experimento 1 de `c-experimento-fila.mjs`]**
3. **Um item "já gravado, aguardando leitura" trava tudo o que vem depois na mesma unidade e todos os dependentes** (`src/fila-intencoes.js:231` e `:235`). É a origem, nesta frente, dos `pendente_local` com espera `pedido_anterior`/`dependencia`. **[confirmado]**
4. **Os 3 itens `usuarios/LEITURA_DIVERGENTE` que estão hoje nos aparelhos (Pós-protocolo ×2, Jurídico ×1) têm recibo local mas não existe recibo no servidor** (nenhuma linha em `integracao_pedidos`, em nenhuma conta; o próprio suporte registrou `recibo_no_servidor=false`). São recibos sintéticos `{aliases:{}}` devolvidos sem chamada ao servidor quando o lote tinha zero operações (`src/dados-compartilhados.js:773`), aceitos pela fila até 23/11 (commit `8171002`). Hoje não têm saída automática nenhuma. **[confirmado nos dados; o campo exato que originou a edição é hipótese]**
5. **`outros` = notificações** (o módulo `notificacoes` não está na lista do diagnóstico, `src/diagnostico-sincronizacao.js:5`). Os recibos desses itens são criação de evento com convite e notificação avulsa; as linhas estão no servidor exatamente como gravadas. As causas eram regras de comparação (corte local de 300 notificações, ordem de `participantes`, `lidaPor`) corrigidas em 24/11; continuam ativas duas reescritas do servidor na criação de evento (criador acrescentado aos participantes; `publico` forçado). **[confirmado por SQL e experimento E]**
6. **A gravação é idempotente e não duplica** (trava por pedido, recibo na mesma transação, 6.215 recibos desde 14/09 sem expurgo). O risco real não é duplicar; é a fila tratar como incerto ou recusado algo que o servidor já respondeu. **[confirmado]**

Correção de fundo: **confirmar por recibo** (o servidor já devolve a imagem canônica) e transformar a releitura em atualização de tela, sem bloquear nem virar pendência. Antes disso, três correções pequenas eliminam o que está preso e a cascata (seção 8, itens 1 a 3).

---

## 1. Como a releitura decide "igual" ou "divergente"

### 1.1 Fluxo

| Passo | Onde | O que faz |
| --- | --- | --- |
| Preparação | `src/diario-compartilhado.js:122-145` | Lê o servidor (`lerItem`, `:118-121`), junta por campo a edição original com o valor remoto (`aplicarIntencao`), gera as operações e guarda `preparado.antes` = recorte do servidor e `preparado.depois` = recorte do resultado da junção (`:144`). O payload fica imutável (`src/fila-intencoes.js:393-397`). |
| Envio | `src/fila-intencoes.js:663-667` | `registrarEnvio` → `enviar` (`rpc/integracao_gravar`, `src/dados-compartilhados.js:771-778`) → `registrarRecibo` (`:280-284`) → estado `confirmado_aguardando_leitura`. |
| Conferência do recibo guardado | `src/fila-intencoes.js:668-675` | Em toda nova tentativa de leitura, consulta de novo `integracao_consultar_pedido` e exige igualdade canônica com o recibo local; se não, `RECIBO_INCONCLUSIVO`. |
| Releitura | `src/diario-compartilhado.js:227-230` → `src/use-dados-compartilhados.js:162-173` | Lê só os registros da intenção (escopo) se a base completa tem menos de 10 min; senão por grupo ou a base inteira (~40 requisições). Criação de evento/agenda, clientes novos, núcleos, planos, usuários, conversas e qualquer mistura caem na leitura completa (`src/leitura-intencoes.js:5-10`, `:23-38`). |
| Comparação | `src/use-dados-compartilhados.js:193` | `alteracoesConfirmadas(preparado.antes, preparado.depois, state.db, recibo.aliases, payload)`; falso → `LEITURA_DIVERGENTE` (status 409, `:196`). Arquivos: `confirmarArquivos` compara o ponteiro `{chave,path,hash,bytes}` (`src/arquivos-intencoes.js:189-201`). |
| Fechamento | `src/fila-intencoes.js:303-306` | `confirmarLeitura` → `confirmado`. |

### 1.2 O que é comparado

- **Campos:** só as folhas que diferem entre `preparado.antes` e `preparado.depois` (`diferencas`, `src/confirmacao-mutacoes.js:14-34`); `auditoria` é ignorada no nível raiz (`:26`). Cada folha é procurada na **projeção** do servidor (`lerCaminho`, `:36-52`), não na linha gravada.
- **Registro novo:** entra inteiro (`parcial:true`); toda chave do objeto local precisa existir e bater na projeção (`contem`, `:56-60`). É a comparação mais frágil: qualquer default do servidor ou da projeção precisa de uma exceção escrita à mão.
- **Remoção:** o registro tem de estar ausente; exceção para `notificacoes`/`auditoria` quando o payload não contém a remoção (`:70-80`).
- **Igualdade base:** estrita (`igualSemantico`, `src/igualdade-semantica.js:2-8`): ordem de array importa, número ≠ texto, `null` ≠ `''` ≠ ausente.
- **Normalizações (adaptadores, `src/igualdade-semantica.js:16-54`; aplicação em `igualCampo`, `:75-89`):** `conjunto` (ids sem ordem) em `metas.responsaveis`, `metas.nucleos`, `planos.etapas.*.responsaveis`, `eventos.participantes`, `conversas.participantes`, `notificacoes.usuarios/setores`, `usuarios.agendaPessoal/calendarioOculto`; `conjunto aditivo` em `notificacoes.lidaPor`; `nulo_vazio` em `usuarios.setorERP` e `eventos.descricao`; `gerado_servidor` (ignorado) em `usuarios.online/ultimaAtividade`; `instante` em `nucleos.etapaIniciadaEm/etapaPrefeituraIniciadaEm`.
- **Exceções codificadas em `conferir` (`src/confirmacao-mutacoes.js:64-218`):** `concluido_em` do checklist (`:82-91`, `:152-158`); `inicio`/`fim` de evento (`:95-100`, `:136-143`, `:180-187`); etapas de núcleo (`:104-107`); números financeiros (`:111-123`); data de comentário de plano e de OS (`:127-131`, `:162-168`); cor padrão e `recorrenciaAte` vazio do evento (`:145-149`); data de histórico/comentário de meta e de núcleo (`:169-175`); data de andamento (`:177`); `origem:['ERP']` (`:192`); anexos de meta (`:193-198`); filhos de registro novo (`:201-207`); `erpId` de meta nova (`:211-214`).

São 19 adaptadores registrados (3 deles valem só na conciliação, não na confirmação) e 14 exceções escritas à mão. Cada regra nova do banco ou da projeção que não ganhe exceção cria uma classe nova de pendência eterna, e cada exceção nova exige subir `VERSAO_REGRAS_CONFIRMACAO` para reavaliar os itens já presos.

### 1.3 Todas as causas pelas quais uma gravação bem-sucedida lê diferente

| # | Causa | Situação | Evidência |
| --- | --- | --- | --- |
| 1 | **Servidor reescreve o valor na criação de evento:** acrescenta o criador a `participantes`; grava `publico = true` quando há agenda; define a cor pela série | **[confirmado]** ativo para participantes (o criador pode se desmarcar em `src/App.jsx:5757-5760`); `publico` hoje é barrado antes de salvar (`src/diagnostico-validacao.js:137`); a cor só tem exceção para a cor padrão | `erp_collab_private.mutate`, ramo `evento` (banco); experimento E: "criador desmarcado" e "reserva com publico=false" → não confirma |
| 2 | **Servidor reescreve data/autor de conclusão do entregável** e devolve `timestamptz` como `+00:00`, enquanto o app envia `…Z` (`src/App.jsx:5855`); não há adaptador para `planos.etapas.*.entregaveis.*.em` | **[confirmado por experimento]**, latente (nenhuma gravação em `entregaveis` nos últimos 7 dias) | gatilho `proteger_atualizacao_entregavel`; `c-experimento-entregavel.mjs` → diverge em `em` |
| 3 | **Campo gravado que a projeção nunca lê (usuários):** `complementos` grava qualquer campo alterado do usuário (`src/dados-compartilhados.js:686-698`), mas `projetar` trata `setor`, `setorERP`, `tipoERP`, `erpRef`, `id`, `origem` como canônicos e ignora o complemento (`:343-344`) | **[confirmado]** ativo em Configurações > Usuários (`src/PaginaConfig.jsx:561-567`) | Produção: 3 linhas de `integracao_usuarios` com `setor`; uma (perfil Marketing, 16/11) com `comercial` gravado e `consulta` derivado. Experimento C → diverge em `setor`. Além da pendência, a troca de setor não tem efeito nenhum |
| 4 | **Duas linhas de complemento para o mesmo usuário** (id local antigo + `erp_<id>`): a projeção fica com a última na ordem de leitura (`:317-319`, `:332`) | **[confirmado por experimento]**, latente. Há 1 caso em produção (linha de 16/10 com id UUID); hoje é inofensivo porque o id começa com `9` e ordena antes de `erp_`. Com id começado em `f` (1 em 16) todas as preferências desse usuário divergiriam para sempre | `c-experimento-b2.mjs` |
| 5 | **Outro usuário ou outro aparelho alterou depois.** A releitura compara com o valor atual, não com o do instante da gravação; se a leitura atrasa (aparelho fechado, falha de rede, fila atrás de outro item), qualquer alteração posterior legítima vira divergência | **[confirmado no código]** | `src/use-dados-compartilhados.js:193`; a nota "Recibo não significa valor atual" em `docs/filas-confirmacao-arquivos.md:13-23` assume isso como desenho |
| 6 | **Corte local da lista** (`novaNotificacao` corta em 300, `src/App.jsx:2255`; auditoria em 2000, `src/use-dados-compartilhados.js:507`): o corte virava "remoção" que o codificador nunca envia | **[confirmado]**, corrigido em 24/11 (`src/diario-compartilhado.js:53-54`, `src/confirmacao-mutacoes.js:70-80`) | O Diretor de Projetos tem 379 notificações visíveis (> 300); teve 3 itens divergentes de notificação até 23/11 e hoje não tem nenhum |
| 7 | **Ordem de arrays:** o servidor devolve `participantes` por `array_agg(distinct …)` | **[confirmado]**, corrigido em 24/11 pelo adaptador `conjunto` | os dois eventos presos têm 2 e 3 participantes |
| 8 | **Tipos e datas com fuso** (`…Z` × `+00:00`; número × texto; `''` × `null`) | **[confirmado]**; coberto caso a caso (seção 1.2); falta o entregável (#2) e qualquer coluna `timestamptz` futura | comentário em `src/igualdade-semantica.js:44-46` |
| 9 | **Nulo × ausente × vazio** | **[confirmado]** coberto só em `usuarios.setorERP` e `eventos.descricao` | — |
| 10 | **Codificador diferente na criação e na edição:** ficha criada com situação `Pendente`/`Cancelado` grava `ativo=true` (`src/dados-compartilhados.js:555`) e a projeção só aceita a situação do complemento quando `(situacao==='Ativo')===ativo` (`:353`) → relê `Ativo` | **[confirmado por experimento]**, latente: a ficha nova nasce `Ativo` (`src/App.jsx:359`) e não achei fluxo que crie com outra situação | `c-experimento-situacao.mjs` |
| 11 | **Recibo sem gravação** (lote vazio "enviado") | **[confirmado]**; não gera itens novos desde 23/11, mas os antigos ficaram (seção 2) | seção 2 |
| 12 | **RLS esconde a linha de quem gravou** | **[não observado]**: o recibo canônico marca `disponivel:false` nesse caso e nenhum dos 1.735 recibos tipados tem essa marca. No lado da projeção, uma ficha que some da leitura autorizada é tratada como ausente (`src/use-dados-compartilhados.js:145-152`) e a comparação falharia | contagem agregada em `integracao_pedidos` |
| 13 | **Réplica ou cache atrasado** | **[não é causa]**: as leituras de tabela da fila usam `cache:'no-store'` (`src/dados-compartilhados.js:185`); o service worker ignora outras origens (`public/sw.js:20`); o app fala com o endpoint principal. `pg_stat_replication` mostra 1 conexão, compatível com o Realtime (hipótese forte de que não há réplica de leitura no caminho) | — |
| 14 | **Projeção incompleta por leitura por escopo** | **[não observado]**: o escopo relê `profiles`, `integracao_usuarios`, `integracao_arquivos` inteiros (`src/leitura-intencoes.js:60-63`) e substitui as linhas por chave (`src/dados-compartilhados.js:198-203`) | — |
| 15 | **Leitura incremental (BD-M8)** | **[verificado, sem defeito encontrado]**: só `integracao_auditoria` e `meta_historico`, e só na leitura por grupo (`src/dados-compartilhados.js:232`, `:243-245`); a linha recém-gravada entra pela margem de 5 min (`src/leitura-incremental.js:15`, `:27-33`). A auditoria nem é comparada | — |
| 16 | **Histórico de metas sob demanda (USO-M4)** | **[verificado, sem defeito encontrado]**: a confirmação só exige a linha nova do histórico, que vem pelo escopo (histórico inteiro da meta) ou pelo incremental. Risco residual: no ramo incremental o histórico inteiro das metas da intenção não é lido (`historicoMetas` só é usado no ramo de tabela inteira, `:232`), o que não afeta a comparação atual, mas afetaria uma regra futura que dependa de linhas antigas | — |
| 17 | **Marcação de leitura do chat:** o servidor mantém o carimbo mais recente por usuário; não há adaptador para `conversas.lidaPor` | **[hipótese]**, raro (exige outro aparelho da mesma conta ter lido depois) | `integracao_gravar`, bloco `integracao_chat` (banco) |
| 18 | **`notificacoesPreferencias`** com `versao` aleatória e `alteradaEm` por ação (`src/notificacoes-usuario.js:7-12`): dois aparelhos da mesma conta agindo na mesma notificação | **[confirmado no código]**, não observado hoje. Gera divergência se o outro aparelho gravar antes da releitura, e PT409 no envio (seção 5) | — |

---

## 2. Por que `usuarios` e `outros` divergem

### 2.1 O que o módulo quer dizer

O módulo do item é a coleção da primeira edição que não é auditoria (`src/diario-compartilhado.js:61`), na ordem das chaves da base (`src/App.jsx:668-673`: `usuarios, metas, notificacoes, …, eventos, agendas`). O diagnóstico troca por `outros` tudo o que não está em uma lista fixa, e `notificacoes` não está nela (`src/diagnostico-sincronizacao.js:5`, `:14`). Logo:

- `usuarios` = intenção que alterou o registro de um usuário (preferências, edição em Configurações, dados reescritos no login);
- `outros` = quase sempre `notificacoes`: notificação avulsa, ou **criação de evento com convite** (a notificação vem antes do evento na ordem das chaves). Também cai ali qualquer configuração gravada como valor inteiro.

### 2.2 `usuarios` — causa concreta dos itens presos **[confirmado nos dados]**

Cruzei os diagnósticos remotos (`integracao_suporte_privado.solicitacoes`) com `integracao_pedidos` pelo par conta/pedido (só contagens e nomes de tabela):

| Perfil | Itens `LEITURA_DIVERGENTE` | Recibo no servidor | O que o recibo gravou |
| --- | --- | --- | --- |
| Pós-protocolo | 2 (13/11) | **não existe**, em nenhuma conta | — |
| Jurídico | 1 (17/11) | **não existe** | — |
| Pós-protocolo | 2 (13/11 e 23/11, um por aparelho) | sim, tipado | ação `evento` + auditoria + notificação + complemento do calendário |
| Diretor de Projetos | 3 (11/11 ×2, 23/11) | sim | notificação (os dois antigos são recibos legados só com `aliases`) |
| Topografia | 2 (12/11) | sim, legado | — |

Os 3 sem recibo no servidor são exatamente os `usuarios` que continuam nos aparelhos hoje (Pós-protocolo `usuarios=2`, Jurídico `usuarios=1`). Têm `tentativas=1` e `temRecibo=true`. A única forma de o cliente ter recibo sem linha no servidor é esta:

- `gravarOperacoes` devolve `{aliases:{}}` **sem chamar o servidor** quando o lote é vazio (`src/dados-compartilhados.js:773`);
- até 23/11 a fila fixava payload vazio e o "enviava" (`git show 8171002^:integracao-vercel/src/fila-intencoes.js`, linhas 180-183 e 288-294); a trava `INTENCAO_SEM_OPERACOES` só entrou no commit `8171002` (`src/fila-intencoes.js:395`, `:647`);
- como nada foi gravado, a releitura nunca encontra o valor: `LEITURA_DIVERGENTE`, 5 tentativas, estacionado.

Lote vazio com edição não vazia acontece quando a diferença está só em campos que `complementos` não grava. No registro de usuário existem três famílias misturadas: canônicos do perfil (`nome`, `email`, `ativo`, `tipoERP`, `setorERP`, `setor`, `funcao`, `origem`, `erpRef`), presença local (`online`, `ultimaAtividade`) e preferências reais (`tema`, `agendaPessoal`, `calendarioOculto`, `notificacoesPreferencias`). O login reescreve os canônicos e a presença de uma vez (`src/App.jsx:6426`), com derivações diferentes das da projeção: o login usa `FUNCAO_POR_TIPO_ERP` (`src/App.jsx:5021-5025`: Jurídico → `Advogado`, Topografia → `Técnico`) e `setorERP: p.setor || ""` (`:3301`); a projeção usa `Diretor`/`Analista` e `p.setor` nulo (`src/dados-compartilhados.js:369`). **Qual campo exato gerou cada um dos 3 itens é [hipótese]**: o histórico do repositório foi condensado em 10/11 e não há acesso ao aparelho. O mecanismo (recibo sem gravação) e o beco sem saída são fatos.

**Beco sem saída atual desses itens** (experimento 2 de `c-experimento-fila.mjs`):

- não entram na nova comparação por versão de regras, que exige payload não vazio (`src/estado-sincronizacao.js:135`);
- "retomar" manual cai em `INTENCAO_SEM_OPERACOES` e volta para `MAX_SAFE_INTEGER` (`src/fila-intencoes.js:647`, `:387`);
- se algum caminho os reabrisse com payload, a conferência do recibo devolveria `null` e o item ficaria em `RECIBO_INCONCLUSIVO` para sempre, com uma consulta a cada ≤ 5 min (experimento 3);
- a única saída é a pessoa abrir Pendências e escolher "Reconhecer valores atuais sem reenviar" (`src/PendenciasSincronizacao.jsx:109-113`, `src/diario-compartilhado.js:283-297`), para uma alteração que ela nunca fez de propósito;
- enquanto isso, bloqueiam qualquer preferência nova do mesmo usuário (mesma unidade `["usuarios","erp_…"]`).

### 2.3 `usuarios` — causas que continuam gerando itens novos

- **Setor/tipo editado em Configurações > Usuários** (causa #3 da tabela): grava em `integracao_usuarios.dados.setor`, a projeção devolve o setor derivado do perfil. Nos últimos 21 dias, 29 recibos de 10 usuários gravaram `integracao_usuarios`, com as chaves `calendarioOculto`, `notificacoesPreferencias`, `setor`, `tema`: o `setor` continua sendo gravado. **[confirmado]**
- **Linha duplicada do mesmo usuário** (causa #4): latente. **[confirmado por experimento]**
- **`notificacoesPreferencias` em dois aparelhos** (causa #18). **[confirmado no código]**

### 2.4 `outros` — criação de evento e notificações

- As linhas dos três recibos tipados existem no servidor: evento ativo, com agenda, `publico=true`, criador entre os participantes; notificação com `dados` igual ao recibo (uma ganhou um leitor em `lidaPor` depois). Ou seja, **o servidor tem exatamente o que foi gravado e o aparelho não conseguiu provar**. **[confirmado]**
- Causas sob as regras antigas (até 24/11): corte local de 300 notificações (Diretor de Projetos), ordem de `participantes` (os dois eventos), `lidaPor` com leitor a mais. As três foram corrigidas e reavaliadas uma vez por versão de regras. O Diretor de Projetos não tem mais `LEITURA_DIVERGENTE` hoje, o que indica que a reavaliação funcionou no aparelho atualizado.
- O aparelho do Pós-protocolo ainda relata `outros=1` hoje (13:55). Explicações possíveis, sem como distinguir daqui **[hipótese]**: cliente ainda não atualizado; ou o item depende de um dos dois `usuarios` em beco sem saída e por isso nem chega a ser reservado para a nova leitura (`src/fila-intencoes.js:231-235`); ou diverge por uma reescrita do servidor ainda sem regra (criador desmarcado dos participantes).
- No outro aparelho desse usuário há `bloqueado_validacao/outros/P0001`. O formulário de evento oferece "A cada 15 dias" (`quinzenal`, `src/App.jsx:5744`) e o banco só aceita `nenhuma, diaria, semanal, mensal` ("Recorrência inválida"). É de outra frente (validação), mas é a mesma família: formulário e servidor em desacordo. **[confirmado no código e no SQL; a ligação com aquele item é hipótese]**

---

## 3. O que acontece depois de `LEITURA_DIVERGENTE` e de `TRANSPORTE`/timeout

### 3.1 `LEITURA_DIVERGENTE`

- Classificação: categoria `leitura` (`src/estado-sincronizacao.js:24`). Em `registrarFalha`, com recibo o estado continua `confirmado_aguardando_leitura` (`src/fila-intencoes.js:363`).
- Tentativas automáticas: espera `1000·2^falhas·(0,5–1)` ms (`src/estado-sincronizacao.js:39-40`); na 5ª falha, `proximaTentativa = MAX_SAFE_INTEGER` (`src/fila-intencoes.js:387`, "categoria ≠ transitória e falhas ≥ 5"). No experimento: +0 s, +2 s, +6 s, +14 s, +30 s e fim. `falhas` é cumulativo desde a preparação, então falhas anteriores de rede encurtam ainda mais a janela.
- Consulta ao recibo: sim, em toda nova tentativa (`:668-675`), só para conferir que o recibo local é o do servidor. **Nunca é usada para fechar o item.**
- Depois de estacionado: nada o reabre, exceto (a) uma única nova comparação por `VERSAO_REGRAS_CONFIRMACAO` (`src/estado-sincronizacao.js:133-140`; `src/fila-intencoes.js:427-441`; disparada em `src/use-dados-compartilhados.js:231`, só sem edição em andamento); (b) "Repetir somente a leitura" ou "Reconhecer valores atuais" na tela de Pendências; (c) o comando `reler_confirmacao` do suporte remoto (`src/use-dados-compartilhados.js:768-773`). No experimento, 7 dias depois a fila não reserva nada; a reabertura única falha e o item volta a `MAX`.
- A tela passa a contar o item como "aguardando revisão" (`requerRevisaoFila`, `src/estado-sincronizacao.js:3`).

### 3.2 Por que cai em `retomada_manual` se o recibo existe

É decisão de desenho escrita, não acidente: garantia 3 de `docs/correcao-sincronizacao-multiagente.md:19` ("confirmado exige recibo do servidor + releitura do efeito"), `docs/filas-confirmacao-arquivos.md:13-15` ("Recibo não significa valor atual… Divergência nunca causa uma nova gravação") e o comentário do recibo canônico ("never… substitutes the canonical transaction snapshot for the current authorized read", `src/recibo-operacoes.js:5-7`). O limite de 5 tentativas vem da regra geral para tudo que não é transitório (`src/fila-intencoes.js:382-387`).

### 3.3 O recibo canônico basta como prova?

**Basta para "a gravação foi aplicada".** Em `integracao_gravar`, logo após cada operação e na mesma transação, o servidor relê a linha com o mesmo usuário e o mesmo RLS e devolve `canonico` (chave + colunas alteradas + `created_at`/`updated_at`), `versao` (md5 da linha) e `disponivel` (`supabase/migrations/20261112173052_recibos_canonicos_operacoes.sql:14-30`; função conferida no banco). O cliente já valida a estrutura (`src/recibo-operacoes.js:8-18`) e só usa o conteúdo em um caso (notificações legadas, `src/confirmacao-mutacoes.js:267-292`).

O que a releitura detecta e o recibo não:
- **defeito de projeção** (campo gravado e não lido, causas #3, #4, #10): é defeito de programa; deve ser pego em teste, não virar pendência no aparelho;
- **alteração posterior por outra pessoa**: não é falha desta gravação;
- **linha escondida por RLS**: o recibo já informa (`disponivel:false`).

O que o recibo responde e a releitura não: o que o servidor **reescreveu** (participantes com o criador, `publico`, datas). Basta comparar `op.changes` com `canonico` e adotar o canônico.

### 3.4 `TRANSPORTE` e timeout no meio do envio

- O cliente corta cada requisição em 25 s (`src/transporte-rest.js:29`); o banco corta em 8 s. Gravações nunca são repetidas no transporte (`:58`); leituras e RPCs `STABLE`, até 3 vezes (`src/dados-compartilhados.js:30`).
- `registrarEnvio` já deixou o item em `resultado_desconhecido`/fase `envio` (`src/fila-intencoes.js:279`). A falha é `transitoria` (rede, 408/429/5xx; 57014 e 55P03 não contam como erro determinístico, `src/estado-sincronizacao.js:37`): espera crescente até 5 min, **sem limite de tentativas e sem `MAX`** (`src/fila-intencoes.js:381-387`).
- Na passagem seguinte a fase é `recibo` (`:243`): consulta `integracao_consultar_pedido`; só `null` explícito autoriza reenviar o **mesmo** pedido (`:650-666`); recibo encontrado → segue para a leitura. Resposta inconclusiva → `RECIBO_INCONCLUSIVO`, transitório.
- Sinais que antecipam a nova tentativa: `online`, foco, sessão válida e o tique de 120 s (`src/use-dados-compartilhados.js:701-725`), com piso de 15 s (`src/fila-intencoes.js:445-460`).

Então por que a evidência mostra `resultado_desconhecido/TRANSPORTE` e `confirmado_aguardando_leitura/arquivos/TRANSPORTE` com `retomada_manual`? Porque esses itens foram estacionados pela regra anterior a 24/11, que levava qualquer categoria a `MAX` após 5 falhas (`git show 8171002^:…/fila-intencoes.js:177`). O cliente atual os devolve à fila ao abrir (`migrarConta`, `src/fila-intencoes.js:101-103`; `podeRetomarReleitura`, `src/estado-sincronizacao.js:107-113`). No resumo de hoje não há nenhum `resultado_desconhecido`; resta `confirmado_aguardando_leitura/arquivos/TRANSPORTE=1` em um aparelho de Topografia sem contato desde 19/11, que se resolve sozinho quando aquele aparelho abrir a versão atual. **[confirmado no código; a resolução naquele aparelho é previsão]**

Resíduos atuais no caminho de resultado incerto:
- **Recibo local que o servidor não conhece:** `RECIBO_INCONCLUSIVO` para sempre, uma consulta a cada ≤ 5 min, e a leitura nunca chega a ser feita (experimento 3). No resumo aparece como `OUTRO`.
- **Consulta de recibo que devolve `PT409`** ("Pedido já utilizado para outra alteração"): categoria `conflito` na fase `recibo`, sem recusa comprovada → `resultado_desconhecido` e, após 5 falhas, `MAX` (`src/fila-intencoes.js:361-387`). **[confirmado no código; não observado]**
- **Lote que estoura 8 s de forma determinística:** fica "atrasado" para sempre, sem virar revisão. **[hipótese; é da frente de banco]**

---

## 4. Timeout de 8 s, respostas perdidas e idempotência

### 4.1 Idempotência **[confirmado no banco]**

`integracao_gravar(operacoes, pedido)` (definição lida do banco; origem em `supabase/migrations/20260914142328_persistencia_completa_integracao.sql:285-341`):
- `pg_advisory_xact_lock(hash(uid||pedido))` serializa repetições do mesmo pedido;
- procura `integracao_pedidos (usuario_id, pedido)` (chave primária); se existe e `resumo = md5(operacoes::text)`, devolve o `resultado` guardado **sem executar nada**;
- o recibo é inserido na mesma transação das operações: timeout de 8 s desfaz tudo junto.

Resposta perdida → a consulta acha o recibo. Timeout → a consulta devolve `null` e o reenvio grava uma vez. **Não há como duplicar pelo caminho da fila.** `integracao_pedidos` tem 6.215 linhas desde 14/09 e não existe rotina que apague; se um dia for criado prazo de guarda, itens `resultado_desconhecido` antigos reenviariam e colidiriam com a própria gravação. Registrar isso como restrição.

### 4.2 `PT409` pode ser disparado pela própria gravação?

| Cenário | Resultado | Situação |
| --- | --- | --- |
| Repetir o mesmo pedido já aplicado | Devolve o recibo; sem `PT409` | **[confirmado]** |
| Reenvio após timeout | Grava uma vez | **[confirmado]** |
| O mesmo pedido chega com conteúdo diferente (por exemplo, `recuperarCamposVazios`, `src/dados-compartilhados.js:759-770`, mudar entre versões do cliente entre a 1ª tentativa e a repetição) | `integracao_gravar` lança "Pedido já utilizado…" como `P0001`/400 → a fila registra **recusa comprovada de validação** (`src/fila-intencoes.js:361-365`) para algo que já foi gravado; na consulta, `PT409` | **[hipótese]**, não observado nos logs das últimas 24 h |
| Próxima edição do mesmo registro no mesmo aparelho | Espera a anterior fechar e prepara de novo com leitura fresca | **[confirmado]**; por isso o item 3 da seção 0 pesa tanto |
| Arquivo: versão nova após versão própria confirmada | A base esperada é derivada da cadeia de gravações próprias confirmadas (`src/arquivos-intencoes.js:133-185`) | **[confirmado]**, coberto no mesmo aparelho |
| **Outro aparelho da mesma conta** no pacote de Campo (um registro por conta, ponteiro `{chave,path,hash,bytes}`) | `integracao_mesclar_json_seguro` não consegue juntar hashes diferentes → `PT409` real em cada aparelho, a cada ciclo | **[confirmado]**; pendência de produto já registrada em `docs/correcao-sincronizacao-multiagente.md:125-127`; são os 3 `bloqueado_conflito/arquivos` de Topografia |
| **Outro aparelho da mesma conta** em `notificacoesPreferencias` | `versao` e `alteradaEm` diferem sempre → `PT409` ao marcar como lida a mesma notificação nos dois aparelhos; a prova automática de preferências só cobre `tema`, `agendaPessoal`, `calendarioOculto` (`src/reconciliacao-preferencias.js:4`) | **[confirmado no código e na função de junção]**, não observado hoje |
| Listas de valores simples dentro de `dados` (ex.: `agendaPessoal`) alteradas em dois aparelhos | A junção do servidor trata como atômicas → `PT409`; fecha sozinho só se o servidor já tiver exatamente o valor desejado (`:32-46`) | **[confirmado no código]** |
| **Payload congelado com `expected` antigo:** preparado, o envio falha por rede e só sai minutos ou dias depois; enquanto isso outra pessoa mudou a mesma coluna | `PT409` verdadeiro, mas evitável: nada foi aplicado e a intenção original permite preparar de novo | **[confirmado no código]**; só Metas e fichas sem anexo têm a nova junção automática, uma única vez (`src/estado-sincronizacao.js:184-195`) |
| Conflito achado na **preparação** contra valor otimista próprio: a edição B nasce sobre o valor local da edição A; se A foi descartada, reconhecida com valor diferente ou reescrita pelo servidor, a base de B não é mais o valor remoto | `PT409` local (`src/diario-compartilhado.js:130`), fase `preparacao` | **[confirmado no código]**; é falso conflito contra a própria edição anterior |
| Gatilho que altera a mesma linha dentro do lote (ex.: espelho de status CRM ↔ ficha, `integracao_crm_privado.sincronizar_status`) | Só conflita se a mesma folha for alterada pelo gatilho e por uma operação posterior do lote | **[hipótese]** |
| Exclusão | `expected` é a linha inteira, incluindo `updated_at` (`src/dados-compartilhados.js:501`): qualquer mudança, mesmo irrelevante, dá `PT409` | **[confirmado no código]** |

O CAS do servidor só recusa quando a mesma coluna/folha recebeu valores diferentes dos dois lados (`integracao_mesclar_json_seguro`: se local = remoto ou remoto = base, aceita). Não achei caminho em que o servidor recuse a repetição do próprio valor já aplicado.

---

## 5. `bloqueado_conflito` PT409 em metas e arquivos: como se resolve

### 5.1 Caminhos automáticos (todos limitados)

| Caminho | Onde | Alcance |
| --- | --- | --- |
| Junção por campo na preparação (base da edição × edição × servidor), com conjuntos e carimbos | `src/concorrencia.js:16-55`, `src/intencoes-edicao.js:23-41` | Todos os módulos; conflito no mesmo campo → `PT409` local |
| Junção por folha no servidor | `integracao_mesclar_json_seguro` | `dados` JSON e listas com `id`; coluna simples e lista simples são atômicas |
| SYNC-M4/C2: nova junção após recusa comprovada no envio | `src/diario-compartilhado.js:169-190`; `src/estado-sincronizacao.js:184-195` | Só Metas e fichas, sem anexos, **uma vez por intenção** (marcador `conciliacaoAutomatica`); o pedido novo nunca é conciliado de novo |
| Prova de "já está no servidor" para Metas | `src/reconciliacao-metas.js:19-77` | A cada 120 s; fecha se o servidor tem exatamente o efeito |
| Prova para arquivo único em conflito | `src/diario-compartilhado.js:152-159`; `src/arquivos-intencoes.js:31-37` | Fecha como `dispensado` se o ponteiro e os bytes do servidor são os deste pedido |
| Prova para preferências | `src/reconciliacao-preferencias.js:10-46` | Só `tema`, `agendaPessoal`, `calendarioOculto` do próprio usuário |
| Nova preparação de conflito anterior ao envio | `src/estado-sincronizacao.js:143-148`; `src/fila-intencoes.js:97-100` | **Uma vez por versão de regras** |
| Versões de arquivo superadas | `src/fila-intencoes.js:116-152` | Só a mais nova é enviada |

### 5.2 Quando exige o usuário

Sempre que as provas acima falham: conflito no mesmo campo; conflito achado na preparação (não volta a ser avaliado sozinho, mesmo que o servidor mude de novo); segundo conflito depois da junção automática única; qualquer módulo fora de Metas/fichas (eventos, núcleos, planos, usuários, arquivos); metas com anexo. Na tela (`src/PendenciasSincronizacao.jsx:104-116`; `src/diario-compartilhado.js:298-360`): escolher valor por campo ("Escolha todos os valores em conflito"), o que cria um pedido novo no lugar do recusado (`substituirId`); "manter minha versão" para arquivo, que rebaseia no ponteiro exibido (`:339-349`); ou descartar e manter o valor compartilhado.

O item em `bloqueado_conflito` não é elegível para reserva (`src/fila-intencoes.js:223`) e, como no caso da leitura divergente, **segura todas as edições seguintes do mesmo registro**. É o padrão do Diretor de Projetos hoje: 1 `bloqueado_conflito/metas` e 7 `pendente_local/metas` atrás.

### 5.3 O que elimina

- Nova preparação automática sempre que a recusa for comprovada (nada foi aplicado), para todos os módulos e mais de uma vez (limitada por espera crescente e por número de tentativas), incluindo conflito pré-envio quando o servidor mudar. Só o conflito real de mesmo campo iria à revisão. Esforço M, risco médio (é a mesma junção já usada; exige testes por módulo).
- Pacote de Campo por aparelho, ou "a última versão vale, com histórico" no servidor (os objetos já são imutáveis). Esforço M, decisão de produto pendente.
- Tirar `versao`/`alteradaEm` da disputa em `notificacoesPreferencias` (vale a ação mais recente). Esforço P, risco baixo.
- Exclusão com `expected` só da chave e dos campos de negócio. Esforço P, risco baixo.

---

## 6. Sessão: token expirado no envio e troca de conta

- **Renovação:** antes de cada requisição, se faltam menos de 120 s (`src/dados-compartilhados.js:111`); ao receber 401/PGRST301–303, renova uma vez e repete uma vez, inclusive `integracao_gravar` (`:115-129`). É seguro: o 401 vem antes da execução e o pedido é o mesmo.
- **Renovação recusada (400/401/403):** `invalidarSessao` aborta as requisições em voo e lança `SESSAO_EXPIRADA` (`:48-53`, `:90`). Na fila, categoria `sessao`: estado, fase e contadores não mudam, o erro é só informativo, pausa de 5 s, e a passagem é interrompida (`src/fila-intencoes.js:357-360`; `src/diario-compartilhado.js:234`). Com sessão inválida a fila nem reserva (`src/fila-intencoes.js:559-561`). Um envio interrompido fica `resultado_desconhecido` e passa pela consulta de recibo ao voltar.
- **Como voltam a andar:** evento `integracao:sessao` com `valida` → `retomarTransitorias` + envio (`src/use-dados-compartilhados.js:708-712`). Na prática a sessão só volta a ser válida com novo login: o app mostra apenas a frase "Sessão expirada — entre novamente" (`:710`) e não há reentrada na própria tela; a pessoa precisa sair e entrar.
- **Token só em memória** (`src/dados-compartilhados.js:18-19`): recarregar a página ou o navegador do celular descartar a aba encerra a sessão. `auth.sessions` tem 2.448 sessões para 18 usuários (até 376 de um só) e nenhuma com prazo fixo: cada abertura é um login novo, e várias sessões por usuário são aceitas (um aparelho não derruba o outro). **[confirmado por contagem]**
- **Troca de conta:** a fila é gravada por conta (`keyPath ['conta','id']`, `src/fila-intencoes.js:49`) e os recibos são por `usuario_id`. As pendências da conta A ficam intactas e invisíveis para a conta B; só andam quando A entrar conectada **naquele aparelho**. O app avisa ao sair e na tela de entrada (`src/pendencias-por-conta.js:7-19`; `src/App.jsx:3343`). Mudança de sessão no meio de um item lança `SESSAO_ALTERADA` e a reserva expira sozinha em 60 s (`src/fila-intencoes.js:556`, `:679`).
- **Consequência observável:** os aparelhos de Topografia com 134 e 158 arquivos pendentes não têm contato desde 19–22/11. Não estão "presos" por erro: ninguém entrou conectado naquele aparelho. Nenhuma correção de servidor os alcança, e o relato deles no painel fica congelado no último contato.

Correções: reentrada na própria tela quando a sessão ficar inválida, mantendo a tela e a fila (P, risco baixo); alerta para a Diretoria de aparelho com pendência e sem contato (já existe a base em `src/diagnostico-sincronizacao.js:37-50`); guardar o token de renovação para o aparelho de campo enviar depois de recarregar (M, decisão de segurança do dono).

---

## 7. Fatos de produção levantados (agregados, sem dados pessoais)

- `integracao_pedidos`: 6.215 recibos (14/09 a 30/11), 1.735 tipados, 57 nas últimas 24 h, 957 em 7 dias; **0 com `disponivel:false`**; sem rotina de expurgo; RLS por `usuario_id`.
- Itens `LEITURA_DIVERGENTE` distintos nos diagnósticos remotos: 10 em 5 aparelhos; 7 com recibo no servidor, **3 sem** (os 3 `usuarios`).
- `integracao_usuarios`: 15 linhas; chaves em `dados`: `notificacoesPreferencias` 9, `tema` 8, `calendarioOculto` 3, `setor` 3, e uma linha de 16/10 com o registro inteiro de um usuário sob id UUID local (2ª linha do mesmo perfil).
- Notificações visíveis: Diretor de Projetos 379 (acima do corte de 300), Topografia 45, Jurídico 18, Pós-protocolo 2.
- Gravações por tabela em 7 dias: `integracao_auditoria` 978, `integracao_moradores` 838, `fin_receb_clientes` 87, `metas` 28, `integracao_notificacoes` 19, `integracao_arquivos` 19, `integracao_usuarios` 16, ação `evento` 3, `entregaveis` 0.
- Resumo de hoje com estado incerto ou conflito: Pós-protocolo (`usuarios` 2, `outros` 1), Jurídico (`usuarios` 1), Topografia ×4 (`arquivos/PT409` ×3 e `arquivos/TRANSPORTE` ×1, todos sem contato desde 19–22/11), Diretor de Projetos (`metas/PT409` 1).
- Gatilhos que reescrevem valor em tabelas gravadas pelo app: `proteger_atualizacao_entregavel` (`concluido_em`, `concluido_por`), `set_etapa_plano_concluido_em`, `set_updated_at`, `sincronizar_status` (espelha `statusCRM` entre ficha e cartão), além da ação `evento` (participantes, público, cor).

---

## 8. Correções propostas, por ordem de impacto

| # | Correção | Elimina | Esforço | Risco | Base |
| --- | --- | --- | --- | --- | --- |
| 1 | **Item com recibo conferido deixa de bloquear sucessores e dependentes.** Em `reservar`, tratar `confirmado_aguardando_leitura` com recibo como concluído para ordem e dependências (`src/fila-intencoes.js:231`, `:235`); refletir em `motivoEspera` (`src/estado-sincronizacao.js:59-73`) e no diagnóstico (`src/diagnostico-sincronizacao.js:64-68`). O sucessor já prepara com leitura fresca e os aliases já vêm do recibo (`:237`) | A cascata de `pendente_local` atrás de um item que o servidor já gravou | P | Baixo | Confirmado |
| 2 | **Fechar os recibos sem gravação.** Migração na abertura da fila: item `confirmado_aguardando_leitura` com payload vazio e recibo sem `protocoloRecibo` → consultar o pedido; com `null` explícito, encerrar como `dispensado` ("nada foi enviado"), original preservado. E `gravarOperacoes` deixar de devolver `{aliases:{}}` para lote vazio (`src/dados-compartilhados.js:773`) | Os 3 `usuarios/LEITURA_DIVERGENTE` de hoje e o que estiver atrás deles | P | Baixo (não envia nada; prova de ausência é do servidor) | Confirmado |
| 3 | **Leitura divergente nunca estaciona.** Para categoria `leitura` com recibo: espera longa (por exemplo, até 30 min e depois a cada 6 h) e nova tentativa ao receber aviso do tempo real daquele módulo, foco e reconexão; remover o limite de uma vez por versão (`src/fila-intencoes.js:387`; `src/estado-sincronizacao.js:133-140`). Não contar como "revisão" na interface | `retomada_manual` para gravação já aplicada; elimina a necessidade de subir a versão de regras | P | Baixo (só leituras; custo de rede controlado pela espera) | Confirmado |
| 4 | **Confirmar por recibo canônico** (correção de fundo). Ao registrar recibo tipado e válido: comparar `op.changes` com `resultados[i].canonico` usando os adaptadores existentes; igual, ou diferente só por reescrita do servidor → `confirmado` na hora, adotando o valor canônico na tela. A releitura vira atualização de tela, com nova tentativa e espera, **fora da fila de pendências**. Recibo legado (só `aliases`): vale a consulta `integracao_consultar_pedido` com a sessão atual. Valor atual diferente depois disso vira, no máximo, aviso informativo | Toda a classe `LEITURA_DIVERGENTE` (causas 1 a 10, 17 e 18), a leitura completa de ~40 requisições repetida 5 vezes e a manutenção de exceções | M | Médio: muda a garantia 3 do contrato de sincronização e o significado de "Salvo" em `mutateConfirmed`; **precisa de decisão do dono**. Deixa de pegar defeito de projeção no aparelho, então exige teste automático por coleção ("aplicar as operações e projetar contém o que foi salvo") | Confirmado que o servidor já devolve o necessário; não precisa de SQL novo |
| 5 | **Usuários: separar canônico, presença e preferência.** `complementos` não grava `setor`, `setorERP`, `tipoERP`, `erpRef`, `id`, `origem` de usuário ligado ao ERP (ou a projeção passa a respeitar o setor do complemento; afeta permissões, é decisão do dono); o login altera só presença (`src/App.jsx:6426`); a projeção prefere a linha `erp_<id>` quando houver duas (`src/dados-compartilhados.js:332`) | Fonte ativa de `usuarios/LEITURA_DIVERGENTE` e a troca de setor sem efeito | P | Baixo no código; a escolha "setor editável ou não" é de produto | Confirmado |
| 6 | **Evento:** incluir o criador em `participantes` ao salvar; remover "A cada 15 dias" ou aceitá-lo no banco | Divergência de evento novo e a recusa `P0001` de recorrência | P | Baixo | Confirmado |
| 7 | **Adaptador `instante` para `planos.etapas.*.entregaveis.*.em`** (dispensável se a #4 for feita) | Divergência em todo entregável concluído | P | Baixo | Confirmado por experimento |
| 8 | **Recibo local que o servidor desconhece:** após `null` explícito repetido, tirar o recibo local de cena e voltar ao caminho normal de resultado desconhecido (com payload: reenviar o mesmo pedido; sem payload: #2) | Laço eterno de `RECIBO_INCONCLUSIVO` | P | Baixo/médio (reenvio protegido pelo CAS e pelo mesmo pedido) | Confirmado por experimento |
| 9 | **Conflito comprovado volta a ser preparado sozinho** em todos os módulos e mais de uma vez; conflito pré-envio reavaliado quando o servidor mudar (seção 5.3) | A maior parte dos `bloqueado_conflito` que hoje exigem a pessoa | M | Médio | Confirmado no código |
| 10 | **`notificacoesPreferencias`:** vale a ação mais recente; `versao`/`alteradaEm` fora da disputa | `PT409`/divergência ao usar dois aparelhos | P | Baixo | Confirmado no código |
| 11 | **Pacote de Campo por aparelho** (ou "última versão vale, com histórico") | `arquivos/PT409` por aparelho a cada ciclo | M | Médio; decisão de produto já pendente | Confirmado |
| 12 | **"Pedido já utilizado…":** o banco devolver código próprio (por exemplo `PT410`) e o cliente tratar como resultado desconhecido, nunca como recusa de validação | Falsa recusa de algo já gravado após atualização do cliente | P (uma migration + classificação) | Baixo | Hipótese |
| 13 | **Sessão:** reentrada na própria tela ao expirar; decidir se o aparelho de campo guarda o token de renovação | Pendências paradas à espera de login | P / M | Baixo / decisão de segurança | Confirmado |
| 14 | **Codificador único de `situacao`** na criação e na edição da ficha | Divergência latente em ficha criada com situação diferente de Ativo | P | Baixo | Confirmado por experimento |

Ordem sugerida: 1, 2 e 3 (pequenas, só no cliente, limpam o que está preso e a cascata); 5 e 6 (fontes ativas); 4 (acaba com a classe inteira e torna 3 e 7 desnecessárias); 9 a 11 para os conflitos.

---

## 9. Limites desta auditoria

- Sem acesso ao IndexedDB dos aparelhos: o conteúdo das intenções presas foi inferido pelos recibos do servidor e pelos diagnósticos remotos.
- Não é possível saber a versão do cliente em cada aparelho (`VITE_BUILD_ID` fixo, `src/diagnostico-sincronizacao.js:53`); por isso "ainda preso porque não atualizou" e "preso porque diverge de novo" não se distinguem daqui.
- O histórico do repositório começa em 10/11 (condensado); o comportamento anterior do login não pôde ser lido.
- Nenhum teste da suíte foi alterado nem executado por inteiro; os experimentos são scripts avulsos na pasta de rascunho.
- Não inspecionei as frentes de validação (23514, P0001, 23P01), suporte remoto ("Instalação indisponível") e desempenho do banco além do necessário para esta frente.
