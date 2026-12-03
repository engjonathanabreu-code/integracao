# Varredura de pendências — 03/12/2026

Fonte: relatos dos aparelhos (`integracao_sincronizacao_dispositivos`), registro do suporte remoto e logs do Postgres.
Situação às 09h20 (horário de Brasília). Só contagens e causas; nenhum dado de cliente.

| Pessoa | Itens | Causa | Encaminhamento |
|---|---|---|---|
| Josimar | 10 PT409 (processos) | Edições de 30/11 com o status antigo "Cliente Ativo" (recusadas pelo CHECK do cartão do CRM) ficaram na fila; a junção dos duplicados de 02/12 gravou "Cliente ativo" nas mesmas 10 fichas. A junção por campo vê dois valores diferentes. | Na revisão, escolher "Valor atual compartilhado" no Status (nada se perde). Fase 3, PEND-23: grafias equivalentes do status contam como o mesmo valor. |
| Pedro Zwicker | 2 bloqueados + 4 locais | Aplicativo anterior a 01/12, sem atualização; o suporte remoto recusava o aparelho ("Instalação indisponível", uma vez por minuto) porque o localStorage foi apagado e o identificador de diagnóstico mudou, com a mesma instalação e a mesma prova. | `20261203123210_suporte_reconhece_novo_diagnostico` aplicada; o aparelho voltou a contatar às 09h32. Pedir a atualização pelo Suporte remoto. Lado do aparelho (registrar de novo quando a prova não confere) segue na PEND-34. |
| Luis Muller | 3 SVINC + 8 locais (02/12 18h28) | As 3 fichas sem cadastro ligadas em 02/12. | Gravadas às 18h28 de 02/12; o outro aparelho está zerado. Confirmar no próximo relato. |
| Francine | 1 PT409 (metas) + 13 locais | Conflito de campo numa meta, conferido no aparelho antes do envio; os demais esperam. | Revisão na tela de Pendências. |
| Marcelo Magalhães | 1 (aparelho antigo) | Pedido que junta reserva e ficha. | Fase 3 (dividir e salvar o resto). Aparelho novo zerado. |
| Lorena, Marcos | releituras de usuários + 2 itens da Lorena | Setor do usuário divergente (corrigido pelo SQL da Fase 2); uma reserva sobreposta (23P01) e uma recusa P0001. | Releituras fecham ao abrir a versão atual; os 2 itens pedem revisão. |
| Altair, Ana Julia | ~300 em aparelhos de 19 a 22/11 | Pacote do Campo. | Fase 4. Não pedir limpeza. |

Outros achados:

- 4 fichas ativas sem cadastro no Financeiro desde outubro (3 da remessa ITA01-BA, 1 da LDN01). Nenhum cliente com o
  mesmo CPF ou nome; códigos livres. `20261203123216_fichas_sem_vinculo_20261203` aplicada: nenhuma ficha sem cadastro.
- "invalid column for filter modulo" (11 em 24 h, `realtime.subscription_check_filters`): nenhuma versão do Integração
  assina com esse filtro; registrar para o responsável do sistema Financeiro.
- Drive (Integração/30/11): nada novo desde 02/12 14h34. "Documentos Requerentes" tem 20 pastas de clientes para a
  avaliação da IA (Fase 3). Os dois "rascunho preservado" (101 e 110 MB) passam do limite de 10 MB do conector.
