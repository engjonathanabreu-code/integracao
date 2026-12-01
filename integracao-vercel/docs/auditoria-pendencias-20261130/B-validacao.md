# Frente B — Descompasso entre o que o app deixa gravar e o que o banco aceita

Auditoria só de leitura, 30/11/2026. Banco `ycdsyilyvaxslkwbkxyo` consultado apenas por catálogo (pg_constraint, pg_trigger, pg_proc, pg_policies, information_schema) e contagens agregadas. Nada foi escrito no banco nem no repositório.

Legenda de certeza: **[C]** confirmado (catálogo do banco + código lido + evidência de produção) · **[CL]** confirmado por leitura de código/catálogo, sem ocorrência observada em produção · **[H]** hipótese.

Fatos vindos da memória do projeto (nota `project_pente_fino_decisoes`): decisão BD-C3 ("trava no banco só para código de cliente único **por município**; CPF repetido só avisa") e USO-M3 ("qualquer diretor pode aprovar qualquer meta"). Usados só para apontar a divergência do item L4.

---

## 1. Como uma recusa do banco vira pendência (mecânica comum)

- Toda gravação vai por `rpc/integracao_gravar` (`src/dados-compartilhados.js:771`), função `SECURITY INVOKER`: valem RLS, gatilhos e constraints de cada tabela. O lote inteiro é uma transação: **uma operação recusada derruba todas as outras do pedido**.
- `classificarFalha` (`src/estado-sincronizacao.js:11-32`): `42501`/HTTP 403 → `permissao`; `P0001`, `23514`, `23P01` → `validacao`; `P0001` com "Registro indisponível" → `registro_indisponivel`; HTTP 409 ou `PT409` → `conflito`; demais `22xxx/23xxx` ou HTTP 400/404/422 → `validacao`.
- `registrarFalha` (`src/fila-intencoes.js:353-392`): essas categorias viram `bloqueado_validacao`/`bloqueado_conflito` com `proximaTentativa = MAX_SAFE_INTEGER`. Não há nova tentativa automática; só ação manual na tela de Pendências.
- O item bloqueado segura todos os pedidos seguintes da mesma `unidade` (mesmo registro) e os que dependem de ids criados por ele (`fila-intencoes.js:231-235`). É o padrão das evidências: 1 a 9 bloqueados e dezenas de `pendente_local` atrás (85 `pedido_anterior` + 30 `dependencia`).
- **Não existe validação no enfileiramento.** `enfileirar` (`fila-intencoes.js:163`) só confere forma (unidade, módulo, operações). O único validador antes do envio é `validarEnvio = validarVinculoMoradoresDoEnvio` (`diario-compartilhado.js:227`). As regras do banco só são conferidas, quando são, dentro de cada formulário.
- `src/diagnostico-validacao.js` é um **dicionário de mensagens pós-recusa**; as funções de pré-checagem que ele exporta têm só dois usos: `validarRegrasEvento` (`App.jsx:5695`) e `validarRestricoesProcesso` (`condicoes-venda.js:38`).
- Achado estrutural: `SELECT … FOR UPDATE` dentro de `integracao_gravar` aplica o `USING` das políticas de UPDATE. **Uma negação por RLS não chega como 42501; chega como `P0001 "Registro indisponível ou sem permissão: <tabela>"`**, e o app orienta "o registro foi apagado… recrie ou descarte" (`estado-sincronizacao.js:156`). Permissão negada é apresentada como registro apagado.

---

## 2. Caso confirmado: "Status do cliente" da ficha × `integracao_crm_cards_status_check` [C]

### Caminho exato do valor inválido

1. `src/AbaCadastro.jsx:16` — `STATUS_CRM = [...ETAPAS_CRM, "Novo", "Contato feito", "Proposta enviada", "Cliente Ativo", "Perdido"]`. O seletor (linhas 145 e 174, com a ajuda "Mesma lista usada no CRM da Integral") mostra **nove opções**: `Cliente novo, Negociação, Contrato, Cliente ativo, Novo, Contato feito, Proposta enviada, Cliente Ativo, Perdido`, mais "Não definido". "Cliente ativo" e "Cliente Ativo" aparecem as duas, indistinguíveis para quem usa.
2. `salvar` da ficha (`src/PaginaProcesso.jsx:326-348`) valida nome, CPF/CNPJ, CEP, código; **não valida `statusCRM`** (só o usa em `exigeDocumentoCRM`, linha 334; `src/crm-edicao.js:4` ainda lista os valores antigos).
3. `complementos()` (`src/dados-compartilhados.js:671-719`) grava o campo como JSON livre: `UPDATE integracao_moradores SET dados = {… requerente.statusCRM: "<valor>"}`. `integracao_moradores` só tem CHECK de `colecao` e `jsonb_typeof(dados)`; aceita qualquer texto.
4. Gatilho `integracao_cadastro_status` (AFTER UPDATE em `integracao_moradores`) → `integracao_crm_privado.sincronizar_status()` (definer; migration `20261125184230`): se `dados->requerente->>statusCRM` mudou e existe cartão com `cliente_id = referencia_id` e status diferente, executa `UPDATE integracao_crm_cards SET status = etapa`.
5. `integracao_crm_cards_status_check` aceita só `'Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'` → **23514** (HTTP 400). A transação de `integracao_gravar` inteira é desfeita (ficha + auditoria) → `bloqueado_validacao/processos/23514`.

Valores que falham quando a ficha tem cartão: `Novo`, `Contato feito`, `Proposta enviada`, `Cliente Ativo` (23514) e "Não definido" (string vazia → 23514; chave nula → 23502, coluna `status` é NOT NULL) — este último **[H]**, não conferi o que o componente `Campo` grava para a opção vazia.

Só falha se houver cartão: o gatilho é só AFTER UPDATE e só age quando acha cartão. Sem cartão, o valor inválido é gravado sem erro.

### Números de hoje (agregados, sem pessoas)

| `dados.requerente.statusCRM` | Fichas | Com cartão no CRM |
|---|---:|---:|
| (chave ausente) | 11.019 | 101 |
| Cliente novo | 399 | 207 |
| Cliente ativo | 102 | 52 |
| **Cliente Ativo** (inválido) | **14** | 0 |
| Perdido | 7 | 7 |
| Negociação | 3 | 3 |
| Contrato | 2 | 2 |
| **Contato feito** (inválido) | **1** | 0 |
| **"" vazio** (inválido) | **1** | 0 |

- **16 fichas** têm hoje valor fora da lista do CRM (14 + 1 + 1); nenhuma tem cartão, coerente com o mecanismo (com cartão a gravação nem entra).
- **372 fichas têm cartão**: em qualquer uma, escolher uma das 4 opções antigas gera pendência. Em **101** delas a ficha mostra "Não definido" enquanto o cartão tem status; o gesto natural ("definir" o status) tem 4 chances em 9 de bloquear.
- Cartões: 1.209 no total, 373 com cliente, 0 arquivados com cliente.
- Produção: 6 erros 23514 hoje nos logs; 9 itens `bloqueado_validacao/processos/23514` em dois aparelhos do Comercial.

### Por que não se resolve sozinho

- O payload fica congelado (`fixarPayload`); a recusa é comprovada (HTTP 400) → `MAX_SAFE_INTEGER`.
- A mensagem mapeada é "Escolha uma etapa válida do funil comercial", campo `status`, tabela `integracao_crm_cards` (`diagnostico-validacao.js:50,98`). O payload não tem operação nessa tabela (a operação é em `integracao_moradores`), então `detalhesValidacaoLocal` não aponta registro nenhum; o usuário editou a **ficha**, não o funil.
- A retomada remota existente (`src/retomada-remota-validacao.js`, migration `20261125202348`) só reconhece `P0001`/400 (a recusa antiga "Status comercial exige permissão…"); **não cobre 23514**.

### Correção recomendada (as três camadas, nesta ordem)

| # | Onde | O quê | Esforço | Risco |
|---|---|---|---|---|
| 1 | App | `STATUS_CRM = [...ETAPAS_CRM, 'Perdido']` vindo de `src/crm-regras.js` (mesma expressão de `NegociacaoCRM.jsx:18`). Valor antigo já gravado aparece só como rótulo legado, não selecionável. "Não definido" indisponível quando a ficha tem cartão. Atualizar `crm-edicao.js:4` e `TAG_CRM` (`App.jsx:204`). | P | Baixo |
| 2 | Banco (gatilho) | `sincronizar_status` normaliza antes de espelhar (`Cliente Ativo`→`Cliente ativo`, `Novo`→`Cliente novo`, `Contato feito`/`Proposta enviada`→`Negociação`) e **não espelha** valor nulo, vazio ou fora da lista (em vez de deixar a CHECK estourar). É o que desbloqueia payloads já congelados nos aparelhos. | P | Baixo; o cartão continua protegido pela CHECK |
| 3 | App (fila) | Rearme único, por versão de regras, dos itens `bloqueado_validacao` com `erro.regra === 'integracao_crm_cards_status_check'` (mesmo padrão de `migrarConta`, `fila-intencoes.js:75-107`), depois de (2) publicado. | P | Baixo; reenvio do mesmo pedido, com consulta de recibo |
| 4 | Dados | Normalizar as 16 fichas com valor antigo (hoje sem cartão; falhariam ao ganhar cartão ou confundem relatórios). Exige autorização; não executado. | P | Baixo |

**Não recomendo** alargar a CHECK ("aceitar no banco"): funil, dashboard, `registrar_ativacao` e `exigir_conversao` dependem dos cinco valores canônicos. **Só mapear no app** também não basta: não desbloqueia os 9 itens já na fila nem protege de aparelho com versão antiga em cache.

Recusas vizinhas no mesmo gatilho, sem mensagem mapeada (caem em "A recusa P0001 não identifica a regra ou o campo exato"):
- `P0001 "Status comercial exige permissão no CRM e para editar este cadastro"`: usuário que edita a ficha mas não tem CRM (`permite('crm')` = Administrador, Diretores, Comercial) — Topografia, Projetos, Pós-protocolo, Jurídico, Financeiro, Atendimentos — muda "Status do cliente" de uma ficha com cartão. O campo fica habilitado para qualquer um que edite a ficha (`AbaCadastro.jsx:145`, `dis` genérico). **NÃO coberta** [CL].
- `P0001 "Ficha comercial indisponível para sincronizar o status"`: cartão arquivado. Hoje 0 cartões de cliente arquivados → latente.

---

## 3. Explicação dos códigos vistos em produção

| Código visto | O que é | Por que não sai | Certeza |
|---|---|---|---|
| `bloqueado_validacao/processos/23514` (8 + 1) | Seção 2: status antigo da ficha espelhado no cartão do CRM. Os 6 erros 23514 dos logs de hoje são todos dessa CHECK. | Recusa comprovada, payload congelado, sem retomada automática. | [C] |
| `bloqueado_validacao/processos/SVINC` (3) | Apelido de 5 letras de `CLIENTE_SEM_VINCULO_CANONICO` (`diagnostico-sincronizacao.js:9`). **Recusa local, nada foi enviado.** Lançado em `complementos()` (`dados-compartilhados.js:710-711`), `validarVinculoMoradoresDoEnvio` (:658-670), `prepararItem` (`diario-compartilhado.js:124-126`) e `limitarOperacoesRetomada`. Significa: a ficha editada não tem, no servidor, vínculo único e íntegro `integracao_moradores.referencia_tabela='fin_receb_clientes'` + `referencia_id` → cliente existente. | A fila reavalia **uma vez** (`vinculoCanonicoReavaliado`) e só no escopo estreito de `escopoRetomadaVinculo` (ficha + auditoria; sem mudança de município, remessa, código, docs, campo). Depois fica parado para sempre: o defeito é do dado no servidor e nenhuma tela o conserta. No banco hoje: **23 fichas sem vínculo canônico, 20 com vínculo para cliente inexistente, 1 `referencia_id` duplicado**, 121 clientes sem ficha, 16 fichas com id diferente do cliente. Toda edição numa delas vira SVINC. | [C] mecanismo e contagens; [H] que os 3 itens sejam dessas fichas |
| `bloqueado_validacao/processos/OUTRO` (2) | `OUTRO` é o que sobra quando o código não tem 5 caracteres nem está na lista aceita pelo validador do servidor (`diagnostico-sincronizacao.js:6-10`). Em `processos` com `bloqueado_validacao`, os candidatos são todos **locais** (status 422 na preparação): `INTENCAO_SEM_OPERACOES` (preparação não gerou operação), `CADASTRO_LOCAL_SEM_VINCULO` (`requireUuid`, `dados-compartilhados.js:546`), `MUNICIPIO_NAO_ENCONTRADO` (:518), `EDICAO_LOCAL_INVALIDA` (:446). | Categoria `validacao` → `MAX_SAFE_INTEGER`. O diagnóstico remoto apaga a distinção, então não dá para saber qual sem o aparelho. | [CL] candidatos; [H] qual deles |
| `bloqueado_validacao/processos/P0001` (1) | `P0001` é o SQLSTATE de todo `RAISE EXCEPTION` sem `errcode`. Candidatos em `processos`: (a) "Status comercial exige permissão no CRM…" — o mais provável, pois o suporte já registrava P0001/fase envio até 25/11 e existe retomada remota feita para ele; (b) "Registro indisponível ou sem permissão: <tabela>" (RLS de UPDATE escondendo a linha); (c) "Identidade do registro não pode ser alterada"; (d) "Pedido já utilizado para outra alteração"; (e) "Gravação não autorizada ou registro ambíguo". | Só 6 padrões de P0001 têm mensagem (`diagnostico-validacao.js:68-75`); o resto é genérico. | [H] |
| `bloqueado_validacao/outros/P0001` (1) | `outros` = coleção fora da lista de módulos do diagnóstico (`diagnostico-sincronizacao.js:5`): `notificacoes`, `agendas`, `setoresMeta`… Candidatos: `integracao_validar_leitura` ("Somente a própria confirmação de leitura pode ser alterada"), `erp_agendas` (UPDATE só para gestor de calendário → "Registro indisponível…"), `create_agenda` ("Somente a administração pode criar agendas de ativos"). | Idem. | [H] |
| `bloqueado_validacao/eventos/23P01` (1) | Constraint `integracao_reserva_sem_sobreposicao`: `EXCLUDE USING gist (agenda_id WITH =, tstzrange(inicio,fim,'[)') WITH &&) WHERE (status='ativo' AND agenda_id IS NOT NULL)`. **Criação** não gera 23P01: `erp_collab_private.mutate` checa antes e levanta P0001 "O ativo já está reservado em uma das datas selecionadas". O 23P01 vem de **UPDATE direto em `erp_eventos`**: editar horário/dia/agenda de reserva existente (`App.jsx:5710` → `dados-compartilhados.js:531-536`) ou reativar evento cancelado (`App.jsx:5723`; `status='ativo'` vai no UPDATE direto). | A tela checa (`App.jsx:5691-5697`), mas contra `db.eventos` **do aparelho**. Se a outra reserva foi criada depois da última leitura (ou o aparelho estava offline), passa na tela e o banco recusa. Mensagem mapeada e clara; a saída é escolher outro horário, manualmente. | [CL] |
| `bloqueado_validacao/metas/SEM_ERRO` (1) | Item sem `erro`. Único caminho: migração de rascunho do protocolo 1 marcado como rejeitado (`fila-intencoes.js:200`, `legado.rejeitada ? 'bloqueado_validacao'`). A mensagem de erro antiga não foi trazida. | Não é elegível a nada automático (`reservar` ignora bloqueados; `recusadoComReciboConsultavel` exige `erro.rejeicaoConfirmada===false`; `elegivelReconciliacaoMetas` exclui `legado`). E `orientacaoPendencia` cai no texto final "falhas temporárias são tentadas novamente" (`estado-sincronizacao.js:171`), **que é falso para esse item**. Aparelho sem contato desde 23/11. | [CL] |

---

## 4. Inventário de regras do banco × validação na tela

Escopo: as 40 tabelas da lista de permissão de `integracao_gravar` e o que elas disparam. Cobertura: **coberta** / **parcial** / **NÃO** / **N/V** (regra existe; tela não conferida nesta auditoria).

### 4.1 `integracao_gravar` (RPC) — todas `P0001` salvo indicação

| Regra / mensagem | Quando | Tela impede? | Mensagem mapeada | Cobertura |
|---|---|---|---|---|
| "Sessão inválida" (perfil inativo) | perfil desativado com fila pendente | não | não (vira validação genérica, não `sessao`) | NÃO |
| "Lote inválido" (>1000 operações) | lote gigante | não | não | NÃO (raro) |
| "Pedido já utilizado para outra alteração" (P0001 aqui; PT409 em `integracao_consultar_pedido`) | mesmo `pedido` com `md5(operacoes)` diferente — ex.: versão nova do app altera `recuperarCamposVazios`/remapeamento de pedido já enviado | não | não | NÃO [H] |
| "Tabela não permitida", "Identificador obrigatório", "Informe exatamente a chave primária", "Alteração inválida", "Ação não permitida" | erro de programação/versão | — | não | NÃO |
| "Registro indisponível ou sem permissão: %" | linha apagada **ou** RLS de UPDATE nega | não | sim, mas diz "apagado… recrie ou descarte" | parcial (mensagem errada para permissão) |
| "Identidade do registro não pode ser alterada" | update com `id/created_by/criado_por/referencia_*` | não | sim | parcial |
| "Gravação não autorizada [ou registro ambíguo]", "Exclusão não autorizada", "Exclusão não permitida nesta tabela" | 0 linhas afetadas por RLS | não | só as de exclusão | parcial |
| `PT409` "Alterações diferentes em %…", "O registro mudou antes…", "O item já foi criado com outro valor…" | conflito de campo | conciliação automática 1× (metas/processos) | sim | coberta (fora desta frente) |
| `INSERT … ON CONFLICT (pk) DO NOTHING` | outra UNIQUE violada → **23505**; FK → **23503** | ver 4.3 | **não**: HTTP 409 → `bloqueado_conflito`, texto "compare a base original…" | NÃO |

### 4.2 Clientes: `fin_receb_clientes`, `integracao_moradores`, `integracao_complementos`

| Regra | SQLSTATE | Tela valida antes? | Mensagem | Cobertura |
|---|---|---|---|---|
| NOT NULL `nome`, `municipio_id` | 23502 | nome: `PaginaProcesso.jsx:332`; município: `requireUuid` → erro local | não (23502) | coberta |
| `dia_vencimento_check` 1..31; `numero_parcelas_check` >0 | 23514 | `condicoes-venda.js:35-39` + `recuperarCamposVazios` | sim | coberta |
| `cpf_cnpj_tamanho_check` (30/11, NOT VALID) | 23514 | ficha `PaginaProcesso.jsx:335-336`; novo cliente `ModalMorador.jsx` | sim | **parcial** — ver L3 |
| Gatilho `projetos_codigo` (`proteger_codigo`): formato `^[A-Z0-9][A-Z0-9_-]{0,63}$` | 23514 | `erroCodigoMorador` (`ModalMorador.jsx:24-25`, `PaginaProcesso.jsx:357`) | não | coberta |
| `proteger_codigo`: código único **global** | 23505 | `procurarCodigoRepetido` (`PaginaProcesso.jsx:227-231`): online, 8 s, **por município**; novo cliente: número seguinte calculado sobre os dados locais | não (vira "conflito") | **NÃO** — ver L4 |
| Gatilho `integracao_clientes_valores_contrato_restritos` (29/11) | 42501 | `AbaComercialCliente.jsx:285` (Diretoria/Comercial; app mais restrito que o banco) | genérica | coberta |
| Política restritiva `integracao_clientes_edicao_perfil_operacional` (29/11) | chega como P0001 "Registro indisponível" | `permissoes.js:39` (`editarClientes: setor ≠ consulta`); Marketing e "Diretor de Projeto" caem em consulta nos dois lados | errada | coberta para edições novas; mensagem errada |
| Gatilho `arquivamento_so_diretoria` (30/11) em moradores/complementos/municípios/núcleos/remessas | 42501 | `arquivamento.js:4,35` (`setor === 'diretoria'`) | genérica | coberta |
| Gatilho `integracao_cadastro_status` → CHECK do cartão | 23514 / P0001 | **não** | enganosa | **NÃO** — seção 2 |
| Gatilho `integracao_crm_novo_cliente` "Lead já convertido" | P0001 | fluxo de conversão por RPC | não | N/V |
| `atribuicoes_proteger` (`proteger_mutacao`), só para quem tem contrato (3 usuários): ~17 mensagens 42501 (situação, etapa, pular etapa, retrocesso sem motivo, documentos validados, remoção de documento…) e PT409 "Requisitos da etapa ainda pendentes" | 42501 / PT409 | espelho em `src/permissoes-contrato.js` / `permissoes.js` | uma genérica para todas | parcial [H] |
| `proteger_mutacao`: `ativo` de `fin_receb_clientes` muda junto com cadastro ("Situação do morador é uma ação separada") | 42501 | só contratados | genérica | N/V |
| `projetos_campos` (`proteger_campos`): lote/quadra, área, memorial, perímetro, importação | 42501; "Unidades inválidas" P0001 | `permissoes.js:63-67` | genérica | parcial [H] |
| `proteger_campos` → `validar_geografia/geometria/anel`: 25 mensagens de limites e formato | 23514 **lançado por gatilho, sem nome de constraint** | N/V | **nenhuma** (o mapa procura `check constraint "nome"`) | NÃO na mensagem; tela N/V |
| `integracao_confirmacao_nui` (só Projetos/Administrador/Diretor de Projetos) | 42501 | N/V | genérica | N/V |
| `proteger_representantes` (6 mensagens; "Somente a Diretoria exclui representantes") | P0001 | N/V | não | N/V |
| Vínculo canônico ficha↔cliente (regra do app) | local `SVINC` | não há tela de conserto | sim, sem ação possível | **NÃO** — ver L2 |

### 4.3 Estrutura: `fin_receb_municipios`, `fin_receb_remessas`, `processos_kanban*`, `integracao_nucleos/remessas/municipios`

| Regra | SQLSTATE | Tela valida antes? | Cobertura |
|---|---|---|---|
| UNIQUE `fin_receb_remessas(codigo)` — global | 23505 | `App.jsx:1784-1787`: só número repetido **no mesmo município**, sobre dados locais | **parcial** (dois aparelhos offline, ou prefixos que geram o mesmo código) |
| UNIQUE `fin_receb_municipios(lower(nome), upper(uf))` e prefixo único | 23505 | não achei conferência | N/V → provável NÃO |
| NOT NULL remessa `municipio_id`, `codigo` | 23502 | `requireUuid`; código gerado | coberta |
| `processos_kanban` etapa_atual / etapa_prefeitura / prioridade | 23514 | listas iguais (`processo-etapas.js:1`, `diagnostico-validacao.js:33`, `App.jsx:5447`) | coberta |
| `processos_kanban_historico_fluxo_check`; `observacoes_texto_check` (não vazio) | 23514 | `fluxo||'interno'`; botão desabilitado sem texto (`App.jsx:4905,4960`) | coberta |
| NOT NULL `processos_kanban(municipio, nucleo)`, `andamentos.status`, `historico.etapa_nova` | 23502 | `municipio: m?.nome||''` passa; demais N/V | N/V |
| RLS restritiva `atribuicoes_excluir` (clientes, remessas, núcleos, metas, OS) | P0001 "Exclusão não autorizada" | `acaoPermitida(...,'excluir')` | parcial [H] |
| `proteger_funil_comercial` (9 mensagens, 5 sem errcode) | P0001 / 42501 | N/V | N/V |

### 4.4 Metas: `metas`, `meta_*`, `integracao_metas`

| Regra | SQLSTATE | Tela valida antes? | Cobertura |
|---|---|---|---|
| `metas_status_check` (30/11, NOT VALID): 4 status | 23514 | o app só grava esses 4 (`App.jsx:551`, `recusas-metas.js:58,73`, `App.jsx:5344`); banco hoje: Em andamento 49, Concluído 143, Aguardando aprovação 1 | coberta |
| NOT NULL `titulo`, `semana_inicio` | 23502 | `ModalMetaERP.jsx:68,75,122` | coberta |
| `metas_associacao_tipo_check`, `metas_icone_check`, `metas_largura_card_check` | 23514 | associação mapeada em `dados-compartilhados.js:570`; ícone/largura N/V | parcial, sem mensagem |
| `meta_historico_entidade_tipo_check` | 23514 | mapeado em `:587` | coberta |
| UNIQUE `meta_setores(nome)` | 23505 | N/V | N/V |
| `proteger_identidades`: "Aprovação de meta não autorizada", "Somente a gestão ou o autor pode editar os dados da meta", "Transição de meta não autorizada", identidades imutáveis | 42501 | `recusas-metas.js:48-76`, `App.jsx:5315-5316`. O banco aceita Pós-protocolo como gerência (`gerencia()`); o app só Diretoria → app mais restrito | coberta para aprovar/recusar; edição por responsável não autor N/V |
| RLS restritivas de criar/editar/excluir (autor = `auth.uid()`, meta visível, destinatário ativo) | 42501 ou P0001 | `RESPONSAVEL_INDISPONIVEL` local (`:576`) | parcial |
| `integracao_gravar` retira `concluido_em/por` de checklist já concluído | — | — | normalização, seção 6 |

### 4.5 Calendário e chat: `erp_eventos`, `erp_agendas`, `erp_conversas`, `erp_mensagens`

| Regra | SQLSTATE | Tela valida antes? | Cobertura |
|---|---|---|---|
| EXCLUDE `integracao_reserva_sem_sobreposicao` | 23P01 | `App.jsx:5691-5697`, só com eventos locais, só a ocorrência do dia | **parcial** |
| `mutate`: "O ativo já está reservado em uma das datas selecionadas" (série recorrente), "Limite de 366 ocorrências", "A recorrência deve terminar em até dois anos", "Informe um período válido", "Recorrência inválida", "Agenda não encontrada" | P0001 | fim>início e data final (`App.jsx:5688-5689`); sobreposição só da 1ª ocorrência; limites de 2 anos/366 N/V | parcial; **sem mensagem mapeada** |
| `integracao_validar_evento`: participante inativo, reserva não pública, cor só administração | P0001 | `validarRegrasEvento` (participantes só se mudaram; cor não é passada como `anterior`) | parcial; mapeada |
| RLS UPDATE: só criador, admin ou gestor de calendário | P0001 "Registro indisponível" | `App.jsx:5680` | coberta |
| `erp_eventos` CHECKs: fim>início, título 1..200, cor hex, recorrência, status, entidade | 23514 | fim>início sim; demais N/V | parcial, **sem mensagem** |
| `erp_agendas`: nome 1..120, cor hex; criar/editar só administração | 23514 / P0001 | `PaginaCalendario.jsx:322` (`podeGerenciar`) | parcial, sem mensagem |
| `erp_conversas`/`erp_mensagens`: tipo, título, participantes, texto ≤10.000 e não vazio; ~10 mensagens P0001 de `mutate` | 23514 / P0001 | botão desabilitado sem texto; demais N/V | N/V, sem mensagem |
| `erp_collab_action`: "Você não tem acesso ao registro associado" | P0001 | N/V | sem mensagem |

### 4.6 Planos e OS: `planos_trabalho`, `etapas_plano`, `entregaveis`, `ordens_servico`

| Regra | SQLSTATE | Tela valida antes? | Cobertura |
|---|---|---|---|
| `planos_trabalho_status_check`; `etapas_plano_status_check` | 23514 | `STATUS_ETAPA_PLANO` igual ao banco (`App.jsx:561`); plano N/V | parcial, sem mensagem |
| `etapas_plano_prioridade_check` (Baixa, Normal, Alta, Urgente) | 23514 | `PRIORIDADES` do app é subconjunto (`App.jsx:563`) | coberta |
| `etapas_plano_inicio_prazo_valido` (início ≤ prazo) | 23514 | N/V | N/V, sem mensagem |
| `proteger_atualizacao_etapa_plano` / `_entregavel` ("Usuário comum pode alterar apenas status e observações"…) | P0001 | `permissoes.planos` | N/V, sem mensagem |
| NOT NULL `ordens_servico(nome, etapa_atual, municipio, estado)` | 23502 | N/V | N/V |
| `proteger_mutacao` "Autoria do plano nao pode ser transferida" | 42501 | só contratados | N/V |

### 4.7 Demais tabelas

| Tabela | Regras | Cobertura |
|---|---|---|
| `integracao_*` de complemento (arquivos, auditoria, calendario, chat, metas, planos, usuarios, notificacoes…) | CHECK `colecao` e `jsonb_typeof(dados)='object'` | coberta por construção (`destinoComplemento`); 4 mapeadas |
| `integracao_configuracoes` | CHECK de `colecao` (5 valores) e `referencia_tabela`; RLS só `can_manage_core()` | coleção nova no app sem migração seria recusada [H] |
| `integracao_notificacoes` | `integracao_validar_leitura` (P0001) | sem mensagem; candidata ao `outros/P0001` |
| `profiles` | `profiles_tipo_check`, UNIQUE email/cpf, RLS só admin | tipo mapeado; 23505 sem mensagem |
| CRM, ofícios, termos, ponto, financeiro | gravam por RPC próprias, fora da fila de intenções | fora do escopo, exceto o espelho da seção 2 |

**Totais:** cerca de 70 mensagens `P0001` e 45 `42501` distintas alcançáveis por `integracao_gravar`; o cliente reconhece 6 padrões de P0001 e dá um texto único para todo 42501. Das ~75 CHECK nomeadas do escopo, 22 têm orientação; os ~45 `23514` lançados por gatilho (geografia, código) nunca têm, porque não trazem nome de constraint.

---

## 5. Regras aplicadas em 29–30/11

| Regra | A tela impede antes? | Gravação já na fila de um aparelho offline |
|---|---|---|
| `metas_status_check` | Sim, por construção. | Sem impacto esperado: nenhum status fora da lista existia. |
| `fin_receb_clientes_cpf_cnpj_tamanho_check` | Sim na ficha e no cadastro novo. **Não** para os 22 clientes antigos fora da regra (21 ativos): como a CHECK é reavaliada em **todo UPDATE da linha**, qualquer alteração de coluna de `fin_receb_clientes` que não passe pelo formulário (condições de venda, situação ativo/inativo, troca de remessa/código) falha com 23514 falando de CPF que o usuário não tocou. | Pedido enfileirado antes da regra para um desses 22 → `bloqueado_validacao` 23514 ao sincronizar. Mensagem correta, mas quem corrige o CPF é o Financeiro. |
| `arquivamento_so_diretoria` | Sim (`podeArquivar`). | Arquivamento/restauração enfileirado por não Diretoria antes de 30/11 → 42501 → bloqueio permanente, texto genérico. Único caminho: descartar. |
| `integracao_clientes_valores_contrato_restritos` | Sim (app mais restrito). | Edição de valores enfileirada por Topografia/Projetos/Pós-protocolo/Jurídico → 42501, idem. Improvável. |
| `integracao_clientes_edicao_perfil_operacional` | Sim. | Edição enfileirada por Marketing (1 perfil ativo) ou sem tipo → **P0001 "Registro indisponível"** com orientação "recrie ou descarte" (errada). |
| `proteger_codigo` | Formato sim; unicidade parcial (L4). | Código que colidiu enquanto offline → 23505 → tela de conflito sem sentido. |

Regra geral **[CL]**: a fila **não revalida** o que já está enfileirado contra regras novas. Itens `preparar:true` recalculam a diferença na hora do envio, mas sem validador de negócio; payloads já fixados são reenviados como estão. Toda regra nova transforma o que estava offline em bloqueio manual, e cada bloqueio segura os pedidos seguintes do mesmo registro. Além disso `VITE_BUILD_ID` é fixo (`8784e27-sync-v4` em todos os aparelhos), então não dá para saber quais já rodam a versão que valida.

---

## 6. Divergências de permissão (tela libera, banco nega)

| # | Tela | Banco | Efeito | Certeza |
|---|---|---|---|---|
| P1 | "Status do cliente" habilitado para todo perfil que edita a ficha | `sincronizar_status` exige CRM + editar clientes quando a ficha tem cartão | P0001 sem mensagem | [CL] |
| P2 | Qualquer negação por `USING` de política de UPDATE | `SELECT … FOR UPDATE` filtra a linha | P0001 "Registro indisponível", orientação errada | [CL] |
| P3 | Código repetido: tela confere por município | gatilho confere em toda a base | 23505 → `bloqueado_conflito` | [CL] |
| P4 | Reserva: confere com eventos locais | EXCLUDE sobre o estado real | 23P01 (1 ocorrência) | [C] |
| P5 | Todo 42501 (≈45 mensagens) | — | um texto só, "Esta conta não tem permissão", sem dizer qual ação | [CL] |
| P6 | Usuários com contrato de atribuição (3) | `proteger_mutacao` (17 regras) + `validar_avanco/nucleo/chaves_fluxo` | 42501/PT409 se o espelho `permissoes-contrato.js` divergir; não conferido regra a regra | [H] |

Não encontrei divergência em: arquivar (Diretoria), valores de contrato, edição por perfil operacional, aprovar/recusar meta — nesses o app é igual ou mais restrito que o banco. Não há `42501` em nenhum aparelho nas evidências de hoje.

---

## 7. Normalizações do servidor que alteram o valor gravado

| Onde | O que muda | Efeito na releitura | Situação |
|---|---|---|---|
| `integracao_gravar` — `integracao_notificacoes.dados.lidaPor` | une o leitor ao conjunto atual | tratado (`igualdade-semantica.js:33`, conjunto aditivo) | provável origem de `outros/LEITURA_DIVERGENTE` em item antigo [H] |
| `integracao_gravar` — `integracao_chat.dados.lidaPor` | mantém o maior horário por usuário | N/V | — |
| `integracao_gravar` — `meta_checklist` | descarta `concluido_em/por` se já concluído | servidor guarda o primeiro autor/hora | N/V |
| `integracao_mesclar_json_seguro` | `dados` final = mescla de 3 vias, não o enviado | releitura precisa comparar só os campos editados (é o que `recortarIntencao` faz) | coberto por desenho |
| `integracao_usuarios`: `online`, `ultimaAtividade` | escritos por presença | marcados `gerado_servidor` (`igualdade-semantica.js:42-43`) | os 3 `usuarios/LEITURA_DIVERGENTE` são anteriores à regra ou de outro campo [H] |
| `sincronizar_status` (sentido CRM → ficha) | reescreve `dados.requerente.statusCRM` | edição seguinte da ficha encontra `dados` diferente → mescla | coberto |
| `proteger_codigo` | **não** reescreve: compara `upper(btrim(codigo))` mas grava o digitado (2 códigos não normalizados hoje) | sem divergência, mas a unicidade é por valor normalizado | [CL] |
| `set_etapa_plano_concluido_em` | reescreve `concluido_em` | N/V | — |
| `proteger_atualizacao_entregavel` | reescreve `concluido_em/por` | N/V | — |
| `set_updated_at` | `updated_at = now()` (o app envia `updated_at` do aparelho nos complementos, `:713`) | recibo canônico devolve o valor do banco | coberto por desenho |
| `recuperarCamposVazios` (cliente) | `0 → null` em dia/parcelas **depois** do pedido fixado | muda `md5(operacoes)` se a regra mudar entre versões → "Pedido já utilizado" | [H] |

Não há `trim`/`upper` de servidor em nome, CPF ou código.

---

## 8. Lacunas em ordem de impacto

| # | Lacuna | Cenário que gera a pendência | Correção proposta | Esf. | Risco | Cert. |
|---|---|---|---|---|---|---|
| L1 | Status do cliente da ficha oferece valores que o CRM recusa | Comercial escolhe "Cliente Ativo" numa ficha com cartão → 23514 → 9 bloqueados hoje | Seção 2: lista única + gatilho tolerante + rearme único | P | Baixo | [C] |
| L2 | Ficha sem vínculo canônico não tem conserto pela tela | Edita uma das 23 + 20 + 1 fichas com vínculo quebrado → `SVINC` eterno | Reparo no servidor (RPC da Diretoria que religa ficha↔cliente por código+remessa, ou relatório BD-C4 com ação) e **bloquear a edição na tela** com aviso, em vez de enfileirar; rearme único após o reparo | M | Médio (mexe em identidade) | [C] |
| L3 | CHECK de CPF reavaliada em todo UPDATE dos 22 clientes antigos | Comercial salva condições de venda de um deles → 23514 de CPF que não tocou | Financeiro corrige os 22 e roda `VALIDATE`; até lá, aviso na ficha e bloqueio do salvar em Comercial/Situação quando o CPF gravado é inválido | P | Baixo | [CL] |
| L4 | Código único: tela por município e com dados locais; banco global | Dois aparelhos criam cliente na mesma remessa → mesmo próximo número → o segundo vira `bloqueado_conflito/23505`. Hoje há 112 códigos repetidos (99 no mesmo município, 13 entre municípios), 225 clientes | Decidir a regra (a decisão registrada diz "por município"; o gatilho é global). Depois: reserva de número no servidor (como `integracao_oficio_reservar_numero`) ou renumeração automática do pedido recusado; classificar 23505 como validação com campo `codigo` | M | Médio | [CL] |
| L5 | Negação por RLS aparece como "registro apagado" | Perfil sem permissão de UPDATE → P0001 → "recrie ou descarte" | Em `integracao_gravar`, quando o `FOR UPDATE` não acha a linha, conferir se ela é visível por SELECT e levantar 42501 com a ação; no app, texto próprio | P | Baixo | [CL] |
| L6 | ~70 P0001 e ~45 42501 sem identidade estável | Qualquer recusa de gatilho → "a recusa P0001 não identifica a regra" | Todo `RAISE` passa a levar `DETAIL` com chave estável (`{"regra":"…","campo":"…"}`), como já faz o PT409; o cliente mapeia por chave, não por regex de texto | M | Baixo | [CL] |
| L7 | Nenhuma validação no enfileiramento nem revalidação de itens antigos | Regra nova no banco → tudo que estava offline bloqueia | Registro único de validadores puros por coleção, chamado em `diario.adicionar` (recusa antes de persistir, com campo) e em `prepararItem`; regra nova entra em duas fases (servidor tolera/normaliza → só recusa quando nenhum aparelho relata versão antiga); corrigir `VITE_BUILD_ID` | G | Médio | [CL] |
| L8 | Sem fonte única das listas e limites | `STATUS_CRM` divergiu de `ETAPAS_CRM`; `ETAPAS_PREFEITURA` existe em dois arquivos | Teste de contrato em `scripts/verificar.mjs`: extrai as CHECK das migrations (ou de um JSON gerado do catálogo) e falha se uma constante do app tiver valor fora da lista | M | Baixo | [CL] |
| L9 | Reserva validada com dados locais | Edita horário de reserva com agenda desatualizada → 23P01 | Antes de enfileirar edição de reserva, consultar o servidor quando online (como já se faz com código e documento); offline, avisar que a reserva fica "a confirmar"; cobrir todas as ocorrências da série | P | Baixo | [CL] |
| L10 | Códigos locais viram `OUTRO` no relato | Suporte não distingue 4 causas diferentes | Apelidos de 5 letras (como `SVINC`): o validador do servidor já aceita `^[0-9A-Z]{5}$`, não exige migração | P | Nenhum | [CL] |
| L11 | Item legado `bloqueado_validacao` sem erro | Rascunho antigo migrado como rejeitado → `SEM_ERRO`, texto diz que será tentado de novo | Marcar `erro.codigo='LEGAD'` na migração e dar texto próprio ("rascunho antigo recusado: revise ou descarte") | P | Nenhum | [CL] |
| L12 | Status comercial alterável por quem não tem CRM | Topografia muda o status de ficha com cartão → P0001 | Desabilitar o campo sem CRM, ou o gatilho ignorar o espelho em vez de recusar | P | Baixo | [CL] |
| L13 | 23505/23503 tratados como "conflito de edição" | Remessa com código já usado, município repetido, responsável removido | Classificar classe 23 como validação antes do teste de HTTP 409 e mapear as UNIQUE/FK conhecidas | P | Baixo | [CL] |
| L14 | `mutate` do calendário/chat (≈25 P0001) sem mensagem nem pré-checagem dos limites | Série recorrente com ocorrência futura sobreposta, ou acima de 2 anos/366 | Pré-checagem na tela; mensagens via L6 | P | Baixo | [CL] |

## 9. Limites desta auditoria

- Telas marcadas **N/V** não foram lidas; a regra do banco está inventariada, a cobertura não.
- `erp_collab_private.mutate/move_event/create_agenda/update_agenda` e `proteger_campos` foram inventariados pelas mensagens de `RAISE`, não linha a linha. As funções `erp_collab_private.*` do calendário não têm fonte neste repositório (pertencem ao banco do ERP).
- A atribuição de `P0001`, `OUTRO`, `SEM_ERRO` e `outros/P0001` a causas específicas é por eliminação no código; só o diagnóstico local do aparelho confirma.
- O mapeamento SQLSTATE → HTTP (23505/23503 → 409; 23514/23P01/P0001 → 400; 42501 → 403) é o padrão do PostgREST; não foi exercitado.
- O que o seletor "Não definido" grava (vazio ou ausência da chave) não foi conferido.
