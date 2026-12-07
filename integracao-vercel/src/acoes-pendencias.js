// PEND-12 (tela): toda pendência com ação. Regras puras do que a lista de
// pendências mostra e oferece para cada item; quem executa é o hook
// (use-dados-compartilhados.js) e quem decide de novo, com a prova, é a fila
// (saidas-pendencias.js, fila-intencoes.js). Nada aqui envia ou encerra.
// Textos em português simples: o que aconteceu, o que a pessoa pode fazer e o
// que acontece com o dado. O código do erro nunca é o texto principal.
import {motivoEspera,requerRevisaoFila,conciliacaoAutomaticaPendente,reenviosPorVersao,LIMITE_REENVIOS_VERSAO,pausaDeVersao,terminal,revisaoDeRecusa,orientacaoPendencia} from './estado-sincronizacao.js';
import {provaParaDescartar,provaParaArquivarComCopia,levaArquivo,DIAS_ARQUIVAR_COM_COPIA} from './saidas-pendencias.js';
import {outrasPartesSemGravar} from './divisao-intencoes.js';

// PEND-11: o conflito que ainda tem junção automática a fazer não pede nada a
// ninguém: aparece como "tentando resolver sozinho" e não conta como revisão.
export const tentandoSozinho=(i,agora=Date.now())=>!!i&&conciliacaoAutomaticaPendente(i,agora);
export const pedeRevisao=(i,agora=Date.now())=>!!i&&requerRevisaoFila(i)&&!tentandoSozinho(i,agora);

// Uma gravação nova do mesmo registro nunca passa à frente de uma recusa dele
// (liberacao-dependentes.js). Devolve a pendência que pede revisão e segura
// `item`, ou null quando ele não espera ou espera por algo que anda sozinho.
export function esperaPorRevisao(item,itens,agora=Date.now()){
 const lista=Array.isArray(itens)?itens:[];
 if(!item||terminal(item)||pedeRevisao(item,agora))return null;
 const raizId=motivoEspera(item,lista,agora)?.causaRaiz?.itemId;
 const raiz=raizId&&lista.find(i=>i.id===raizId);
 return raiz&&pedeRevisao(raiz,agora)?raiz:null;
}
// Texto mostrado no formulário quando o Salvar fica atrás dessa pendência.
export function mensagemEsperaRevisao(raiz){
 return 'Há uma alteração anterior neste aparelho aguardando revisão. Esta nova alteração está guardada e só será enviada depois que a anterior for resolvida.';
}

// PEND-09: o reenvio a cada build novo do aplicativo tem teto; depois dele só
// a tela resolve, e a tela diz isso.
export const reenviosEsgotados=i=>i?.estado==='bloqueado_validacao'&&!i.recibo&&reenviosPorVersao(i)>=LIMITE_REENVIOS_VERSAO;
export const TEXTO_REENVIOS_ESGOTADOS=`O sistema já reenviou esta alteração sozinho em ${LIMITE_REENVIOS_VERSAO} atualizações do aplicativo, e o servidor recusou todas. Não haverá novas tentativas automáticas: corrija o registro ou descarte esta alteração. Até lá ela continua guardada neste aparelho.`;
export const TEXTO_TENTANDO_SOZINHO='Outra pessoa alterou este registro enquanto a sua alteração era enviada. Nada foi gravado por cima. O sistema está juntando as duas alterações sozinho, sem perder nenhuma; nenhuma ação é necessária agora. Só se as duas mexeram no mesmo campo esta pendência vai pedir que você escolha o valor.';

// Por que um item aberto ainda não tem saída pela fila (descartar ou arquivar).
// A ordem é a da fila: com recibo, em reserva, com arquivo; o resto é pedido
// que saiu do aparelho e cujo resultado ainda está sendo resolvido.
export function motivoSemSaida(i,agora=Date.now()){
 if(!i||terminal(i)||['persistencia_falhou','legado_revisao'].includes(i.estado))return null;
 if(provaParaDescartar(i,agora)||provaParaArquivarComCopia(i,agora))return null;
 if(i.recibo)return 'gravado';
 if(i.leaseAte>agora)return 'em_reserva';
 if(levaArquivo(i))return 'leva_arquivo';
 return 'resultado_desconhecido';
}
const DIA_MS=86400000;
export function textoSemSaida(motivo,i,agora=Date.now()){
 if(motivo==='gravado')return 'Esta alteração já foi gravada no servidor (há recibo). O sistema só confere a leitura, sem reenviar nada; por isso ela não pode ser descartada. Nenhuma ação é necessária. Se quiser guardar o conteúdo, baixe uma cópia.';
 if(motivo==='em_reserva')return 'Outra aba ou janela deste aparelho está enviando esta alteração agora. Aguarde: se a outra aba for fechada, a alteração volta para esta lista sozinha em instantes. Nada se perde.';
 if(motivo==='leva_arquivo')return 'Esta alteração leva um arquivo (foto, documento, anexo ou pacote de trabalho offline). Para não tirar da tela trabalho que ainda não chegou ao servidor, ela não pode ser descartada nem arquivada por aqui. Ela continua guardada neste aparelho; baixe uma cópia para ter o conteúdo em mãos.';
 if(motivo==='resultado_desconhecido'){
  const faltam=Number.isFinite(i?.criadoEm)?Math.max(1,Math.ceil((i.criadoEm+DIAS_ARQUIVAR_COM_COPIA*DIA_MS-agora)/DIA_MS)):null;
  return 'Esta alteração saiu deste aparelho, mas a resposta do servidor ainda não foi confirmada. O sistema consulta o pedido antes de qualquer reenvio, para não gravar duas vezes; por isso ela não pode ser descartada agora. Ela continua guardada neste aparelho.'+
   (faltam?` Se continuar parada, a opção “Arquivar com cópia” aparece em ${faltam===1?'1 dia':faltam+' dias'}.`:'');
 }
 return '';
}

// A contagem de gravações que um pedido junta: a do pedido composto
// (original.compoe) ou, para o pedido novo criado pela junção automática ou
// pela revisão, a do pedido que ele substitui, seguindo a cadeia. `itens` é a
// fila inteira (com os encerrados), porque o substituído já está encerrado.
export function gravacoesJuntadas(item,itens=[]){
 const porId=new Map((itens||[]).map(i=>[i.id,i])),vistos=new Set();
 for(let atual=item;atual&&!vistos.has(atual.id);atual=porId.get(atual.original?.substitui)){
  vistos.add(atual.id);
  if(Array.isArray(atual.original?.compoe)&&atual.original.compoe.length)return atual.original.compoe.length;
  if(!atual.original?.substitui)break;
 }
 return 1;
}

const textoDescarteNuncaEnviado='Descartar esta alteração? Ela nunca saiu deste aparelho, então nada foi gravado no servidor. O registro volta a mostrar o valor compartilhado; o original fica arquivado no histórico local e na cópia completa de recuperação.';
const consulta=' Antes, o sistema consulta o servidor para confirmar que nada foi gravado; sem essa confirmação, nada é descartado.';
export function textoConfirmarDescarte(i,prova,itens=[]){
 if(prova==='nunca_enviado')return textoDescarteNuncaEnviado;
 const n=gravacoesJuntadas(i,itens);
 return (n>1?`Descartar esta alteração e manter os valores compartilhados? Ela junta ${n} gravações deste registro: todas serão descartadas. Os originais ficarão arquivados no histórico local e na cópia completa de recuperação.`
  :'Descartar esta alteração e manter os valores compartilhados? O original ficará arquivado no histórico local e na cópia completa de recuperação.')+consulta;
}
export function textoConfirmarArquivar(i,prova){
 return `Arquivar esta pendência, parada há ${DIAS_ARQUIVAR_COM_COPIA} dias ou mais? Primeiro a cópia completa de recuperação é baixada`+
  (prova==='consulta_pedido'?'; depois o sistema consulta o servidor para confirmar que nada foi gravado (sem essa confirmação, nada é arquivado)':'')+
  '. Só então a pendência sai da lista, sem enviar nada. O original continua no histórico local.';
}
export const TEXTO_DISPENSAR_LEGADO='Baixar o original deste rascunho antigo e tirar o aviso da lista? O original continua guardado neste aparelho e na cópia; nada é enviado.';

// As ações de um item, na ordem em que aparecem. `raiz` é o item que ele
// espera (dependente); `corrigir` diz se "Corrigir e reenviar" cabe (a regra
// está em correcao-pendencia.js e depende de haver formulário na tela).
//  tipo: corrigir | revisar | enviar | descartar | arquivar | dispensar_legado | baixar
export function acoesPendencia(i,{itens=[],agora=Date.now(),raiz=null,corrigir=false,atrasada=false}={}){
 const acoes=[],add=(tipo,rotulo,extra={})=>acoes.push({tipo,rotulo,...extra});
 if(!i||terminal(i))return acoes;
 const sozinho=tentandoSozinho(i,agora),descarte=provaParaDescartar(i,agora),arquivar=provaParaArquivarComCopia(i,agora);
 if(corrigir&&!raiz)add('corrigir','Corrigir e reenviar',{principal:true});
 // A revisão abre a prévia: não para quem só espera outro item, nem para quem
 // se resolve sozinho (atraso de rede, junção automática).
 if(!raiz&&!atrasada&&!sozinho)add('revisar','Revisar esta alteração');
 // Pedido livre, nunca enviado e fora de pausa: pode sair agora mesmo.
 if(!raiz&&i.estado==='pendente_local'&&!i.erro&&!(i.leaseAte>agora)&&!pausaDeVersao(i)&&!(i.proximaTentativa>agora))add('enviar','Enviar agora');
 if(descarte&&!sozinho)add('descartar',raiz?'Descartar esta alteração':'Descartar sem enviar',{prova:descarte,confirmar:textoConfirmarDescarte(i,descarte,itens)});
 if(arquivar&&!sozinho)add('arquivar','Arquivar com cópia',{prova:arquivar,confirmar:textoConfirmarArquivar(i,arquivar)});
 if(i.estado==='legado_revisao')add('dispensar_legado','Baixar original e dispensar aviso',{confirmar:TEXTO_DISPENSAR_LEGADO});
 add('baixar','Baixar cópia');
 return acoes;
}

// O texto do item além da orientação de sempre (estado-sincronizacao.js).
export function situacaoPendencia(i,{agora=Date.now()}={}){
 if(tentandoSozinho(i,agora))return TEXTO_TENTANDO_SOZINHO;
 const partes=[];
 if(reenviosEsgotados(i))partes.push(TEXTO_REENVIOS_ESGOTADOS);
 const motivo=motivoSemSaida(i,agora);
 if(motivo)partes.push(textoSemSaida(motivo,i,agora));
 return partes.join(' ');
}

// Recusas iguais: mesmo módulo, mesmo código, mesma categoria e mesma regra (ou
// restrição) conhecida, comprovadas pelo servidor e com descarte possível.
// Recusa sem regra nem restrição identificada (P0001 genérico, 23503, 23505,
// 42501, restrição fora da lista) não tem causa comum comprovada e fica fora
// do lote. Grupos de duas ou mais recebem uma ação em lote, com a contagem e
// a cópia baixada antes.
export function gruposRecusasIguais(pendencias,{agora=Date.now(),itens=pendencias}={}){
 const grupos=new Map();
 for(const i of pendencias||[]){
  if(i?.estado!=='bloqueado_validacao'||!revisaoDeRecusa(i)||i.recibo||!i.erro?.codigo||!provaParaDescartar(i,agora))continue;
  const regra=i.erro.regra||i.erro.restricao||null;if(!regra)continue;
  const chave=JSON.stringify([i.original?.modulo||'',i.erro.codigo,i.erro.categoria||null,regra]);
  if(!grupos.has(chave))grupos.set(chave,{chave,modulo:i.original?.modulo||'alteração',codigo:i.erro.codigo,regra,itens:[]});
  grupos.get(chave).itens.push(i);
 }
 return [...grupos.values()].filter(g=>g.itens.length>1).map(g=>{
  const n=g.itens.length,gravacoes=g.itens.reduce((s,i)=>s+gravacoesJuntadas(i,itens),0);
  return {...g,ids:g.itens.map(i=>i.id),
   titulo:`${n} alterações de ${g.modulo} recusadas pelo mesmo motivo`,
   motivo:orientacaoPendencia(g.itens[0]),
   rotulo:`Descartar as ${n} sem enviar`,
   confirmar:`Descartar as ${n} alterações de ${g.modulo} recusadas pelo mesmo motivo`+(gravacoes>n?` (elas juntam ${gravacoes} gravações)`:'')+
    '? Primeiro a cópia completa de recuperação é baixada. Depois, para cada uma, o sistema consulta o servidor para confirmar que nada foi gravado; a que não puder ser confirmada fica na lista. Os originais continuam no histórico local.'};
 });
}

// Composição sem mudança (PEND-09): a correção deixou o registro como estava
// antes da alteração recusada, então a fila encerrou tudo sem enviar
// (decisao composicao_sem_mudanca, e as gravações juntadas em decisao.compoe).
// As linhas de auditoria desses pedidos são as operações dos formulários que
// esperam confirmação: a espera termina dizendo que não havia nada a enviar.
// Gravação dividida (PEND-10): só quando as outras partes dela também
// terminaram sem gravar; se alguma segue ou gravou, a espera continua.
export function auditoriasSemEnvio(itens){
 const lista=Array.isArray(itens)?itens:[],porId=new Map(lista.map(i=>[i?.id,i])),ids=new Set();
 for(const alvo of lista){
  if(alvo?.estado!=='dispensado'||alvo.decisao?.tipo!=='composicao_sem_mudanca')continue;
  for(const i of [alvo,...(alvo.decisao.compoe||[]).map(id=>porId.get(id))]){
   if(!outrasPartesSemGravar(i,lista))continue;
   for(const e of i?.original?.intencao?.edicoes||[])if(e?.colecao==='auditoria'&&e.id)ids.add(e.id);
  }
 }
 return [...ids];
}
export const TEXTO_NADA_A_ENVIAR='Nada a enviar: a correção deixou o registro como estava antes da alteração recusada. A alteração recusada foi encerrada sem enviar nada ao servidor; o original continua no histórico local.';
