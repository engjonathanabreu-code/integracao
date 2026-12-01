// PEND-09 (tela): "Corrigir e reenviar".
// Antes: na revisão de uma recusa de validação a ação em destaque era
// "Confirmar retomada", que reenvia o mesmo valor que o servidor recusou.
// Agora: quando a recusa é de um registro só e esse registro tem formulário,
// a ação principal abre o registro no formulário normal. Salvar a correção cria
// a edição nova, e a composição (composicao-intencoes.js, na passagem do
// diário) junta as duas num pedido novo, consulta o pedido recusado e envia;
// a pendência fecha sem descartar nada. A tela não chama nada da fila.
import {registroUnico,provaParaCompor,composicoesPendentes} from './composicao-intencoes.js';
import {gravacoesJuntadas} from './acoes-pendencias.js';

// Onde cada coleção tem o formulário normal do registro (App.jsx, `ir`).
const ROTAS={processos:id=>({pag:'processo',id}),metas:id=>({pag:'metas',id}),eventos:id=>({pag:'calendario',id}),planos:id=>({pag:'plano',id})};

// {rota,colecao,id} do registro a corrigir, ou null quando a correção pela
// tela não fecharia a pendência: não é recusa de validação, é gravação de
// vários registros, rascunho antigo, ficha em retomada de vínculo, tem recibo,
// está em reserva, remove o registro, a coleção não tem formulário, ou é a
// pausa por versão esgotada (coluna ou função ausente: corrigir o valor não muda nada).
export function correcaoPelaTela(item,agora=Date.now()){
 if(item?.estado!=='bloqueado_validacao'||item.erro?.categoria!=='validacao'||item.erro.versaoEsgotada||!provaParaCompor(item,agora))return null;
 const recurso=registroUnico(item);
 if(!recurso)return null;
 const [colecao,id]=JSON.parse(recurso);
 const edicao=item.original.intencao.edicoes.find(e=>e.colecao===colecao&&e.id===id);
 const rota=edicao?.depois?.existe===true?ROTAS[colecao]?.(id):null;
 return rota?{rota,colecao,id}:null;
}

// A correção deste registro já está guardada atrás da recusa: a passagem
// seguinte com internet compõe as duas, sem salvar de novo.
export const correcaoJaGuardada=(item,itens,agora=Date.now())=>
 !!item&&composicoesPendentes(itens,agora).some(p=>p.membros.some(m=>m.id===item.id));

export const TEXTO_CORRIGIR='O servidor recusou o valor salvo. Use “Corrigir e reenviar” para abrir o registro, ajustar o campo e salvar de novo: a correção é juntada a esta alteração num pedido novo, enviada com internet, e esta pendência fecha sozinha. Nada é descartado.';
export const TEXTO_RETOMAR_MESMO='“Confirmar retomada” reenvia exatamente o valor recusado. Use só se o problema já foi resolvido no servidor.';
export const TEXTO_JA_GUARDADA='A correção deste registro já está guardada neste aparelho. Ela será juntada a esta alteração e enviada na próxima passagem com internet; não é preciso salvar de novo.';

// Descartar o pedido composto descarta todas as gravações que ele juntou
// (fase1-pend09-composicao.md): a confirmação diz isso antes. PEND-12 (tela):
// o pedido novo da junção automática ou da revisão não leva original.compoe;
// com a fila inteira (`itens`, encerrados incluídos) a contagem segue a cadeia
// original.substitui até o pedido composto (gravacoesJuntadas).
export function textoDescartarRecusa(item,itens=[]){
 const n=gravacoesJuntadas(item,itens);
 return n>1?`Descartar esta alteração recusada e manter os valores compartilhados? Ela junta ${n} gravações deste registro, feitas antes e depois da recusa: todas serão descartadas. Os originais ficarão arquivados no histórico local e na cópia completa de recuperação.`
  :'Descartar somente esta alteração recusada e manter os valores compartilhados? O original ficará arquivado no histórico local.';
}
