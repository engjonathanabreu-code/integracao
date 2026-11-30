# Evidências de produção — pendências de sincronização do Integração (30/11/2026, ~14h UTC)

Fonte: banco Supabase `ycdsyilyvaxslkwbkxyo`, só leitura. Sem dados pessoais.

## 1. Resumo que os aparelhos reportam agora (public.integracao_sincronizacao_dispositivos)

37 instalações, 16 usuários. 12 instalações (9 usuários) com pendência. 18 com contato nas últimas 24 h.
Todas reportam versão `8784e27-sync-v4` (VITE_BUILD_ID fixo; não identifica o build real).

Por aparelho (usuário anonimizado / perfil / último contato / resumo estado/modulo/codigo=quantidade):

- c24020 Comercial, 30/11 14:02: bloqueado_validacao/processos/P0001=1 | pendente_local/processos/SEM_ERRO=24 | bloqueado_validacao/processos/23514=8
- 4c6e69 Comercial, 30/11 14:02: bloqueado_validacao/processos/SVINC=3 | pendente_local/processos/SEM_ERRO=8
- ba02df Diretor de Projetos, 30/11 14:01: bloqueado_conflito/metas/PT409=1 | pendente_local/metas/SEM_ERRO=7 | pendente_local/outros/SEM_ERRO=3
- 9c39e0 Comercial, 30/11 14:01: bloqueado_validacao/processos/23514=1
- e05140 Comercial, 30/11 14:01: bloqueado_validacao/processos/OUTRO=2 | pendente_local/processos/SEM_ERRO=4
- ed1665 Pós-protocolo, 30/11 13:55: confirmado_aguardando_leitura/usuarios/LEITURA_DIVERGENTE=2 | confirmado_aguardando_leitura/outros/LEITURA_DIVERGENTE=1
- ed1665 Pós-protocolo (outro aparelho), 30/11 12:20: bloqueado_validacao/outros/P0001=1 | bloqueado_validacao/eventos/23P01=1
- 0cf33e Jurídico, 26/11: confirmado_aguardando_leitura/usuarios/LEITURA_DIVERGENTE=1
- ba02df Diretor de Projetos (outro aparelho), 23/11: bloqueado_validacao/metas/SEM_ERRO=1 | pendente_local/remessas/SEM_ERRO=1
- 5c0567 Topografia, 22/11 (sem contato desde então): bloqueado_conflito/arquivos/PT409=1 | pendente_local/arquivos/SEM_ERRO=158
- 4ff646 Topografia, 21/11 (sem contato): bloqueado_conflito/arquivos/PT409=1 | pendente_local/arquivos/SEM_ERRO=134
- 5c0567 Topografia (outro aparelho), 19/11: bloqueado_conflito/arquivos/PT409=1 | pendente_local/arquivos/SEM_ERRO=1
- 4ff646 Topografia (outro aparelho), 19/11: confirmado_aguardando_leitura/arquivos/TRANSPORTE=1 | pendente_local/arquivos/SEM_ERRO=2

Padrão: quase todo aparelho com pendência tem 1 a 9 itens bloqueados e muitos `pendente_local` atrás deles.

## 2. Diagnósticos remotos já feitos (integracao_suporte_privado.solicitacoes, até 25/11), 153 itens

Campo `espera` dos itens:
- pendente_local com espera=`pedido_anterior`: 85 itens em 4 aparelhos (esperando um pedido anterior).
- pendente_local com espera=`dependencia`: 30 itens.
- confirmado_aguardando_leitura / LEITURA_DIVERGENTE, espera=`retomada_manual`, fase=releitura: 13 itens em 5 aparelhos.
- bloqueado_conflito PT409 (fase envio ou preparacao), espera=`revisao`.
- bloqueado_validacao 23514 (fase preparacao) e P0001 (fase envio), espera=`revisao`.
- resultado_desconhecido / TRANSPORTE, espera=`retomada_manual`.

## 3. Erros nos logs do Postgres nas últimas 24 h

- 256× `Instalação indisponível` (42501), contínuo. Vem de integracao_suporte_privado (migration 20261112202826_suporte_remoto_exclusivo.sql, linhas ~202, 229, 243). Config do suporte: habilitado, intervalo 60 s.
- 6× `new row for relation "integracao_crm_cards" violates check constraint "integracao_crm_cards_status_check"` (23514), entre 11:23 e 13:52 de hoje.
  - A check aceita só: 'Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'.
  - src/AbaCadastro.jsx:16 oferece na ficha: `STATUS_CRM = [...ETAPAS_CRM, "Novo", "Contato feito", "Proposta enviada", "Cliente Ativo", "Perdido"]`.
  - Há espelhamento do status da ficha para o cartão do CRM (migration 20261125184230_crm_status_pelo_cadastro_autorizado.sql; função integracao_crm_privado.sincronizar_status).
  - Bate com os `bloqueado_validacao/processos/23514` de dois usuários do Comercial.
- 2× `invalid column for filter modulo` (P0001) às 13:22 de hoje (erro típico do Supabase Realtime ao assinar com filtro numa coluna; pode ter relação com a publicação/colunas de integracao_revisoes, que ganhou a coluna `registros` em 30/11).

## 4. Outros fatos do banco

- statement_timeout: authenticated 8 s, anon 3 s; lock_timeout 8 s no authenticator.
- Monitor de laços (integracao_monitor_privado): 0 alertas; 3 amostras acima do limite em 7 dias.
- integracao_envios_privado.outbox: vazio.
- integracao_revisoes: 1 linha por módulo, atualizada (versao+1) por gatilho a cada gravação em ~76 tabelas (ponto único de contenção possível).
- Regras de banco aplicadas em 30/11 que recusam gravações: metas_status_check (4 status), fin_receb_clientes_cpf_cnpj_tamanho_check (CPF 11/CNPJ 14 dígitos; 22 clientes antigos fora), gatilho arquivamento_so_diretoria, gatilho integracao_clientes_valores_contrato_restritos, política integracao_clientes_edicao_perfil_operacional.
- Situação gravada nas fichas (integracao_moradores.dados->>'situacao'): vazio=10108, Cancelado=956, Pendente=461, Ativo=23.
- Status dos cartões do CRM: Cliente novo=987, Negociação=89, Perdido=78, Cliente ativo=52, Contrato=2.

## Repositório

/home/user/integracao (app em integracao-vercel/), branch atual = main + registro de migrations. Só leitura.
Arquivos centrais da sincronização: src/fila-intencoes.js (749 linhas), src/diario-compartilhado.js (406), src/dados-compartilhados.js (935), src/use-dados-compartilhados.js (813), src/estado-sincronizacao.js (195), src/diagnostico-sincronizacao.js, src/diagnostico-validacao.js, src/anexos-metas-fila.js, src/envio-anexos.js, src/suporte-remoto-executor.js, src/tempo-real.js, src/leitura-incremental.js.
Docs: docs/correcao-sincronizacao-multiagente.md, docs/confirmacao-mutacoes.md, docs/filas-confirmacao-arquivos.md, docs/conflitos-negocio-sem-retry-20261125.md, docs/otimizacao-sincronizacao-20261123.md, docs/incidente-sincronizacao-20261111/.
