# Prompt: Fase 1 da correção das pendências — a fila deixa de segurar o que não precisa

Cole este texto numa sessão do Claude Code com o repositório `engjonathanabreu-code/integracao` (app em `integracao-vercel/`) e acesso de leitura ao Supabase "ERP INTEGRAL Interno" (`ycdsyilyvaxslkwbkxyo`).

---

## Tarefa

Execute a Fase 1 da correção das pendências de sincronização do Integração: itens PEND-09 a PEND-12 do roteiro geral. Objetivo: uma gravação recusada passa a ser corrigível pela própria tela, um item parado só segura o que de fato depende dele, conflito sem disputa real se resolve sozinho, e toda pendência tem uma saída visível.

Esta fase é maior e mais arriscada que a Fase 0: muda como a fila compõe e ordena pedidos. Por isso ela roda em três ondas, cada uma partindo do resultado integrado da anterior, e não em frentes todas simultâneas.

Leia antes de qualquer código, em `integracao-vercel/docs/auditoria-pendencias-20261130/`:
- `PROMPT-correcao-pendencias.md` (roteiro geral; a Fase 1 está na seção própria).
- `A-fila.md`: seções 2, 3, 5 e 6, e os achados 2, 6, 8 e 10.
- `C-confirmacao.md`: seção 5 (conflitos PT409).
- `fase0-antes.md` (números de antes da Fase 0).

Leia também `docs/correcao-sincronizacao-multiagente.md` (os adendos PEND-01 a PEND-08 no fim descrevem o que a Fase 0 mudou), `docs/confirmacao-mutacoes.md` e `docs/conflitos-negocio-sem-retry-20261125.md`.

## O que a Fase 0 já deixou pronto (publicada em 01/12/2026, commit `f0ef086`)

Não refaça; use como base.

- Item com recibo não segura os seguintes: `reciboLiberaSeguintes` (`src/estado-sincronizacao.js`), usado em `reservar` (`src/fila-intencoes.js:252,256`).
- Leitura divergente com recibo continua conferindo sozinha, com espera crescente (contador `divergencias`).
- Recibo local de lote vazio é encerrado depois de consultar o pedido (`dispensarReciboSemGravacao`).
- `VERSAO_CLIENTE` é o identificador real do build; `/version.json`; atualização sozinha no ponto seguro (`src/atualizacao-aplicativo.js`).
- A fila só volta a passar no vencimento de quem pode andar (`src/agenda-passagem.js`, `atrasoProximaPassagem`).
- Classificação: 23503 e 23505 são validação; objeto ausente vira pausa por versão, com saída em 3 dias (`LIMITE_PAUSA_VERSAO_MS`).
- Rearme único do pedido recusado pelo espelho do status do CRM (`podeRearmarStatusCrm`, `VERSAO_REGRAS_STATUS_CRM`): é o modelo para o reenvio automático do PEND-09.
- Teste das interações entre frentes: `tests/fase0-integracao.test.js` (fila real em memória, relógio simulado). Estenda esse arquivo, não crie outro modelo.

As linhas citadas abaixo são do commit `f0ef086`. Cada agente confirma a causa no código atual antes de corrigir.

## Duas perguntas ao dono antes de começar

Pergunte de uma vez, com a recomendação em primeiro lugar. A onda 1 não depende das respostas: comece por ela enquanto aguarda.

- **F1-A. Gravação que mexe em vários cadastros de uma vez: se um for recusado, os outros gravam?** Recomendação: sim, cada cadastro vira um pedido próprio, e só ficam "tudo ou nada" os casos em que a regra de negócio exige (a lista sai da onda 3, frente 8, e é mostrada ao dono antes de valer). Hoje um cadastro recusado segura todos os outros da mesma gravação.
- **F1-B. Depois de quantos dias parada uma pendência ganha o botão "Arquivar com cópia"?** Recomendação: 7 dias. O botão só aparece quando há prova de que nada foi gravado no servidor, e sempre baixa a cópia antes de encerrar.

## Regras para todos os agentes

- Siga o `AGENTS.md`. Agentes não fazem push, merge, deploy nem pull request. Sem escrita no Supabase: leitura só com `SELECT` em catálogo e contagens agregadas, sem dados pessoais.
- Esta fase deve ser só do aplicativo. Se alguma frente concluir que precisa de mudança no banco, ela vai preparada, não aplicada, em `integracao-vercel/supabase/operacoes/pendencias-20261130/`, com `<data>_<nome>.sql`, `<nome>-reversao.sql` e teste em PGlite. Nada em `supabase/migrations/`.
- Garantias que não mudam: idempotência por pedido; nada gravado fora da fila; ordem entre gravações do mesmo registro; o original de todo item encerrado continua exportável. A única garantia que esta fase altera é a de "tudo ou nada" entre registros diferentes, e só conforme a resposta F1-A.
- Nunca reenviar nem compor por cima de um pedido cujo resultado é desconhecido. Antes de arquivar ou substituir um pedido que chegou a sair do aparelho (`enviadoEm` preenchido), consultar `integracao_consultar_pedido`: só `null` explícito prova que nada foi gravado. Sem resposta, não mexe.
- Fila local: há aparelhos com centenas de itens no formato atual, e eles só abrem o código novo depois de publicado. Toda mudança lê o formato atual e o novo, é idempotente na abertura da fila e não apaga o original. Ninguém tem uma fila real exportada para testar (ela tem dados de clientes): a frente 1 gera uma fila fictícia no formato atual, com o código do commit `f0ef086`, e todas as frentes testam contra ela.
- Nenhum laço: toda nova tentativa automática tem marcador gravado no item e teto. Teste com relógio simulado provando que para.
- Vários agentes mexem em `src/fila-intencoes.js`, `src/estado-sincronizacao.js` e `src/diario-compartilhado.js`: mudança pequena e local, sem reformatar, reordenar ou mover blocos.
- Um commit por item, título `PEND-NN: <frase curta em português dizendo o que muda>`, corpo com o antes e o depois. Teste que falha antes e passa depois. Commit a cada passo concluído: se a sessão for interrompida, o próximo agente retoma do que já está gravado (rode `git status` e `git log` antes de começar).
- Testes com data: nunca `toISOString()` para descobrir o dia; o sistema usa o dia de Brasília. Dois testes já quebraram por isso à noite e na virada do mês.
- Relatório de cada agente: o que foi feito, hash dos commits, testes rodados com resultado real, riscos para quem publicar, números que escolheu sem decisão do dono, e o que é verificado contra o que é hipótese.

## Onda 1 — quatro frentes independentes, em paralelo

**Agente 1 — fila fictícia de referência e linha de base.**
- Com o código do commit `f0ef086`, gerar e gravar em `tests/fixtures/` uma fila fictícia no formato atual cobrindo todos os estados, com e sem recibo, com anexo, com dependentes, com item de vários registros e com item legado. Só dados inventados. Um teste carrega essa fila no código da branch e confere que nada some e nada muda de estado sem motivo.
- Linha de base: rodar as duas consultas de "Como provar" e os logs de 24 h e gravar em `docs/auditoria-pendencias-20261130/fase1-antes.md`, comparando com `fase0-antes.md`.

**Agente 2 — PEND-11 (parte pequena): exclusão, arquivamento e preferências de notificação.** `C-confirmacao.md`, seção 5.3.
- Em exclusão e arquivamento o aplicativo manda a linha inteira como valor esperado (`src/dados-compartilhados.js:500-501` e `:680`), então qualquer mudança alheia vira conflito. Mandar só a identidade e o campo que decide a exclusão. Conferir na definição vigente de `integracao_gravar` (`pg_get_functiondef`, só leitura) que o servidor aceita o valor esperado parcial.
- `notificacoesPreferencias` (`src/notificacoes-usuario.js:9-16`, `src/reconciliacao-preferencias.js`): vale a ação mais recente; `versao` e `alteradaEm` saem da disputa.
- Aceite: teste em que outro usuário muda um campo sem relação e a exclusão passa; teste em que o registro mudou no campo que decide e a exclusão continua sendo conflito.

**Agente 3 — PEND-10 (passo imediato): dependente que não toca o registro recusado anda.** `A-fila.md`, seção 2 e achado 6.
- Hoje a espera é transitiva: quem divide registro com um dependente da raiz também espera. Quando a raiz tem recusa comprovada (`rejeicaoConfirmada===true`, sem recibo: nada foi gravado), liberar os dependentes que não compartilham registro, recurso nem identidade criada diretamente com ela.
- Continua esperando: quem toca o mesmo registro; quem referencia um registro que a raiz criaria; qualquer dependente de raiz com resultado desconhecido.
- Refletir em `motivoEspera` (`src/estado-sincronizacao.js:140`) e na tela.
- Aceite: teste com cadeia A (recusada) ← B (mesmo registro) ← C (outro registro, ligado só por B): C anda, B espera; e o mesmo cenário com A em resultado desconhecido, em que ninguém anda.

**Agente 4 — PEND-12 (parte da fila): provas e saídas.** `A-fila.md`, seção 5 e achados 8 e 10.
- Recusa não comprovada (`rejeicaoConfirmada===false`): depois que a consulta do pedido responde `null` explícito, o item passa a aceitar descarte.
- Item nunca enviado (`enviadoEm` vazio, sem recibo): descarte sem rede, sem a leitura no servidor que a prévia exige hoje (`src/diario-compartilhado.js:291`).
- `legado_revisao`: dispensar depois de baixar a cópia.
- "Arquivar com cópia" para pendência parada há mais de N dias (resposta F1-B): só com prova de que nada foi gravado; exporta e encerra como `dispensado` com a decisão registrada.
- Depois do descarte, a edição seguinte do mesmo registro não pode virar conflito por ter como base o valor recusado (cenário de `A-fila.md`, seção 5): a base dela passa a ser a base do item descartado.
- Aceite: um teste por saída, cada um com o caso em que a saída deve ser negada (resultado desconhecido, com recibo, com reserva ativa).

Integre a onda 1 (ordem: 1, 2, 3, 4), rode `npm test` e siga.

## Onda 2 — três frentes, sobre a onda 1 integrada

**Agente 5 — PEND-09 (fila): composição da correção com a gravação recusada.** `A-fila.md`, achado 2.
- Em `enfileirar` (`src/fila-intencoes.js:183`; dependências em `:211`): quando a nova edição tem antecessor no mesmo registro que nunca foi enviado, ou foi recusado com prova e sem recibo, e que não está reservado, compor as duas numa intenção só (base da primeira, resultado da última) e arquivar a anterior como `substituido`, apontando para a nova. É a regra de `coalescerArquivos` (`:136`) estendida a dados.
- A intenção composta leva um pedido novo. Carrega os anexos, as identidades criadas e os dependentes da anterior. Se a composição resultar em nenhuma mudança contra a base, o item é encerrado sem envio.
- Não compõe: antecessor com recibo; com resultado desconhecido; reservado; de outro registro; ou quando a anterior é parte de uma gravação de vários registros que a onda 3 ainda não dividiu.
- Aceite: testes de composição com três versões (A recusada, B e C correções), com anexo acrescentado e com anexo removido, com criação seguida de edição, e com duas abas enfileirando ao mesmo tempo.

**Agente 6 — PEND-09 (tela e reenvio): "Corrigir e reenviar" e uma nova tentativa por versão.**
- Na revisão de uma recusa (`src/PendenciasSincronizacao.jsx:88-119`), o botão principal passa a ser "Corrigir e reenviar", que abre o registro no formulário normal; ao salvar, a composição do agente 5 faz o resto. "Confirmar retomada" deixa de ser a ação em destaque para recusa de validação, porque reenvia o mesmo valor.
- Reenvio automático: para recusa comprovada e sem recibo, uma nova tentativa do mesmo pedido a cada build novo do aplicativo, com a consulta do recibo antes, generalizando `podeRearmarStatusCrm`. Teto de 5 builds por item; depois, só pela tela. Marcador gravado no item.
- Aceite: jornada de navegador que recusa, corrige pelo formulário e fecha a pendência sem descartar nada; teste do teto.

**Agente 7 — PEND-11 (parte grande): junção automática em todos os módulos.** `C-confirmacao.md`, seções 5.1 e 5.3.
- A nova junção por campo depois de PT409 comprovado no envio vale hoje só para Metas e fichas sem anexo, uma única vez (`MODULOS_CONCILIACAO_AUTOMATICA` e `podeConciliarRecusaAutomaticamente`, `src/estado-sincronizacao.js:328-333`; `src/diario-compartilhado.js:183-201`). Estender a todos os módulos e a até 3 tentativas com espera crescente. Só o conflito real no mesmo campo vai para revisão.
- Conflito achado na preparação é reavaliado uma vez por versão de regras (`podeReprepararConflito`, `:283`): passar a reavaliar quando o servidor mudar aquele registro (aviso do tempo real do módulo, foco, reconexão), com piso de tempo.
- Com anexo: só estender se a base de arquivos puder ser provada; senão, manter a revisão e relatar.
- Aceite: um teste por módulo com mudanças em campos diferentes (fecha sozinho) e no mesmo campo (vai para revisão); teste do teto de tentativas.

Integre a onda 2 (ordem: 5, 7, 6), rode `npm test` e `npm run test:browser`.

## Onda 3 — duas frentes, sobre a onda 2 integrada

**Agente 8 — PEND-10 (completo): um pedido por registro.** Depende da resposta F1-A.
- Primeiro, levantar e escrever em `docs/` a lista das gravações que tocam mais de um registro e, para cada uma, se a regra de negócio exige transação única (por exemplo: criar um registro e o vínculo que só existe com ele). Essa lista vai ao dono antes de o código mudar o comportamento.
- Depois: a gravação que toca N registros vira N pedidos, em ordem, com grupo atômico explícito só nos casos da lista. A diferença da abertura do sistema (`src/use-dados-compartilhados.js:465`) e o rascunho antigo passam a gerar uma intenção por registro.
- Itens de vários registros já gravados nos aparelhos não são divididos: continuam como estão e seguem a regra do agente 3.
- Aceite: teste em que um registro recusado não segura os outros da mesma gravação; teste de cada grupo atômico; a fila fictícia do agente 1 abre sem mudança.

**Agente 9 — PEND-12 (tela): toda pendência com ação.**
- Item que só espera: mostra de quem depende e oferece descartar, ou enviar quando não depende de fato da raiz.
- Recusas iguais (mesmo módulo, mesmo código e mesma regra): ação em lote por causa, com a contagem e a cópia baixada antes.
- Textos em português simples, dizendo o que aconteceu, o que o usuário pode fazer e o que acontece com o dado. Sem código de erro como texto principal.
- Funciona em 390 px de largura, sem rolagem lateral.
- Aceite: jornada de navegador cobrindo cada tipo de pendência do agente 1, conferindo que nenhuma fica sem botão.

## Integração, revisão e entrega

1. **Integração final (1 agente).** Junta a onda 3 (ordem: 8, 9), roda `npm test`, `npm run build` e `npm run test:browser`, e estende `tests/fase0-integracao.test.js` com as interações: composição com liberação de dependentes; composição com junção automática; reenvio por versão com pausa por versão; descarte seguido de nova edição; e nenhuma dessas provocando recarga automática com edição aberta.
2. **Revisão (3 agentes, só leitura, em paralelo).** Um revisa composição e ordem (frentes 3, 5 e 8); outro, conflitos e reenvios (2, 6 e 7); o terceiro, saídas e tela (4 e 9). Procuram, com cenário concreto e reproduzido: gravação perdida ou duplicada; correção do usuário que some; pedido reenviado depois de aceito; item que deixa de esperar quem devia; laço; fila antiga que quebra ou muda de estado ao abrir; descarte que apaga algo que o servidor gravou; teste que passa sem testar.
3. **Correções (1 agente).** Aplica o que os revisores confirmaram, cada um com teste, e roda as três verificações de novo.
4. **Pull request.** Um só, sem merge e sem deploy. A descrição traz: itens e situação de cada um, o que muda para o usuário, os números escolhidos sem decisão do dono, a lista de grupos atômicos, os resultados reais das verificações e os limites conhecidos.

Se o ambiente limitar quantos agentes rodam ao mesmo tempo, enfileire dentro de cada onda. Se o limite de uso interromper, retome o workflow de onde parou: o trabalho já gravado em cada branch é reaproveitado.

## Como provar

Antes (frente 1) e 24 h depois de publicado e de os aparelhos ativos abrirem, só leitura:

```sql
select g->>'estado' estado, g->>'modulo' modulo, g->>'codigo' codigo,
       sum((g->>'quantidade')::int) itens, count(distinct d.instalacao_id) aparelhos,
       count(distinct d.instalacao_id) filter (where d.ultimo_contato > now() - interval '48 hours') aparelhos_ativos
from public.integracao_sincronizacao_dispositivos d, lateral jsonb_array_elements(d.resumo) g
group by 1,2,3 order by 4 desc;

select versao, count(*) aparelhos, max(ultimo_contato) ultimo
from public.integracao_sincronizacao_dispositivos group by 1 order by 3 desc;
```

Esperado depois da Fase 1, nos aparelhos ativos:
- nenhum `bloqueado_validacao` nem `bloqueado_conflito` há mais de 24 h;
- o número de `pendente_local` por aparelho cai para perto do número de itens bloqueados, em vez de dezenas atrás de um;
- zero `legado_revisao`.

O que a Fase 1 não resolve, e fica para as seguintes: validar na tela o que o banco exige, para a recusa não nascer (Fase 2); encerrar pela prova do recibo o item "gravado, conferindo" que nunca fecha (Fase 3, decisão D2); os itens do pacote do Campo nos aparelhos parados da Topografia e o aviso de aparelho parado (Fase 4). Não peça para ninguém limpar dados, reinstalar nem descartar pendências nesses aparelhos.

## Relato final

Diga o que foi feito e verificado, o que ficou parcial e por quê, o que depende de decisão do dono, e o que é hipótese. Não declare um item resolvido sem o teste e, para os efeitos em produção, sem os números de antes e de depois.
