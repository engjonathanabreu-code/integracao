# Checklist de observações documentais
A caixa da observação gravada usava a mesma condição de **editar/excluir**: só o autor e a diretoria. O RPC existente confirma a mesma restrição. O checklist agora é uma operação separada, não uma autorização para reescrever a observação de outra pessoa. Pode marcar e desmarcar quem já tem permissão de escrita na ficha ativa e não arquivada, dentro do seu escopo. Consulta, inativo e restrições explícitas continuam bloqueados.

O RPC novo recebe ficha, observação, versão, item e estado. Ele usa o mesmo bloqueio transacional, a versão da observação e a trilha de auditoria. O banco confirma o item no registro devolvido; o navegador só mostra sucesso depois de conferir a resposta. Se houver conflito, o valor confirmado é preservado e a lista precisa ser conferida. Na escrita direta, o gatilho permite alterar apenas um `checked` sem trocar o texto, ordem, autoria ou outros dados. Nenhuma alteração na fila de sincronização.

## Ordem de liberação
1. Revisar a migration `20261206220635_documentos_observacoes_marcar_checklist.sql` e aplicar primeiro em ambiente de teste com o módulo de observações original já instalado.
2. Verificar o RPC autenticado com colaborador permitido, Consulta e cliente fora do escopo, sem usar credencial privilegiada.
3. Só depois da confirmação do backend publicar o frontend dependente desse RPC. Não há alteração de dados ao instalar a migration.
4. Para reversão, retornar primeiro ao frontend anterior (que usa o RPC de edição para o autor) e executar `supabase/operacoes/documentos-observacoes-checklist-20261206-reversao.sql`. A reversão conserva observações, marcas e histórico, e volta a restringir a escrita ao autor/diretoria. Não apagar tabelas nem regravar fichas.
