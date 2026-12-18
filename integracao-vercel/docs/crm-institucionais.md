# Clientes institucionais no CRM

O botão Clientes institucionais abre negócios com prefeituras e órgãos públicos. Nome, contato, produto/serviço, valor e prazo inicial de FollowUp (1, 2 ou 4 dias corridos) são obrigatórios. A diretoria pode escolher o responsável; o comercial cadastra para si.

Os negócios usam tabelas próprias, sem vínculo ou escrita em fin_receb_clientes, integracao_moradores ou integracao_crm_cards. Permanecem exclusivamente nesta área do CRM, inclusive quando ganhos. Os indicadores do dashboard anterior continuam relativos ao funil de clientes individuais; o total de valor em negociação institucional aparece na própria área.

Status: Em negociação, Ganho ou Perdido. A perda exige resumo de 5 a 2000 caracteres. Encerrar o negócio cancela apenas o FollowUp pendente; os concluídos e a auditoria permanecem. Ao reabrir um negócio, é possível agendar um novo FollowUp na ficha. Concluir FollowUp exige confirmação, resumo e novo prazo, em operação atômica com proteção contra repetição e conflito.

RLS e operações protegidas permitem acesso ao responsável e à diretoria. Escritas diretas nas tabelas pelo navegador são bloqueadas. A versão do negócio impede sobrescrita de uma ficha desatualizada. Alterações de status, motivo e responsável ficam na auditoria.

## Correção do carregamento

O leitor genérico ordenava integracao_crm_chatwoot_resumo por id. A visão tem card_id como chave. A ordenação agora usa card_id, inclusive em páginas subsequentes. A simulação de navegador rejeita a coluna inexistente e o teste de transporte percorre duas páginas para evitar regressão.

## Verificação

Testes PostgreSQL isolados cobrem permissões, criação sem clientes, conclusão e cancelamento de FollowUp, motivo obrigatório, transferência, auditoria e concorrência. Testes de navegador em 1440 e 390 px cobrem o fluxo completo. Consultas no banco real validam a ordenação do resumo e as novas operações, com rollback dos dados de teste.

## Cards nas etapas e arquivamento de municípios (04/12/2026)

Comercial e Diretoria criam cards em Reserva, Preparação e Venda pelo botão "Novo card em …" de cada coluna: título (2 a 120 caracteres), município do fluxo que já passou pela Prospecção, etapa e detalhes (descrição do vendedor, até 2000 caracteres, opcional). O card mostra título, município e etapa; os detalhes ficam na janela Detalhes, onde podem ser editados. Mover o card entre as etapas continua no seletor "Mover para", agora também para o Comercial.

Municípios nas Nuvens ou em Prospecção podem ser arquivados na janela Detalhes, com confirmação. O arquivado sai do quadro e da contagem de quatro da Prospecção, mas o registro, a etapa e o histórico ficam (campo `arquivado` = {em, por}). A lista "Municípios arquivados" permite restaurar; na Prospecção, só se houver vaga. Nada é apagado.

Servidor: a função do gatilho `proteger_funil_comercial` passa a aceitar do Comercial exatamente essas mudanças (cards novos sem vínculos externos, carteira e detalhes dos existentes, arquivar/restaurar município) e continua recusando apagar município ou card, mudar outros campos e reescrever o histórico. Aplicada em 04/12/2026 como `supabase/migrations/20261204173735_funil_cards_comercial_e_arquivo.sql`, antes da publicação da tela; reversão em `supabase/operacoes/funil-institucional-20261204/`.

Verificação: regras do fluxo (`tests/funil-institucional.test.js`), servidor em PGlite com a mesma sequência gravada pela tela (`tests/funil-cards-comercial-sql.test.js`), tela por perfil (`tests/nuvem-comercial.test.js`) e jornada de navegador em 1440, 390 e 320 px (`tests/funil-notificacoes.browser.cjs`). Ensaio em produção como usuário Comercial (arquivar, criar card com detalhes, mover; apagar recusado), desfeito no fim.

## Arquivamento de cards em Reserva, Preparação e Venda (04/12/2026)

Comercial e Diretoria arquivam qualquer card das três etapas na janela Detalhes ("Arquivar card", com confirmação). O card arquivado sai da coluna e das contagens, mas o registro, a etapa, os detalhes e o histórico ficam (campo `arquivado` = {em, por}). A lista "Cards arquivados" mostra os cards com a etiqueta Arquivado; nos Detalhes, "Restaurar card" o devolve à mesma etapa. Enquanto arquivado, o card não muda de etapa nem de detalhes. Criar card com o mesmo título de um card arquivado do mesmo município é recusado, com aviso para restaurá-lo. Nada é apagado.

Servidor: `supabase/migrations/20261218170610_funil_cards_arquivo.sql` (aplicada em 18/12/2026; nova versão da função do gatilho `proteger_funil_comercial`) aceita do Comercial arquivar e restaurar card sem mudar outros campos na mesma gravação, e recusa mudar etapa, detalhes ou o registro de arquivamento de card arquivado. Reversão em `supabase/operacoes/funil-institucional-20261204/funil-cards-arquivo-reversao.sql`. Aplicada antes da publicação da tela, depois de ensaio em produção como Comercial, desfeito no fim.

Verificação: regras (`tests/funil-institucional.test.js`), servidor em PGlite com a sequência da tela, 12 recusas e a reversão (`tests/funil-cards-arquivo-sql.test.js`) e jornada de navegador em 1440, 390 e 320 px (`tests/funil-notificacoes.browser.cjs`).
