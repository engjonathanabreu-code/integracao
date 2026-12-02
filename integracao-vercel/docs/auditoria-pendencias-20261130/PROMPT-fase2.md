# Prompt: Fase 2 da correção das pendências — o que a tela deixa salvar, o banco aceita

Cole este texto numa sessão do Claude Code com o repositório `engjonathanabreu-code/integracao` (app em `integracao-vercel/`) e acesso de leitura ao Supabase "ERP INTEGRAL Interno" (`ycdsyilyvaxslkwbkxyo`).

---

## Tarefa

Execute a Fase 2 da correção das pendências de sincronização do Integração: itens PEND-13 a PEND-20 do roteiro geral (`PROMPT-correcao-pendencias.md`, seção "Fase 2"). Objetivo: a recusa do banco deixa de nascer. O que a tela deixa salvar, o banco aceita; o que o banco recusa, a tela já avisa antes, apontando o campo; e quando uma recusa chega mesmo assim, ela vem com identidade estável, não com um texto que o aplicativo precisa adivinhar.

A Fase 1 tornou a recusa corrigível. A Fase 2 ataca a origem.

Leia antes de qualquer código, em `integracao-vercel/docs/auditoria-pendencias-20261130/`:
- `PROMPT-correcao-pendencias.md` (roteiro geral, seção "Fase 2").
- `B-validacao.md` inteiro: inventário de regras do banco × validação na tela, divergências de permissão, normalizações do servidor e lacunas em ordem de impacto.
- `E-banco.md`, nas partes sobre gatilhos, CHECK e RLS.
- `fase1-antes.md` e a medição de 02/12 (abaixo).

Leia também `docs/correcao-sincronizacao-multiagente.md` (os adendos da Fase 0 e da Fase 1 no fim), `docs/confirmacao-mutacoes.md` e `docs/CONTRATO-PERMISSOES-VALIDACAO.md`.

## O que as fases anteriores deixaram pronto

Não refaça; use como base.

- Fase 0: versão real do aplicativo (`VERSAO_CLIENTE`, `/version.json`) e atualização no ponto seguro; classificação de erros (`src/estado-sincronizacao.js`, `classificarFalha`); diagnóstico com apelidos de 5 letras (`src/diagnostico-sincronizacao.js`).
- Fase 1: composição da correção com a gravação recusada (`src/composicao-intencoes.js`); "Corrigir e reenviar"; um pedido por cadastro (`src/divisao-intencoes.js`); saídas da fila (`src/saidas-pendencias.js`, `src/saidas-lista-pendencias.js`); junção automática em todos os módulos.
- Regras de diagnóstico de recusa por texto: `src/diagnostico-validacao.js`. É o que o PEND-15 substitui por identidade estável.
- Fila fictícia de referência no formato dos aparelhos: `tests/fixtures/fila-ficticia-fase1.json`, helper `tests/apoio-fila-ficticia.js`. Não regenere.
- Teste das interações entre frentes: `tests/fase0-integracao.test.js`. Estenda esse arquivo.

## Decisões do dono que valem para esta fase

- **D4 (= BD-C3 do pente fino, 30/11):** código de cliente único por município, travado no banco. CPF repetido só avisa. Já existe SQL preparado em `supabase/operacoes/pente-fino-onda4/20261201190200_codigo_cliente_unico_municipio.sql`, à espera de o Financeiro corrigir 100 grupos de códigos repetidos.
- **D5 (02/12):** o sistema principal é o Integração; o ERP foi descontinuado. O setor do usuário é editado no Integração, e o que hoje é "do ERP" (perfil, `profiles.setor`) passa a ficar igual ao que o Integração grava, não o contrário.
- **D10 (02/12):** ação da Diretoria para religar uma ficha ao cliente do Financeiro, com motivo obrigatório e registro no histórico.

## Situação em produção (02/12/2026, 12h16 UTC)

- 375 itens pendentes; 73 em aparelhos ativos; 7 aparelhos ativos com pendência.
- Recusas que esta fase ataca: `bloqueado_validacao/processos/SVINC` = 3 (ficha sem vínculo); `processos/23514` = 11 (10 do espelho do status do CRM num aparelho ainda na versão antiga, 1 em aparelho novo, provavelmente o formato do código do cliente); `eventos/23P01` = 1 (reserva de sala sobreposta); `processos/P0001` e `outros/P0001` = 1 cada; `processos/OUTRO` = 2.
- Erros do banco em 24 h: "Use até 64 letras, números, hífens ou sublinhados no código" (código do cliente) e "Preencha nome, telefone válido e município" (CRM) chegaram ao banco sem a tela avisar antes.

## Regras para todos os agentes

- Siga o `AGENTS.md`. Agentes não fazem push, merge, deploy nem pull request.
- Banco: toda mudança vai **preparada, não aplicada**, em `integracao-vercel/supabase/operacoes/pendencias-20261130/`, com `20261202<NN>0000_<nome>.sql`, `<nome>-reversao.sql` e teste em PGlite (modelo: `tests/pend01-crm-status-espelho-tolerante-sql.test.js`). Nada em `supabase/migrations/`. Parta sempre da definição vigente em produção.
- Leitura no banco: só `SELECT` em catálogo (`pg_get_functiondef`, `pg_constraint`, `pg_policies`, `information_schema`) e contagens agregadas, sem dados pessoais. Nenhuma escrita.
- Regra nova no banco entra em duas fases: primeiro o servidor tolera ou normaliza; só passa a recusar quando nenhum aparelho ativo relata versão antiga. Todo SQL que endurece uma regra diz no cabeçalho qual consulta prova que pode ser aplicado.
- Toda validação nova na tela usa o registro único de validadores da frente 1 e diz em português simples o que está errado, em qual campo e como corrigir. Nada de código de erro como texto principal.
- Garantias da fila que não mudam: idempotência por pedido, nada gravado fora da fila, ordem entre gravações do mesmo registro, original exportável. Validação na tela nunca descarta nem altera pendência já gravada no aparelho: só impede que nasça outra.
- Mudança pequena e local; vários agentes mexem nos mesmos arquivos (`src/App.jsx`, `src/dados-compartilhados.js`, `src/diario-compartilhado.js`, `src/estado-sincronizacao.js`): sem reformatar, reordenar ou mover blocos.
- Um commit por item, título `PEND-NN: <frase curta em português dizendo o que muda>`, corpo com o antes e o depois. Teste que falha antes e passa depois. Commit a cada passo: se a sessão for interrompida, o próximo agente retoma do que está gravado.
- Testes com data: nunca `toISOString()` para descobrir o dia; o sistema usa o dia de Brasília.
- Relatório de cada agente: o que foi feito, hash dos commits, testes rodados com resultado real, SQL preparado com efeito e risco, números escolhidos sem decisão do dono, e o que é verificado contra o que é hipótese.

## Onda 1 — a base: validadores, contrato e identidade da recusa

**Agente 1 — PEND-13: registro único de validadores e validação no enfileiramento.** `B-validacao.md`, seções 4 e 8.
- Um módulo de validadores puros por coleção (por exemplo `src/validadores.js`), cada um devolvendo `{campo, regra, mensagem}` por problema.
- Chamado em `diario.adicionar` antes de persistir (recusa a gravação na tela, apontando o campo, sem criar pendência) e de novo na preparação (`prepararItem`), onde só registra para o diagnóstico, sem bloquear o que já está na fila.
- Começa com as regras do inventário que hoje só o banco confere e que mais geram recusa: status de meta (4 valores), CPF/CNPJ com 11 ou 14 dígitos, formato do código do cliente, status do cartão do CRM, nome/telefone/município do lead do CRM, limites de recorrência do calendário. As frentes da onda 2 acrescentam as suas.
- Aceite: um teste por regra (passa e recusa) e um teste mostrando que a gravação inválida não cria item na fila.

**Agente 2 — PEND-14: teste de contrato app × banco.** Roteiro geral, PEND-14.
- Em `scripts/verificar.mjs`, ou num teste chamado por ele: extrair das migrations as CHECK de listas de valores e de formato e comparar com as constantes do aplicativo (`STATUS_CRM`, status de meta, recorrências, situação da ficha e as que o inventário listar). Falhar se o aplicativo oferecer um valor que o banco recusa.
- Gerar e versionar um JSON de referência do catálogo (consulta só de leitura ao banco), para pegar CHECK aplicada fora das migrations. O teste usa o JSON; um script documentado o regenera.
- Aceite: o teste falha com a lista antiga de `STATUS_CRM` (antes da Fase 0) e passa com a atual.

**Agente 3 — PEND-15: recusa com identidade.** Roteiro geral, PEND-15; `B-validacao.md`, seções 1, 3 e 6.
- SQL preparado: todo `RAISE` das funções e gatilhos do Integração passa a levar `DETAIL` com chave estável (`{"regra":"…","campo":"…"}`), como o PT409 já faz; `integracao_gravar` ganha ERRCODE próprio (42501 permissão, 22023 lote inválido, código próprio para "Pedido já utilizado"). Negação de UPDATE por RLS deixa de chegar como "Registro indisponível": conferir se a linha é visível e levantar 42501.
- Aplicativo: `src/diagnostico-validacao.js` e `classificarFalha` mapeiam por chave quando ela vier, e continuam entendendo o texto antigo enquanto o SQL não estiver aplicado. "Pedido já utilizado" é resultado desconhecido, nunca recusa.
- O SQL não muda o que é aceito ou recusado, só a forma da recusa. Pode ser aplicado a qualquer momento.
- Aceite: teste PGlite de cada recusa com a chave; teste do cliente com recusa nova e com recusa antiga.

Integre a onda 1 (ordem: 1, 2, 3), rode `npm test` e siga.

## Onda 2 — cada recusa conhecida, tratada na origem

**Agente 4 — PEND-16: ficha sem vínculo com o Financeiro (`SVINC`).** Decisão D10.
- Na tela: ficha sem vínculo confirmado mostra aviso e não deixa salvar (validador), em vez de enfileirar uma edição que nunca vai passar.
- SQL preparado: função da Diretoria que religa ficha e cliente do Financeiro, com motivo obrigatório e linha no histórico; recusa se o cliente já tem outra ficha ou não existe.
- Tela da Diretoria para usar a função, com a lista das fichas sem vínculo (contagem conferida no banco, sem dados pessoais no relatório).
- Depois do religamento, as edições presas daquela ficha ganham um rearme único (padrão de `podeRearmarCadastro`).
- Aceite: teste PGlite da função (permissão, motivo, histórico, recusas); teste do rearme único; jornada de navegador do aviso.

**Agente 5 — PEND-17: CPF/CNPJ antigo inválido.**
- A CHECK `NOT VALID` de 30/11 (`fin_receb_clientes_cpf_cnpj_tamanho_check`) é reavaliada em todo UPDATE: salvar qualquer campo de um dos 22 clientes antigos é recusado.
- Tela: aviso na ficha apontando o documento, e bloqueio do salvar com explicação, até o documento ser corrigido.
- Avaliar, e preparar se fizer sentido, SQL que só confere o documento quando ele muda (gatilho no lugar da CHECK), para editar outros campos não depender do Financeiro. Se preparar, dizer o risco.
- Aceite: teste do validador; jornada da ficha com documento antigo.

**Agente 6 — PEND-18: código de cliente.** Decisão D4.
- Hoje a tela calcula o próximo número com dados locais; dois aparelhos criando cliente na mesma remessa geram o mesmo número.
- SQL preparado: reserva do número no servidor, por município e remessa (modelo: `integracao_oficio_reservar_numero`), conversando com o SQL já preparado em `pente-fino-onda4/20261201190200_codigo_cliente_unico_municipio.sql`.
- Aplicativo: com rede, reserva antes de salvar; sem rede, a ficha nasce com número provisório e o número definitivo vem na gravação, ou o pedido recusado por código repetido é renumerado sozinho uma vez. Escolha uma e justifique.
- Validador do formato do código ("até 64 letras, números, hífens ou sublinhados").
- Aceite: teste PGlite da reserva com duas sessões; teste da renumeração ou do número provisório.

**Agente 7 — PEND-19: calendário.**
- Edição de reserva de sala consulta o servidor antes de enfileirar quando há rede (recusa 23P01 vira aviso na tela); sem rede, a reserva fica "a confirmar".
- Incluir o criador em `participantes` ao salvar evento.
- "A cada 15 dias" (quinzenal): conferir no banco se é aceito; se não for, remover da tela ou preparar SQL que aceite. Escolha a menor mudança e justifique.
- Pré-checar na tela os limites de recorrência que o banco confere.
- Aceite: teste de cada caso; jornada do calendário.

**Agente 8 — PEND-20: usuários.** Decisão D5.
- `complementos` não grava `setor`, `setorERP`, `tipoERP`, `erpRef`, `id` e `origem` de usuário ligado ao ERP, e a projeção sempre devolve o setor do perfil, então a releitura diverge sempre (`src/dados-compartilhados.js:344,370`).
- Com D5: o setor editado no Integração passa a ser gravado no perfil (`profiles.setor`), que é o que a projeção lê. Conferir no banco quem pode escrever em `profiles` e preparar o SQL mínimo (função ou política) para o Integração gravar o setor, com permissão de quem já pode editar usuários.
- O login altera só presença; a projeção prefere a linha `erp_<id>` quando há duas: corrigir para não gerar edição falsa.
- Aceite: teste de que editar o setor não deixa pendência "gravado, conferindo"; teste PGlite do SQL.

Integre a onda 2 (ordem: 5, 4, 6, 7, 8), rode as três verificações.

## Integração final, revisão e entrega

1. **Integração final.** Estende `tests/fase0-integracao.test.js`: validador recusando antes de enfileirar não interfere em pendência já gravada; recusa com chave nova composta pela Fase 1; rearme do SVINC sem laço; a fila fictícia abre sem mudança indevida. Roda `npm test`, `npm run build` e `npm run test:browser`.
2. **Revisão (3 agentes, só leitura).** Um revisa validadores e contrato (frentes 1, 2, 5); outro, SQL e identidade da recusa (3, 4, 6, 8), conferindo cada SQL contra a definição vigente; o terceiro, tela e fluxo (4, 5, 6, 7, 8). Procuram, com cenário reproduzido: validação que bloqueia o que o banco aceita; validação que deixa passar o que o banco recusa; SQL que muda comportamento além do descrito; permissão aberta demais; pendência já gravada alterada; texto que promete o que o código não faz.
3. **Correções.** Aplica o que os revisores confirmaram, com teste, e roda as três verificações.
4. **Pull request.** Um só, sem merge e sem deploy. Traz: itens e situação, o que muda para o usuário, cada SQL preparado com efeito, risco e ordem de aplicação, números escolhidos sem decisão do dono, resultados reais das verificações e limites.

## Ordem de publicação (para o dono)

1. SQL que só muda a forma da recusa (PEND-15) e os que só toleram mais: a qualquer momento.
2. Publicar o aplicativo.
3. SQL que endurece regra: só depois que a consulta de versões mostrar todos os aparelhos ativos na versão nova.

## Como provar

Antes e 24 h depois de publicado, só leitura: a consulta de pendências por estado, módulo e código, a de versões, e os erros do Postgres em 24 h. Esperado nos aparelhos ativos: zero `SVINC` novo, zero `23514` e `23P01` novos, e nenhum erro de regra do banco que a tela já deveria ter avisado.

## Relato final

Diga o que foi feito e verificado, o que ficou parcial e por quê, o que depende de decisão do dono ou de aplicação de SQL, e o que é hipótese.
