// Regras puras de interação das telas (onda 2 do pente fino de Interface).
// Nada aqui lê ou grava dados: só decide o que a tela mostra ou pergunta.

/* ---------- Barra geral de Metas: só o que funciona na visão aberta ---------- */
// semana: navegação de semana (só a visão atual usa a semana escolhida).
// filtros: busca por título, filtro de setor e Condensado/Detalhado, que valem
// para os cartões da visão atual, de Metas Ativas e das Ordens de Serviço.
// Planejamento futuro, Devolutivas e Ofícios têm busca e filtros próprios.
const VISOES_COM_FILTROS = new Set(["home", "ativas", "os"]);
export function controlesBarraMetas(tela) {
  const filtros = VISOES_COM_FILTROS.has(tela);
  return { semana: tela === "home", filtros };
}

/* ---------- Planejamento futuro: excluir plano ---------- */
// Confirmação (formato do ModalConfirmar) antes de excluir um plano que ainda
// não virou meta.
export function confirmacaoExclusaoPlano(titulo) {
  const alvo = String(titulo || "").trim() || "Plano sem título";
  return { titulo: "Excluir este plano?", texto: `"${alvo}" sairá do Planejamento futuro. Metas já existentes não são alteradas.`, rotuloBotao: "Excluir plano" };
}

/* ---------- Avisos (toast): erro fica até a pessoa fechar ---------- */
// O aviso do sistema é um texto só, usado para sucesso e para erro. Para não
// mudar os avisos de sucesso, a regra é conservadora: só fica na tela, até ser
// fechado, o texto que se lê claramente como erro, recusa ou pedido de
// correção. Todo o resto continua sumindo sozinho como antes.
const ERRO_NO_INICIO = /^(não (foi|é|consegui|há como|pode|deu)|sem permissão|seu usuário não|você não tem|erro\b|falha\b|falta(m)? |informe |escolha |selecione |envie |precisa de |conecte-se|entre novamente|sessão encerrada|deixe pelo menos|somente |registro indisponível|arquivo indisponível)/i;
const ERRO_NO_TEXTO = /(não foi possível|não é possível|não (foi|foram) (aprovad|salv|enviad|gravad)|tente (de )?novo|tente novamente|sem permissão|inválid[oa]|não encontrad[oa]|não está mais (guardad|disponível)|não confirmou|não retornou|não identificou|não contém|deve ter até|\bcorrija\b|abra novamente|entre novamente|reabra o registro|a sessão( [a-z ]{0,25})? mudou)/i;
export function avisoPersistente(texto) {
  const t = String(texto ?? "").trim();
  return !!t && (ERRO_NO_INICIO.test(t) || ERRO_NO_TEXTO.test(t));
}

/* ---------- Novo morador: sair sem perder o que foi digitado ---------- */
// Confirmação (formato do ModalConfirmar) ao fechar o Novo morador, ou null
// quando não há nada a perder. Vale nos dois passos: no segundo, os dados do
// primeiro já estão preenchidos.
export function confirmacaoSaidaNovoMorador({ passo = 1, nome, telefone, cpf, documentosAnalisados = 0 } = {}) {
  const base = { titulo: "Sair sem cadastrar?", rotuloBotao: "Sair sem cadastrar" };
  if (documentosAnalisados > 0) return { ...base, texto: "O cliente não será criado e o resultado das análises será perdido." };
  const digitou = [nome, telefone, cpf].some((v) => String(v ?? "").trim());
  if (passo > 1 || digitou) return { ...base, texto: "O cliente não será criado e o que foi digitado será perdido." };
  return null;
}

/* ---------- Abas da ficha no celular: uma linha com rolagem lateral ---------- */
// Nova posição de rolagem da linha de abas para que a aba escolhida fique
// inteira à vista, ou null quando ela já está visível (nada se move).
export function posicaoRolagemAba(rolagem, listaInicio, listaLargura, abaInicio, abaLargura, folga = 8) {
  const inicio = abaInicio - listaInicio;
  if (inicio < 0) return Math.max(0, rolagem + inicio - folga);
  if (inicio + abaLargura > listaLargura) return rolagem + inicio + abaLargura - listaLargura + folga;
  return null;
}

/* ---------- Ficha: remover outro requerente ou ocupante ---------- */
// true quando a pessoa da lista tem algum dado além do que vem preenchido de
// fábrica num item novo (modelo). Identificadores não contam.
const temValor = (v) => v !== null && v !== undefined && v !== false && !(typeof v === "string" && !v.trim());
export function pessoaTemDados(item, modelo = {}) {
  const visitar = (v, m, chave) => {
    if (chave === "id") return false;
    if (Array.isArray(v)) return v.length > 0 && JSON.stringify(v) !== JSON.stringify(m ?? []);
    if (v && typeof v === "object") return Object.keys(v).some((k) => visitar(v[k], m && typeof m === "object" ? m[k] : undefined, k));
    return temValor(v) && v !== m;
  };
  return visitar(item, modelo, "");
}
// Confirmação (formato do ModalConfirmar) antes de remover a pessoa da ficha.
export function confirmacaoRemocaoPessoa(papel, nome) {
  const p = String(papel || "pessoa").trim().toLowerCase();
  const alvo = String(nome || "").trim();
  return { titulo: `Remover este ${p}?`, texto: `${alvo ? `"${alvo}"` : `O ${p}`} e todos os dados preenchidos dele sairão da ficha. A remoção só vale depois de salvar a ficha.`, rotuloBotao: `Remover ${p}` };
}
