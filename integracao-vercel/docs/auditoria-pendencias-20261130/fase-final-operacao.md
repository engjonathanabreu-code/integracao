# Fase final — operação do banco (PEND-31, PEND-32, PEND-33)

Data: 03/12/2026 (preparação). **Aplicação: 04/12/2026**, com autorização do dono,
das 09h23 às 09h44 (horário de Brasília). O dono escolheu aplicar já pela manhã
(exceção combinada da regra 3.1), depois que a janela da noite de 03/12 não rodou.
Cada passo teve prova antes e depois; ver a seção 5.

Os SQL aplicados por migration estão em `supabase/migrations/` com cabeçalho
"APLICADA em 04/12/2026"; as reversões continuam em `supabase/operacoes/fase-final/`.

1. `20261204122305_pend32_aviso_por_registro.sql` — aplicada;
2. `20261204122656_pend31_politica_ler_clientes.sql` — aplicada;
3. `pend31-indices-moradores-hot.sql` — aplicado, um comando por vez, fora de
   transação (fica em `operacoes/fase-final/`, porque CONCURRENTLY não roda numa migration);
4. os dois `alter role` da seção 3.2 — aplicados.

Cada passo tem reversão própria e independe dos outros.

---

## 1. PEND-31 — leitura

### 1.1 Aparelhos com build antigo

**O que foi conferido (PEND-05)**

O verificador de versão (`src/atualizacao-aplicativo.js`) entrou no commit
`f0ef086`, em 30/11/2026 às 22:22 (-03). Funcionamento:

- A cada 120 s ele lê `/version.json`.
- Só age quando duas leituras seguidas trazem a mesma versão nova.
- Com a fila vazia e sem edição em andamento, recarrega pelo ponto seguro
  (`atualizarSuporteComSeguranca`).
- Nos outros casos, mostra o aviso e deixa a decisão com quem está usando.

A navegação do service worker é "rede primeiro". Por isso, qualquer abertura
nova do aplicativo já carrega o build publicado.

A leitura nova de moradores entrou antes do verificador, nos commits `756834f`
e `92e4f96` (30/11, manhã): páginas de 500 por chave, com
`clientes_paginados`, em `src/carga-municipio.js`. Portanto, **todo build que
informa a versão real (`<sha>-<data>`) já usa a leitura nova e se atualiza
sozinho**.

**Quem ainda não se atualiza sozinho**

Antes do PEND-05, todo build informava o mesmo texto fixo, `8784e27-sync-v4`,
vindo da variável de ambiente. Esses aparelhos não têm o verificador. Podem ou
não ter a leitura nova: os builds entre a manhã e a noite de 30/11 já a tinham.

Situação de `integracao_sincronizacao_dispositivos` em 03/12, 18:00 UTC:

| versão | instalações | contato nos últimos 3 dias | último contato |
|---|---|---|---|
| 8ecd903-20261203T1347Z | 3 | 3 | 03/12 18:01 |
| d4eb55a-20261203T1549Z | 5 | 5 | 03/12 18:00 |
| **8784e27-sync-v4** | 21 | **4** | 03/12 18:00 |
| 5178660-20261203T0009Z | 7 | 7 | 03/12 18:00 |
| c4bb5f0, 7ca380f, f0ef086, c2e4593 | 7 | 7 | 02–03/12 |

Das 4 instalações `8784e27-sync-v4` com contato recente:

- duas falaram **hoje**:
  - instalação `9e9ab0…` (usuário `3998c1…`), às 18:00 UTC;
  - instalação `c1105a…` (usuário `df40ae…`), às 12:46 UTC;
- duas falaram em 30/11 (`42142c…`, `07c838…`).

São abas ou PWAs abertos desde antes da publicação do PEND-05, sem recarregar.

**O que fazer (sem contornar a segurança do suporte remoto)**

- No painel de suporte remoto, enviar o pedido **Atualizar** para as duas
  instalações ativas hoje.
  - O pedido usa `atualizarSuporteComSeguranca`, que só recarrega com a fila
    preservada.
  - Nada de limpar dados nem reinstalar.
- Se a instalação não responder ao suporte, pedir à pessoa que feche e abra o
  aplicativo uma vez. A rede-primeiro do service worker entrega o build novo.
  Não pedir limpeza de dados.
- As de 30/11 se resolvem na próxima abertura.

**O que acontece com um build antigo que não for atualizado**

- Ele continua funcionando.
- O servidor mantém a chamada antiga de `integracao_moradores_carga` (sem
  `clientes_paginados`), que é mais cara.
- Sobre os avisos por registro deste PEND-32:
  - o build antigo trata ids fora de Metas e Clientes como "desconhecido" e
    relê o módulo, como hoje;
  - a auditoria nova aparece nele na próxima releitura do auxiliar ou na
    releitura completa (até 7 min).

**Prova (só leitura), para repetir até sumir `8784e27-sync-v4` dos últimos dias**

```sql
select versao, count(*) instalacoes,
       count(*) filter (where ultimo_contato > now() - interval '3 days') ativas_3d,
       max(ultimo_contato) ultimo
  from integracao_sincronizacao_dispositivos group by 1 order by ultimo desc;
```

### 1.2 Política `ler` das 14 tabelas de complemento

Arquivo: `supabase/migrations/20261204122656_pend31_politica_ler_clientes.sql` (APLICADA em 04/12/2026), com reversão. Teste:
`tests/pend31-politica-ler-sql.test.js` (PGlite: mesmas linhas por perfil antes
e depois, recusa se a premissa mudar, e reversão ao texto original).

**Problema.** O ramo de clientes da política,
`referencia_id IN (SELECT origem.id FROM fin_receb_clientes origem)`, passa
pela RLS de `fin_receb_clientes`. O banco monta a lista de 11,6 mil clientes
com varredura sequencial filtrada em **toda** consulta às 14 tabelas, inclusive
em cada página de 500 da carga de moradores.

**EXPLAIN (sem ANALYZE)**

Consulta medida: uma página da carga de moradores, como `authenticated`, com um
perfil ativo de Topografia.

| | custo de partida da consulta | parte de clientes |
|---|---|---|
| antes | 37.145,83 | Seq Scan on fin_receb_clientes: 36.671,52 (98,7%) |
| depois (estimado) | ~800 | corpo da função: Index Only Scan na pkey, 322,12 |

O "depois" é estimado porque a função não pode ser criada nesta fase:

- o custo do corpo da função foi medido com EXPLAIN, como dono e sem RLS;
- a troca no plano (hashed SubPlan sobre a função) foi conferida no PGlite.

**Equivalência**

- A política `ler` já exige perfil ativo.
- Em `fin_receb_clientes`, a política permissiva `integracao_financeiro_consulta`
  deixa qualquer perfil ativo ver todos os clientes. Logo, o ramo antigo
  sempre devolveu todos os ids.
- A função devolve todos os ids só para perfil ativo.
- O SQL **recusa aplicar** se:
  - `integracao_financeiro_consulta` tiver mudado;
  - existir uma política RESTRICTIVE de leitura em `fin_receb_clientes`.

Conferido em 03/12 por leitura:

- as 14 políticas têm exatamente um ramo de clientes no formato esperado;
- `integracao_financeiro_consulta` está igual ao texto que o SQL confere.

### 1.3 Índices sem uso de `integracao_moradores`

Arquivo: `pend31-indices-moradores-hot.sql` (APLICADO em 04/12/2026), com reversão.

Prova em `pg_stat_user_indexes`, 03/12 ~17:55 UTC (contadores desde 25/11 20:15):

| índice | idx_scan | tamanho |
|---|---|---|
| `integracao_moradores_nucleo_idx` (`dados->>'nucleoId'`) | **0** | 208 kB |
| `integracao_moradores_atualizado_idx` (`updated_at desc`) | **2** (consultas avulsas, não do app) | 248 kB |
| pkey | 36.394 | 1.056 kB |
| `integracao_financeiro_cliente_idx` | 33.524 | 872 kB |

Atualizações na tabela: 935, sendo **0 HOT**. Toda gravação de ficha muda
`updated_at` e `dados`, exatamente as expressões desses dois índices.

O comando usa `DROP INDEX CONCURRENTLY`, que não bloqueia leituras nem
gravações.

---

## 2. PEND-32 — cargas completas por gravação

### 2.1 O que mudou

**Banco** (APLICADO em 04/12/2026): `supabase/migrations/20261204122305_pend32_aviso_por_registro.sql`, com reversão. Teste:
`tests/pend32-aviso-por-registro-sql.test.js`.

- As 18 tabelas "folha" dos módulos processos, planos, calendário, chat,
  usuários, config e auxiliar passam a avisar `tabela:chave`.
- Tabela pai na transação, ou mais de 50 linhas, continuam avisando o módulo
  inteiro (`null`).
- `integracao_auditoria` deixa de avisar o módulo auxiliar.
- CRM, Ponto, Semanal e Marketing ficam como estão. Os aparelhos leem esses
  módulos por grupo, não pela base.

**Aplicativo**: `src/avisos-registros.js`, `src/use-dados-compartilhados.js`,
`src/sincronizacao-regras.js`.

- Aceita `tabela:chave` só de tabela folha do próprio módulo (`CHAVE_AVISO`).
  Qualquer outro id vira "desconhecido".
- Processos, planos, calendário e chat relêem só as linhas avisadas, pela
  leitura por escopo, quando a base completa é recente. Caso contrário, relêem
  o grupo.
- Config e usuários (tabelas pequenas) relêem o grupo, mas sem o auxiliar.
- Quando o módulo relido grava auditoria, o aparelho pede junto **só as linhas
  novas** da auditoria (leitura incremental, já existente).
- Segunda aba da mesma conta: com o tempo real conectado, o aviso da fila entre
  abas não força mais carga completa. A aba recebe o aviso do banco, com os
  ids, como qualquer outro aparelho. Sem tempo real, continua como antes.
- Com o banco atual, tudo continua funcionando: avisos sem ids relêem o módulo,
  como hoje.

### 2.2 Medição

Teste `tests/cargas-gravacao.browser.cjs`: hook real, IndexedDB real, servidor
e tempo real fictícios.

- "Carga completa" = leitura inteira das 5 tabelas-marca de grupos diferentes.
- "Requisições" = tudo o que o aparelho pediu depois da gravação ou do aviso.
- "Banco atual" = avisos de hoje (`metas:[id]` + `auxiliar:null`;
  `processos:null` + `auxiliar:null`).
- "Banco novo" = avisos com o SQL acima.

| cenário | código antigo, banco atual | código novo, banco atual | código novo, banco novo |
|---|---|---|---|
| quem grava | 0 / 48 | 0 / 48 | 0 / 46 |
| outro aparelho, meta | 0 / 17 | 0 / 17 | 0 / 15 |
| outro aparelho, andamento de processo | 0 / 8 | 0 / 8 | 0 / 7 (só o andamento, filtrado) |
| **segunda aba da mesma conta** | **1 / 46** | **0 / 17** | **0 / 15** |
| aba que grava | 0 / 48 | 0 / 48 | 0 / 46 |

Formato: cargas completas / requisições.

Para comparar: o código antigo com o banco novo fazia 0 / 45, 0 / 14, 0 / 5,
1 / 46 e 0 / 45. No andamento, ele relia o grupo de processos inteiro (5
tabelas) sem o auxiliar.

No andamento, a contagem de requisições cai pouco, mas a de linhas cai muito:

- **antes**: relê o grupo de processos inteiro (em produção, 795 processos,
  605 andamentos e 736 núcleos), mais o auxiliar inteiro;
- **depois**: relê um andamento pelo id, mais as tabelas que a leitura por
  escopo sempre relê (perfis 19, usuários 15, arquivos 380).

**Conclusão verificada.** No teste, uma gravação só provocava carga completa na
segunda aba da mesma conta. Isso acabou com o tempo real conectado.

**Hipótese.** A proporção de produção (5,7 a 28 cargas completas por gravação,
em E-banco.md) vem sobretudo das cargas completas que não dependem de gravação:

- releitura periódica (no máximo a cada 7 min);
- reconexão do tempo real (`alterou(null)`);
- foco ou volta da rede.

Próximo passo recomendado, não feito aqui: trocar a releitura periódica de 7
min por uma conferência barata de `integracao_revisoes` (uma linha por módulo).
Ela releria só os módulos cuja versão mudou sem aviso.

Medir em produção depois de aplicar: cargas completas por hora contra gravações
por hora, nos logs da API (`GET meta_setores` sem filtro ≈ uma carga completa),
antes e depois.

---

## 3. PEND-33 — recomendações de operação (3.2 aplicada em 04/12/2026)

### 3.1 Migrations e SQL fora do horário comercial

- Cada `notify pgrst,'reload schema'` (toda migration termina assim) recria o
  pool de 20 conexões do PostgREST.
- Em 24 e 25/11 houve 8 e 10–12 recargas em horário comercial. Em 24/11, às
  18:58, o PostgREST perdeu o banco.
- **Regra**: aplicar migration, SQL operacional e correção em massa só fora do
  expediente (antes das 7h ou depois das 19h, horário de Brasília, ou no fim de
  semana). Exceção: correção urgente combinada com o dono.
- Escrita em massa (importação, correção pelo editor SQL) também só fora do
  expediente. Uma transação longa em tabela rastreada segura a linha do módulo
  em `integracao_revisoes`, e toda gravação do módulo espera.
- Os SQL da fase final já trazem `set local lock_timeout='3s'`: desistem em vez
  de enfileirar gravações.

### 3.2 `idle_in_transaction_session_timeout` 30 s e `lock_timeout` 3 s — APLICADA em 04/12/2026

Antes, em `authenticator`: `statement_timeout=8s`, `lock_timeout=8s`, sem
`idle_in_transaction_session_timeout`. Depois (04/12/2026, 09h27): `statement_timeout=8s`,
`lock_timeout=3s`, `idle_in_transaction_session_timeout=30s`.

```sql
-- Fora do horário comercial. Vale para as conexões que o PostgREST abrir
-- depois disso (o pool renova as conexões com o tempo e em cada recarga).
alter role authenticator set idle_in_transaction_session_timeout = '30s';
alter role authenticator set lock_timeout = '3s';
-- Reversão:
-- alter role authenticator reset idle_in_transaction_session_timeout;
-- alter role authenticator set lock_timeout = '8s';
```

- **Efeito**:
  - uma transação esquecida aberta cai em 30 s;
  - espera por trava acima de 3 s devolve `55P03` em vez de virar `57014` aos
    8 s.
- **Por que é seguro para o app**: o `55P03` não gravou nada. O cliente já trata
  falha transitória e consulta o recibo do pedido antes de reenviar.
- **Risco**: baixo. Uma RPC legítima que espere trava por mais de 3 s passa a
  falhar mais cedo. Em 22–30/11 houve uma espera acima de 1 s (1,7 s), fora do
  caminho de gravação.
- **Prova**:
  `select rolname, rolconfig from pg_roles where rolname='authenticator';`

### 3.3 Porte da instância (D8): agora não; medir antes

Decisão do dono: **não subir agora; recomendar depois de medir**.

Situação conhecida:

- menor porte (60 conexões, 256 MB de `shared_buffers`), compartilhado com o
  ERP/Financeiro;
- banco de 648 MB;
- cache hit de 99,99%;
- 26 de 60 conexões em uso no momento da medição.

**Como medir** (uma semana, depois de aplicar PEND-31 e PEND-32 e os ajustes
3.1 e 3.2):

1. Painel do Supabase → Observability / Database:
   - CPU;
   - memória e swap;
   - Disk IO budget;
   - conexões.
   Olhar o pico diário de 9h às 18h.
2. Logs da API (borda):
   - número de respostas 520, 522, 525 e 544 por dia;
   - tempo de resposta p95 de `rpc/integracao_gravar` e `GET` de tabelas
     pequenas (por exemplo, `processos_kanban_historico`).
3. Logs do Postgres:
   - avisos `autovacuum worker took too long to start`;
   - cancelamentos por `statement timeout`;
   - `Could not query the database for the schema cache`.
4. Consulta (só leitura):
   ```sql
   select count(*) conexoes, (select setting from pg_settings where name='max_connections') maximo
     from pg_stat_activity;
   select round(100.0*sum(blks_hit)/nullif(sum(blks_hit)+sum(blks_read),0),2) cache_hit
     from pg_stat_database where datname=current_database();
   ```

**Quando subir.** Qualquer um destes, repetido em 2 dias da semana medida:

- CPU acima de 70% por mais de 15 minutos em horário comercial;
- swap em uso, ou Disk IO budget esgotado;
- 520, 522 ou 525 acima de zero fora de incidente conhecido (como o laço da
  seção 3.5);
- cache hit abaixo de 99%;
- conexões acima de 45 de 60;
- qualquer aviso de autovacuum atrasado.

Se nada disso acontecer depois das correções de leitura, manter o porte.

Ao subir:

- fazer fora do expediente (reinício de ~2 min);
- o Auth continua com 10 conexões fixas, salvo se a alocação passar a
  percentual.

### 3.4 Proibir SQLSTATE 40001 em regra de negócio

- O PostgREST **reexecuta** a transação quando recebe `40001`
  (serialization_failure).
- Um `RAISE ... USING ERRCODE='40001'` de regra de negócio vira laço: a regra
  falha de novo a cada repetição.
- **Regra**: regra de negócio usa `PT409` (conflito) ou `P0001`. Nunca usa
  `40001` nem `40P01`, que ficam só para o próprio Postgres.
- O aplicativo continua reconhecendo `40001` como conflito
  (`src/concorrencia.js`), por compatibilidade.
- **Verificação periódica** (só leitura; deve voltar vazia):
  ```sql
  select n.nspname||'.'||p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname not in ('pg_catalog','information_schema')
     and p.prosrc ~* 'errcode\s*=\s*''(40001|40P01)''';
  ```
- Em 03/12, as funções do Integração estão limpas. Ainda contêm `40001`, no
  sistema Financeiro (seção 3.5):
  - `financeiro_solicitacoes_privado.financeiro_revisar_solicitacao`
    (`'Solicitação atualizada. Reabra a solicitação.'`);
  - `public.financeiro_revisar_solicitacao`, a versão com
    `p_viagens_conferidas` (`'Os pedidos relacionados mudaram. Reabra a solicitação.'`).

### 3.5 Para o responsável do Financeiro (não corrigido aqui)

**O laço de 24–25/11**

- De 24/11 18:52 a 25/11 11:06 UTC, houve **55.951 erros**
  `Um orçamento foi fechado. Atualize a tela antes de salvar.` com SQLSTATE
  **40001**.
- Vieram de `financeiro_revisar_solicitacao` → `financeiro_guard_budget_close`.
- Ritmo de ~1 por segundo durante 16 horas, madrugada inclusive, a partir de 3
  requisições que terminaram em 504 após 125 s.
- O PostgREST reexecutava a transação a cada 40001.
- Às 11:06:49 de 25/11, o código passou a `PT409` e o laço parou.
- Coincidiu com a instabilidade da instância nesses dias: 2.807 respostas
  520/522/525 em 25/11 e o reinício do Postgres às 20:15:47.

**Situação em 03/12 (leitura do catálogo)**

- `financeiro_guard_budget_close` já usa `PT409`.
- As duas funções `financeiro_revisar_solicitacao` acima ainda levantam
  `40001` nos ramos "solicitação atualizada" e "pedidos relacionados mudaram".
- A versão de `public` captura `serialization_failure` em algum ponto, o que
  merece revisão.

**Pedido**

- Trocar esses `errcode='40001'` por `PT409`.
- Revisar o tratamento de `serialization_failure`, para que nenhum erro de
  regra volte a ser reexecutado pelo PostgREST.

## 4. Outras pendências da fase final que dependem do dono

### 4.1 Fotos de campo ligadas à ficha (D9) — APLICADA em 03/12/2026
258 fotos sem ficha passaram a ter a referência da ficha que as cita (128 fichas). Migration
`supabase/migrations/20261203181912_fotos_campo_ligar_fichas_d9.sql`; reversão em
`supabase/operacoes/fase-final/fotos-campo-ligar-fichas-d9-reversao.sql`.
O autor ligar depois uma foto que nasceu sem ficha: APLICADO em 04/12/2026,
`supabase/migrations/20261204122426_fotos_referencia_pelo_autor.sql`.

### 4.2 Aparelho parado gera aviso (PEND-26)
- `supabase/migrations/20261204122349_pend26_aparelhos_parados.sql` (APLICADA em 04/12/2026): coluna `ambiente`
  no relato e tabela de descartes ("este aparelho não existe mais").
- A rotina diária `api/aparelhos-parados.js` precisa de `CRON_SECRET` e `ERP_SERVICE_ROLE_KEY` nas variáveis do
  projeto no Vercel. O dono as configurou em 03/12/2026. Em 04/12/2026 às 11h30 UTC a rotina rodou: 7 aparelhos
  parados, 4 no prazo de aviso, 4 notificações (3 para os donos dos aparelhos e 1 resumo para a Diretoria).
- As rotinas `calendario-resumo` e `financeiro-lembretes` saem sem fazer nada por desenho: o envio do calendário
  está desligado na configuração do banco (`habilitado=false`), e os lembretes do Financeiro esperam
  `FINANCEIRO_LEMBRETES_ATIVOS`, `FINANCEIRO_TEMPLATE_APROVADO`, `FINANCEIRO_CHATWOOT_INBOX_ID` e
  `CHATWOOT_INTEGRACAO_API_TOKEN`.
- Web Push não foi feito: faltam chaves VAPID, tratador `push` no service worker, tabela de inscrições e o envio
  no servidor.

### 4.3 Ordem seguida em 04/12/2026
1. Build publicado (PR 167, 03/12/2026).
2. PEND-32 (20261204122305).
3. PEND-26 (20261204122349) e recarga do PostgREST.
4. Fotos pelo autor (20261204122426).
5. PEND-31, política (20261204122656).
6. PEND-31, índices (cada comando sozinho, fora de transação).
7. Ajustes do `authenticator` (seção 3.2).
8. Correção das fichas pelo gabarito (seção 5.6).

---

## 5. Aplicação de 04/12/2026 — provas

Horários em UTC (Brasília = UTC−3). Todas as provas foram consultas só de leitura.

### 5.1 PEND-32 (12h23)
- Antes: 71 gatilhos de revisão por módulo e 23 por registro; `integracao_auditoria` com `integracao_revisao`.
- Depois: 52 por módulo e 77 por registro; `integracao_auditoria` sem gatilho de revisão.

### 5.2 PEND-26 (12h23)
- Antes: coluna `ambiente` 0, tabela de descartes ausente.
- Depois: coluna 1; tabela criada com `ler_descartes` e `registrar_descartes`; `service_role` sem DELETE.
  `notify pgrst, 'reload schema'` rodado em seguida.

### 5.3 Fotos pelo autor (12h24)
- Antes: gatilho 0, sem UPDATE de referência, função ausente.
- Depois: gatilho 1; `authenticated` com UPDATE em `referencia_tabela` e `referencia_id`;
  `integracao_arquivo_referenciar` executável por `authenticated` e não por `anon`.

### 5.4 PEND-31, política (12h26) e índices (12h28)
- A conferência de equivalência da migration passou (premissa de `integracao_financeiro_consulta` intacta,
  nenhuma política RESTRICTIVE).
- 10 perfis (um de cada tipo ativo e um inativo) × 14 tabelas: as 140 contagens deram iguais antes e depois.
  O perfil inativo continua vendo 0 em todas.
- 14 políticas usam `clientes_ids_leitura()`; 0 com o ramo antigo.
- Plano da página de moradores (perfil de Topografia, sem ANALYZE): custo de partida 37.146 → 536.
- Índices: antes 6 (nucleo_idx 0 usos, atualizado_idx 2 usos; 1.093 updates, 0 HOT); depois 4, todos válidos.
  Acompanhar `n_tup_hot_upd` nos próximos dias.

### 5.5 `authenticator` (12h27)
Ver 3.2. Vale para as conexões novas do PostgREST.

### 5.6 Correção das fichas pelo gabarito (12h44)
Correção pelos documentos da pasta de cada processo, conferida campo a campo, seguindo as regras do
dono de 03/12/2026. Os valores ficam só no histórico de cada ficha no aplicativo (dados pessoais não
vêm para o repositório).

- 12 fichas do núcleo ILH04, 31 campos. Antes de gravar, o script conferiu que os 31 valores atuais
  eram os mesmos da conferência (senão, não gravava nada); depois, que os 31 tinham o valor novo.
- Cada ficha ganhou 1 registro "Cadastro alterado" no histórico (`integracao_auditoria`), com campo,
  valor anterior e valor novo, em nome do dono ("correção da auditoria").
- As filas dos aparelhos foram olhadas antes: nenhum aparelho com pendência tem histórico nessas fichas.

| ficha | campos |
|---|---|
| ILH04_0064 | regime de bens, data da união |
| ILH04_0065 | data da união, renda |
| ILH04_0066 | nome da mãe, renda |
| ILH04_0067 | CEP |
| ILH04_0068 | CEP |
| ILH04_0070 | data da união; cônjuge: órgão do RG, renda |
| ILH04_0072 | renda, número do endereço |
| ILH04_0073 | área do imóvel |
| ILH04_0078 | naturalidade, data da união |
| ILH04_0080 | regime de bens |
| ILH04_0081 | dados do cônjuge esvaziados (13 campos) |
| ILH04_0083 | data da união |

Ficaram para a equipe (dependem do cadastro do Financeiro ou de conferência humana): nome e CPF da
0064 no cadastro do Financeiro; logradouro e CEP de 0065, 0066, 0070 e 0080; profissão da 0067.
