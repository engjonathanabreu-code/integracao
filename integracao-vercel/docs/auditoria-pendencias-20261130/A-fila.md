# Auditoria A — Bloqueio em cadeia na fila de intenções

Data: 30/11/2026. Somente leitura. Caminhos relativos a `/home/user/integracao/integracao-vercel/`.
Prova executável (não toca o repositório): `(pasta de rascunho da auditoria, não versionada) prova-fila.test.mjs` (6 cenários, todos passam com `node --test`; citados abaixo como P1–P6) e `(pasta de rascunho da auditoria, não versionada) medida-passagem.mjs` (custo de uma passagem ociosa). Também rodei `tests/arquivos-coalescencia.test.js` (9/9).

Legenda: **[C]** confirmado no código (e, quando indicado, no script); **[H]** hipótese (falta dado de produção ou execução real).

## Resposta curta

A fila não trava inteira: cada passagem pula o item que não pode andar e segue (`src/fila-intencoes.js:218-235`, `src/diario-compartilhado.js:221-238`; P1 mostra um registro sem elo sendo enviado). O que acontece é pior de enxergar: **todo item não encerrado segura, sem prazo, tudo o que toca o mesmo registro ou arquivo, e por transitividade o que toca registros vizinhos**. Como três estados não têm saída automática (`bloqueado_validacao`, `bloqueado_conflito`, `confirmado_aguardando_leitura` esgotado) e o usuário não tem como corrigir o conteúdo recusado, as filas atrás deles só crescem.

Os números de produção batem com quatro causas de desenho:

1. Pacote de Campo: um arquivo inteiro por conta, uma intenção por toque na tela (292 dos pendentes).
2. Recusa de validação é imutável: a correção do usuário entra atrás dela e nunca é enviada.
3. Gravação já aceita pelo servidor (com recibo) continua segurando as seguintes enquanto a releitura não confere.
4. Com qualquer item esperando, o aparelho roda uma passagem completa a cada 3 s, e o histórico local nunca é compactado.

---

## 1. Máquina de estados

Estados em `src/diagnostico-sincronizacao.js:4`. Terminais: `confirmado`, `substituido`, `dispensado` (`src/estado-sincronizacao.js:2`).

| Estado | Como entra | Sai sozinho | Nova tentativa automática | Só com o usuário | Suporte remoto | Segura os seguintes |
| --- | --- | --- | --- | --- | --- | --- |
| `pendente_local` | Enfileirado (`fila-intencoes.js:193`); repreparo de conflito, retomada de vínculo, `retomar` | Sim: prepara e envia; vira `dispensado` (só presença/acesso `:213-216`, já presente `:346`, arquivo idêntico `:315/:332`) ou `substituido` (versão de arquivo superada `:116-152`) | Preparação que falha por rede: recuo de 2 s a 5 min, sem limite | Nenhuma ação própria: quem espera outro item não tem botão (`PendenciasSincronizacao.jsx:85`) e não pode ser descartado (`diario-compartilhado.js:355`; P2) | `retomar_automaticas` (não fura a espera) | Sim |
| `resultado_desconhecido` | Carga fixada (`:396`), envio registrado (`:279`), falha sem veredito (`:368`) | Sim: consulta o recibo; `null` explícito reenvia o mesmo pedido; recibo leva a `confirmado_aguardando_leitura` (`:648-667`) | Transitória: sem limite. Categorias `leitura`, `armazenamento` e conflito não comprovado: 5 falhas e para (`:387`) | "Retomar tentativas automáticas" / "Confirmar retomada". Sem descarte | `retomar_automaticas`, `consultar_recibo` | Sim |
| `falha_transitoria` | Só HTTP 429 no envio (`:368`) | Sim | Sim, respeita `Retry-After` | — | idem | Sim |
| `confirmado_aguardando_leitura` | Recibo gravado (`:283`) | Sim, quando a releitura confere (`:303`) | Falha de rede: sem limite. `LEITURA_DIVERGENTE`: **5 falhas em cerca de 1 min e para** (`:387`), mais 1 comparação por versão de regras (`estado-sincronizacao.js:133-139`, `fila-intencoes.js:427-441`) | "Repetir somente a leitura" ou "Reconhecer valores atuais sem reenviar" (`PendenciasSincronizacao.jsx:112-113`) | `reler_confirmacao` | **Sim** (P3) |
| `bloqueado_conflito` | PT409/409 no envio; conflito de 3 versões achado na preparação, sem ir ao servidor (`diario-compartilhado.js:130`); também 23503, 23505 e `IDENTIDADE_OUTRA_META`, que chegam como HTTP 409 | Só por prova de "já está no servidor" a cada 120 s (metas, arquivo único, preferências: `diario-compartilhado.js:200`); 1 junção automática por campo (metas/fichas sem anexo, só recusa no envio: `estado-sincronizacao.js:186-195`); 1 repreparo por versão de regras; versão de arquivo superada | Não | Escolher valores (gera pedido novo) ou descartar | Nenhuma ação (só diagnóstico: `use-dados-compartilhados.js:784`) | Sim |
| `bloqueado_validacao` | Sem recibo: categorias `validacao`, `permissao`, `registro_indisponivel` em qualquer fase; 400/403/404/422 em preparação ou envio (`fila-intencoes.js:361-365`); mesmo erro 500 com SQLSTATE 5 vezes em 10 min (`:390`); tentativa antiga importada como rejeitada (`:200`) | Não. Exceções de uso único: vínculo da ficha (`SVINC`), `INTENCAO_SEM_OPERACOES`, 1 consulta de recibo quando a recusa não foi comprovada | Não: `proximaTentativa = MAX_SAFE_INTEGER` (`:387`) | Reenviar **o mesmo conteúdo**, "Enviar sem [responsável]" ou descartar. Se a recusa não foi comprovada: só retomar, sem descarte (`PendenciasSincronizacao.jsx:116`) | `retomar_validacao_crm` (só troca de `statusCRM` com P0001/400) | Sim |
| `persistencia_falhou` | Gravação no IndexedDB falhou; existe só em memória (`diario-compartilhado.js:31`) | Não | Não | "Revisar" regrava (`:249`); recarregar a página perde o item | — | Não entra na fila |
| `legado_revisao` | Rascunho antigo ilegível ou incompleto (`diario-compartilhado.js:114`) | **Nunca**: o aviso é recriado a cada abertura | Não | Só "Baixar original preservado" | — | Não |
| `confirmado` / `dispensado` / `substituido` | Encerramento | Ficam para sempre no IndexedDB, com os bytes dos arquivos (não há `delete` em `fila-intencoes.js`) | — | — | — | Não |

### Estados sem saída automática

1. `bloqueado_validacao` — sempre.
2. `bloqueado_conflito` — salvo as provas e a junção única acima.
3. `confirmado_aguardando_leitura` com `LEITURA_DIVERGENTE` depois de 5 falhas (os 13 itens `retomada_manual` das evidências).
4. `resultado_desconhecido` parado em `MAX` por categoria não transitória ou por cliente antigo ainda não migrado.
5. `legado_revisao` e `persistencia_falhou`.
6. `pendente_local` cuja raiz está em 1–4: não tem ação nenhuma, nem do usuário.

Nenhum estado sai **só** com suporte remoto: tudo o que o suporte faz o usuário também faz no aparelho. O inverso é o problema: o suporte não resolve bloqueio nenhum (exceto o caso de `statusCRM`), e só age com o sistema aberto naquele aparelho.

---

## 2. Unidade, pedido, recursos, dependências e a regra de espera

Definições (`src/diario-compartilhado.js:59-61`, `src/intencoes-edicao.js:20`, `src/fila-intencoes.js:163-193`):

- **Intenção**: uma chamada de `mutate`, ou seja, a diferença inteira entre a tela antes e depois. Pode tocar vários registros. Na abertura do sistema, toda a diferença entre o local e o servidor vira **uma única** intenção (`use-dados-compartilhados.js:456`); o rascunho antigo importado também (`diario-compartilhado.js:105`).
- **Recursos**: um por registro editado, `JSON.stringify([colecao, id || '*'])`, fora auditoria; mais `arquivo:<id>` por arquivo e `anexo-meta:[meta,anexo]`.
- **Unidade**: `recursos[0]`. Sem recurso, `auditoria:<id>`.
- **Pedido**: `item.id`, a identidade enviada a `integracao_gravar` e a `integracao_consultar_pedido`. Um por intenção; a substituição na revisão cria outro.
- **Dependências**: gravadas uma vez, no enfileiramento (`fila-intencoes.js:191`): todo item ainda vivo que tenha a mesma unidade, **ou** compartilhe qualquer recurso, **ou** tenha criado um id que este referencia, **ou** esteja em `apos`.

Regra de espera (`fila-intencoes.js:231-235`; o diagnóstico repete em `diagnostico-sincronizacao.js:63-69`):

```js
// pedido_anterior
if(items.some(antes=>antes.ordem<item.ordem&&antes.original.unidade===item.original.unidade&&!['confirmado','substituido','dispensado'].includes(antes.estado)))continue;
// dependencia
if(deps.some(d=>!d||!['confirmado','dispensado'].includes(d.estado)))continue;
```

Qualquer estado que não seja `confirmado` ou `dispensado` segura: bloqueado, em recuo de rede, com recibo aguardando releitura.

### O que fica preso

Não é o módulo nem a fila do aparelho. É o **fecho transitivo** do grafo "compartilha registro/arquivo/id criado".

Registros **não relacionados ficam presos, sim** [C], P1:

```
A  unidade=["processos","R1"]  bloqueado_validacao 23514        (a gravação tocou R1 e R2; a recusa é do R1)
B  unidade=["processos","R2"]  pendente_local  espera=dependencia  raiz=bloqueado_validacao/23514   (tocou R2 e R3)
C  unidade=["processos","R3"]  pendente_local  espera=dependencia  raiz=bloqueado_validacao/23514   (tocou R3 e R4)
D  unidade=["processos","R4"]  pendente_local  espera=dependencia  raiz=bloqueado_validacao/23514   (só R4)
enviados=["R1+R2","R9"]        (R9, sem elo com a cadeia, passou)
```

D edita só o R4, que nada tem com a recusa do R1, e não sai. A intenção gigante da abertura ou do rascunho antigo funciona como um nó central: se ela bloqueia, tudo o que tocar qualquer registro dela espera [C no código; **[H]** que seja o caso dos 24 e 8 `pendente_local/processos` do Comercial — o relato do aparelho não diz quantos registros distintos são].

---

## 3. Por que 1 conflito PT409 segura mais de 100 arquivos

São 158 e 134 **versões do mesmo arquivo**, não 158 arquivos.

- O pacote de Campo é uma chave só, `integracao-campo-offline-v1` (`src/App.jsx:3481`), e um registro por conta: `registro_id = <conta>|integracao-campo-offline-v1` (`src/arquivos-compartilhados.js:8`).
- Cada unidade salva em campo regrava o pacote inteiro, com todos os núcleos baixados (`App.jsx:3599-3604` → `gravar` `:3522` → `armazenamento.set` `:320` → `agendarArquivo`).
- `agendarArquivo` cria uma versão nova a cada chamada (`arquivos-compartilhados.js:30`) e avisa o hook, que enfileira **uma intenção por versão** (`use-dados-compartilhados.js:726` → `diario-compartilhado.js:67-76`), todas com a mesma unidade `arquivo:<conta>|integracao-campo-offline-v1`.
- O servidor grava o ponteiro com comparação do valor anterior. Os dois usuários de Topografia das evidências têm **dois aparelhos cada**; o segundo a sincronizar recebe PT409, e todas as versões seguintes ficam como `pedido_anterior`.

O código atual já funde versões nunca enviadas (`coalescerArquivos`, `fila-intencoes.js:116-152`): 1 conflito + N pendentes vira 1 pendente ao abrir. Mas a causa continua [C], P6 (50 toques por ciclo, outro aparelho gravando antes):

```
ciclo 1: vivos=bloqueado_conflito/PT409 | registros no IndexedDB=50  (10,3 MB) | envios=1
ciclo 2: vivos=bloqueado_conflito/PT409 | registros no IndexedDB=100 (20,5 MB) | envios=2
ciclo 3: vivos=bloqueado_conflito/PT409 | registros no IndexedDB=150 (30,8 MB) | envios=3
```

Sempre sobra 1 conflito por ciclo, que nunca se resolve sozinho, e cada versão superada fica guardada inteira. O próprio documento registra isso como pendente de decisão de produto (`docs/correcao-sincronizacao-multiagente.md:125-127`).

Dois pontos que agravam:

- Os aparelhos de Topografia estão sem contato desde 19–22/11, antes da correção de 24/11. **[H]** continuam no estado antigo; não dá para confirmar porque todos relatam o mesmo `VITE_BUILD_ID` fixo.
- Na revisão desse conflito as duas saídas perdem um lado [C]: "Confirmar retomada" regrava o pacote por cima do que o outro aparelho subiu (`diario-compartilhado.js:339-349`); "Descartar" apaga a cópia local e passa a usar a do servidor (`reconhecerArquivos`, `arquivos-compartilhados.js:166-179`), tirando da tela as unidades ainda não sincronizadas deste aparelho. Não há junção do conteúdo, e a tela mostra "Ver alterações preservadas" com lista vazia.

O pacote do Comercial offline (`integracao-comercial-offline-v1`, `App.jsx:3654/3689`) segue o mesmo desenho.

---

## 4. Política de novas tentativas

Classificação em `src/estado-sincronizacao.js:11-32`; efeito em `src/fila-intencoes.js:353-392`. Tabela medida no script (P4), uma falha no envio:

| Erro | Categoria | Estado | Próxima tentativa |
| --- | --- | --- | --- |
| Rede (`TypeError`), timeout do cliente (25 s) | transitoria | `resultado_desconhecido` | 2 s, dobrando até 5 min, sem limite |
| Timeout do banco 8 s (500 / `57014`), `55P03`, `XX000`, `40001` | transitoria | `resultado_desconhecido` | idem, sem limite |
| 429 | transitoria | `falha_transitoria` | idem ou `Retry-After` |
| `SESSAO_EXPIRADA`, `SESSAO_AUSENTE`, 401 | sessao | inalterado | pausa de 5 s; a passagem inteira para (`diario-compartilhado.js:234`) e volta com sessão válida |
| PT409 (409) | conflito | `bloqueado_conflito` | não reenvia |
| 23503, 23505 (o PostgREST devolve 409) | **conflito** | `bloqueado_conflito` | não reenvia |
| 23514, 23502, 23P01, P0001 | validacao | `bloqueado_validacao` | nunca |
| 42501 (403) | permissao | `bloqueado_validacao` | nunca |
| 42703, PGRST202 (400/404: coluna ou função ausente) | **validacao** | `bloqueado_validacao` | nunca |

Mecânica:

- Recuo: `min(300000, 1000·2^min(falhas,9)) · (0,5 a 1)` (`estado-sincronizacao.js:39-40`). Foco, reconexão, sessão válida e o relógio de 120 s encurtam a espera para 15 s depois da última falha (`fila-intencoes.js:445-460`).
- Escrita nunca é repetida pelo transporte (`src/transporte-rest.js:1-3`); a fila consulta o recibo antes de reenviar o mesmo pedido. Correto.
- Sessão: não conta falha nem muda estado. Correto.

Erros tratados na categoria errada:

- **Definitivo tratado como transitório** [C], P5: timeout de 8 s que se repete sempre (pedido grande demais, disputa na linha de `integracao_revisoes`) é reenviado para sempre. 40 ciclos em 169 min simulados: 40 envios e 39 consultas de recibo, sem escalar. O limite de `:390` exclui de propósito a classe `57`. Cada volta gasta até 8 s de banco. **[H]** que ocorra hoje em produção.
- **Falha do sistema tratada como recusa do item** [C]: coluna ou função inexistente (cliente e banco em versões diferentes) vira `bloqueado_validacao` definitivo, item por item. Corrigido o deploy, continuam bloqueados até revisão manual de cada um.
- **Violação de chave classificada como conflito** [C]: 23503/23505 abrem a tela de conflito sem nenhum campo para escolher; "Confirmar retomada" reenvia igual.
- **Recusa de regra nunca é retestada** [C]: só conflitos pré-envio e leituras divergentes ganham nova avaliação por versão (`VERSAO_REGRAS_CONFIRMACAO`, `estado-sincronizacao.js:128`). Os 23514 do CRM (lista de status da ficha diferente da check do cartão) ficam bloqueados mesmo depois de a regra ser corrigida.
- **Conflito "de mentira" pós-descarte** [C], P2: ver achado 2.

Não achei transitório virando definitivo no caminho normal de rede, timeout ou sessão. Não verifiquei as mensagens P0001 de `integracao_gravar` uma a uma (alguma pode ser circunstancial).

---

## 5. O que o usuário vê e pode fazer (tela Pendências)

`src/PendenciasSincronizacao.jsx`: bloco recolhido no topo de todas as páginas.

- Item raiz: "Revisar esta alteração" (`:85`). A prévia faz leitura no servidor (`diario-compartilhado.js:250`): **sem rede não há revisão nem descarte**.
- Dependentes: listados sob a raiz com "aguardando …", sem botão.
- Com recibo e leitura divergente: "Repetir somente a leitura" e "Reconhecer valores atuais sem reenviar".
- Conflito com campos: escolha por campo e "Salvar escolhas e continuar".
- Demais: "Confirmar retomada deste item" e, se a recusa foi comprovada, "Descartar esta alteração sem aplicar".
- Global: "Retomar tentativas automáticas" (só mexe em itens não bloqueados parados em `MAX`: `diario-compartilhado.js:387-391`), "Baixar cópia completa" e "Baixar somente pendências".

Ações que faltam:

| Situação | Falta |
| --- | --- |
| Recusa de validação (23514, P0001, 23P01, 42501) | **Corrigir o conteúdo.** "Confirmar retomada" reenvia o mesmo valor e é recusado de novo (P2: `enviados=["R1","R1"]`). A única saída real é descartar |
| Item que só espera | Descartar, ou enviar o que não depende de fato da raiz |
| Recusa não comprovada (`rejeicaoConfirmada=false`) | Descartar, mesmo depois de a consulta de recibo responder `null` |
| Várias recusas iguais (8× 23514) | Ação em lote; hoje são 8 revisões, cada uma com leitura no servidor |
| `legado_revisao` | Dispensar o aviso depois de baixar |
| Conflito do pacote de Campo | Juntar os dois lados; texto que explique a escolha |

Depois do descarte, a correção que o usuário já tinha feito vira conflito [C], P2: a base dela é o valor recusado, que nunca existiu no servidor.

```
(depois de "Descartar")  B  unidade=["processos","R1"]  estado=bloqueado_conflito  erro=PT409
servidor R1={"status":"ok"}      (nem o valor recusado nem a correção chegaram)
```

---

## 6. Pendências antigas

Não existe expiração, descarte seguro nem escalonamento [C].

- A fila não tem prazo em nenhum estado. O único sinal de idade é o rótulo "atrasado" com 8 falhas transitórias (`estado-sincronizacao.js:42`), que não avisa ninguém.
- `aparelhosComPendenciaParada` (`diagnostico-sincronizacao.js:37-49`) lista aparelhos sem contato há mais de 48 h, mas só para a Diretoria, só ao clicar em "Consultar relatos" e só com `VITE_DIAGNOSTICO_SINCRONIZACAO=1` (`DiagnosticoSincronizacao.jsx:4`). O relato não traz idade por pendência nem distingue raiz de dependente (`:11-19`).
- Todos os aparelhos relatam o mesmo `VITE_BUILD_ID`, então não se sabe quem já tem as correções.
- Itens encerrados nunca são apagados; `fila.listar` carrega todos, com bytes, a cada atualização (`fila-intencoes.js:153`).
- A prova "já está no servidor" roda a cada 120 s por conflito, para sempre, com leitura no banco (e download do arquivo, no caso de arquivos): `reconciliacao-metas.js`, `arquivos-intencoes.js` (`conflitoArquivoReconciliavel`), `reconciliacao-preferencias.js`.

---

## Achados, em ordem de impacto

### 1. Pacote de Campo: arquivo inteiro por conta, uma intenção por toque [C, P6]

Evidência: 292 dos pendentes (158 + 134) e os quatro aparelhos de Topografia.
Causa: seção 3.
Correção de desenho:
- (a) Identidade do pacote por instalação (`<conta>|campo-offline|<instalacao>`), eliminando a disputa entre aparelhos. A restauração em outro aparelho vira ação explícita ("trazer pacote do aparelho X").
- (b) Parar de enfileirar uma versão por salvamento: manter uma vaga "pacote alterado" e criar a intenção só na passagem de envio, com o valor do momento.
- (c) Enquanto (a) não sai: na revisão do conflito, juntar por unidade (o pacote já marca `alterado`/`conflito` por unidade) em vez de escolher um lado inteiro.

Garantias: ordem (uma versão viva por arquivo), idempotência e releitura não mudam.
Esforço: (b) P, (a) M, (c) M. Risco: médio; (a) exige decisão de produto já registrada como pendente.

### 2. Recusa de validação é imutável; a correção fica presa atrás dela [C, P2]

Evidência: `bloqueado_validacao/processos` 23514 ×8, ×1, ×1; P0001; SVINC ×3; com 24, 8 e 4 `pendente_local` atrás.
Causa: o item recusado não pode ser editado; a nova edição do mesmo registro entra como `pedido_anterior`; "Confirmar retomada" reenvia igual; descartar transforma a correção em conflito.
Correção de desenho: **fundir por registro o que o servidor nunca aceitou**. Ao enfileirar uma edição cujo antecessor na mesma unidade nunca foi enviado, ou foi recusado com prova e sem recibo, e não está reservado, compor as duas numa intenção (base da primeira, resultado da última) e arquivar a anterior como `substituido`. É a regra de `coalescerArquivos` estendida a dados. O usuário corrige no formulário normal e a recusa some sozinha.
Complementos:
- Um reenvio automático por versão real do sistema para recusas comprovadas (é seguro: recusa comprovada = nada gravado, mesmo pedido). Resolve sozinho os 23514 quando a lista de status for alinhada.
- Botão "Corrigir e reenviar" na revisão, abrindo o registro.

Garantias: ordem preservada pela composição; pedido novo só quando o anterior tem recusa comprovada ou nunca saiu; releitura igual.
Esforço: G (M sem intenções de vários registros). Risco: médio-alto; precisa de testes de composição com 3 versões e com anexos.

### 3. Gravação com recibo continua segurando as seguintes [C, P3]

Evidência: 13 itens `confirmado_aguardando_leitura/LEITURA_DIVERGENTE` em 5 aparelhos, todos em `retomada_manual`.
Causa: a regra de espera só aceita `confirmado`/`dispensado`. Com recibo, o servidor já aplicou a gravação: a ordem está garantida e os aliases já estão no recibo.
Correção de desenho:
- Dependentes passam a andar quando o antecessor **tem recibo**; a releitura dele segue em paralelo. A preparação do sucessor já junta por campo contra o servidor e o envio já tem comparação do valor anterior.
- Leitura divergente esgotada deixa de ser pendência: vira encerramento informativo ("gravado; o valor atual é outro"), com aviso e histórico. As duas ações de hoje não mudam nada no servidor, então manter o item aberto não protege dado nenhum.

Esforço: P/M. Risco: baixo-médio (rever `arquivosDaIntencao`, que usa a cadeia de dependências confirmadas para calcular a base de arquivos).

### 4. Passagem completa a cada 3 s enquanto houver item esperando [C por leitura; custo real H]

`use-dados-compartilhados.js:233`: ao fim de cada passagem, se existe item não bloqueado com `proximaTentativa` diferente de `MAX`, agenda outra em 3 s. Um dependente esperando tem `proximaTentativa = 0`, então **1 bloqueado + 1 dependente = laço perpétuo de 3 s** enquanto houver rede e sessão. Cada volta lista a fila inteira pelo menos 4 vezes (com bytes), clona o banco local, republica a tela (`setDb`) e regrava o rascunho (`:231`). Durante a volta `busy` fica ligado, o que adia atualizações (`:253`) e a abertura de município (`:480`, até 35 s). Medida em Node com IndexedDB em memória (`medida-passagem.mjs`, mesma pasta do script): com 151 registros (30 MB) e nada a enviar, só o `d.executar()` custa de 70 a 240 ms por volta; no aparelho somam-se disco, clone do banco, `setDb` e `saveDraft`.
Correção de desenho: agendar pelo próximo vencimento real dos itens que **podem** andar; item que só espera não agenda nada e é acordado quando a raiz muda de estado.
Esforço: P. Risco: baixo.

### 5. Histórico local nunca é compactado [C, P6]

Itens encerrados ficam para sempre, com os bytes; `listar` carrega tudo.
Correção de desenho: índice por estado (listar só os vivos), bytes em loja separada, e compactação dos encerrados após exportação ou prazo (ficam identidade, checksum, recibo e decisão). Esbarra na garantia 4 de `docs/correcao-sincronizacao-multiagente.md:20` e na decisão BD-M8 do dono (não apagar auditoria nem histórico de metas — vinda da memória do projeto, e refere-se ao servidor): precisa de decisão explícita para o histórico **local**.
Esforço: M (muda o esquema do IndexedDB). Risco: médio.

### 6. Cadeia transitiva por intenções de vários registros [C, P1]

Causa: seção 2.
Correção de desenho: o grão da fila passa a ser o registro. Uma gravação que toca N registros vira N pedidos com um "grupo atômico" explícito só quando a regra de negócio exige transação única; a diferença da abertura e o rascunho antigo geram uma intenção por registro. Menor e imediato: quando a raiz tem recusa comprovada (nada gravado), liberar dependentes que não compartilham registro **diretamente** com ela.
Esforço: G (o imediato: M). Risco: médio.

### 7. Classificação de erros [C, P4/P5]

- 23503/23505 por SQLSTATE antes do status HTTP (hoje viram "conflito" sem campos). P, baixo.
- 42703/PGRST202 e afins: falha de versão do sistema, não do item. Pausar a fila com um aviso único e retomar sozinha quando a versão mudar. P/M, baixo.
- Timeout de banco repetido: teto com relato ao diagnóstico (não revisão do usuário) e pedidos grandes divididos. P, baixo.
- Identificador de versão real no lugar do `VITE_BUILD_ID` fixo; sem ele nenhuma reavaliação "por versão" funciona. P, baixo.

### 8. Estados sem saída para o usuário [C]

Item que só espera, recusa não comprovada, `legado_revisao`, dependência ausente.
Correção de desenho: toda pendência parada há mais de N dias ganha "arquivar com cópia": exporta e encerra como `dispensado` com decisão registrada, liberada só quando `integracao_consultar_pedido` responde `null` explícito (comprova que nada foi gravado) ou quando o item nunca foi enviado.
Esforço: M. Risco: médio.

### 9. Sem idade nem escalonamento [C]

Correção: o relato do aparelho passa a levar idade da pendência mais antiga, número de raízes e de dependentes e versão real; alerta automático para a Diretoria (a lista de 48 h já existe, mas é manual e atrás de variável de ambiente).
Esforço: P. Risco: baixo (muda o contrato do relato no banco).

### 10. Revisão exige rede, é item a item, e a prova de 120 s não tem teto [C]

Correção: ações em lote por causa (mesma regra/código); descarte de item nunca enviado sem rede; prova "já no servidor" com recuo crescente ou disparada pelo aviso em tempo real do registro.
Esforço: M. Risco: baixo.

---

## Limites desta auditoria

- Não li itens individuais dos aparelhos; a ligação entre cada número das evidências e cada causa é por padrão de estado/módulo/código.
- O laço de 3 s foi confirmado por leitura do hook, não executado em navegador.
- Não verifiquei se o código lido está publicado em produção nem quais aparelhos já o receberam.
- Não analisei as mensagens P0001 de `integracao_gravar` nem os 256 erros `Instalação indisponível` (42501) do suporte remoto, que vêm de fora da fila de intenções.
