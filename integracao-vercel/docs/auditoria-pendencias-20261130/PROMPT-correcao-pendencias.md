# Prompt: eliminar as pendências de sincronização do Integração

Cole este texto numa sessão do Claude Code com o repositório `engjonathanabreu-code/integracao` (app em `integracao-vercel/`) e acesso de leitura ao Supabase do projeto "ERP INTEGRAL Interno" (`ycdsyilyvaxslkwbkxyo`).

---

## Sua tarefa

Corrigir as causas que geram e mantêm "pendências" de sincronização nos aparelhos dos usuários do Integração, até o sistema ficar livre desse problema. Não é para limpar as pendências de hoje e parar: é para mudar o desenho de modo que elas deixem de nascer e que as poucas que nascerem se resolvam sozinhas ou com uma ação clara do usuário.

Uma auditoria de 30/11/2026 já achou as causas. Os cinco relatórios completos, com arquivo e linha, estão em `integracao-vercel/docs/auditoria-pendencias-20261130/` (`A-fila.md`, `B-validacao.md`, `C-confirmacao.md`, `D-arquivos-campo.md`, `E-banco.md`, `evidencias.md`). Se a pasta não estiver na `main`, busque a branch `claude/wonderful-fermat-eh9mh7`. Leia os cinco antes de mexer em código: este prompt resume, os relatórios provam. As linhas citadas são de 30/11 e podem ter mudado; confirme cada causa no código atual antes de corrigir.

## O que "pronto" significa

1. Nenhum estado da fila fica sem saída: todo item ou anda sozinho, ou tem na tela uma ação que de fato resolve, ou é encerrado com registro.
2. Um item parado só segura o que realmente depende dele. Gravação que o servidor já aceitou nunca segura outra.
3. O que a tela deixa salvar, o banco aceita. Regra nova no banco não transforma o que estava offline em bloqueio manual.
4. Gravação aplicada no servidor é reconhecida como aplicada, mesmo que o valor atual já seja outro.
5. Aparelho parado com pendência gera aviso para o dono do aparelho e para a Diretoria, sem ninguém precisar procurar.
6. Dá para saber qual versão do aplicativo cada aparelho roda, e aparelho antigo se atualiza sozinho em ponto seguro.
7. Prova em produção, com as consultas da seção "Como provar": depois de publicado e de os aparelhos abrirem, zero itens em estado sem saída e nenhuma instalação ativa com pendência há mais de 48 h.

## Regras de trabalho

- Siga o `AGENTS.md` do repositório. Sem merge, sem deploy e sem escrita no Supabase sem autorização específica do dono.
- Banco: toda mudança vai preparada, não aplicada, em `integracao-vercel/supabase/operacoes/pendencias-20261130/`, com o arquivo de reversão e teste em PGlite quando possível. Leituras no banco só com `SELECT` em catálogo e contagens agregadas, sem dados pessoais.
- Preserve as garantias de `docs/correcao-sincronizacao-multiagente.md` e `docs/confirmacao-mutacoes.md`: ordem entre gravações do mesmo registro, idempotência por pedido, nunca gravar fora da fila. Onde este prompt pede para mudar uma garantia, isso está marcado como decisão do dono.
- Um commit por item, com o código do item no título (`PEND-07: ...`). Teste que falha antes e passa depois para cada correção. Ao fim de cada fase: `npm test`, `npm run build` e `npm run test:browser`.
- Uma fase por pull request, nesta ordem. Não abra a fase seguinte sem o dono aprovar a anterior.
- Migração de fila local: há aparelhos com centenas de itens no formato atual. Toda mudança de formato lê os dois formatos e é testada com uma fila real exportada ("Baixar cópia completa").
- Não peça para ninguém limpar dados, reinstalar ou descartar pendências nos aparelhos antes de a correção correspondente estar publicada. Nos 4 aparelhos parados da Topografia podem existir unidades de campo que só estão lá.
- Relate separando o que foi provado do que é hipótese.

## O que a produção mostra (30/11/2026)

- 37 instalações, 16 usuários. 12 instalações de 9 usuários com pendência. Cerca de 369 itens.
- 299 itens (81%) são do módulo `arquivos`, em aparelhos da Topografia sem contato desde 19 a 22/11.
- Padrão geral: 1 a 9 itens bloqueados por aparelho e dezenas de `pendente_local` atrás deles (85 com espera `pedido_anterior`, 30 com `dependencia` nos diagnósticos até 25/11).
- Bloqueios vistos: `bloqueado_validacao` 23514 (9), `SVINC` (3), `OUTRO` (2), P0001 (2), 23P01 (1); `bloqueado_conflito` PT409 (4); `confirmado_aguardando_leitura` LEITURA_DIVERGENTE (4).
- O banco não é o gargalo da gravação: 83 gravações em 24 h, média de 86 ms, 6 recusas (todas a mesma regra). Em 8 dias, cerca de 10 recusas em 1.500 gravações. Cada recusa vira bloqueio permanente.

## As causas, em uma frase cada

1. A fila segura, sem prazo, tudo o que toca o mesmo registro de um item não encerrado, e por transitividade os registros vizinhos (`src/fila-intencoes.js:231-235`).
2. Recusa do banco é imutável: a correção que o usuário faz na tela entra atrás do item recusado e nunca é enviada; "Confirmar retomada" reenvia o valor antigo; descartar transforma a correção em conflito.
3. Gravação já aceita pelo servidor (com recibo) continua segurando as seguintes até a releitura bater, e a releitura desiste depois de 5 falhas em cerca de 1 minuto (`src/fila-intencoes.js:387`).
4. A pendência só fecha quando o valor atual do servidor é igual ao enviado, e não quando a gravação foi aplicada; o recibo canônico existe e é ignorado como prova (`src/recibo-operacoes.js:5-7`, `src/use-dados-compartilhados.js:191-200`).
5. Não existe validação no enfileiramento (`src/fila-intencoes.js:163`); as regras do banco só são conferidas dentro de alguns formulários.
6. O pacote do Campo offline é um arquivo único por conta, regravado inteiro a cada unidade salva, uma intenção por versão; com dois aparelhos na mesma conta o conflito é garantido (`src/App.jsx` em torno de 3481-3606, `src/arquivos-compartilhados.js:8,30`).
7. A fila só anda com o aplicativo aberto e logado, e ninguém é avisado de aparelho parado.
8. A versão reportada é fixa (`VITE_BUILD_ID`), então não se sabe quem roda código antigo, e nada força a atualização.

---

## Fase 0 — Parar a fonte ativa e destravar o que está preso (pequeno, baixo risco)

**PEND-01. Status do CRM na ficha.** A ficha oferece nove opções (`src/AbaCadastro.jsx:16`, com "Cliente ativo" e "Cliente Ativo" lado a lado); o cartão do CRM só aceita cinco. O gatilho `integracao_crm_privado.sincronizar_status` copia o valor e a CHECK derruba a gravação inteira da ficha. 372 fichas têm cartão.
- App: `STATUS_CRM` passa a vir de `src/crm-regras.js` (as etapas do funil mais "Perdido"); valor antigo gravado aparece só como rótulo, não selecionável; atualizar `src/crm-edicao.js:4` e `TAG_CRM`.
- Banco (preparar): o gatilho normaliza a caixa e não espelha valor nulo, vazio ou fora da lista, em vez de falhar. Não alargar a CHECK.
- Fila: rearme único, por versão de regras, dos itens `bloqueado_validacao` com a regra `integracao_crm_cards_status_check` (mesmo padrão de `migrarConta`), para depois que o gatilho for aplicado.
- Também: quem edita a ficha sem ter CRM não pode mudar o status (hoje dá P0001 "Status comercial exige permissão"); desabilitar o campo ou o gatilho ignorar o espelho.
- Decisão do dono D3 para o mapeamento dos valores antigos.

**PEND-02. Item com recibo não segura os seguintes.** Em `reservar`, tratar `confirmado_aguardando_leitura` com recibo como concluído para ordem e dependências (`src/fila-intencoes.js:231,235`); refletir em `motivoEspera` (`src/estado-sincronizacao.js:59-73`) e no diagnóstico (`src/diagnostico-sincronizacao.js:64-68`). Rever `arquivosDaIntencao`, que usa a cadeia de dependências confirmadas.

**PEND-03. Recibos sem gravação.** Os `usuarios/LEITURA_DIVERGENTE` atuais têm recibo local sintético `{aliases:{}}` de lote vazio e nenhum recibo no servidor. Na abertura da fila: item `confirmado_aguardando_leitura` com payload vazio e recibo sem `protocoloRecibo` consulta o pedido e, com `null` explícito, encerra como `dispensado`. `gravarOperacoes` deixa de devolver recibo para lote vazio (`src/dados-compartilhados.js:773`).

**PEND-04. Leitura divergente nunca estaciona.** Para a categoria `leitura` com recibo: espera longa com nova tentativa por aviso do tempo real do módulo, foco e reconexão; tirar o limite de uma comparação por versão de regras; não contar como "revisão" na tela.

**PEND-05. Versão real do aplicativo.** Gerar o identificador no build (`VERCEL_GIT_COMMIT_SHA` curto mais carimbo) em `vite.config.js`, usar o mesmo no nome do cache do service worker, respeitando `^[a-zA-Z0-9._-]{1,64}$`. Checar `/version.json` no tique de 120 s: com fila vazia e sem edição, recarregar (ponto seguro já existe em `prepararAtualizacaoSuporte`); com pendência, avisar. Confira antes se algum validador do servidor compara a versão por igualdade (o suporte remoto usa o sufixo `-crm1`).

**PEND-06. Passagem a cada 3 s.** `src/use-dados-compartilhados.js:233` agenda outra passagem enquanto houver item esperando; 1 bloqueado com 1 dependente vira laço perpétuo. Agendar pelo próximo vencimento real dos itens que podem andar; quem só espera é acordado quando a raiz muda.

**PEND-07. Classificação de erros.**
- 23503/23505 por SQLSTATE antes do status HTTP (hoje viram "conflito" sem campos para escolher).
- Coluna ou função ausente (42703, PGRST202): falha de versão do sistema, não do item. Pausar a fila com aviso único e retomar quando a versão mudar.
- Timeout de banco repetido: teto com relato ao diagnóstico, sem pedir revisão do usuário.
- Códigos locais com apelido de 5 letras no relato (hoje viram `OUTRO`): `INTENCAO_SEM_OPERACOES`, `CADASTRO_LOCAL_SEM_VINCULO`, `MUNICIPIO_NAO_ENCONTRADO`, `EDICAO_LOCAL_INVALIDA`. Incluir `notificacoes` na lista de módulos do diagnóstico (hoje cai em `outros`).
- Item legado `bloqueado_validacao` sem erro: marcar código próprio e corrigir o texto, que hoje diz que será tentado de novo.

**PEND-08. Envio de arquivo com tempo-limite.** `conteudoStorage` (`src/dados-compartilhados.js:814`) não tem `signal`; usar `tempoLimiteEnvioMs` de `src/envio-anexos.js`. Corrigir a mensagem "passa de 3 MB" (o limite real é 25 MB).

## Fase 1 — A fila deixa de segurar o que não precisa

**PEND-09. Recusa corrigível.** Ao enfileirar uma edição cujo antecessor no mesmo registro nunca foi enviado, ou foi recusado com prova e sem recibo, compor as duas numa intenção (base da primeira, resultado da última) e arquivar a anterior como `substituido`. É a regra de `coalescerArquivos` estendida a dados. Somar: botão "Corrigir e reenviar" na revisão, abrindo o registro; e um reenvio automático por versão real do sistema para recusas comprovadas. Precisa de testes de composição com três versões e com anexos.

**PEND-10. Grão por registro.** Uma gravação que toca N registros vira N pedidos, com grupo atômico explícito só quando a regra de negócio exige transação única. A diferença da abertura do sistema (`src/use-dados-compartilhados.js:456`) e o rascunho antigo geram uma intenção por registro. Passo imediato enquanto isso: quando a raiz tem recusa comprovada, liberar dependentes que não compartilham registro diretamente com ela.

**PEND-11. Conflitos que se resolvem sozinhos.** A junção automática por campo depois de PT409 hoje vale só para Metas e fichas sem anexo, uma única vez. Estender a todos os módulos e a mais de uma tentativa; conflito achado na preparação é reavaliado quando o servidor mudar. Em exclusão e arquivamento o cliente compara a linha inteira (`src/dados-compartilhados.js:500-501,680`): comparar só a identidade e o campo que decide a exclusão. `notificacoesPreferencias`: vale a ação mais recente, com `versao` e `alteradaEm` fora da disputa.

**PEND-12. Toda pendência tem saída na tela.**
- Item que só espera: pode ser descartado ou enviado quando não depende de fato da raiz.
- Recusa não comprovada: descarte liberado depois que `integracao_consultar_pedido` responde `null` explícito.
- Recusas iguais: ação em lote por causa.
- `legado_revisao`: dispensar depois de baixar.
- Item nunca enviado: descarte sem rede.
- "Arquivar com cópia" para pendência parada há mais de N dias, só com prova de que nada foi gravado.

## Fase 2 — O que a tela deixa salvar, o banco aceita

**PEND-13. Validação no enfileiramento.** Registro único de validadores puros por coleção, chamado em `diario.adicionar` (recusa antes de persistir, apontando o campo) e de novo em `prepararItem`. Regra nova no banco entra em duas fases: primeiro o servidor tolera ou normaliza; só recusa quando nenhum aparelho ativo relata versão antiga (depende de PEND-05).

**PEND-14. Teste de contrato app × banco.** Em `scripts/verificar.mjs`: extrair as CHECK das migrations (ou de um JSON gerado do catálogo) e falhar se uma constante do app tiver valor fora da lista. Foi assim que `STATUS_CRM` divergiu.

**PEND-15. Recusas com identidade.** Todo `RAISE` das funções e gatilhos do Integração leva `DETAIL` com chave estável (`{"regra":"…","campo":"…"}`), como o PT409 já faz, e ERRCODE próprio em `integracao_gravar` (42501 para permissão, 22023 para lote inválido, código próprio para "Pedido já utilizado", que o cliente trata como resultado desconhecido e nunca como recusa). Negação por RLS de UPDATE deixa de chegar como "Registro indisponível": conferir se a linha é visível e levantar 42501. O cliente mapeia por chave, não por texto (`src/diagnostico-validacao.js`).

**PEND-16. Ficha sem vínculo com o Financeiro (`SVINC`).** Há 23 fichas sem vínculo, 20 apontando para cliente inexistente e 1 referência duplicada; toda edição nelas vira bloqueio eterno e nenhuma tela conserta. Bloquear a edição na tela com aviso em vez de enfileirar; preparar uma ação da Diretoria que religa ficha e cliente (decisão D10); rearme único depois do reparo.

**PEND-17. CPF/CNPJ antigo inválido.** A CHECK `NOT VALID` de 30/11 é reavaliada em todo UPDATE dos 22 clientes antigos: salvar qualquer campo de um deles é recusado. Até o Financeiro corrigir, aviso na ficha e bloqueio do salvar com explicação, apontando o documento.

**PEND-18. Código de cliente.** A tela confere por município e com dados locais; o gatilho `proteger_codigo` é global. Dois aparelhos criando cliente na mesma remessa geram o mesmo número. Reserva do número no servidor (como `integracao_oficio_reservar_numero`) ou renumeração automática do pedido recusado. Decisão D4.

**PEND-19. Calendário.** Edição de reserva consulta o servidor antes de enfileirar quando há rede; sem rede, a reserva fica "a confirmar". Incluir o criador em `participantes` ao salvar evento. Remover "A cada 15 dias" ou aceitá-lo no banco. Pré-checar os limites de recorrência.

**PEND-20. Usuários.** `complementos` não grava `setor`, `setorERP`, `tipoERP`, `erpRef`, `id` e `origem` de usuário ligado ao ERP (a projeção sempre devolve o setor do perfil, então diverge sempre); o login altera só presença; a projeção prefere a linha `erp_<id>` quando há duas. Decisão D5.

## Fase 3 — Confirmação pela prova certa

**PEND-21. Confirmar pelo recibo canônico.** Ao registrar recibo tipado e válido, comparar `op.changes` com `resultados[i].canonico` usando os adaptadores existentes; igual, ou diferente só por reescrita do servidor, vira `confirmado` na hora e a tela adota o valor canônico. A releitura passa a ser atualização de tela, fora da lista de pendências. Recibo legado: vale `integracao_consultar_pedido`. **Decisão D2**: muda a garantia 3 do contrato ("salvo exige recibo mais releitura"). Não implemente sem a resposta do dono; com ela, PEND-04 e os adaptadores de data ficam dispensáveis.

**PEND-22. Recibo local que o servidor desconhece.** Depois de `null` explícito repetido, tirar o recibo local de cena e voltar ao caminho de resultado desconhecido (com payload, reenviar o mesmo pedido; sem payload, PEND-03).

**PEND-23. Divergências latentes** (se D2 for "não"): adaptador de instante para `planos.etapas.*.entregaveis.*.em`; codificador único de `situacao` na criação e na edição da ficha.

**PEND-24. Sessão.** Reentrada na própria tela quando o token expira, sem perder a tela nem a fila. Decisão D7 sobre guardar o token de renovação no aparelho de campo.

## Fase 4 — Campo, arquivos e ciclo de vida do aparelho

**PEND-25. Pacote do Campo.** Deixa de ser arquivo compartilhado com comparação do valor anterior. Opção recomendada: o pacote vira cópia local do aparelho e o servidor recebe o levantamento de cada unidade, que já é uma intenção própria. Alternativa: chave por instalação e "último vence", com uma única entrada "suja" por arquivo em vez de uma intenção por salvamento. Migração local: colapsar as versões existentes e dispensar a cópia antiga com prova no diário, mantendo a exportação. Na revisão do conflito, juntar por unidade em vez de escolher um lado. O pacote do Comercial offline (`integracao-comercial-offline-v1`) tem o mesmo desenho. **Decisão D1.** Publicar antes de pedir que os 4 aparelhos sejam abertos.

**PEND-26. Aparelho parado gera aviso.** Rotina diária no servidor (já existem crons em `vercel.json`) que lê `integracao_sincronizacao_dispositivos` e notifica o dono do aparelho e a Diretoria. Ao entrar em qualquer aparelho, o usuário vê as próprias instalações paradas. O relato passa a levar: idade da pendência mais antiga, número de raízes e de dependentes, plataforma, navegador, instalado ou não, armazenamento persistente ou não, uso de disco. Opção "este aparelho não existe mais", com registro. Web Push para chamar o usuário a abrir o aplicativo. O painel deixa de depender de `VITE_DIAGNOSTICO_SINCRONIZACAO`.

**PEND-27. Fotos de campo visíveis.** 258 das 290 fotos estão no servidor com `referencia_tabela` nula, e só o autor e os administradores leem; os demais veem "Carregando foto" para sempre. O cliente informa a ficha no momento da captura (`src/arquivos-compartilhados.js:54-66`); o servidor aceita definir a referência quando ela é nula e o autor é quem chama; preparar a migration que liga as 258 linhas (decisão D9).

**PEND-28. Armazenamento local.** Um registro por arquivo (Blob, chave pelo hash), fila só com referências; poda dos bytes de itens confirmados depois de N dias, mantendo identidade, checksum, recibo e decisão; listar só os itens vivos; medidor com `navigator.storage.estimate()`. Conferir `persisted()` e orientar a instalar antes de pré-carregar. **Decisão D6.**

**PEND-29. Nada só na memória.** Foto gravada no IndexedDB no ato da captura; rascunho da unidade a cada resposta (`src/App.jsx:2673-2674`). Botão de cópia completa sempre visível no Campo offline, e importação da cópia.

**PEND-30. Envio de arquivos.** Três ou quatro envios em paralelo para unidades independentes; binário em vez de base64, convivendo com o formato antigo; envio retomável acima de cerca de 6 MB. Anexo de devolutiva deixa de subir duas vezes.

## Fase 5 — Servidor e operação

**PEND-31. Leitura.** As versões novas de leitura custam 11 vezes menos, mas builds antigos seguem usando as lentas (até 7,3 s, perto do limite de 8 s). Depende de PEND-05. Reescrever a política `ler` que refaz a varredura de `fin_receb_clientes` a cada página. Remover os dois índices sem uso de `integracao_moradores` que impedem atualização HOT (preparar).

**PEND-32. Carga completa em excesso.** De 11 a 28 cargas completas por gravação, cerca de 63 requisições cada. Estender o aviso por registro (hoje só Metas e Clientes) aos outros 12 módulos, e parar de incrementar `auxiliar` em quase toda gravação.

**PEND-33. Operação.** Preparar como recomendações para o dono, sem aplicar: migrations fora do horário comercial; `idle_in_transaction_session_timeout` de 30 s e `lock_timeout` de 3 s; porte da instância (decisão D8); proibir SQLSTATE 40001 em regra de negócio. O laço de 55.951 erros 40001 de 24 e 25/11 veio de `financeiro_guard_budget_close`, no sistema Financeiro: registrar para o responsável, não corrigir aqui.

**PEND-34. Suporte remoto.** Um aparelho do Comercial falha no `contatar` de 273 a 809 vezes por dia ("Instalação indisponível") e fica inalcançável. Quando a prova ou o identificador não confere, o aparelho se registra de novo em vez de repetir o erro.

---

## Decisões do dono

Pergunte todas de uma vez, antes da fase que depende de cada uma, com a recomendação em primeiro lugar. Implemente o que não depende delas enquanto aguarda.

| # | Decisão | Recomendação |
|---|---|---|
| D1 | Pacote do Campo: cópia local com envio por unidade, ou cópia no servidor por aparelho | Cópia local com envio por unidade |
| D2 | Considerar "salvo" quando o servidor devolve o recibo canônico, sem exigir a releitura igual | Sim: acaba com a classe inteira de "gravou mas não confirmou" |
| D3 | Para onde vão os status antigos da ficha: "Novo", "Contato feito", "Proposta enviada", "Cliente Ativo" | Novo e Contato feito viram Cliente novo; Proposta enviada vira Negociação; Cliente Ativo vira Cliente ativo |
| D4 | Código de cliente único por município (decisão já registrada) ou em todos os municípios (regra atual do banco) | Confirmar com o Financeiro; há 13 códigos repetidos entre municípios |
| D5 | Setor do usuário: editável no Integração ou vem só do ERP | Vem só do ERP; tirar o campo da tela |
| D6 | Podar do aparelho os bytes de arquivos já confirmados depois de N dias | Sim, 30 dias, mantendo o registro |
| D7 | Aparelho de campo guarda a sessão para renovar sozinho | Decisão de segurança do dono |
| D8 | Aumentar o porte da instância do Supabase | Sim; tem custo mensal e reinício de cerca de 2 minutos |
| D9 | Aplicar a correção das 258 fotos sem vínculo com a ficha | Sim, depois de revisar a lista por contagem |
| D10 | Ação da Diretoria para religar ficha e cliente do Financeiro | Sim, com motivo obrigatório e registro |

## Como provar

Rode antes de começar e depois de cada fase publicada (só leitura):

```sql
-- pendências por estado, módulo e código, e aparelhos parados
select g->>'estado' estado, g->>'modulo' modulo, g->>'codigo' codigo,
       sum((g->>'quantidade')::int) itens, count(distinct d.instalacao_id) aparelhos,
       count(distinct d.instalacao_id) filter (where d.ultimo_contato > now() - interval '48 hours') aparelhos_ativos
from public.integracao_sincronizacao_dispositivos d, lateral jsonb_array_elements(d.resumo) g
group by 1,2,3 order by 4 desc;

-- versões em uso (depois do PEND-05 deve haver mais de um valor, e os antigos devem sumir)
select versao, count(*) aparelhos, max(ultimo_contato) ultimo
from public.integracao_sincronizacao_dispositivos group by 1 order by 3 desc;
```

Nos logs do Postgres das últimas 24 h: zero `integracao_crm_cards_status_check` e zero `Instalação indisponível`.

Critério final: nenhum item em `bloqueado_validacao`, `bloqueado_conflito` ou `confirmado_aguardando_leitura` há mais de 24 h em aparelho ativo, e nenhum `pendente_local` atrás de item que o servidor já aceitou.

## O que entregar

Ao fim de cada fase: a lista de itens com a situação de cada um (feito, parcial com o que falta, preparado sem aplicar, aguardando decisão), os resultados reais dos testes, os SQL preparados com o efeito e o risco de cada um, o que muda para o usuário, e as consultas de prova com os números de antes e de depois. Diga o que foi verificado e o que é hipótese.
