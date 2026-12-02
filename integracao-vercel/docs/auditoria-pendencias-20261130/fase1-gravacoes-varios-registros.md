# Fase 1 — PEND-10: gravações que mexem em mais de um cadastro

Data: 01/12/2026. Só leitura do código (base `62e1fb8`). Nenhum código foi alterado e o banco não foi consultado.
Este documento é a lista pedida na frente 8 do roteiro (`PROMPT-fase1.md`): ela vai ao dono **antes** de o sistema mudar de comportamento.

## Resumo para o dono

**O que está em jogo.** Hoje, cada vez que alguém clica em Salvar, o sistema monta um único "pedido" com tudo o que mudou na tela e manda ao servidor. O servidor aceita o pedido inteiro ou recusa o pedido inteiro. Quando a gravação mexe em dois cadastros diferentes (por exemplo, uma meta e o aviso para os responsáveis), basta um deles ser recusado para o outro também não gravar, e tudo o que vier depois em qualquer um dos dois fica esperando.

**O que a Fase 1 propõe (pergunta F1-A).** Cada cadastro passa a ir no seu próprio pedido. Se um for recusado, os outros gravam. Só continuam "tudo ou nada" os casos em que gravar pela metade deixaria o sistema errado.

**O que encontrei.** Conferi os cerca de 160 pontos do aplicativo que gravam pela fila. A grande maioria mexe em um cadastro só e não muda em nada. Sobraram 28 situações para examinar (tabela 2):

- **20 gravações feitas na tela que mexem em mais de um cadastro.** Destas, **4 precisam continuar "tudo ou nada"** e **16 podem ser divididas**, a maioria com uma ordem obrigatória (primeiro o cadastro, depois o aviso; primeiro o município, depois a remessa).
- **5 gravações que a própria fila cria** (ao abrir o sistema, ao importar um rascunho antigo, ao revisar uma pendência). **2 podem ser divididas; 3 não devem ser mexidas**, porque são pedidos antigos que talvez já tenham chegado ao servidor.
- **3 casos de cadastro com arquivo**, que não mudam nesta frente.

**Os 4 grupos que proponho manter "tudo ou nada"** (os dois primeiros já são assim hoje e valem para qualquer gravação; os dois últimos vêm das 4 gravações de tela citadas acima):

1. **A ação e a linha dela no histórico de ações.** O histórico não pode dizer "Cadastro alterado" se a alteração foi recusada, nem a alteração existir sem registro de quem fez.
2. **O cadastro e o arquivo que ele cita** (foto do levantamento de campo, KML do núcleo, timbrado, modelo de PRF, anexo de devolutiva). Sem isso, a ficha apontaria para uma foto que não existe no servidor.
3. **O lote do levantamento ligado à unidade do cliente** (um por um ou vários de uma vez) **e a revogação de memorial de unidade.** O núcleo guarda "este lote é da unidade X" e a ficha guarda as medidas e o memorial; um sem o outro deixa a unidade "vinculada" sem memorial, ou com memorial e ainda livre para receber outro lote.
4. **A ficha do cliente que coloca um núcleo sem remessa na remessa do cliente.** Se a ficha gravasse e o núcleo não, o cliente ficaria num núcleo que não pertence à remessa dele, o que a própria tela proíbe.

**O que muda para quem usa, nos casos divididos.** Exemplo: ao criar uma meta com responsáveis, a meta grava; se o aviso aos responsáveis for recusado, a meta continua gravada e só o aviso aparece em Pendências. Hoje, nesse caso, a meta inteira fica parada.

**O que preciso que o dono confirme (recomendação primeiro):**

- **A. Os 4 grupos acima ficam "tudo ou nada"?** Recomendo sim.
- **B. Aviso (notificação) separado do cadastro que o gerou?** Recomendo sim: o aviso só sai depois que o cadastro gravar; se o cadastro for recusado, o aviso não é enviado; se só o aviso for recusado, o cadastro fica gravado.
- **C. Importação e gravações em lista (Importar do ERP, importar usuários, ordem das metas, avisos de metas vencidas): o que der certo grava, o que for recusado fica em Pendências?** Recomendo sim.

Nada disto altera gravações que já estão guardadas nos aparelhos: elas continuam como estão.

---

## Como a gravação funciona hoje (conferido no código)

- Toda gravação da tela passa por `mutar(...)` (`src/App.jsx:6341` e `:6384`), que chama `mutate`/`mutateConfirmed` (`src/use-dados-compartilhados.js:509` e `:529`).
- `mutate` compara a tela antes e depois e cria **uma intenção** com todos os cadastros que mudaram (`src/use-dados-compartilhados.js:521` → `adicionar`, `src/diario-compartilhado.js:66-82`; a comparação é `extrairIntencao`, `src/intencoes-edicao.js:9-19`).
- Uma intenção vira **um pedido** (`item.pedido = item.id`, `src/fila-intencoes.js:213`) e uma chamada de `integracao_gravar` com todas as operações (`gravarOperacoes`, `src/dados-compartilhados.js:771-780`). No servidor a chamada é uma transação só: o recibo é gravado junto com as operações (`C-confirmacao.md`, seção 4.1).
- Cada cadastro alterado é um "recurso" da intenção (`recursosIntencao`, `src/intencoes-edicao.js:20`); a linha do histórico de ações (auditoria) não conta como recurso. Quem tocar qualquer recurso de um item ainda aberto espera por ele (`src/fila-intencoes.js:211` e `:252-255`).

Três níveis diferentes de "vários registros", que não devem ser confundidos:

| Nível | Exemplo | A Fase 1 mexe? |
| --- | --- | --- |
| 1. Várias linhas do banco dentro de **um** cadastro da tela | Cliente = linha financeira + linha da Integração ligada a ela; meta = meta + responsáveis + checklist + comentários + histórico + anexos | **Não.** Continua um pedido só (tabela 1). |
| 2. O cadastro e a linha do histórico de ações | Toda ação com nome ("Cadastro alterado", "Meta criada") | **Não.** Proposto como grupo fixo (G1). |
| 3. **Cadastros diferentes** na mesma gravação | Meta + aviso; ficha + núcleo; município + remessa + núcleo | **Sim.** É o alvo (tabela 2). |

---

## Tabela 1 — O que já anda junto dentro de um cadastro, e continua junto

Um cadastro da tela é montado a partir de várias tabelas (`projetar`, `src/dados-compartilhados.js:313-436`) e gravado com várias operações (`prepararEdicao`, `:732-756`). Como a fila enxerga o cadastro inteiro como um registro, "um pedido por registro" mantém estas linhas no mesmo pedido. Nenhuma mudança.

| Cadastro na tela | Linhas que vão juntas | Por que precisam ir juntas | Onde |
| --- | --- | --- | --- |
| Cliente (ficha) | `fin_receb_clientes` (nome, CPF, código, valores) + `integracao_moradores` (demais dados da ficha), ligada pela referência ao cliente | É o exemplo do roteiro: a linha da Integração só sai do aparelho com o vínculo ao cliente conferido, e numa criação o cliente nasce no mesmo pedido | `src/dados-compartilhados.js:555`, `:710-716`; conferência antes do envio em `:658-670` |
| Meta | `metas` + `meta_responsaveis` + `meta_checklist` + `meta_comentarios` + `meta_historico` + `meta_arquivos` + `integracao_metas` | Responsável, checklist e histórico só existem com a meta | `:566-588`, `:829-849` |
| Núcleo / processo | `processos_kanban` + andamentos + observações + histórico de etapas + `integracao_nucleos` | Mudar a etapa grava a etapa e a linha do histórico da mudança | `:556-564`; `src/App.jsx:5479` |
| Plano de trabalho | `planos_trabalho` + `etapas_plano` + `etapa_responsaveis` + `entregaveis` + `comentarios_plano` + `integracao_planos` | As etapas só existem com o plano | `:594-607` |
| Ordem de serviço | `ordens_servico` + comentários | Comentário só existe com a OS | `:589-593` |
| Conversa | conversa + mensagens + `integracao_chat` | Mensagem só existe com a conversa | `:616-622` |
| Evento | criação, status, cor e resposta ao convite + `integracao_calendario` | O mesmo evento alterado em mais de um campo | `:531-536`, `:609-615` |
| Município, remessa, usuário, configurações | linha do ERP (quando há) + linha da Integração | Mesmo cadastro, duas tabelas | `:550-554`, `:671-731` |

---

## Tabela 2 — Gravações que mexem em mais de um cadastro

"Tudo ou nada?" responde se a **regra de negócio** exige transação única. "Ordem" quer dizer: podem ser pedidos separados, mas um só sai depois que o outro gravar.

### 2.1 Cadastro + aviso (notificação)

Em todos estes casos a tela cria, na mesma gravação, um aviso para outras pessoas (`novaNotificacao`, `src/App.jsx:2256-2258`).

| # | O que o usuário faz | Cadastros no mesmo pedido | Tudo ou nada? | Se um gravasse e o outro fosse recusado | Onde |
| --- | --- | --- | --- | --- | --- |
| 1 | Cria uma meta com responsáveis | Meta + aviso "Nova meta" aos responsáveis | **Não. Ordem:** o aviso só depois da meta (o aviso aponta para a meta que está sendo criada) | Meta gravada e aviso recusado: os responsáveis veem a meta na lista, mas não recebem o aviso; o aviso fica em Pendências de quem criou. O contrário não acontece: sem a meta o aviso não sai | `src/ModalMetaERP.jsx:126-133` |
| 2 | Pede a conclusão de uma meta | Meta (vai para "Aguardando aprovação") + aviso a quem aprova | **Não. Ordem** | Pedido gravado e aviso recusado: a meta aparece na fila "Aguardando minha aprovação", só sem o aviso | `src/ModalDetalheMeta.jsx:77-79` |
| 3 | Recusa a conclusão de uma meta | Meta (volta para "Em andamento") + aviso aos responsáveis | **Não. Ordem** | Recusa gravada e aviso recusado: a meta volta para Em andamento com o motivo no histórico; os responsáveis não são avisados | `src/ModalDetalheMeta.jsx:83-86` |
| 4 | Aprova a conclusão (botão da meta ou aprovação em lote, que já grava uma meta por vez) | Meta (Concluído) + aviso aos responsáveis | **Não. Ordem** | Aprovação gravada e aviso recusado: a meta fica concluída; falta só o aviso | `src/App.jsx:5343-5350`; `src/ModalDetalheMeta.jsx:88`; `src/PaginaMetas.jsx:175` |
| 5 | Conclui uma etapa do núcleo | Núcleo (próxima etapa) + aviso aos setores | **Não. Ordem** | Etapa gravada e aviso recusado: o núcleo avança; os setores não recebem o aviso | `src/PaginaNucleo.jsx:60-64` |
| 6 | Envia mensagem no chat | Conversa (mensagem nova) + aviso aos outros participantes | **Não. Ordem** | Mensagem gravada e aviso recusado: a mensagem aparece na conversa; o outro lado não recebe o aviso no sino | `src/App.jsx:4909-4916` e `:6045-6052` |
| 7 | Abre uma conversa ou grupo | Conversa nova + aviso aos participantes | **Não. Ordem:** o aviso leva o endereço da conversa, que só existe depois que o servidor a cria | Conversa criada e aviso recusado: a conversa existe; os participantes não são avisados | `src/App.jsx:6060-6064` |
| 8 | Pede a exclusão de um grupo | Conversa (pedido de exclusão) + aviso à Diretoria | **Não. Ordem** | Pedido gravado e aviso recusado: o pedido fica na conversa; a Diretoria não recebe o aviso | `src/App.jsx:6068` |
| 9 | Cria um evento com convidados | Evento + aviso "Convite" | **Não. Ordem** | Evento criado e aviso recusado: o evento aparece no calendário dos convidados, sem o aviso no sino | `src/App.jsx:5704-5709` |
| 10 | Nada: o sistema percebe metas vencidas e cria os avisos | Vários avisos de uma vez, sem linha no histórico | **Não.** Cada aviso é independente | Hoje um aviso recusado segura todos; separados, os demais chegam | `src/use-avisos-metas-vencidas.js:20`; `src/metas-uso.js:68-73` |

### 2.2 Dois cadastros de trabalho

| # | O que o usuário faz | Cadastros no mesmo pedido | Tudo ou nada? | Se um gravasse e o outro fosse recusado | Onde |
| --- | --- | --- | --- | --- | --- |
| 11 | Salva a ficha do cliente escolhendo um núcleo que ainda não tem remessa | Ficha do cliente + núcleo (que entra na remessa do cliente) | **Sim (G4).** O cliente só pode estar num núcleo da própria remessa; a tela recusa o contrário | Ficha gravada e núcleo recusado: cliente num núcleo sem remessa (ou que outra pessoa pôs em outra remessa). Núcleo gravado e ficha recusada: o núcleo ganha remessa por causa de uma mudança que não aconteceu | `src/PaginaProcesso.jsx:352-354` e `:391-407` (linha 405) |
| 12 | Liga um lote do levantamento a uma unidade | Núcleo (o lote passa a constar como vinculado) + ficha do cliente (medidas e memorial da unidade) | **Sim (G3).** O vínculo e o memorial são a mesma informação em dois lugares | Núcleo gravado e ficha recusada: o lote consta como usado e a unidade continua sem memorial. Ficha gravada e núcleo recusado: a unidade tem memorial e o lote continua livre, podendo ser ligado a outra unidade | `geojson/ImportadorGeoJSON.jsx:60`; `geojson/levantamento.js:119-138` |
| 13 | Confirma vários vínculos sugeridos de uma vez | Núcleo (todos os lotes) + uma ficha por unidade | **Sim (G3).** O próprio código valida o conjunto inteiro para não deixar vínculo pela metade | O mesmo do item 12, em vários clientes ao mesmo tempo | `geojson/ImportadorGeoJSON.jsx:63`; `geojson/levantamento.js:153-158` |
| 14 | Revoga o memorial de uma unidade | Núcleo (registro da revogação, com a cópia do memorial, e lote liberado) + ficha do cliente (memorial apagado) | **Sim (G3).** A cópia guardada na revogação é o único histórico do memorial apagado | Ficha gravada e núcleo recusado: memorial apagado sem registro de quem revogou nem cópia. Núcleo gravado e ficha recusada: consta como revogado e continua valendo na ficha | `memoriais/RevogarMemorial.jsx:7`; `memoriais/revogacao.js:8-24` |
| 15 | Importa do ERP (Configurações > Importar do ERP) | Vários municípios + remessas + núcleos | **Não. Ordem:** remessa depois do município; núcleo depois dos dois | Hoje um núcleo recusado segura a importação inteira. Separado: entra o que foi aceito; o que depende de um município recusado espera por ele | `src/PaginaConfig.jsx:145-169` e `:188` |
| 16 | Cria regra da IA com um tipo de documento novo; ou exclui um tipo de documento | Tipo de documento + regra(s) da IA | **Não. Ordem** na criação (tipo antes da regra); na exclusão, independentes | Tipo criado e regra recusada: o tipo existe sem regra. Tipo excluído e uma regra recusada: a regra continua citando um tipo que não existe mais, sem efeito na análise | `src/App.jsx:3119-3123` e `:3177` |
| 17 | Importa usuários do ERP (Configurações > Usuários > Sincronizar com o ERP) | Vários usuários | **Não.** Independentes | Entram os aceitos; os recusados ficam em Pendências | `src/PaginaConfig.jsx:569-571` |

### 2.3 Ordem e aparência de várias metas

| # | O que o usuário faz | Cadastros no mesmo pedido | Tudo ou nada? | Se um gravasse e o outro fosse recusado | Onde |
| --- | --- | --- | --- | --- | --- |
| 18 | Arrasta uma meta para mudar a ordem na coluna | Todas as metas da coluna (a posição de cada uma) | **Não.** É só a ordem na tela daquele usuário | A coluna fica com a ordem parcialmente aplicada até a meta recusada ser resolvida | `src/PaginaMetas.jsx:128`; `src/metas-kanban.js:10-13` |
| 19 | No planejamento, move uma meta de semana | A meta movida + a posição de todas as metas da semana de destino | **Não.** A semana da meta é o que importa; a posição das outras é só ordem | A meta muda de semana; uma vizinha pode aparecer fora de ordem | `src/PlanejamentoMetas.jsx:23`; `src/planejamento-metas.js:16-22` |
| 20 | Muda a cor ou os dados de um setor de metas quando há setores repetidos com o mesmo nome | Todos os setores com aquele nome | **Não.** Independentes | Um dos repetidos fica com a cor antiga | `src/PaginaMetas.jsx:132` e `:234`; `src/PaginaCalendario.jsx:192` |

### 2.4 Intenções criadas pela própria fila

| # | Quando acontece | O que entra no mesmo pedido | Pode dividir? | Onde |
| --- | --- | --- | --- | --- |
| 21 | **Abertura do sistema.** Metas que só existem neste aparelho e ainda não estão no servidor | Todas essas metas numa intenção só, cada uma com responsáveis, checklist e anexos | **Sim, uma intenção por meta.** As metas não dependem umas das outras. Hoje uma meta recusada segura todas | `src/use-dados-compartilhados.js:454-465`; `src/metas-identidade.js:6-12` |
| 22 | **Rascunho antigo**, parte que nunca foi enviada (tudo o que mudou entre a base guardada e a tela) | Todos os cadastros alterados numa intenção só | **Sim, uma intenção por cadastro**, respeitando os grupos G1 a G4 e a ordem de quem cria antes de quem cita. Ver o cuidado 6 abaixo | `src/diario-compartilhado.js:93-123` (linhas 117, 120 e 121) |
| 23 | **Rascunho antigo**, tentativa que já tinha operações montadas e pode ter saído do aparelho | As operações congeladas daquela tentativa, com o identificador original | **Não.** O servidor reconhece o pedido pelo identificador e pelo conteúdo exato; dividir seria reenviar com outra identidade algo de resultado desconhecido | `src/diario-compartilhado.js:110-119` |
| 24 | **Revisão de uma pendência** (escolher valores, enviar sem o responsável inativo), junção automática depois de conflito e retomada remota do CRM | Um pedido novo no lugar do recusado, com os mesmos cadastros | **Não dividir o que substitui um item antigo de vários cadastros.** A substituição hoje é de um item por um item | `src/diario-compartilhado.js:201`, `:324`, `:395`; `src/fila-intencoes.js:215` |
| 25 | Itens de vários cadastros já gravados nos aparelhos | Como foram criados | **Não** (regra do roteiro). Seguem a regra de espera da frente 3 | — |

### 2.5 Cadastro + arquivo

| # | O que o usuário faz | O que entra no mesmo pedido | Tudo ou nada? | Onde |
| --- | --- | --- | --- | --- |
| 26 | Salva um cadastro que cita um arquivo guardado no aparelho: foto do levantamento de campo, KML do núcleo, timbrado, modelo de PRF, anexo de devolutiva | O cadastro + o ponteiro de cada arquivo citado | **Sim (G2).** Já é assim por decisão anterior ("removals remain atomic") | `src/arquivos-intencoes.js:4-16`; `src/use-dados-compartilhados.js:521` |
| 27 | Anexa um arquivo a uma meta que já existe | A meta (linha do anexo e a linha "Arquivo enviado" do histórico) | Um cadastro só. Já anda numa fila própria, sem segurar comentários e checklist | `src/anexos-metas-fila.js`; `src/diario-compartilhado.js:73-77` |
| 28 | Salva uma unidade no Campo offline | O pacote do Campo (um arquivo por conta), uma intenção por versão | Um registro só. É o problema do achado 1 da auditoria A (Fase 4), fora desta frente | `src/diario-compartilhado.js:83-92` |

### 2.6 Gravações que não passam pela fila (não mudam nesta fase)

| O que o usuário faz | Como grava | Observação | Onde |
| --- | --- | --- | --- |
| Move um cliente de município (só Diretoria) | Uma função do servidor faz tudo numa transação: código novo, núcleo desvinculado, marcações de revisão | Já é "tudo ou nada" no servidor, e deve continuar | `src/mover-municipio.js:90-107` |
| Move clientes em lote para outra remessa ou núcleo | Já grava um pedido por cliente, esperando a confirmação de cada um | Já está no formato proposto | `src/App.jsx:2398-2414`; `src/mover-clientes.js:11-12` |
| Importa do Integrado (Configurações, só Diretoria) | Lotes de até 120 linhas direto no servidor, sem fila; um lote com erro não derruba os outros | Fora da fila; registro aqui só para constar | `src/importar-integrado.js:52-58` |
| CRM (cards, negociação, follow-up), Financeiro, Ofícios, Ponto, Mailing | Chamadas diretas ao servidor, só com conexão | Não usam a fila. O único ponto de contato é o status do CRM na ficha do cliente, que é um campo da ficha | `src/crm-api.js:4-17` |

---

## Lista proposta de grupos atômicos ("tudo ou nada")

| Grupo | O que fica no mesmo pedido | Motivo em uma frase | Itens da tabela 2 |
| --- | --- | --- | --- |
| **G1** | O cadastro principal da ação + a linha do histórico de ações (auditoria) | O histórico é a prova de quem fez o quê, e a confirmação "Salvo" do formulário é amarrada a essa linha | Todas as ações com nome |
| **G2** | O cadastro + os arquivos que ele cita | Um cadastro não pode apontar para arquivo que o servidor não tem, nem o arquivo ser trocado sem o cadastro | 26 |
| **G3** | Núcleo + ficha(s) do cliente no vínculo de lote do levantamento (individual ou em lote) e na revogação de memorial de unidade | Vínculo e memorial são a mesma informação guardada em dois cadastros | 12, 13, 14 |
| **G4** | Ficha do cliente + núcleo, quando a ficha coloca um núcleo sem remessa na remessa do cliente | O cliente só pode estar num núcleo da própria remessa | 11 |

Como implementar sem mexer no servidor: um grupo atômico é simplesmente **uma intenção que contém só os cadastros do grupo**. O servidor já grava um pedido numa transação. Não é preciso mecanismo novo de "transação entre pedidos".

## O que pode ser dividido

**Com ordem obrigatória** (o segundo só sai depois que o primeiro gravar; se o primeiro for descartado, o segundo vai junto):

- Cadastro e depois o aviso gerado por ele: itens 1 a 9.
- Importação do ERP: município, depois remessa, depois núcleo (item 15).
- Tipo de documento novo e depois a regra da IA que o usa (item 16, criação).

**Sem ordem** (cada um por si):

- Avisos de metas vencidas (10); exclusão de tipo de documento e limpeza das regras (16, exclusão); usuários importados (17); ordem das metas (18); posição das metas no planejamento (19); setores repetidos (20).
- Metas locais na abertura do sistema (21) e a parte nunca enviada do rascunho antigo (22).

**Não dividir:** tentativa congelada do rascunho antigo (23), pedidos que substituem um item antigo (24) e itens já gravados nos aparelhos (25).

---

## Cuidados para quem for implementar a divisão (frente 8)

Conferidos no código atual; cada um é um ponto onde a divisão pode quebrar uma garantia.

1. **"Salvo" depende da linha do histórico.** `mutateConfirmed` dá um identificador à linha de auditoria e espera a confirmação do lote que a contém (`src/use-dados-compartilhados.js:537-546`; `docs/confirmacao-mutacoes.md`). Com a gravação dividida, o formulário só pode mostrar "Salvo" quando **todos** os pedidos daquela gravação estiverem confirmados. `exigeRevisao` (`:63`) e `rearmarCadastro` (`src/diario-compartilhado.js:404-409`) localizam o item pela linha de auditoria.
2. **Em qual pedido vai a linha do histórico** quando a gravação vira vários. Proposta: no pedido do cadastro principal (o primeiro na ordem). Efeito visível: o histórico pode registrar a ação mesmo com uma parte secundária (por exemplo, o aviso) recusada; a parte recusada aparece em Pendências.
3. **Retomada remota do CRM** exige exatamente duas edições, ficha e auditoria (`src/diario-compartilhado.js:313` e `:320`). A ficha com G1 continua nesse formato; não separar a auditoria.
4. **Substituição é de um para um.** `substituirId` herda a ordem e as dependências do item trocado (`src/fila-intencoes.js:215`). Um item antigo de vários cadastros, ao ser revisado, deve gerar um substituto só.
5. **Aviso depois de alteração não tem dependência automática.** A fila só ordena sozinha quem cita um cadastro **criado** por outro item (`criadas`/`referencias`, `src/diario-compartilhado.js:77`; `src/fila-intencoes.js:211`). Nos itens 2, 3, 4, 5, 6 e 8 o cadastro já existe; a dependência do aviso precisa ser declarada (`dependencias`).
6. **Rascunho antigo é importado de novo a cada abertura.** `migrar` roda toda vez que o sistema abre enquanto a chave antiga existir (`src/use-dados-compartilhados.js:404-405`), e evita duplicar porque o identificador é calculado do conteúdo (`uuidHash`, `src/diario-compartilhado.js:26`, `:98-108`). Em aparelho que já importou o rascunho como um item só, o código novo tem de reconhecer esse item e **não** criar as intenções por cadastro ao lado dele. Na divisão, cada intenção precisa de identificador calculado (conteúdo + cadastro), não aleatório.
7. **Unidade e módulo vêm do primeiro cadastro.** `unidade = recursos[0]` e `modulo` é a primeira coleção que não é auditoria (`src/diario-compartilhado.js:77`), na ordem das chaves do banco local. Numa gravação de ficha + núcleo o item aparece hoje como módulo "nucleos". Nos grupos G3 e G4, escolher o cadastro principal de propósito.
8. **Leitura por registro.** Intenções de um cadastro só entram mais vezes na leitura por escopo (`src/leitura-intencoes.js:23-56`), o que é bom; o caso "meta + aviso de meta" tem regra própria na linha 7, que deixa de ser usada quando o aviso for separado.
9. **Arquivo citado por dois cadastros** vira recurso comum (`arquivo:<id>`) e mantém os dois em ordem; não precisa de tratamento novo.

---

## Como foi feito e limites

**Verificado:**
- Leitura de todos os pontos que chamam `mutar`, `mutar.confirmado` e `envio.executar` em `src/`, `memoriais/` e `geojson/`, e das funções que eles chamam.
- Execução de `extrairIntencao`, `recursosIntencao` e `referenciasIdentidades` sobre exemplos montados à mão (script fora do repositório), para conferir quais cadastros e recursos cada tipo de gravação gera: meta nova com aviso; ficha com núcleo; importação do ERP; ordem das metas; configuração sem identificador; ação só de histórico.
- As linhas citadas no roteiro (do commit `f0ef086`) foram conferidas no código atual: a abertura continua em `src/use-dados-compartilhados.js:465`; o rascunho antigo, em `src/diario-compartilhado.js:93-123`.

**Não verificado (hipótese ou fora do alcance):**
- Quantos itens de vários cadastros existem hoje nos aparelhos: o relato dos aparelhos não traz esse dado.
- Se alguma regra do banco (gatilho, restrição ou permissão) exige linhas de **cadastros diferentes** na mesma transação. Pelo código do aplicativo, não; a confirmação depende de consulta ao catálogo do banco, pedida ao orquestrador.
- Nenhuma tela foi aberta no navegador; os efeitos descritos em "se um gravasse e o outro fosse recusado" são deduzidos do código.
- Telas que só existem na demonstração (prévia com dados do ERP, mover de município na demonstração) ficaram de fora.

**Achados à parte, fora desta frente:**
- Mudar a ordem dos itens do checklist de campo (`src/App.jsx:3440-3446`) troca só a posição na lista. A comparação por cadastro não enxerga troca de posição, então só a linha do histórico é enviada (conferido no script). Hipótese: a ordem nova se perde ao recarregar. Vale conferir na Fase 2.
- `SinoNotificacoes` (`src/App.jsx:3365`), com "Marcar todas como lidas" em vários avisos de uma vez, não é usado em nenhuma tela; o sino em uso é `NotificacoesUsuario`, que grava um cadastro só (o do próprio usuário).
