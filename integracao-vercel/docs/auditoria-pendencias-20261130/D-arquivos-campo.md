# Frente D — Arquivos, Campo offline (Topografia) e ciclo de vida do app no aparelho

Auditoria somente de leitura, 30/11/2026. Código em `integracao-vercel/` (branch `claude/wonderful-fermat-eh9mh7`, HEAD `d4efd77`). Banco `ycdsyilyvaxslkwbkxyo`: só SELECT em catálogo e contagens agregadas (usuários e instalações aparecem como prefixo de md5). Nada foi alterado no repositório nem no banco.

Marcação: **[C]** confirmado (código + dado de produção, ou código inequívoco); **[H]** hipótese (falta observar o aparelho).

---

## 0. O achado que muda a leitura da evidência

**As 295 "pendências de arquivos" da Topografia não são 295 fotos presas. São ~295 versões enfileiradas do MESMO arquivo de ~40 KB: o pacote do Campo offline (`<conta>|integracao-campo-offline-v1`).** As fotos chegaram ao servidor.

Provas:

1. **Fotos no servidor [C]**: `integracao_arquivos` tem 290 linhas `integracao-foto-v4-*`, de 2 autores (os dois usuários de Topografia), gravadas entre 19/11 e 25/11. As 290 fotos citadas em `integracao_moradores.dados->campo->fotos` têm **todas** o arquivo no servidor (0 faltando). Tempo entre a captura e a gravação no servidor: mediana 2,3 min, p90 6 min, máximo 2,9 h.
2. **Assinatura da cadeia [C]**: o diagnóstico remoto de 20/11 18:35 no aparelho que hoje mostra 158 pendentes devolveu 49 itens: 1 `bloqueado_conflito/PT409` na fase `envio` e 48 `pendente_local` com `espera=pedido_anterior` e número de dependências 2, 3, 4, … 48 (progressão de 1 em 1). O outro usuário: 1 PT409 + 31 pendentes, dependências 2…31. Fotos têm unidade própria (`arquivo:integracao-foto-v4-<id>`) e nasceriam com 0 dependência; dependência crescente de 1 em 1 só acontece quando todos os itens são da **mesma unidade** (`fila-intencoes.js:191`).
3. **Único arquivo regravado dezenas de vezes [C]**: cada "Salvar" de uma unidade regrava o pacote inteiro (`App.jsx:3599-3606` → `gravar`, `App.jsx:3522-3525` → `armazenamento.set(CHAVE_OFFLINE, …)`), e isso vira nova versão na fila de arquivos (`arquivos-compartilhados.js:23-34`) e nova intenção (`diario-compartilhado.js:67-76`).
4. **Cópia do servidor parada [C]**: a linha `…|integracao-campo-offline-v1` dos dois usuários foi gravada pela última vez em 19/11 18:51 e 18:55 UTC e nunca mais. É o dia em que cada um passou a usar um segundo aparelho (instalações com último contato 19/11 19:14 e 19/11 21:10, ambas com PT409/TRANSPORTE em `arquivos`).

Números de hoje (`integracao_sincronizacao_dispositivos`): 39 instalações, 16 usuários, **369 pendências, das quais 299 (81%) em `arquivos` e 302 (82%) em 6 instalações sem contato há mais de 48 h**. Ou seja: a maior parte das pendências do sistema é produzida por um único desenho (G1) e fica invisível por outro (G2).

---

## 1. Caminho de um arquivo de campo e onde cada falha deixa o item

| # | Etapa | Onde | O que acontece | Falha → onde o item fica |
|---|---|---|---|---|
| 1 | Captura | `App.jsx:2664-2677` (`adicionarFotos`) | Só imagem; recusa > 15 MB (`:2669`); máx. 10 fotos por unidade (`:2670`); comprime para 1280 px JPEG q 0,72 (`App.jsx:328-338`). A foto fica **só no estado do React** (`:2673-2674`) até o usuário tocar em Salvar. | App recarregado/morto antes do Salvar (comum ao abrir a câmera em Android com pouca memória) → foto e respostas **perdidas**, sem rascunho. **[C] código / [H] frequência** |
| 2 | Gravação local | `App.jsx:2711-2738` (`salvar`), `:2716` | Para cada foto: `armazenamento.set` (`App.jsx:317-321`) = memória + IndexedDB `integracao`/`chaves` (`armazenamento-local.js:39`) + `agendarArquivo`. | IndexedDB recusa (cota) → erro na tela, campos continuam na tela (`:2736`). |
| 3 | Fila de arquivos | `arquivos-compartilhados.js:23-34` | Cria entrada `{key,value,version,expected}`; grava cópia em `integracao-cache-arquivo-…` (`:31`) e **regrava a fila inteira** num único JSON `integracao-fila-arquivos-<conta>` (`:32`); dispara `integracao:arquivo-pendente`. | Se (2) gravou e (3) falhar, a foto fica no aparelho fora da fila: a ficha subiria citando uma chave sem arquivo. Não ocorreu em produção (0 de 290). **[H]** |
| 4 | Intenção (diário) | `use-dados-compartilhados.js:726` → `diario-compartilhado.js:67-76` → `fila-intencoes.js:163-207` | Uma intenção por arquivo, unidade `arquivo:<id>`, módulo `arquivos`, **com os bytes dentro** (`original.intencao.arquivos[id].value`), em IndexedDB `integracao-intencoes-v2`. Estado `pendente_local`. | Falha de gravação → `persistencia_falhou` (só memória; `diario-compartilhado.js:31`). |
| 5 | Pacote do Campo | `App.jsx:3599-3606`, `:3522-3525` | Regrava o pacote inteiro (todos os núcleos) como arquivo `integracao-campo-offline-v1` → **mais uma versão/intenção a cada Salvar**. | Ver G1. |
| 6 | Levantamento | `App.jsx:3535-3566` (`sincronizar`) | Só com internet. Relê o município; se o cliente sumiu (`:3547`) ou o campo mudou no servidor (`:3549-3551`) marca `un.conflito` e **não envia**; senão `mutar` → intenção `processos` e marca `alterado=false` na hora (`:3558`), antes da confirmação. | Unidade em conflito existe **só no pacote do aparelho** até o usuário escolher (`PaginaCampoOffline.jsx:109-116`). |
| 7 | Upload ao Storage | `arquivos-compartilhados.js:116-130` → `dados-compartilhados.js:811-822` | SHA-256 do texto; caminho imutável `<conta>/<hash>`; `POST /storage/v1/object/integracao/...` com `x-upsert:false`; `Duplicate`/409 conta como sucesso (`:817`) → repetir é seguro. | Rede → `resultado_desconhecido`, nova tentativa com espera 1 s·2ⁿ até 5 min, sem limite (`estado-sincronizacao.js:39-40`, `fila-intencoes.js:381-387`). 403 → `bloqueado_validacao`, manual. **Sem tempo-limite** (`:814`) → pode pendurar (G4). |
| 8 | Metadado | `fila-intencoes.js:393-397, 279, 665` → `rpc/integracao_gravar` (`dados-compartilhados.js:771-778`) | Insere/atualiza a linha em `integracao_arquivos` com compare-and-set em `dados`. | PT409 → `bloqueado_conflito` (`fila-intencoes.js:361-364`), sem nova tentativa. Outros 4xx → `bloqueado_validacao`. Resposta perdida → `resultado_desconhecido`, consulta o recibo antes de reenviar (`:650-655`). |
| 9 | Confirmação | `fila-intencoes.js:280-284, 676` → `arquivos-compartilhados.js:141-160` | Guarda o recibo, relê a linha, compara `chave/path/hash/bytes`; tira da fila de arquivos e atualiza o cache. | Divergência → `LEITURA_DIVERGENTE` (`:148`), até 5 tentativas e depois `retomada_manual` (`fila-intencoes.js:387`). |

Armazenamento local: tudo em IndexedDB (três bancos: `integracao`, `integracao-intencoes-v2` e as chaves da fila/cache dentro do primeiro) mais `localStorage` para o id da instalação (`diagnostico-sincronizacao.js:22-26`) e o marcador de anexos enviados (`envio-anexos.js:17`). Não há controle de cota: nenhum `navigator.storage.estimate()` no código. Sobre o navegador apagar os dados, ver G6.

---

## 2. O que gera PT409 em arquivos, e por que um conflito segura os outros

**Quem levanta [C]**: só o servidor, na função `public.integracao_gravar(jsonb,uuid)` (corpo lido do catálogo; origem em `supabase/migrations/20260930133924_concorrencia_global_segura.sql:36, 59-70, 83-93`). Para arquivo-só não existe PT409 de preparação no cliente (`diario-compartilhado.js:130` só dispara com edições de dados); bate com a fase `envio` do diagnóstico.

Dois caminhos:
- **Atualização**: a operação leva `expected:{dados:<ponteiro que o aparelho conhecia>}` (`arquivos-compartilhados.js:137`). Se `atual.dados` ≠ `expected.dados`, o servidor tenta juntar por campo com `integracao_mesclar_json_seguro(base, local, remoto)`. Como `path`, `hash` e `bytes` mudaram dos dois lados, falha: "Alterações diferentes em integracao_arquivos. Revise o campo dados" → PT409.
- **Criação**: `INSERT … ON CONFLICT DO NOTHING`; se a linha já existe com outro conteúdo → "O item já foi criado com outro valor" → PT409.

Situação que dispara: **o mesmo `registro_id` regravado por outro aparelho (ou outra aba com base antiga) da mesma conta**. Não é "mesmo caminho já existe" (o Storage é endereçado por conteúdo e duplicata é sucesso), nem "registro pai arquivado/movido" (isso daria 42501/"Registro indisponível", que vira `bloqueado_validacao`).

Foto nunca conflita: id único e conteúdo imutável. Os arquivos de valor inteiro e mutável são: pacote do Campo (1 linha por usuário), pacote do Comercial, KML do núcleo, timbrado e modelos. Na Topografia o conflito é do pacote do Campo: 1 linha por usuário, 2+ aparelhos por usuário (um deles tem 6 instalações registradas).

**Por que 1 conflito segura 150 [C]**:
- `fila-intencoes.js:231`: um item não é reservado enquanto houver item anterior não encerrado da **mesma unidade**;
- `fila-intencoes.js:234-235`: toda dependência precisa estar `confirmado`/`dispensado`;
- `fila-intencoes.js:191`: ao enfileirar, o item herda como dependência todos os anteriores vivos da mesma unidade/recurso;
- `bloqueado_conflito` não é encerrado nem retomado sozinho (só fecha se o servidor tiver exatamente o mesmo conteúdo: `arquivos-intencoes.js:31-37`, `diario-compartilhado.js:152-159`).

Os 150 não são arquivos diferentes dependendo de um "pedido" comum: são **versões sucessivas do mesmo arquivo**. Deveriam ser independentes? Fotos já são (e chegam). Versões de um arquivo de valor inteiro não deveriam nem existir como itens separados: só a última importa. A correção de 24/11 (#142, `coalescerArquivos`, `fila-intencoes.js:116-152`) faz exatamente isso, mas **os 4 aparelhos parados tiveram o último contato em 19-22/11 e nunca rodaram esse código**.

O que acontece quando abrirem com o build atual **[H, por leitura de código]**: `migrarConta` (`fila-intencoes.js:75-107`) colapsa as ~158 versões em 1; essa 1 é enviada com `expected` antigo, recebe PT409 de novo e fica em revisão. Na tela de Pendências o usuário vê "Arquivo: integracao-campo-offline-v1 / Metadados enviados / Metadados atuais" (`PendenciasSincronizacao.jsx:108-113`), isto é, hashes: não há como uma pessoa decidir. E depois de resolver num aparelho, o próximo Salvar no outro aparelho conflita outra vez (pingue-pongue permanente).

---

## 3. Tamanho, tipo, limites, compressão, retomada, tempo-limite, paralelismo

| Tema | Situação | Referência |
|---|---|---|
| Validação antes de enfileirar | Foto de campo: > 15 MB recusada, depois comprimida (média real no servidor 185 KB, máx. 388 KB já em base64). Comercial: 1600 px q 0,75. Anexos de metas/devolutivas: 25 MB (`MAX_ARQUIVO`). KML/KMZ: 10 MB. | `App.jsx:2669`, `:328`, `:153`; `PaginaCampoOffline.jsx:246`; `PaginaNucleo.jsx:527` |
| Limite do bucket | `integracao`: `file_size_limit` nulo (vale o global do projeto), sem restrição de tipo. `documentos`: 50 MB. Folga suficiente: tamanho **não** é causa de recusa hoje. | `storage.buckets` [C] |
| Formato do envio | A foto sobe como **texto data-URL em base64** (`Content-Type: text/plain`): +33% de bytes, e o SHA-256 é do texto. | `arquivos-compartilhados.js:116-119`; `dados-compartilhados.js:814` |
| Upload retomável | Não existe (POST único). Para fotos de 185 KB não faz falta; para devolutiva de 25 MB em rede móvel, uma queda perde tudo. | `dados-compartilhados.js:814, 838` |
| Tempo-limite | Anexo de metas (bucket `documentos`): 60 s + 1 ms/50 bytes, teto 10 min. **Bucket `integracao` (fotos, pacote, KML, devolutivas): nenhum `signal`, nenhum tempo-limite.** | `envio-anexos.js:5-10`; `dados-compartilhados.js:838` x `:814` |
| Paralelo x serial | **Serial**: um item por vez (`diario-compartilhado.js:221-238`), um arquivo por vez dentro do item (`arquivos-compartilhados.js:106`), uma passagem por aba (`busy`, `use-dados-compartilhados.js:228-229`). Cada arquivo custa: leitura da base + RPC `erp_collab_directory` + POST Storage + `integracao_gravar` + releitura + regravação da fila inteira. | idem |
| Um arquivo lento trava a fila? | Sim, naquela aba: enquanto o `fetch` não resolve, `busy` fica verdadeiro e a reserva é renovada a cada 20 s (`fila-intencoes.js:583`), então nenhuma outra aba pega o item. Sem tempo-limite, só recarregar resolve. **[C] código / [H] ocorrência** | `dados-compartilhados.js:814`; `fila-intencoes.js:553-600` |
| Envio duplicado | Anexo de devolutiva sobe duas vezes: em base64 no bucket `integracao` (a chave `integracao-devolutiva-v1-` é "reconhecida") e em binário no `documentos`. 83 linhas, 72,6 MB em `integracao_arquivos`. | `arquivos-compartilhados.js:5`; `App.jsx:4479-4480`; `dados-compartilhados.js:825-845` [C] |

---

## 4. Quando a fila anda

- **Só com o app aberto [C]**. Gatilhos, todos dentro da página: arquivo novo (250 ms), fim de passagem (3 s), tique de 120 s, `online`, `focus`, `visibilitychange`, sessão renovada (`use-dados-compartilhados.js:233, 707, 714-726, 741-743`). `flushDiario` exige sessão válida e conexão (`:228`).
- **Service worker sem sincronização em segundo plano [C]**: `public/sw.js` tem 44 linhas e só `install`, `activate` e `fetch`. Não há `sync`, `periodicsync` nem `push`. O worker só guarda os arquivos do app; "Os dados ficam no IndexedDB, não aqui" (`sw.js:1`).
- **Fechou o app com 150 itens**: tudo fica parado no IndexedDB daquele aparelho. No desktop há `beforeunload` (`use-dados-compartilhados.js:728`); no celular esse evento não é confiável.
- **Nunca mais abre naquele aparelho / trocou de celular**: nada sai. Não existe caminho do servidor para buscar o que está no aparelho.
- **Aviso ao usuário**: ao sair da conta e na tela de entrada, no próprio aparelho (`pendencias-por-conta.js`, `App.jsx:6372`). Em outro aparelho o usuário **não é avisado** de que deixou pendências no primeiro.
- **Aviso à Diretoria — painel da onda 1 (`aparelhosComPendenciaParada`, `diagnostico-sincronizacao.js:41-51`; tela em `DiagnosticoSincronizacao.jsx:23-31`)**: insuficiente **[C]**:
  1. é passivo: fica dentro de um `<details>` e só carrega ao clicar em "Consultar relatos"; ninguém é notificado;
  2. só aparece para `setor === 'diretoria'` (`:23`) e só se `VITE_DIAGNOSTICO_SINCRONIZACAO=1` (`:5`);
  3. mostra `instalacao_id` com 8 caracteres, sem nome/tipo do aparelho: nem a Diretoria nem o usuário sabem qual celular é;
  4. não distingue aparelho guardado na gaveta de instalação que deixou de existir (dados do navegador apagados, PWA reinstalado, outro navegador). O id vive no `localStorage` (`diagnostico-sincronizacao.js:22-26`); se o armazenamento foi apagado, a fila foi junto e o relato vira **fantasma eterno**. Os dois usuários de Topografia têm 6 e 3 instalações em 12 dias, com instalações novas ativas hoje e sem pendências **[C] dado / [H] causa**;
  5. conta "pendências", não diz o que é: 158 "arquivos" que na verdade são 1 arquivo (seção 0).

---

## 5. Risco de perda: o que só existe no aparelho

O que só existe no aparelho em algum momento:
- foto e respostas entre a captura e o Salvar (só memória; etapa 1);
- foto entre o Salvar e o upload (mediana 2,3 min com rede; o dia inteiro se o campo for sem sinal);
- unidade com `conflito` ou `alterado` no pacote (etapa 6) — é o que provavelmente resta de valor nos 4 aparelhos parados **[H]**;
- qualquer intenção não confirmada.

Proteções existentes e lacunas:

| Ameaça | Proteção hoje | Lacuna |
|---|---|---|
| Pressão de armazenamento / expiração | `navigator.storage.persist()` é pedido uma vez na instalação do armazenamento (`armazenamento-local.js:52`). | O resultado é **ignorado** (`.catch(()=>{})`): não há `persisted()`, não há aviso, não se pede de novo. Chrome/Android só concede por heurística (app instalado, engajamento); se negar, o armazenamento é "melhor esforço" e pode ser apagado sob pressão. No iOS/Safari, site aberto no navegador (não instalado na Tela de Início) tem o armazenamento apagado após ~7 dias sem uso; o PWA instalado é isento. **[C] código / [H] plataforma dos aparelhos (não há UA no relato)** |
| Limpar dados do navegador / desinstalar o PWA | Nenhuma. | Apaga IndexedDB e `localStorage` juntos: perde a fila e o id da instalação. |
| "Remover do aparelho" (núcleo) | Um modal avisa que há alterações não enviadas (`PaginaCampoOffline.jsx:189`). | Um toque e a alteração some (`App.jsx:3595-3598`). |
| Trocar de conta no aparelho | Fila separada por conta; aviso ao sair e na entrada. | A pendência da conta A só anda quando A entrar de novo ali. |
| Backup manual | "Baixar cópia completa de recuperação" inclui os bytes dos arquivos pendentes (`use-dados-compartilhados.js:645`). | O botão só aparece quando há erro (`AvisoSincronizacao.jsx:9`); não existe importação/restauração; o usuário de campo não tem "baixar minhas fotos" (o Comercial tem: `PaginaCampoOffline.jsx:253-263`). |
| "Baixar somente pendências" (`docs/download-somente-pendencias.md`) | Exporta mudanças tipadas. | **Não inclui bytes de arquivos** (`exportar-somente-pendencias.js:131`, `incluiArquivos:false`) e "não serve como restauração automática". Não protege foto. |
| Crescimento local | — | Cada foto é guardada 4 a 6 vezes (chave própria, cache, JSON da fila inteira, `original` da intenção, `preparado.sent`, e de novo na intenção da ficha) e **o diário nunca é podado** (não há `delete` em `fila-intencoes.js`; itens confirmados ficam com os bytes). O uso de disco só cresce, o que aumenta justamente a chance de cota/expulsão. **[C]** |

---

## 6. Atualização do app

- **Como atualiza [C]**: `main.jsx:11-15` registra `/sw.js` no `load`. Navegação é rede-primeiro com queda para o `index.html` guardado (`sw.js:21-33`); `index.html` e `sw.js` saem com `no-cache` (`vercel.json`). Ou seja, **toda recarga com internet traz o build novo**. O worker novo fica em espera até fechar todas as abas (`sw.js:10`, sem `skipWaiting`), o que não impede a página de vir nova.
- **Onde pode ficar velho [C]**: (a) aba/PWA que fica aberta dias sem recarregar: não há checagem de versão nem aviso de "nova versão"; (b) aparelho que não abre: roda o código do último dia em que abriu. Os 4 aparelhos da Topografia estão no código de 19-22/11, anterior às correções de fila de 24/11 e 27/11. O único mecanismo é o comando de suporte `solicitar_atualizacao`, manual e por aparelho (`suporte-remoto-executor.js:104-111`), que exige o aparelho aberto.
- **Versão reportada não identifica o build [C]**: `VERSAO_CLIENTE = import.meta.env.VITE_BUILD_ID` (`diagnostico-sincronizacao.js:53`), variável fixa no ambiente (`8784e27-sync-v4`). `vite.config.js` não a define. As 39 instalações reportam o mesmo valor, de 19/11 a 30/11, apesar de 26 commits na `main` no período. O mesmo valor vai em cada intenção (`clienteVersao`, `fila-intencoes.js:193`). O único sinal indireto é o sufixo manual `-crm1` do executor de suporte (`suporte-remoto-executor.js:37`): as instalações paradas não o têm. O worker tem versão própria por build (`vite.config.js:20-23`, `Date.now()`), mas ela não é reportada.
- **Migração do formato da fila [C]**: banco `integracao-intencoes-v2` sempre na versão 1 (`fila-intencoes.js:47`); mudanças são aditivas e os reparos rodam em `migrarConta` a cada abertura (`:75-107`), idempotentes. Funciona, mas **só quando o aparelho abre com o build novo**. A fila de arquivos (`integracao-fila-arquivos-<conta>`) não tem versão de formato.
- **Abrir em campo com sinal ruim [H]**: a navegação espera a rede sem tempo-limite antes de cair para o cache (`sw.js:24-30`); com sinal fraco o app pode demorar a abrir.

---

## 7. Multi-aba e multi-aparelho da mesma conta

- **Reserva por item [C]**: 60 s, renovada a cada 20 s, com dono e token (`fila-intencoes.js:208-271, 583`); todas as mudanças conferem dono/token/prazo na mesma transação (`:253-259`).
- **Web Locks [C]**: trava exclusiva por item com `ifAvailable`; sem trava o item é pulado na passagem, sem contar falha (`:587-598`).
- **Aba morta**: a trava some com a aba e a reserva vence em até 60 s; outra aba assume e consulta o recibo antes de reenviar. **Não deixa a fila presa. [C]**
- **Aba suspensa (não morta)**: mantém a Web Lock; as outras abas pulam o item até ela voltar ou morrer. Por desenho; afeta só aquele item. **[C]**
- **Aba com `fetch` pendurado**: é o caso que prende de verdade (G4): reserva renovada indefinidamente.
- **`FILA_BLOQUEADA` [C]**: só nasce em `onblocked` na abertura do banco (`:54`), que só ocorre em mudança de versão. Como a versão é sempre 1, hoje é inalcançável; passa a existir no primeiro aumento de versão (as abas já fecham a conexão em `onversionchange`, `:55`).
- **Fila de arquivos entre abas [C] código / [H] efeito**: cada aba carrega `integracao-fila-arquivos-<conta>` uma vez (`arquivos-compartilhados.js:16`) e regrava o JSON inteiro a partir da sua memória (`:32, :158`). Duas abas se sobrescrevem. Os bytes continuam na intenção, então não é perda, mas a fila auxiliar e o cache podem divergir.
- **Multi-aparelho**: não há trava entre aparelhos; a segurança é o recibo por `pedido` e o compare-and-set no servidor. Funciona para tudo que tem identidade própria; **falha para o pacote do Campo, que é 1 linha por usuário (G1)**. Agravante **[C] código / [H] efeito**: sem entrada na fila local, `obterArquivo` baixa a cópia do servidor (`arquivos-compartilhados.js:35-45`, usado por `App.jsx:311-315` e `:3528`), então um aparelho pode adotar o pacote do outro, com as marcas `alterado` do outro.

---

## 8. Gargalos, em ordem de impacto

### G1 — Pacote do Campo sincronizado como arquivo único por usuário, com compare-and-set e uma versão por Salvar **[C]**
- **Cenário**: topógrafo usa celular e tablet (ou Safari e PWA no mesmo aparelho). Em 19/11 os dois gravam `…|integracao-campo-offline-v1`; o segundo recebe PT409. Daí em diante cada Salvar de unidade cria mais uma versão atrás do conflito: 31 e 48 em um dia, 134 e 158 em três. Hoje: 299 de 369 pendências do sistema.
- **Correção que elimina a causa**: o pacote deixa de ser arquivo compartilhado com compare-and-set. (a) Pacote passa a ser cache **local** do aparelho; o que vai ao servidor é o levantamento de cada unidade, que já é uma intenção própria (`App.jsx:3556`), mais um rascunho por unidade para as que ficam em conflito. (b) Se a cópia no servidor for mantida como backup, chave por instalação (`…|<instalacao>`), gravação "último vence" sem `expected`, e uma única entrada "suja" por arquivo com atraso de 30-60 s em vez de uma intenção por Salvar. (c) Migração local: colapsar as versões existentes e dispensar a cópia antiga com prova no diário, mantendo a exportação.
- **Esforço**: M. **Risco**: médio (migração de fila existente; precisa de teste com fila real exportada). Não exige mudança de banco na opção (a).
- **Ação imediata para os 4 aparelhos**: publicar G1 antes de pedir que abram; com o build atual a fila cai de ~158 para 1, mas esse 1 volta a conflitar. Não limpar dados desses aparelhos: unidades em conflito podem existir só neles.

### G2 — A fila só anda com o app aberto e ninguém é avisado de aparelho parado **[C]**
- **Cenário**: 6 instalações com 302 pendências sem contato há mais de 48 h; o painel existe, mas só mostra se a Diretoria abrir e clicar.
- **Correção**: (a) alerta ativo no servidor: rotina diária (já há crons em `vercel.json`) que lê `integracao_sincronizacao_dispositivos` e cria notificação/e-mail para o dono e para a Diretoria ("aparelho X, N pendências, D dias"); (b) ao entrar em qualquer aparelho, o usuário vê as próprias instalações paradas (a política `ler_diagnostico` já deixa ler as próprias linhas); (c) rótulo do aparelho no relato (plataforma, navegador, instalado ou não, primeiro contato) e opção "este aparelho não existe mais" para encerrar fantasmas com registro; (d) Web Push para chamar o usuário a abrir o app (funciona em PWA instalado no iOS 16.4+ e no Android); (e) Background Sync só em Chromium/Android, como complemento.
- **Esforço**: (a)(b)(c) P a M; (d) M; (e) G (levar sessão e processador da fila para o worker; iOS não suporta). **Risco**: baixo em (a)-(c). A coluna de rótulo exige migration.

### G3 — 258 de 290 fotos de campo estão no servidor mas só o autor e Administradores conseguem ler **[C]**
- **Cenário**: a foto é enviada antes da ficha citar a chave; `referencia()` (`arquivos-compartilhados.js:54-66`) procura a chave no estado **do servidor** e não acha, então a linha nasce com `referencia_tabela = NULL`. A política `ler` de `integracao_arquivos` (`20260915131909_otimizar_leitura_integracao_login.sql:7, 232`) e `integracao_acesso` liberam linha sem referência só para `criado_por` ou `is_erp_admin()`. `integracao_gravar` proíbe mudar a referência depois. Para os outros ~13 perfis ativos (Projetos, Diretor de Projetos etc.) a `Miniatura` fica em "Carregando foto" para sempre (`App.jsx:2621-2634`). Parece "a foto não sincronizou".
- **Correção**: o cliente informa o dono da foto no momento da captura (o `FormCampo` conhece `p.id`); servidor passa a aceitar definir a referência quando ela é nula e o autor é o chamador; migration de backfill ligando as 258 linhas pela chave citada em `integracao_moradores`. 
- **Esforço**: M. **Risco**: médio (mexe em RLS de leitura; o backfill é escrita e precisa de autorização). Não é pendência de fila, mas é a mesma queixa do ponto de vista do escritório.

### G4 — Upload do bucket `integracao` sem tempo-limite, com fila serial **[C] código / [H] ocorrência**
- **Cenário**: rede móvel "meio viva"; o POST não responde; a aba fica com `busy` e renova a reserva sem fim; tudo atrás espera até recarregar.
- **Correção**: `AbortSignal.any([scope.signal, AbortSignal.timeout(tempoLimiteEnvioMs(bytes))])` em `conteudoStorage` (a função já existe em `envio-anexos.js`); 3-4 envios de arquivo em paralelo para unidades independentes; enviar binário em vez de base64; retomável (TUS do Supabase) acima de ~6 MB.
- **Esforço**: P (tempo-limite), M (paralelo e binário; binário muda hash/caminho e precisa conviver com o formato antigo), M-G (TUS). **Risco**: baixo no tempo-limite.

### G5 — Armazenamento local multiplica cada foto e nunca é podado **[C]**
- **Cenário**: dia de campo sem sinal, 150 fotos: a fila JSON (~37 MB) é regravada inteira a cada foto e clonada inteira a cada edição (`use-dados-compartilhados.js:512` → `capturarArquivos`, `arquivos-compartilhados.js:67`); o diário guarda bytes de itens já confirmados.
- **Correção**: um registro por arquivo (Blob, chave = hash) e a fila só com referências; podar bytes de intenções confirmadas após N dias (mantendo o recibo); medidor com `navigator.storage.estimate()`.
- **Esforço**: M-G. **Risco**: médio (formato local; migração gradual, lendo os dois formatos).

### G6 — Armazenamento persistente pedido às cegas **[C] código / [H] plataforma**
- **Correção**: conferir `persisted()`; antes de "Pré-carregar", se não for persistente ou não estiver instalado, orientar a instalar e pedir de novo; reportar `persistido`, `instalado` e uso de disco no relato do aparelho; aviso permanente no Campo offline quando não protegido.
- **Esforço**: P. **Risco**: baixo.

### G7 — Build id fixo e nenhuma checagem de versão **[C]**
- **Correção**: gerar o id no build (`VERCEL_GIT_COMMIT_SHA` curto + carimbo) em `vite.config.js` e usar o mesmo no nome do cache do worker; cabe na regra `^[a-zA-Z0-9._-]{1,64}$` das duas tabelas de dispositivos. Checar `/version.json` no tique de 120 s e, com fila vazia e sem edição, recarregar (o ponto seguro já existe: `prepararAtualizacaoSuporte`, `use-dados-compartilhados.js:798-808`); com pendência, mostrar aviso.
- **Esforço**: P. **Risco**: baixo (conferir se algum validador do servidor compara a versão por igualdade).

### G8 — Foto e respostas só na memória até o Salvar; sem backup para o topógrafo **[C] código / [H] frequência**
- **Correção**: gravar cada foto no IndexedDB no ato da captura e rascunho da unidade a cada resposta; botão "Baixar minhas fotos/pendências" sempre visível no Campo offline; importação da cópia de recuperação.
- **Esforço**: P-M (autosave), M (importação). **Risco**: baixo.

### G9 — Menores
- Anexo de devolutiva enviado duas vezes (seção 3). **[C]** P-M.
- Navegação do worker sem tempo-limite em sinal ruim. **[H]** P.
- Fila de arquivos sobrescrita entre abas. **[C]/[H]** resolvido junto com G5.
- Mensagem "passa de 3 MB" com limite real de 25 MB (`App.jsx:3823` x `:153`). **[C]** P.

---

## 9. Limites desta auditoria

- Nenhum aparelho foi inspecionado. O conteúdo exato das filas paradas é inferido de: diagnóstico remoto de 20/11, contagens do relato e leitura do código. A identificação do arquivo em conflito como o pacote do Campo é a única explicação compatível com os quatro fatos da seção 0, mas o nome do arquivo não aparece na telemetria.
- Não há sistema operacional/navegador no relato: tudo que depende de iOS x Android está marcado [H].
- Nenhum teste foi executado; nenhuma correção foi validada.
