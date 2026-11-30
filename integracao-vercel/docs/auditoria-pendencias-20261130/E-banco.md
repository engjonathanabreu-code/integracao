# Frente E — Gargalos do banco e do servidor (Integração)

Auditoria somente de leitura em 30/11/2026, ~14h–14h30 UTC. Projeto Supabase `ycdsyilyvaxslkwbkxyo` (PostgreSQL 17.6), repositório `/home/user/integracao/integracao-vercel`. Nada foi escrito no banco nem no repositório. Sem dados pessoais (usuários aparecem como prefixos de hash).

Fontes: catálogo (`pg_get_functiondef`, `pg_trigger`, `pg_policy`), `pg_stat_statements` (zerado em 25/11 20:15:47 UTC, quando o Postgres reiniciou), `pg_stat_*`, logs do Supabase (Postgres, borda/API, PostgREST, Realtime) de 22/11 14:15 a 30/11 14:15 em fatias de 24 h, e leitura do código (`src/dados-compartilhados.js`, `src/tempo-real.js`, `src/suporte-remoto-executor.js`, `api/`, `server/`).

Dias da semana: 23/11 = segunda, 28–29/11 = fim de semana, 30/11 = segunda (expediente começou ~10:40 UTC).

---

## 0. Conclusão em uma página

1. **Hoje o banco não é o gargalo da gravação.** Nas últimas 24 h, `integracao_gravar` respondeu 83 vezes com sucesso (7 usuários, média 86 ms, p95 188 ms, máximo 261 ms) e falhou 6 vezes — todas com a mesma causa de regra (item 1 abaixo). Nenhuma requisição ao banco passou de 1 s. Nenhum timeout, deadlock ou espera de trava no caminho de gravação.
2. **O que o servidor recusa vira bloqueio permanente no aparelho.** Em 8 dias o servidor recusou ~10 gravações em ~1.500. Cada recusa prende a fila atrás dela (as evidências mostram 85 itens em `pedido_anterior` e 30 em `dependencia`). A recusa viva hoje é o espelhamento do status do CRM (23514).
3. **As pendências de transporte e de releitura nasceram nos dias 24 e 25/11**, quando a instância ficou instável: 2.807 respostas 520/522/525 em 25/11, 110 em 24/11, 44 cancelamentos por tempo-limite em leituras, e o Postgres reiniciou em 25/11 20:15:47 UTC.
4. **A carga de leitura é desproporcional à de gravação**: 11 a 28 cargas completas por gravação, ~63 requisições por carga, numa instância pequena (60 conexões, 256 MB de `shared_buffers`, pool do PostgREST com 20).
5. **A hipótese de contenção em `integracao_revisoes` não se confirma com a carga atual**: 0 esperas de trava acima de 1 s nessa tabela em 8 dias (com `log_lock_waits` ligado), 0 deadlocks, 0 `lock timeout`. O risco existe, mas só com transações longas.

---

## 1. Caminho de gravação

### 1.1 A RPC

O app grava por uma única RPC: `public.integracao_gravar(operacoes jsonb, pedido uuid)` (chamada em `src/dados-compartilhados.js:774`). É `SECURITY INVOKER`, então RLS e gatilhos valem para quem chama. Aceita até 1.000 operações por chamada, em 40 tabelas permitidas. Recibo consultado por `public.integracao_consultar_pedido`.

Passos, pela definição vigente no banco:

| Passo | O que faz | Trava |
|---|---|---|
| Sessão | `auth.uid()` + `profiles.ativo` | — |
| Idempotência | `pg_advisory_xact_lock(hash(uid||pedido))`, depois lê `integracao_pedidos` | advisory por (usuário, pedido), até o commit |
| Recibo existente | devolve o resultado gravado; se `md5(operacoes)` difere, erro `Pedido já utilizado para outra alteração` (sem ERRCODE → P0001/HTTP 400) | — |
| Cada operação | consulta a PK no catálogo, `SELECT ... FOR UPDATE OF t` do registro | trava de linha até o commit |
| Conflito | compara `expected` com o valor atual, campo a campo (seção 3) | — |
| Escrita | `INSERT ... ON CONFLICT DO NOTHING`, `UPDATE` ou `DELETE` dinâmico | linha + gatilhos |
| Imagem canônica | relê o registro e devolve só chave, campos alterados, `created_at`, `updated_at` | — |
| Recibo | `INSERT` em `integracao_pedidos` | — |

Tudo roda em uma transação (uma requisição PostgREST). Limites: `statement_timeout` 8 s (authenticated), `lock_timeout` 8 s (authenticator), `idle_in_transaction_session_timeout` 0 (desligado).

### 1.2 Gatilhos disparados por gravação

Gatilhos por tabela do caminho de gravação (B = BEFORE, A = AFTER; linha/instrução):

| Tabela | Total | BEFORE linha | AFTER linha | AFTER instrução | O que fazem |
|---|---|---|---|---|---|
| integracao_moradores | 9 | 4 | 2 | 3 | arquivamento só Diretoria, proteção de atribuições, campos de projetos, representantes; auditoria de atribuições; **espelho do status no CRM**; revisão |
| fin_receb_clientes | 8 | 3 | 2 | 3 | proteção de atribuições, valores de contrato restritos, código; auditoria; **cria cartão no CRM**; revisão |
| integracao_complementos | 7 | 5 | 1 | 1 | arquivamento, atribuições, confirmação NUI, campos, representantes; auditoria; revisão |
| etapas_plano | 6 | 4 | 1 | 1 | `updated_at`, proteção, `concluido_em`; auditoria; revisão |
| metas | 6 | 2 | 1 | 3 | atribuições, identidades; auditoria; revisão por registro |
| integracao_nucleos, integracao_metas | 5 | 1–3 | 1 | 1–3 | idem |
| meta_checklist, meta_comentarios, meta_arquivos, meta_responsaveis, entregaveis, planos_trabalho, integracao_remessas | 4 | 1–2 | 0–1 | 1–3 | identidades/`updated_at`; revisão |
| demais 26 tabelas | 1–3 | 0–2 | 0–1 | 1 | revisão (+ auditoria em 9 delas) |

Pontos relevantes:

- **Auditoria** (`integracao_atribuicoes_privado.auditar`, AFTER por linha em 20 tabelas): só insere quando o usuário tem contrato de atribuições. Um `INSERT` com dois `md5` do registro. Barato. A tabela tem 1.040 linhas (736 kB).
- **Gatilhos que escrevem em outra tabela dentro da mesma transação**: `sincronizar_status` (ficha → `integracao_crm_cards` e cartão → `integracao_moradores`), `novo_cliente` (`fin_receb_clientes` → cartão do CRM), `integracao_calendario_enfileirar` (`erp_eventos` → fila de convites), `inicializar_ia_andamento`. Uma falha neles derruba a gravação inteira.
- **Gatilhos que alteram o próprio registro** (BEFORE): `set_updated_at` (planos_trabalho, etapas_plano, entregaveis, profiles), `set_etapa_plano_concluido_em`, `proteger_codigo`, `proteger_campos`. Ver efeito na seção 3.

### 1.3 `public.integracao_revisoes`

- 14 linhas (uma por módulo), 80 kB, PK em `modulo`, colunas `modulo`, `versao`, `registros` (jsonb).
- Atualizada por **94 gatilhos AFTER por instrução em 76 tabelas** (`integracao_crm_privado.sinalizar_revisao` e `sinalizar_revisao_registros`), com `UPDATE ... SET versao=versao+1 WHERE modulo=X`.
- Tabelas por módulo: metas 13, crm 9, planos 8, clientes 7, marketing 7, ponto 6, processos 5, semanal 5, calendario 4, chat 4, auxiliar 3, config 2, usuarios 2, financeiro 1.
- Versões atuais: crm 76.063, auxiliar 6.597, clientes 4.870, metas 3.383, ponto 1.380, financeiro 1.252. As demais abaixo de 500.
- Só `metas` e `clientes` preenchem `registros` (ids alterados, até 50). Os outros 12 módulos gravam `null`, que o cliente lê como "tudo mudou".

Respostas às perguntas:

- **Toda gravação do módulo serializa nessa linha?** Sim. O `UPDATE` do gatilho toma a trava da linha do módulo e segura até o commit. Duas transações que tocam tabelas do mesmo módulo ficam em fila a partir da primeira instrução de cada uma.
- **Uma gravação típica trava quantas linhas?** Salvar uma ficha toca `fin_receb_clientes` + `integracao_moradores` (clientes), `integracao_auditoria` (auxiliar) e, pelo espelho, `integracao_crm_cards` (crm): 2 a 3 linhas de módulo.
- **Isso está gerando espera, timeout ou conflito falso hoje?** Não, pelas medições:
  - `log_lock_waits` está ligado e `deadlock_timeout` é 1 s, então toda espera de trava acima de 1 s vai para o log. De 22/11 14:15 a 30/11 14:15 houve **uma** espera (1,7 s, em 23/11 14:02), e foi em `integracao_ia_sessoes` (`integracao_ia_controle`), fora do caminho de gravação.
  - `pg_stat_database.deadlocks` = 0 desde 25/11; nenhum `deadlock detected` nem `lock timeout` nos logs do período.
  - `integracao_gravar` em `pg_stat_statements`: 436 chamadas concluídas, média 161 ms, máximo 708 ms. Na borda, o máximo da semana foi 3.675 ms (24/11) e 1.726 ms (25/11).
  - A tabela está saudável: 3.488 atualizações desde 25/11, 100% HOT, 58 autovacuums.
  - A trava não gera conflito PT409: o conflito compara valores do registro, não a revisão do módulo.
- **Quando passaria a gerar?** Com uma transação longa que escreva em tabela rastreada: importação em lote grande, correção em massa pelo editor SQL em horário comercial, ou rajada de webhooks do CRM (`integracao_crm_receber`, 789 chamadas, módulo `crm`). Nesse caso toda gravação do mesmo módulo espera; ao bater 8 s o PostgREST devolve HTTP 500 (57014 ou 55P03), que o cliente classifica como transitório (`src/estado-sincronizacao.js:37` exclui as classes 55 e 57 dos erros determinísticos). **Hipótese** — não observado no período.
- **Ordem de trava cruzada (risco latente de deadlock):** gravar ficha trava `clientes` e depois `crm` (pelo espelho); mudar o status do cartão trava `crm` e depois `clientes` (o mesmo gatilho no sentido inverso). Ordem oposta, portanto deadlock possível. **Hipótese** — 0 ocorrências.

Correção, se a contenção aparecer (esforço M, risco médio): trocar o `UPDATE` por tabela de eventos só de inserção, sem trava de linha compartilhada, e publicar essa tabela no Realtime:

```sql
create table public.integracao_revisoes_eventos(
  id bigint generated always as identity primary key,
  modulo text not null, registros jsonb, em timestamptz not null default now());
-- no gatilho: insert into public.integracao_revisoes_eventos(modulo,registros) values (tg_argv[0], ...);
-- limpeza diária por cron do que tiver mais de 1 dia.
```

Por ora basta a regra operacional: nenhuma escrita em massa em horário comercial.

---

## 2. `pg_stat_statements` (desde 25/11 20:15:47 UTC; 687 instruções, 0 descartes)

Tempo total por papel: `authenticated` 9.117 s em 644.449 chamadas; Realtime/admin 1.447 s; `service_role` 110 s. Só instruções concluídas entram (as canceladas por tempo-limite aparecem só nos logs).

### 2.1 Maior tempo total (ligadas ao Integração)

| # | Instrução | Chamadas | Total | Média | Máx | Buffers/chamada |
|---|---|---|---|---|---|---|
| 1 | `GET integracao_moradores` (índice de clientes, `LIMIT/OFFSET`) | 2.806 | 2.500 s | 892 ms | **4.123 ms** | 156.146 |
| 2 | `rpc/integracao_moradores_carga` (3 argumentos, versão antiga) | 5.283 | 1.787 s | 338 ms | **7.298 ms** | 11.369 |
| 3 | `GET integracao_calendario` | 4.494 | 544 s | 121 ms | 947 ms | 1.104 |
| 4 | `GET erp_mensagens` | 4.497 | 226 s | 50 ms | 873 ms | 478 |
| 5 | `GET integracao_nucleos` | 8.991 | 200 s | 22 ms | 1.617 ms | 686 |
| 6 | `GET integracao_auditoria` | 12.364 | 195 s | 16 ms | 1.165 ms | 4.278 |
| 7 | `rpc/integracao_suporte_operar` | 26.272 | 181 s | 6,9 ms | 1.369 ms | 233 |
| 8 | `rpc/integracao_documentos_observacoes_operar` | 765 | 158 s | 207 ms | **2.665 ms** | 2.085 |
| 9 | `GET processos_kanban_andamentos` | 9.010 | 107 s | 12 ms | **2.938 ms** | 220 |
| 10 | `rpc/integracao_mailing_contadores` | 12.528 | 96 s | 7,7 ms | 317 ms | 215 |
| 11 | `GET integracao_remessas` | 5.025 | 92 s | 18 ms | **2.268 ms** | 254 |
| 12 | `rpc/integracao_ponto` | 3.700 | 91 s | 25 ms | 1.328 ms | 684 |
| 13 | `GET integracao_arquivos` | 5.412 | 89 s | 16 ms | 879 ms | 639 |
| 14 | `GET processos_kanban` | 9.007 | 88 s | 9,7 ms | **3.005 ms** | 636 |
| 15 | **`rpc/integracao_gravar`** | **436** | **70 s** | **161 ms** | **708 ms** | 2.243 |
| 16 | `rpc/integracao_contagens_clientes` | 5.027 | 68 s | 14 ms | 723 ms | — |
| 17 | `rpc/integracao_crm_contexto` (service_role) | 511 | 61 s | 119 ms | 1.893 ms | 593 |
| 18 | `rpc/integracao_moradores_carga` (4 argumentos, versão nova) | 232 | 54 s | 234 ms | 798 ms | 20.098 |
| 19 | `GET meta_historico` | 5.909 | 50 s | 8,4 ms | 1.050 ms | 1.320 |
| 20 | `GET integracao_moradores` (índice, por chave — versão nova) | 759 | 59 s | 78 ms | 307 ms | 12.426 |
| 21–25 | `integracao_planos`, `planos_trabalho`, `integracao_crm_chatwoot_resumo`, `processos_kanban_historico`, `integracao_metas` | 255–4.508 | 39–47 s | 9–173 ms | 357–2.528 ms | — |

As duas primeiras somam 4.287 s, **47% de todo o tempo de banco do app**.

### 2.2 Acima de 2 s de máximo

| Instrução | Máx | Chamadas | Observação |
|---|---|---|---|
| `integracao_moradores_carga` (antiga) | 7.298 ms | 5.283 | a 0,7 s do limite; 10 cancelamentos nos logs em 24–27/11 |
| `integracao_crm_metas_painel` (p_inicio, p_fim, p_parado_dias, p_limite) | 4.150 ms | 2 | média 3.952 ms, 1,69 milhão de buffers por chamada |
| `GET integracao_moradores` (OFFSET) | 4.123 ms | 2.806 | 3 cancelamentos em 24/11, 1 em 23/11 |
| `GET processos_kanban` | 3.005 ms | 9.007 | média 9,7 ms: pico de instância, não da consulta |
| `GET processos_kanban_andamentos` | 2.938 ms | 9.010 | idem |
| `integracao_documentos_observacoes_operar` | 2.665 ms | 765 | 1 cancelamento em 24/11 |
| `integracao_financeiro_resumo` | 2.662 ms | 2 | |
| `GET processos_kanban_historico` | 2.528 ms | 4.505 | média 9 ms: pico de instância |
| `GET integracao_remessas` | 2.268 ms | 5.025 | idem |

Nenhuma instrução de gravação passa de 2 s. Os máximos de leituras baratas (média de 9–18 ms com máximo de 2–3 s) indicam travamentos da instância inteira, não consulta lenta.

### 2.3 Causa das piores

**`GET integracao_moradores` com OFFSET** — `EXPLAIN` (sem ANALYZE, como `authenticated`):

```
Limit  (cost=38115.71..38116.22)
  -> Index Scan using integracao_moradores_pkey  (cost=36673.08..38111.69)
       Index Cond: (colecao = 'processos')
       Filter: perfil ativo AND CASE referencia_tabela
                 WHEN 'processos_kanban' THEN referencia_id = ANY (hashed SubPlan 19) ...
                 WHEN 'fin_receb_clientes' THEN referencia_id = ANY (hashed SubPlan 107) ... (12 ramos)
       SubPlan 107 -> Seq Scan on fin_receb_clientes (cost=4.52..36204.46 rows=11263)
                        Filter: ... OR id = ANY (hashed SubPlan 103 -> Seq Scan on integracao_crm_cards)
```

Três causas somadas:

1. **RLS com subconsulta por tabela inteira.** A política `ler` usa `referencia_id IN (SELECT id FROM <tabela>)` em 12 ramos. Cada página refaz a varredura de `fin_receb_clientes` (11.626 linhas, com a RLS dela, que por sua vez varre `integracao_crm_cards`). O custo inicial é 36.673 de 38.116 — 96% do custo é montar o conjunto de ids visíveis, pago de novo em cada uma das ~23 páginas.
2. **OFFSET projeta o que descarta.** A projeção `dados->'requerente'->>'nome'` é calculada no nó de varredura, antes do `Limit`, então cada linha pulada abre o `dados` no TOAST (49 MB de TOAST para 11.445 linhas). Daí 156 mil buffers por chamada contra 12,4 mil da versão por chave.
3. **jsonb sem coluna própria** para os campos do índice (nome, código, município, remessa, núcleo).

A versão por chave já está publicada (BD-C1, 30/11) e custa 11 vezes menos. As 2.806 chamadas da versão OFFSET são anteriores à publicação ou de aparelhos com build antigo em cache. Como todos reportam `8784e27-sync-v4`, não dá para saber quais.

**`integracao_moradores_carga` (3 argumentos)** — mesma política de RLS por trás; a versão de 4 argumentos (`clientes_paginados`, 30/11) tem máximo de 798 ms. Mesmo diagnóstico: resolvido no build novo, vivo nos antigos.

**`integracao_crm_metas_painel`** — 4 s e 1,69 milhão de buffers com só 2 chamadas. Fora do caminho de sincronização, mas é a consulta mais cara por chamada do sistema.

Correções:

| Correção | Esforço | Risco |
|---|---|---|
| Fazer os aparelhos antigos atualizarem (e corrigir `VITE_BUILD_ID` para identificar o build) | P | baixo |
| Reescrever a política `ler` das tabelas próprias para o ramo dominante usar `EXISTS` por PK em função `STABLE SECURITY DEFINER` que já decide o acesso do usuário uma vez por consulta, em vez de `IN (SELECT id FROM fin_receb_clientes)` | M | médio (é regra de acesso: exige teste por perfil) |
| Colunas geradas ou tabela-resumo para o índice de clientes (nome, código, município, remessa, núcleo), para não abrir o TOAST | M | baixo |

---

## 3. Conflitos PT409 e revisões

### 3.1 Como o banco detecta

Não há coluna de versão por registro. `integracao_revisoes` é só aviso de leitura. O conflito é por **comparação do valor anterior**:

1. O cliente manda, por operação, `expected` (valor que tinha) e `changes` (valor novo).
2. O servidor trava o registro (`FOR UPDATE`) e, para cada chave de `expected`, compara com o valor atual.
3. Se difere e a chave está em `changes`: mescla em três vias com `integracao_mesclar_json_seguro(base, local, remoto)`.
   - objeto jsonb: mescla chave a chave, recursivamente;
   - lista de objetos com `id` único: mescla item a item;
   - escalar (ou lista simples) alterado dos dois lados com valores diferentes: **PT409** `Alterações diferentes em <tabela>. Revise o campo <campo>`.
4. Se difere e a chave **não** está em `changes` (ou a operação é exclusão): **PT409** `O registro mudou antes da exclusão ou alteração`.

Exceções embutidas: `lidaPor` em chat e notificações (marca de leitura nunca conflita) e conclusão repetida de `meta_checklist`.

### 3.2 Granularidade

| Caso | Granularidade | Fonte |
|---|---|---|
| Edição de tabela canônica (`metas`, `fin_receb_clientes`, `processos_kanban`…) | **campo**: `expected` só tem as colunas alteradas | `dados-compartilhados.js:505–510` |
| Edição de tabela própria (`integracao_moradores` etc.) | **chave dentro de `dados`**: `expected:{dados: anterior}` e mescla recursiva | linhas 713, 728 |
| **Exclusão de registro canônico** | **registro inteiro**: `expected: b.row` com todas as colunas | linha 501 |
| **`processos_kanban` marcado como excluído** | **registro inteiro**: `expected: b.row`, `changes:{excluido_erp:true}` | linha 500 |
| **Exclusão em tabela própria** | **`dados` inteiro**, sem mescla | linha 680 |
| Inserção repetida de registro que já existe | coluna a coluna contra o existente; valor diferente → PT409 `O item já foi criado com outro valor` | função |

### 3.3 Respostas

- **Dois usuários editando campos diferentes do mesmo registro conflitam?** Não em edição. Colunas diferentes não entram no `expected` um do outro; chaves diferentes dentro de `dados` são mescladas. Conflitam se um deles **exclui** o registro (ou arquiva o processo do kanban) depois que o outro mudou qualquer coluna.
- **Dois aparelhos da mesma conta?** Mesma regra, sem tratamento especial. A única proteção por conta é a idempotência por `pedido`.
- **Um gatilho que altera o registro faz a próxima gravação do mesmo aparelho conflitar com ela mesma?**
  - Em edição, não: se o gatilho mudou a chave X e a edição seguinte não mexe em X, a mescla aceita o valor do servidor.
  - Em exclusão e no arquivamento do kanban, **sim**: `expected` leva a linha inteira, inclusive `updated_at` e qualquer coluna que um gatilho BEFORE tenha reescrito. Se o aparelho não incorporou a imagem canônica do recibo anterior antes de montar a exclusão, a exclusão conflita com a gravação anterior dele mesmo. O recibo só devolve as colunas alteradas mais `created_at`/`updated_at`, então uma coluna reescrita por gatilho que não estava em `changes` nunca chega ao aparelho por esse caminho.
  - Em inserção repetida com outro `pedido`: se um gatilho BEFORE reescreveu uma coluna enviada pelo cliente (por exemplo `codigo` em `proteger_codigo`), a repetição conflita consigo mesma. **Hipótese** — depende de o cliente trocar o `pedido`.

### 3.4 Frequência real

Nos logs do Postgres de 22/11 14:15 a 30/11 14:15 **não há nenhum PT409 vindo de `integracao_gravar`** (os únicos 3 PT409 são do Financeiro, em 25/11). Os itens `bloqueado_conflito/PT409` que os aparelhos reportam (metas 1, arquivos 3) são anteriores a 22/11 ou foram detectados no aparelho (fase `preparacao`). Estão parados, não em repetição.

Consequência: o mecanismo de falso conflito do item 3.2 está **confirmado no código**, mas que ele seja a origem dos 4 conflitos atuais é **hipótese**. O par `arquivos/PT409=1` com 158 e 134 pendentes atrás, em dois usuários da Topografia, é compatível com exclusão de arquivo cujo `dados` mudou.

Correção no servidor (esforço P, risco baixo), dentro de `integracao_gravar`, no laço de comparação: na exclusão, ignorar colunas mantidas pelo servidor.

```sql
-- antes de comparar cada chave de expected:
IF a.key IN ('updated_at','created_at','atualizado_em','concluido_em') THEN CONTINUE; END IF;
```

Correção de fundo (esforço M): no cliente, exclusão e arquivamento mandam em `expected` só a chave e os campos que justificam a decisão, e não a linha inteira. Fica com a frente do cliente.

---

## 4. Erros recorrentes nos logs

### 4.1 Contagem por dia (logs do Postgres, janelas de 24 h terminando às 14:15 UTC)

| Janela (até 14:15 de) | `Instalação indisponível` | `invalid column for filter modulo` | statement timeout | 23514 `crm_cards_status_check` | deadlock | lock timeout | Outros |
|---|---|---|---|---|---|---|---|
| 23/11 | 15 | 6 | 1 | 0 | 0 | 0 | 24× 23505 do Storage (objeto já existe) |
| 24/11 | 561 | 13 | 6 | 0 | 0 | 0 | 1× 23P01 `integracao_reserva_sem_sobreposicao` |
| 25/11 | 623 | 14 | **37** | 0 | 0 | 0 | **55.951× `Um orçamento foi fechado` (40001)**; 6× `autovacuum worker took too long to start` |
| 26/11 | 466 | 6 | 0 | 0 | 0 | 0 | 1× `Status comercial só pode ser alterado…` (P0001) |
| 27/11 | 521 | 5 | 0 | 1 | 0 | 0 | |
| 28/11 | 577 | 2 | 3 | 1 | 0 | 0 | |
| 29/11 | 0 | 0 | 0 | 0 | 0 | 0 | fim de semana |
| 30/11 | 273 | 2 | 0 | **6** | 0 | 0 | |

Na borda (HTTP), por dia civil:

| Dia | Requisições | Cargas completas | `integracao_gravar` OK | `gravar` falhou | 520/521/522/525 | HTTP 500 | Maior tempo |
|---|---|---|---|---|---|---|---|
| 23/11 | 271.778 | 4.285 | 261 | 0 | 0 | 1 | 8,8 s |
| 24/11 | ~337.000 | ~5.400 | 416 | 1 | 110 | 26 | **125 s** |
| 25/11 | ~257.000 | — | 272 | 1 | **2.807** | 1 | 452 s |
| 26/11 | 183.837 | 2.995 | 108 | 0 | 0 | 0 | 3,5 s |
| 27/11 | 281.604 | 4.403 | 378 | 2 | 0 | 3 | 10,7 s |
| 30/11 (até 14:15) | 44.643 | ~505 | 83 | 6 | 0 | 0 | 0,99 s |

### 4.2 `Instalação indisponível` (42501)

- **Qual chamada:** `rpc/integracao_suporte_operar` com `acao='contatar'` (linha 54 de `integracao_suporte_privado.operar`). O executor de suporte remoto de cada aparelho chama `contatar` e `receber` a cada ~30–45 s.
- **De quais aparelhos:** de **um único aparelho de um único usuário** (Comercial, o `e05140` das evidências). Hoje: 277 respostas 403, 1 usuário, 2 sessões, 1 navegador. Os outros 12 usuários ativos só recebem 200, e esse mesmo usuário teve 29 respostas 200 de outra sessão (10:53–11:18): o problema é de um aparelho, não da conta. O mesmo padrão (1 usuário) vale para 24, 25, 26 e 27/11 (774, 658, 375 e 809 respostas 403).
- **Por que falha sempre:** o `contatar` faz `INSERT ... ON CONFLICT (usuario_id, instalacao_id) DO UPDATE ... WHERE prova_hash = excluded.prova_hash AND diagnostico_instalacao_id = excluded.diagnostico_instalacao_id`. Se a instalação já está registrada com outra prova ou com outro id de diagnóstico, nenhuma linha é afetada e a função levanta o erro. O id de diagnóstico vive no `localStorage` (`integracao-diagnostico-instalacao`); o vínculo de suporte vive em outro armazenamento. Se um deles foi recriado e o outro não, o par nunca mais confere. No banco, esse aparelho reporta diagnóstico às 14:13 de hoje, mas não existe registro de suporte com o mesmo id de diagnóstico; os 2 registros de suporte do usuário tiveram o último contato em 27/11 20:17.
- **Ruído ou sintoma:** as duas coisas.
  - Não interfere em gravação nem em leitura (resposta em 51 ms, sem trava).
  - É sintoma de **aparelho inalcançável pelo suporte remoto**: esse aparelho tem 2 itens bloqueados e 4 pendentes e não pode receber diagnóstico, consulta de recibo nem retomada. É exatamente o tipo de aparelho que o suporte remoto existe para destravar.
  - O cliente repete para sempre, sem recuo.
- **Qual das duas causas (prova ou id de diagnóstico):** não dá para saber pelo banco. **Hipótese** de que seja o id de diagnóstico.

Correção (esforço P, risco baixo-médio — é decisão de segurança): aceitar a troca do id de diagnóstico quando a prova confere.

```sql
on conflict(usuario_id,instalacao_id) do update
  set versao=excluded.versao, protocolo=excluded.protocolo, ultimo_contato=excluded.ultimo_contato,
      diagnostico_instalacao_id=excluded.diagnostico_instalacao_id
  where integracao_suporte_privado.dispositivos.prova_hash=excluded.prova_hash;
```

No cliente: ao receber 42501 no `contatar`, recriar o vínculo uma vez e parar de repetir.

### 4.3 `invalid column for filter modulo` (P0001)

- Vem de `realtime.subscription_check_filters()`, do gerenciador de assinaturas do Realtime. O erro sai quando uma assinatura tem **filtro na coluna `modulo`** e o papel do token não tem `SELECT` nessa coluna da tabela assinada, ou a tabela não tem a coluna.
- **Não tem relação com a coluna `registros`.** O erro já aparecia em 23/11 (6 a 14 por dia), e `registros` foi criada em 30/11 01:11.
- **Não vem do cliente deste repositório:** `src/tempo-real.js:15` assina `integracao_revisoes` sem filtro, e as 6 assinaturas ativas agora têm `filters = {}` e papel `authenticated`.
- Conferência pedida:
  - publicação `supabase_realtime`: 2 tabelas (`integracao_revisoes` com `modulo`, `versao`, `registros`; `financeiro_modulos_sinal` com `chave`, `revisao`, `atualizado_em`);
  - `authenticated` tem `SELECT` nas 3 colunas de `integracao_revisoes`; `anon` não tem nenhum;
  - RLS: uma política de leitura (`EXISTS` em `profiles` ativo);
  - identidade de réplica padrão (PK).
- **Origem provável (hipótese):** outro aplicativo no mesmo projeto (o Financeiro assina `financeiro_modulos_sinal`, que não tem coluna `modulo`) ou uma conexão que caiu para o papel `anon`. O log de borda não traz a origem das conexões de WebSocket.
- **O tempo real está funcionando para todos?** Para o Integração, sim, pelo que se mede: 6 assinaturas ativas para 8 aparelhos com contato nos últimos 10 minutos; 70 conexões de WebSocket aceitas (101) entre 10:37 e 14:22; 0 erros no log do Realtime; atraso dos slots de replicação de 39 kB. Não dá para provar aparelho por aparelho: o banco não registra qual instalação está assinada.

### 4.4 Tempo-limite (`canceling statement due to statement timeout`)

47 no período, **nenhum em `integracao_gravar`**. Todos em leituras, e em rajadas no mesmo segundo:

- 24/11 12:21–13:59: 6 (`integracao_moradores`, `integracao_moradores_carga`).
- 24/11 14:42–14:47: ~25 (`meta_historico` 12, `integracao_moradores_carga`, `integracao_moradores` 3, `integracao_notificacoes` 3, mais `metas`, `kanban`, `remessas` e o próprio gerenciador do Realtime).
- 24/11 17:36–17:41 e 25/11 13:44: ~12, de novo várias tabelas no mesmo segundo.
- 27/11 15:00:56: 3 (`integracao_moradores_carga`, 3 usuários no mesmo segundo).

Rajada em tabelas pequenas no mesmo segundo é travamento da instância, não consulta ruim.

### 4.5 O que aconteceu em 24 e 25/11

Três fatores coincidiram na mesma instância:

1. **Laço de repetição do Financeiro.** De 24/11 18:52 a 25/11 11:06, 55.951 erros `Um orçamento foi fechado. Atualize a tela antes de salvar.` com SQLSTATE **40001**, vindos de `financeiro_revisar_solicitacao` → `financeiro_guard_budget_close`. É ~1 por segundo durante 16 horas, madrugada inclusive, a partir de 3 requisições que terminaram em 504 após 125 s. O PostgREST reexecuta a transação quando recebe 40001 (falha de serialização); um `RAISE` de regra de negócio com esse código vira laço. Às 11:06:49 de 25/11 o código passou a PT409 e o laço parou. As duas funções ainda contêm o código 40001 no corpo; a externa hoje converte para PT409.
2. **Carga de leitura**: 257–337 mil requisições por dia, pico de 52.355 por hora (24/11 14h UTC).
3. **Recargas do cache de esquema do PostgREST em horário comercial**: 8 em 24/11 (13:51–20:07) e 10–12 em 25/11 (11:06–20:23). Cada recarga recria o pool de 20 conexões. Em 24/11 18:58:13 o PostgREST perdeu o banco (58 mensagens `Could not query the database for the schema cache`). Nas últimas 24 h foram 15 recargas, a última às 13:26 UTC de hoje (10:26 em Brasília).

Resultado: em 25/11, 2.159 respostas 520/522/525 entre 12:30 e 14:00 e 648 entre 19:30 e 20:15 (10 usuários, ~19,5 s de espera cada), 6 avisos `autovacuum worker took too long to start` (13:28–13:42) e o reinício do Postgres às 20:15:47. Entre as falhas: 65 `integracao_consultar_pedido` com 522 e 102 `integracao_sincronizacao_dispositivos` com 522.

**Cenário que gera pendência:** o aparelho envia, a resposta não volta (522 depois de ~19 s) → `resultado_desconhecido/TRANSPORTE`; a consulta de recibo também falha → `retomada_manual`; a releitura de confirmação estoura 8 s → `confirmado_aguardando_leitura/LEITURA_DIVERGENTE`. Bate com os 13 itens em `releitura` e com os `TRANSPORTE` das evidências, todos de aparelhos com último contato entre 19 e 26/11. A ligação item a item é **hipótese**; a instabilidade é **confirmada**.

---

## 5. Realtime e leitura

- **Publicação:** 2 tabelas em `supabase_realtime`. Só `integracao_revisoes` importa para o Integração. Nenhuma tabela de dados é publicada: o aviso leva módulo, versão e (em 2 módulos) ids.
- **Custo de RLS no Realtime:** a política é um `EXISTS` por PK em `profiles`. A consulta de leitura do WAL teve 216.642 execuções, média 6,6 ms, máximo 6,4 s, total 1.426 s em 4,75 dias. Aceitável.
- **O que a perda do tempo real provoca:** ao reconectar, o cliente chama `alterou(null)`, que é releitura completa. Além disso há o `tick` de 120 s (`use-dados-compartilhados.js:707`) e a releitura completa periódica, hoje de no máximo 7 min quando o tempo real não a dispensa.
- **Peso da carga completa:**
  - ~63 requisições por carga (≈40 tabelas e RPCs, mais as páginas de `integracao_moradores` e `fin_receb_clientes`);
  - ~2 s de tempo de banco por carga (9.117 s ÷ ~4.500 cargas);
  - hoje: ~505 cargas em 3,5 h para 15 usuários, contra 89 gravações (5,7 cargas por gravação);
  - 23–27/11: 2.995 a ~5.400 cargas por dia contra 108 a 417 gravações (**11 a 28 cargas por gravação**);
  - as 14 tabelas próprias pagam, em cada página, a política com subconsultas da seção 2.3.
- **Módulos sem aviso por registro:** 12 de 14. `auxiliar` (auditoria, arquivos, notificações) é incrementado em quase toda gravação de qualquer usuário (6.597 versões, o maior depois do CRM) e sempre com `registros = null`.

Correções:

| Correção | Esforço | Risco |
|---|---|---|
| Estender o aviso por registro (`sinalizar_revisao_registros`) a `auxiliar`, `processos`, `config`, `planos` | P–M | baixo (o gatilho já existe e cai para "todos" em caso de erro) |
| Carga condicional: o aparelho manda as 14 versões que conhece e o servidor devolve só os módulos que mudaram | M | médio |
| Uma RPC de carga por módulo, no lugar de ~40 requisições | G | médio |
| Não relançar carga completa na reconexão quando a versão dos 14 módulos não mudou (basta ler `integracao_revisoes`, 14 linhas) | P | baixo |

---

## 6. Advisors (performance e segurança), agrupados

Reproduzidos por consulta ao catálogo, com as mesmas regras dos lints do Supabase, sobre as 114 tabelas e 320 políticas do Integração e das tabelas compartilhadas com o ERP. (A lista bruta do `get_advisors` está na seção 10.)

| Grupo | Quantidade | Afeta gravação/leitura? |
|---|---|---|
| Política com `auth.uid()` sem `(select …)` — reavaliada por linha | 36 políticas em 29 tabelas, entre elas `integracao_pedidos` (2), `integracao_revisoes`, `integracao_complementos`, `integracao_auditoria`, `planos_trabalho`, `erp_eventos` | Pouco: `integracao_pedidos` é lida por PK e `integracao_revisoes` tem 14 linhas. Em `integracao_auditoria` (4.976 linhas, 12.364 leituras) pesa mais |
| Várias políticas permissivas para o mesmo comando | 85 combinações em 23 tabelas; piores: `etapas_plano` (6 em SELECT, INSERT e UPDATE), `etapa_responsaveis` (6), `planos_trabalho` (6 em SELECT), `profiles` (6 em SELECT), `entregaveis` e `comentarios_plano` (5) | Sim, em leitura: `profiles` é consultada dentro de quase toda outra política |
| Chave estrangeira sem índice | 76, quase todas `*_created_by` / `*_autor_id` → `profiles`; no caminho de gravação: `fin_receb_remessas.municipio_id`, `metas.setor_id`, `processos_kanban_historico.processo_id`, `ordem_servico_comentarios.ordem_servico_id`, `integracao_complementos.criado_por` | Só ao excluir ou trocar a chave do pai. Baixo |
| Índice não usado desde 25/11 | 80 de 118 não únicos (3,2 MB); no caminho de gravação: 3 em `integracao_moradores` (`autor`, `nucleo`, `atualizado`), 4 em `metas`, 4 em `integracao_nucleos`, 2 em `processos_kanban`, 2 em `integracao_arquivos`, 2 em `integracao_auditoria` | Leve em gravação. Ver nota abaixo |
| Tabela sem RLS | 0 | — |
| Funções usadas em política | 14, todas `STABLE`; 11 `SECURITY DEFINER` | Sem função volátil em política |
| Política de leitura com subconsulta por tabela inteira (não é lint, é o achado da seção 2.3) | as 14 tabelas próprias | **Sim — é o maior custo de leitura** |

Nota sobre `integracao_moradores`: 419 atualizações desde 25/11 e **0 HOT**. Toda gravação da ficha muda `updated_at` (índice `integracao_moradores_atualizado_idx`) e `dados` (índice de expressão em `nucleoId`), o que impede atualização HOT e reescreve os 6 índices. Os dois índices não tiveram nenhuma leitura no período. Removê-los devolveria o HOT (esforço P, risco baixo — confirmar antes com uma janela de observação maior, porque o contador zerou em 25/11).

---

## 7. Saúde

- **Instância:** `max_connections` 60, `shared_buffers` 256 MB, `effective_cache_size` 768 MB, `work_mem` 3,5 MB. Banco com 631 MB. É o menor porte de computação, compartilhado com o ERP/Financeiro.
- **Conexões agora:** 26 de 60. PostgREST 8 (7 ociosas, 1 ativa) de um pool de 20; Realtime 6; exportador de métricas 1; API de gestão 1. Nenhuma transação longa, nenhuma `idle in transaction`, 0 travas em espera.
- **Tuplas mortas:** nada relevante. `integracao_moradores` com 419 mortas em 11.445 (3,7%, abaixo do gatilho de 20% do autovacuum); `integracao_revisoes` aspirada a cada 1–2 min; `integracao_sincronizacao_dispositivos` 4.775 atualizações, 100% HOT; `integracao_suporte_privado.dispositivos` 12.814 atualizações, 100% HOT.
- **Autovacuum:** sem atraso hoje. Em 25/11 13:28–13:42 houve 6 avisos de que o worker não conseguiu iniciar — sinal de instância sem fôlego naquele momento.
- **Maiores tabelas do Integração:** `integracao_ia_eventos` 63 MB (24.632 linhas), `integracao_moradores` 54 MB (49 MB de TOAST), `integracao_crm_auditoria` 26 MB, `integracao_pedidos` 11 MB (6.229 recibos desde 12/11, 968 na última semana, média 1,4 kB, sem prazo de guarda), `integracao_auditoria` 4,4 MB. As maiores do banco são do Financeiro (`financeiro_estado_modulos_history` 185 MB, `financeiro_arquivos` 157 MB).
- **Configuração a ajustar (P, risco baixo):**
  - `idle_in_transaction_session_timeout` está em 0 para `authenticator`. Pôr 30 s evita que uma transação esquecida segure a linha de `integracao_revisoes`.
  - `lock_timeout` igual ao `statement_timeout` (8 s). Com `lock_timeout` menor (3 s), a espera por trava devolveria 55P03, distinguível de consulta lenta e sabidamente sem efeito no banco.

```sql
alter role authenticator set idle_in_transaction_session_timeout = '30s';
alter role authenticator set lock_timeout = '3s';
```

---

## 8. Funções da Vercel

**A gravação e o envio de arquivos não passam pela Vercel.** O navegador fala direto com o Supabase:

- gravação: `POST {supabase}/rest/v1/rpc/integracao_gravar`;
- anexos de metas: `POST {supabase}/storage/v1/object/documentos/...` (balde com limite de 50 MB; `x-upsert: false`; "já existe" é tratado como sucesso);
- arquivos do Integração: balde `integracao`, **sem limite de tamanho configurado**.

Rotas da Vercel na periferia do fluxo:

| Rota | Papel | Tempo-limite | Corpo | Risco para a sincronização |
|---|---|---|---|---|
| `/api/conexao` | teste de rede (204, sem banco) | padrão | — | se a Vercel falhar e o Supabase não, o aparelho pode se achar sem rede (verificar no cliente) |
| `/api/calendario-emails` | despacha convites depois de gravar evento | 120 s; cliente espera 30 s | — | nenhum: erro é engolido (`.catch(()=>{})`) |
| `/api/resumo-moradores` | leitura do resumo de pendências | 90 s | 1 MB → 413 | só leitura |
| `/api/ler-matricula` | IA sobre PDF/imagem | 300 s; cliente 290 s | recusa acima de 4,25 MB (arquivo de 3 MB em base64 dá ~4,0 MB; o limite da plataforma é 4,5 MB) | fora da fila; devolve 503 genérico se o leitor externo cair |
| `/api/financeiro-documentos` | idem, Financeiro | 120 s | recusa acima de 4,3 MB | fora da fila |
| `/api/financeiro-lembretes`, `/api/calendario-resumo` | cron diário | 300 s / 120 s | — | escrevem no banco às 12:00 e 10:00 UTC; volume pequeno |

No Storage: 24 erros 23505 em 22/11 e 1 em 23/11 e 25/11 (`idx_objects_current_version`) — reenvio de arquivo que já estava lá. O cliente trata como sucesso. Nas últimas 24 h não houve nenhum envio ao Storage.

Não há ponto na Vercel que devolva erro interpretável como falha definitiva de gravação.

---

## 9. Gargalos, em ordem de impacto

### G1 — Espelho do status do CRM derruba a gravação da ficha (23514) — **confirmado**

- **Evidência:** `integracao_crm_privado.sincronizar_status` (AFTER UPDATE em `integracao_moradores`) copia `dados.requerente.statusCRM` para `integracao_crm_cards.status`, que só aceita `Cliente novo`, `Negociação`, `Contrato`, `Cliente ativo`, `Perdido`. A ficha oferece também `Novo`, `Contato feito`, `Proposta enviada`, `Cliente Ativo` (`AbaCadastro.jsx:16`). Erros 23514: 6 hoje (11:23–13:52, 1 usuário, HTTP 400), 1 em 27/11 13:30 e 1 em 27/11 17:26. Já existem 16 fichas com valor fora do conjunto (`Cliente Ativo` 14, `Contato feito` 1, vazio 1).
- **Cenário:** o usuário do Comercial escolhe um status da ficha → a transação inteira é desfeita, inclusive os outros campos → item `bloqueado_validacao/processos/23514` → tudo atrás espera. Hoje: 9 itens bloqueados e 32 pendentes atrás, em 2 usuários.
- **Correção (P, risco baixo):** o gatilho deixa de espelhar o que o CRM não aceita, e normaliza a caixa.

```sql
-- em integracao_crm_privado.sincronizar_status(), ramo de integracao_moradores:
etapa := case lower(btrim(coalesce(new.dados->'requerente'->>'statusCRM','')))
  when 'cliente novo' then 'Cliente novo' when 'negociação' then 'Negociação'
  when 'contrato' then 'Contrato' when 'cliente ativo' then 'Cliente ativo'
  when 'perdido' then 'Perdido' else null end;
if etapa is null then return new; end if;   -- status só da ficha: não espelha, não falha
```

Para onde mapear `Novo`, `Contato feito` e `Proposta enviada` é decisão de produto. A lista da ficha também precisa ser alinhada (frente do cliente).

### G2 — Instabilidade da instância em 24–25/11 — **confirmado** (ligação com cada pendência: hipótese)

- **Evidência:** seção 4.5. 2.807 + 110 respostas 52x, 44 cancelamentos, reinício em 25/11 20:15:47.
- **Cenário:** resposta perdida → `resultado_desconhecido`; recibo e releitura falham → `retomada_manual`.
- **Correções:**

| Correção | Esforço | Risco |
|---|---|---|
| Subir o porte de computação (o banco de 631 MB não cabe com folga em 1 GB junto com o ERP) | P | baixo; reinício de ~2 min, fazer fora do expediente; custo mensal |
| Aplicar migrations fora do horário comercial (cada `NOTIFY pgrst` recria o pool) | P | nenhum |
| Proibir `ERRCODE 40001`/`40P01` em `RAISE` de regra de negócio; tirar o 40001 de `financeiro_guard_budget_close` | P | baixo (ERP) |
| Reduzir a carga de leitura (G4, G5) | M–G | médio |

### G3 — Falso conflito PT409 em exclusão e arquivamento (registro inteiro) — **mecanismo confirmado; origem dos 4 itens atuais é hipótese**

- **Evidência:** seção 3.2. 0 PT409 de `integracao_gravar` no servidor em 8 dias; os bloqueios existentes são antigos e não se repetem.
- **Cenário:** excluir um registro que outro usuário, o próprio aparelho ou um gatilho tocou em qualquer coluna → `bloqueado_conflito` → até 158 itens atrás.
- **Correção:** seção 3.4 (P no servidor, M no cliente).

### G4 — Leitura cara por RLS e OFFSET — **confirmado**

- **Evidência:** seção 2.3. 47% do tempo de banco em duas consultas; 14 cancelamentos nelas.
- **Cenário:** em pico, a releitura de confirmação passa de 8 s → HTTP 500 → `confirmado_aguardando_leitura`.
- **Correção:** atualizar os aparelhos antigos (P); reescrever a política `ler` (M).

### G5 — Carga completa em excesso — **confirmado**

- **Evidência:** seção 5. 11–28 cargas por gravação; ~63 requisições por carga.
- **Cenário:** é o que enche a instância e amplia G2 e G4.
- **Correção:** seção 5.

### G6 — Aparelho inalcançável pelo suporte remoto (`Instalação indisponível`) — **confirmado** (qual das duas causas: hipótese)

- **Evidência:** seção 4.2. 1 aparelho, 273–809 erros por dia útil, desde 23/11.
- **Cenário:** não cria pendência, mas impede destravar as 6 que esse aparelho tem.
- **Correção:** seção 4.2 (P).

### G7 — Serialização em `integracao_revisoes` — **risco latente; não observado**

- **Evidência:** seção 1.3. 0 esperas, 0 deadlocks.
- **Correção:** regra operacional agora; tabela de eventos se aparecer (M).

### G8 — `invalid column for filter modulo` — **confirmado que não afeta o Integração; origem é hipótese**

- **Evidência:** seção 4.3. 2–14 por dia desde antes de `registros` existir.
- **Correção:** localizar o assinante no outro aplicativo (P).

### G9 — Erros sem ERRCODE em `integracao_gravar` — **confirmado no código; baixa frequência**

- **Evidência:** `Pedido já utilizado para outra alteração`, `Registro indisponível ou sem permissão`, `Gravação não autorizada` e outros saem como P0001/HTTP 400, indistinguíveis entre si para o cliente (`integracao_consultar_pedido` usa 42501, 22023 e PT409 para os mesmos casos). 1 ocorrência em 8 dias.
- **Cenário:** `bloqueado_validacao/…/P0001` sem causa legível no diagnóstico.
- **Correção (P, risco baixo):** dar ERRCODE próprio a cada `RAISE` (42501 para permissão, PT409 para pedido reutilizado, 22023 para lote inválido).

---

## 10. Advisors do Supabase (`get_advisors`)

Executado às 14:29 UTC de 30/11. A saída de desempenho tem 148 mil caracteres e foi agregada por script (`scripts/resumo_advisors.py`, nesta pasta), sem ler achado por achado; a de segurança foi lida inteira. Os números batem com a contagem por catálogo da seção 6.

**Desempenho** (projeto inteiro → parte do Integração e das tabelas compartilhadas):

| Lint | Nível | Total | Integração/compartilhadas | No caminho de gravação/leitura |
|---|---|---|---|---|
| `unindexed_foreign_keys` | INFO | 95 | 76 em 58 tabelas | `meta_checklist` 2; `metas`, `meta_arquivos`, `meta_comentarios`, `meta_historico`, `entregaveis`, `planos_trabalho`, `processos_kanban`, `erp_eventos`, `fin_receb_remessas`, `integracao_complementos` 1 cada |
| `auth_rls_initplan` | WARN | 55 | 35 em 28 tabelas | `integracao_pedidos` 2; `integracao_revisoes`, `integracao_complementos`, `planos_trabalho`, `erp_eventos` 1 cada |
| `multiple_permissive_policies` | WARN | 149 | 113 em 23 tabelas | 4 cada em `metas`, `meta_arquivos`, `meta_checklist`, `meta_comentarios`, `meta_historico`, `meta_responsaveis`, `planos_trabalho`, `etapas_plano`, `entregaveis`, `profiles`; 3 cada em `fin_receb_clientes`, `fin_receb_municipios`, `fin_receb_remessas` |
| `unused_index` | INFO | 112 | 80 em 49 tabelas | `metas` 4, `integracao_nucleos` 4, `integracao_moradores` 3, e 2 cada em outras 11 tabelas |
| `no_primary_key` | INFO | 1 | 0 | `financeiro_privado.contas_espelho_historico` (ERP) |
| `auth_db_connections_absolute` | INFO | 1 | — | o Auth usa no máximo 10 conexões fixas; subir o porte não aumenta esse número sem trocar para alocação percentual |

**Segurança:**

| Lint | Nível | Total | Observação |
|---|---|---|---|
| `rls_enabled_no_policy` | INFO | 54 | tabelas de esquemas privados e de filas, acessadas só por função `SECURITY DEFINER`. Intencional; não afeta desempenho |
| `authenticated_security_definer_function_executable` | WARN | 59 | funções de API e as funções usadas em política (`is_active_user`, `is_erp_admin`, `can_manage_core`…). Não afeta desempenho |
| `anon_security_definer_function_executable` | WARN | 1 | `public.financeiro_storage_permitido` pode ser chamada sem login. É do Financeiro; vale revogar de `anon` |

Documentação dos lints: https://supabase.com/docs/guides/database/database-linter

Nenhum aviso dos advisors aponta o custo real de leitura (a política com subconsulta por tabela inteira da seção 2.3); esse achado só aparece no `EXPLAIN`.

---

## 11. Limites desta auditoria

- `pg_stat_statements` e `pg_stat_*` só cobrem de 25/11 20:15 em diante (reinício). Os números de "índice não usado" e de HOT valem para 4,75 dias.
- Os logs de borda não trazem a origem das conexões de WebSocket nem o corpo das requisições; a atribuição do erro de filtro do Realtime e da causa exata do `Instalação indisponível` ficou como hipótese.
- O `EXPLAIN` foi feito sem `ANALYZE` e com um usuário inexistente; mostra a forma do plano, não o tempo real por perfil.
- Não foi possível ligar cada pendência de aparelho a um evento do servidor: o diagnóstico dos aparelhos não traz o instante do erro.
- A versão reportada pelos aparelhos é fixa (`8784e27-sync-v4`), então não se sabe quantos ainda rodam o build anterior a 30/11.
