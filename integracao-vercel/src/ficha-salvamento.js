// Salvamento da ficha do cliente (aba Cadastro), a partir do histórico de uso.
// Só regras puras: a tela continua dona da gravação confirmada e da fila de intenções.
import {conciliarEdicoes} from './concorrencia.js';

// USO-C2 — o Comercial salvava a ficha seção por seção (30% dos salvamentos a menos
// de 2 minutos do anterior). A barra passa a dizer em quais seções estão as alterações
// e que um único Salvar grava todas; depois de salvar, a confirmação fica visível na ficha.
const SECAO_DO_CAMPO = {
 codigo: 'Requerente', requerente: 'Requerente', conjuge: 'Cônjuge', corequerentes: 'Outros requerentes',
 ocupantes: 'Ocupantes', endereco: 'Endereço de residência', enderecoImovel: 'Endereço do imóvel',
 imovel: 'Imóvel', remessaId: 'Imóvel', nucleoId: 'Imóvel', social: 'Social e modalidade', extras: 'Campos adicionais',
};
export function secoesAlteradas(caminhos) {
 return [...new Set((caminhos || []).map(k => SECAO_DO_CAMPO[String(k).split('.')[0]] || 'Outros dados'))];
}
const lista = itens => itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`;
export function textoBarraCadastro(caminhos) {
 const n = (caminhos || []).length, secoes = secoesAlteradas(caminhos);
 const qtd = `${n} ${n === 1 ? 'alteração não salva' : 'alterações não salvas'}`;
 if (!secoes.length) return `${qtd} no cadastro`;
 return `${qtd} em ${lista(secoes)}. Um único Salvar grava todas as seções.`;
}
const hora = data => {
 const d = new Date(data);
 return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
};
export function textoCadastroSalvo(salvo) {
 if (!salvo?.data) return '';
 const h = hora(salvo.data);
 return `${salvo.automatico ? 'Salvo automaticamente' : 'Todas as seções salvas'}${h ? ` às ${h}` : ''}. Gravação confirmada.`;
}

// USO-C1 — 70% dos cadastros novos eram editados de novo em menos de 10 minutos:
// o cliente era salvo incompleto e a ficha era completada aos poucos. A ficha do
// cliente recém-cadastrado abre em "continuar preenchendo": cada pausa na digitação
// grava sozinha, pelo mesmo Salvar (gravação confirmada, intenção na fila).
export const ESPERA_SALVAMENTO_AUTOMATICO_MS = 4000;
// Salvamento automático só parte com alterações, sem pedido em andamento ou pendente,
// e não repete o mesmo rascunho que já foi recusado (dado inválido, conflito, falha).
export function podeSalvarSozinho({ligado, sujo, pendente, enviando, recusado, assinatura}) {
 return !!ligado && !!sujo && !pendente && !enviando && recusado !== assinatura;
}
// Durante o salvamento automático a ficha continua editável. Ao confirmar, o rascunho
// passa a ser o salvo mais o que foi digitado depois do envio; sem isso, o que a pessoa
// escreveu durante a confirmação seria apagado ou desfaria mudanças de outra pessoa.
export function rascunhoAposSalvar(enviado, atual, salvo) {
 if (!salvo) return atual;
 if (!enviado || !atual || JSON.stringify(atual) === JSON.stringify(enviado)) return salvo;
 const {dados, conflitos} = conciliarEdicoes(enviado, atual, salvo);
 return conflitos.length ? atual : dados;
}
