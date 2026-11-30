// Progresso da ficha do cliente (aba Cadastro), a partir do histórico de uso.
// Regras puras: a tela decide o que mostrar; nada aqui grava dados.
import {pendenciasQualificacao} from './documentos-bloqueio.js';
import {preenchido} from './requisitos-moradores.js';

// USO-C6 — nos cadastros novos, Social e Imóvel quase nunca são preenchidos e
// ocupavam a ficha inteira. Essas duas seções ficam recolhidas enquanto não têm dado;
// quem precisa abre com um toque. Seção com dado, com campo apontado pelo Salvar ou
// com sugestão da IA nunca fica recolhida.
export const SECOES_RECOLHIVEIS = ['social', 'imovel'];
export function secaoSemDados(rascunho, secao, defs = []) {
 if (!SECOES_RECOLHIVEIS.includes(secao)) return false;
 if (Object.values(rascunho?.[secao] || {}).some(preenchido)) return false;
 return !(defs || []).filter(d => d?.ativo && d.secao === secao).some(d => preenchido(rascunho?.extras?.[d.id]));
}
export function secaoRecolhida({rascunho, secao, defs = [], abertas = [], destacados = []}) {
 if (abertas.includes(secao)) return false;
 if ((destacados || []).some(k => String(k).startsWith(`${secao}.`))) return false;
 return secaoSemDados(rascunho, secao, defs);
}

// Indicador de ficha completa: a régua é a mesma que libera contrato, procuração e
// distrato (pendenciasQualificacao), para a ficha não dizer "completa" e o contrato
// continuar bloqueado.
export function progressoFichaContrato(ficha, referencia) {
 const faltando = pendenciasQualificacao(ficha, referencia);
 return {completa: faltando.length === 0, faltando};
}

// USO-C7 — CEP faltava em 62% dos cadastros novos. Quando o núcleo do cliente tem
// CEP e o endereço ainda não tem, a ficha oferece usar o do núcleo (nunca preenche
// sozinha: residência e imóvel podem ter CEPs diferentes).
const digitos = v => String(v ?? '').replace(/\D/g, '');
export function cepDoNucleo(nucleo, endereco) {
 const cep = digitos(nucleo?.endereco?.cep);
 if (cep.length !== 8 || digitos(endereco?.cep)) return '';
 return `${cep.slice(0, 5)}-${cep.slice(5)}`;
}
