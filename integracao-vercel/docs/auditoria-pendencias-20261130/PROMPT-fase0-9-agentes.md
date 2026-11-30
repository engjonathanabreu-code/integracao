# Prompt: Fase 0 da correção das pendências, com 9 agentes em paralelo

Cole este texto numa sessão do Claude Code com o repositório `engjonathanabreu-code/integracao` (app em `integracao-vercel/`) e acesso de leitura ao Supabase "ERP INTEGRAL Interno" (`ycdsyilyvaxslkwbkxyo`).

---

## Tarefa

Execute a Fase 0 da correção das pendências de sincronização do Integração: parar a fonte ativa de bloqueios, destravar o que está preso hoje nos aparelhos e passar a identificar a versão que cada aparelho roda. São oito itens pequenos e de baixo risco (PEND-01 a PEND-08), divididos em nove frentes.

Use um workflow com 9 agentes de implementação em paralelo, um por frente, cada um no próprio worktree. Depois: 1 agente de integração, 2 revisores independentes em paralelo e 1 agente de correções. No fim, um pull request. Se o ambiente limitar quantos agentes rodam ao mesmo tempo, enfileire os demais: as nove frentes são independentes.

Contexto obrigatório, antes de qualquer código: a auditoria de 30/11/2026 em `integracao-vercel/docs/auditoria-pendencias-20261130/` (`A-fila.md`, `B-validacao.md`, `C-confirmacao.md`, `D-arquivos-campo.md`, `E-banco.md`, `evidencias.md`, `PROMPT-correcao-pendencias.md`). Se a pasta não estiver na `main`, busque a branch `claude/wonderful-fermat-eh9mh7`. Você (o orquestrador) lê `evidencias.md` e o prompt geral; cada agente lê o relatório da sua frente. As linhas citadas são de 30/11: cada agente confirma a causa no código atual antes de corrigir.

## Uma pergunta ao dono antes de começar

Pergunte de uma vez, com a recomendação em primeiro lugar, e siga com as outras oito frentes enquanto aguarda:

- **D3. Para onde vão os status antigos da ficha?** Recomendação: "Novo" e "Contato feito" viram "Cliente novo"; "Proposta enviada" vira "Negociação"; "Cliente Ativo" vira "Cliente ativo".

## Regras para todos os agentes

- Siga o `AGENTS.md`. Sem push, merge, deploy ou pull request feitos pelos agentes. Sem escrita no Supabase: leitura só com `SELECT` em catálogo e contagens agregadas, sem dados pessoais.
- Mudança de banco vai preparada, não aplicada, em `integracao-vercel/supabase/operacoes/pendencias-20261130/`, com `<data>_<nome>.sql`, `<nome>-reversao.sql` e teste em PGlite (modelo: `tests/clientes-permissoes-onda1-sql.test.js`). Nada em `supabase/migrations/`.
- Preserve as garantias de `docs/correcao-sincronizacao-multiagente.md` e `docs/confirmacao-mutacoes.md`: ordem entre gravações do mesmo registro, idempotência por pedido, nada gravado fora da fila. Nenhuma frente desta fase muda o significado de "salvo".
- Fila local: há aparelhos com centenas de itens no formato atual. Nada desta fase muda o formato gravado no IndexedDB. Toda migração na abertura da fila é idempotente e não apaga o original.
- Mudança pequena e local. Vários agentes mexem nos mesmos arquivos (`src/fila-intencoes.js`, `src/estado-sincronizacao.js`, `src/use-dados-compartilhados.js`, `src/diagnostico-sincronizacao.js`): não reformate, não reordene, não mova blocos.
- Um commit por item, título `PEND-NN: <frase curta em português dizendo o que muda>`, corpo com o antes e o depois. Teste que falha antes e passa depois.
- Cada agente roda com `node --test` os testes que criou ou alterou e os que importam os módulos mexidos. A suíte completa roda na integração.
- Relatório de cada agente: o que foi feito, hash dos commits, testes rodados com resultado real, SQL preparado, riscos para quem publicar, e o que é verificado contra o que é hipótese.

## As nove frentes

**Agente 1 — PEND-01, tela: lista única de status do CRM.** Relatório `B-validacao.md`, seção 2.
- `STATUS_CRM` em `src/AbaCadastro.jsx:16` passa a vir de `src/crm-regras.js` (as etapas do funil mais "Perdido"), a mesma expressão de `NegociacaoCRM.jsx:18`.
- Valor antigo já gravado aparece como rótulo, não selecionável. "Não definido" fica indisponível quando a ficha tem cartão.
- Atualizar `src/crm-edicao.js:4` e `TAG_CRM`.
- Quem edita a ficha sem permissão de CRM vê o campo desabilitado, com o motivo.
- Aceite: teste que impede qualquer opção fora das cinco aceitas pelo cartão; jornada de navegador da ficha ajustada.

**Agente 2 — PEND-01, banco e fila: espelho tolerante e rearme.** Relatórios `B-validacao.md`, seção 2, e `E-banco.md`, G1.
- SQL preparado: `integracao_crm_privado.sincronizar_status` normaliza a caixa, aplica o mapeamento da decisão D3 e não espelha valor nulo, vazio ou fora da lista, em vez de deixar a CHECK derrubar a ficha. A CHECK do cartão não muda. Leia a definição vigente no banco (`pg_get_functiondef`) e parta dela.
- Quem não tem CRM e muda o status: o gatilho ignora o espelho em vez de recusar.
- Fila: rearme único, por versão de regras, dos itens `bloqueado_validacao` cuja regra é `integracao_crm_cards_status_check` (mesmo padrão de `migrarConta`, `src/fila-intencoes.js:75-107`). O rearme reenvia o mesmo pedido, com consulta de recibo antes. Ele só faz efeito depois que o SQL for aplicado: até lá o item é recusado de novo e volta ao bloqueio, sem laço.
- Aceite: teste PGlite com os nove valores da ficha, com e sem cartão, com e sem permissão de CRM; teste da fila mostrando um único rearme por versão.

**Agente 3 — PEND-02: item com recibo não segura os seguintes.** Relatórios `A-fila.md`, achado 3, e `C-confirmacao.md`, correção 1.
- Em `reservar` (`src/fila-intencoes.js:231,235`), `confirmado_aguardando_leitura` com recibo conta como concluído para ordem e dependências.
- Refletir em `motivoEspera` (`src/estado-sincronizacao.js:59-73`) e no diagnóstico (`src/diagnostico-sincronizacao.js:64-68`).
- Rever `arquivosDaIntencao`, que usa a cadeia de dependências confirmadas para calcular a base de arquivos.
- Aceite: teste em que o sucessor do mesmo registro é enviado enquanto o antecessor ainda aguarda leitura, e em que um item sem recibo continua segurando.

**Agente 4 — PEND-03: recibos sem gravação.** Relatório `C-confirmacao.md`, seção 2.2 e correção 2.
- Na abertura da fila: item `confirmado_aguardando_leitura` com payload vazio e recibo sem `protocoloRecibo` consulta o pedido (`integracao_consultar_pedido`). Com `null` explícito, encerra como `dispensado` ("nada foi enviado"), com o original preservado. Sem resposta, não mexe.
- `gravarOperacoes` deixa de devolver `{aliases:{}}` para lote vazio (`src/dados-compartilhados.js:773`).
- Aceite: teste com os três casos (servidor responde `null`, servidor tem recibo, sem rede).

**Agente 5 — PEND-04: leitura divergente nunca estaciona.** Relatório `C-confirmacao.md`, seção 3 e correção 3.
- Para a categoria `leitura` com recibo: em vez de parar depois de 5 falhas (`src/fila-intencoes.js:387`), espera longa (até 30 min, depois a cada 6 h) e nova tentativa ao chegar aviso do tempo real daquele módulo, no foco e na reconexão.
- Tirar o limite de uma comparação por versão de regras (`src/estado-sincronizacao.js:133-140`).
- Na tela, esses itens não contam como "precisa de revisão": aparecem como "gravado, conferindo".
- Aceite: teste com relógio simulado mostrando que o item volta a ser comparado e fecha quando a leitura confere.

**Agente 6 — PEND-05: versão real do aplicativo e atualização sozinha.** Relatório `D-arquivos-campo.md`, G7.
- Gerar o identificador no build em `vite.config.js` (`VERCEL_GIT_COMMIT_SHA` curto mais carimbo, com valor de reserva em desenvolvimento), usado em `VERSAO_CLIENTE` (`src/diagnostico-sincronizacao.js:53`) e no nome do cache do service worker (`public/sw.js`).
- Respeitar `^[a-zA-Z0-9._-]{1,64}$` e o sufixo `-crm1` do suporte remoto (`src/suporte-remoto-executor.js:34`, que corta em 59 caracteres). Conferir no banco, só com leitura, se alguma função compara a versão por igualdade.
- Publicar `/version.json` no build. Checar no tique de 120 s: com fila vazia e sem edição aberta, recarregar no ponto seguro que já existe (`prepararAtualizacaoSuporte`, `src/use-dados-compartilhados.js:798-808`); com pendência ou edição, mostrar aviso com botão.
- Aceite: teste da decisão de recarregar (pura), build gerando `version.json`, e a jornada `atualizacao-pendente.browser.cjs` passando.

**Agente 7 — PEND-06: fim da passagem a cada 3 segundos.** Relatório `A-fila.md`, achado 4.
- `src/use-dados-compartilhados.js:233`: agendar a próxima passagem pelo vencimento real dos itens que podem andar. Item que só espera outro não agenda nada e é acordado quando a raiz muda de estado.
- Aceite: teste mostrando que 1 bloqueado com 1 dependente não gera passagens repetidas, e que um item em recuo de rede continua sendo tentado no prazo.

**Agente 8 — PEND-07: classificação de erros e diagnóstico.** Relatórios `A-fila.md`, seção 4 e achado 7, e `B-validacao.md`, L10, L11 e L13.
- 23503 e 23505 classificados por SQLSTATE antes do status HTTP (hoje viram "conflito" sem campos), em `src/estado-sincronizacao.js:11-32`.
- Coluna ou função ausente (42703, PGRST202): falha de versão do sistema. A fila pausa com um aviso único e retoma sozinha quando a versão mudar; o item não vira bloqueio definitivo.
- Timeout de banco repetido: teto com relato ao diagnóstico, sem pedir revisão ao usuário.
- Apelidos de 5 letras para os códigos locais que hoje viram `OUTRO` (`src/diagnostico-sincronizacao.js:6-10`).
- `notificacoes` hoje cai em `outros`: o validador do banco só aceita os módulos da lista, então prepare o SQL que inclui `notificacoes` e mantenha `outros` até ele ser aplicado.
- Item legado `bloqueado_validacao` sem erro (`src/fila-intencoes.js:200`): código próprio e texto correto (`src/estado-sincronizacao.js:171` hoje diz que será tentado de novo, o que é falso).
- Aceite: tabela de classificação coberta por teste, um caso por linha.

**Agente 9 — PEND-08 e linha de base.** Relatório `D-arquivos-campo.md`, G4.
- `conteudoStorage` (`src/dados-compartilhados.js:814`) ganha tempo-limite com `tempoLimiteEnvioMs` de `src/envio-anexos.js`, combinado ao sinal de escopo; um envio pendurado vira falha transitória e a fila segue.
- Corrigir a mensagem "passa de 3 MB" (o limite real é 25 MB).
- Linha de base: rodar as duas consultas da seção "Como provar" e os logs de 24 h, e gravar os números de antes em `integracao-vercel/docs/auditoria-pendencias-20261130/fase0-antes.md`.
- Aceite: teste do tempo-limite com relógio simulado.

## Integração, revisão e entrega

1. **Integração (1 agente).** Junta as nove branches com `git merge --no-ff`, nesta ordem: 6, 9, 1, 7, 8, 3, 4, 5, 2. Em conflito, preserva a intenção dos dois lados; os pontos quentes são `src/fila-intencoes.js` (agentes 2, 3, 4, 5 e 8), `src/estado-sincronizacao.js` (3, 5 e 8), `src/use-dados-compartilhados.js` (5, 6 e 7) e `src/diagnostico-sincronizacao.js` (3, 6 e 8). Roda `npm test`, `npm run build` e `npm run test:browser`, corrige o que a combinação quebrar e confere que nada entrou em `supabase/migrations/`.
2. **Revisão (2 agentes, só leitura).** Um revisa a fila (frentes 2, 3, 4, 5, 7 e 8); o outro revisa tela, versão, envio e SQL (frentes 1, 2, 6 e 9). Procuram, com cenário concreto: perda ou duplicação de gravação; item que deixa de esperar quem devia; laço de reenvio; fila antiga que quebra ao abrir no código novo; recarga automática que descarta edição; SQL que falha contra a definição vigente; teste que passa sem testar.
3. **Correções (1 agente).** Aplica o que os revisores confirmaram, com teste, e roda as três verificações de novo.
4. **Pull request.** Um só, sem merge e sem deploy. A descrição traz: os itens e a situação de cada um, os SQL preparados com efeito e risco, o que muda para o usuário, os resultados reais das verificações e a ordem de publicação abaixo.

## Ordem de publicação (para o dono)

1. Publicar o aplicativo.
2. Aplicar o SQL do espelho tolerante (frente 2), fora do horário comercial.
3. Os aparelhos abrem, atualizam sozinhos e o rearme destrava os itens do status do CRM.
4. Aplicar o SQL do módulo `notificacoes` do diagnóstico.

O aplicativo funciona antes dos SQL: o rearme só não tem efeito até o passo 2.

## Como provar

Antes (frente 9) e 24 h depois de publicado e de os aparelhos ativos abrirem, só leitura:

```sql
select g->>'estado' estado, g->>'modulo' modulo, g->>'codigo' codigo,
       sum((g->>'quantidade')::int) itens, count(distinct d.instalacao_id) aparelhos,
       count(distinct d.instalacao_id) filter (where d.ultimo_contato > now() - interval '48 hours') aparelhos_ativos
from public.integracao_sincronizacao_dispositivos d, lateral jsonb_array_elements(d.resumo) g
group by 1,2,3 order by 4 desc;

select versao, count(*) aparelhos, max(ultimo_contato) ultimo
from public.integracao_sincronizacao_dispositivos group by 1 order by 3 desc;
```

Esperado depois da Fase 0, nos aparelhos ativos:
- zero `bloqueado_validacao/processos/23514`;
- zero `confirmado_aguardando_leitura/usuarios`;
- nenhum `pendente_local` atrás de item com recibo;
- mais de um valor em `versao`, com os aparelhos ativos na versão nova;
- zero `integracao_crm_cards_status_check` nos logs de 24 h.

O que a Fase 0 não resolve, e fica para as fases seguintes: os 299 itens do pacote do Campo nos aparelhos parados da Topografia (Fase 4), as fichas sem vínculo com o Financeiro (`SVINC`, Fase 2), a recusa que o usuário não consegue corrigir na tela (Fase 1) e o aviso de aparelho parado (Fase 4). Não peça para ninguém limpar dados nem descartar pendências nesses aparelhos.

## Relato final

Diga o que foi feito e verificado, o que ficou parcial e por quê, o que depende de decisão ou de aplicação de SQL, e o que é hipótese. Não declare um item resolvido sem o teste e, para os efeitos em produção, sem os números de antes e de depois.
