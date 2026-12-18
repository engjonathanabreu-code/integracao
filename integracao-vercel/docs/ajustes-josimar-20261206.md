# Ajustes do Comercial e Documental (06/12/2026)

## Comportamento
- CRM: o agendamento individual permanece. Em grupo, selecione os clientes e um prazo comum; a operação é interna, sem disparo de mensagem, e não substitui follow-up pendente. As confirmações são por cliente, não em lote atômico.
- Unidades: o endereço próprio é opcional e vinculado ao ID da unidade. O endereço do imóvel da ficha permanece compartilhado por padrão. Isso não altera o endereço residencial de requerente algum.
- Documentos: declaração de residência e declaração de rendimentos usam a pessoa escolhida. O valor mensal da declaração de rendimentos é o individual dessa pessoa; isso não altera o campo de renda familiar nem as regras de enquadramento REURB. Contratos já emitidos ou com condições negociadas não são regravados.
- Declaração de posse: o modelo padrão oferece quatro espaços de identificação e assinatura de testemunhas, sem preencher pessoas fictícias ou presumir exigência universal.
- Observações documentais: o checklist permite marcar um item com a mesma autorização de escrita na ficha, com conferência de versão e registro no histórico. A edição do texto, a exclusão e a restauração continuam restritas ao autor ou administrador.

## Implantação e reversão
1. Validar a migração `20261206220635_documentos_observacoes_marcar_checklist.sql` em ambiente isolado e conferir que a migração base de observações documentais já existe.
2. Quando autorizada, aplicar a migração do checklist antes de publicar o frontend. A fila de sincronização e as regras de confirmação existentes não são migradas neste trabalho. Não executar reapresentação de pendências nem escrever em fichas de produção durante o teste.
3. Para reverter, restaurar o frontend anterior primeiro; o script `supabase/operacoes/documentos-observacoes-checklist-20261206-reversao.sql` restaura a política e remove a ação nova, sem desfazer marcações confirmadas ou apagar auditoria. Os endereços opcionais são mantidos em seus registros.
4. Conferir os modelos personalizados de documentos antes da emissão. A atualização não sobrescreve modelos municipais nem documentos emitidos anteriormente.

Referências do termo: [Lei nº 13.465/2017](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13465.htm) e [Código Penal, art. 299](https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848.htm).
