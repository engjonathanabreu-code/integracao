// Permissões das rotas de IA conferidas no servidor, a partir do perfil do ERP (ativo, tipo, setor).
// Espelham as regras da tela: a rota não confia no que o navegador decidiu.
import { setorDoPerfilERP, SETOR_POR_TIPO_PERFIL } from './permissoes.js';

export const setorDoPerfilIA = perfil => setorDoPerfilERP(perfil || {}, SETOR_POR_TIPO_PERFIL);
const ativo = perfil => perfil?.ativo === true;
// IA-C7: o Leitor de Matrículas aparece para quem tem perm.prf (Diretoria ou Projeto).
export const podeLerMatriculaIA = perfil => ativo(perfil) && ['diretoria', 'projeto'].includes(setorDoPerfilIA(perfil));
// IA-M6: análise de documento do cliente é para quem altera clientes (perm.editarClientes: setor diferente de Consulta).
export const podeAnalisarDocumentosClienteIA = perfil => ativo(perfil) && setorDoPerfilIA(perfil) !== 'consulta';
