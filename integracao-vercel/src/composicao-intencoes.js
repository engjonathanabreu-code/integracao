// PEND-09 (fila): composição da correção com a gravação recusada.
// Antes: a gravação recusada não podia ser editada. A correção feita na tela
// entrava atrás dela, na mesma unidade, e nunca era enviada; descartar a recusa
// transformava a correção em conflito.
// Agora: a edição mais nova de um registro é composta com as anteriores do
// mesmo registro que o servidor nunca aceitou, num pedido novo: base da
// primeira, resultado da última (comporEdicoes). As compostas ficam arquivadas como
// `substituido`, apontando para o pedido novo, com o original intacto.
// É a regra de coalescerArquivos (fila-intencoes.js) estendida a dados.
//
// Entra na composição (provaParaCompor) o pedido de um registro só que:
//  - nunca saiu do aparelho ('nunca_enviado': nada a consultar); ou
//  - foi recusado com prova e não tem recibo ('consulta_pedido': só é arquivado
//    depois que a consulta do pedido responde `null` explícito).
// Não entra: pedido com recibo, com resultado desconhecido, aguardando nova
// tentativa de envio, em reserva, de outro registro, rascunho antigo importado,
// ficha em retomada de vínculo, ou item de vários registros (já guardado antes
// da divisão do PEND-10, ou grupo atômico G3/G4). A cadeia é contígua: o primeiro pedido vivo do mesmo registro que
// não entra encerra a composição, e o que veio antes dele continua esperando.
//
// Regras puras; a fila aplica dentro da própria transação (fila-intencoes.js) e
// o diário obtém a prova da consulta (diario-compartilhado.js). Nada aqui envia.
import {terminal,revisaoDeRecusa} from './estado-sincronizacao.js';
import {nuncaSaiuDoAparelho} from './saidas-pendencias.js';
import {conciliarEdicoes} from './concorrencia.js';
import {igualSemantico} from './igualdade-semantica.js';
import {recursosEfetivosDaIntencao,dependenciasEfetivasDaIntencao} from './arquivos-intencoes.js';
import {referenciasIdentidades} from './aliases-tipados.js';

const lado=x=>x?.existe?x.valor:undefined;
const valor=x=>x===undefined?{existe:false}:{existe:true,valor:x};
const dado=e=>e.colecao!=='auditoria';

// Recurso do único registro que este pedido edita, ou null. Edição comum,
// preparada contra leitura nova: sem operações fixas, sem dependência
// explícita, sem ordem pedida (`apos`: o anexo de meta anda sozinho). Além do
// registro só leva linhas de auditoria, anexos e arquivos.
export function registroUnico(i){
 const o=i?.original,edicoes=o?.intencao?.edicoes;
 if(o?.preparar!==true||o.operacoes?.length||o.dependencias?.length||o.apos?.length||!Array.isArray(edicoes))return null;
 if(edicoes.some(e=>typeof e?.colecao!=='string'||typeof e.id!=='string'||!e.id||!e.antes||!e.depois))return null;
 const dados=edicoes.filter(dado);
 if(dados.length!==1)return null;
 const recurso=JSON.stringify([dados[0].colecao,dados[0].id]);
 if(o.unidade!==recurso||!Array.isArray(o.recursos)||o.recursos.some(r=>r!==recurso&&!String(r).startsWith('arquivo:')&&!String(r).startsWith('anexo-meta:')))return null;
 return recurso;
}

// A ficha sem vínculo confirmado no servidor tem retomada própria, com o
// vínculo conferido no envio (retomada-vinculo-ficha.js), e a orientação é
// conferir o cadastro antes de retomar: nunca é composta nem recebe composição.
const retomadaDeVinculo=i=>!!i.vinculoCanonicoReavaliado||!!i.vinculoFixadoReavaliado||i.erro?.codigo==='CLIENTE_SEM_VINCULO_CANONICO';
// Prova que este pedido precisa para ser composto, ou null quando não pode.
export function provaParaCompor(i,agora){
 if(!i||typeof i.estado!=='string'||terminal(i)||i.recibo||i.leaseAte>agora||!registroUnico(i)||retomadaDeVinculo(i))return null;
 if(nuncaSaiuDoAparelho(i))return 'nunca_enviado';
 return i.estado.startsWith('bloqueado_')&&i.erro?.rejeicaoConfirmada===true&&revisaoDeRecusa(i)?'consulta_pedido':null;
}

// Aplica as edições em ordem, registro a registro, pela mesma junção por campo
// da preparação (conciliarEdicoes). Quando a seguinte foi feita em cima da
// anterior (o caso comum) sai exatamente a base da primeira e o resultado da
// última. Quando a tela da seguinte não era o resultado da anterior (outra
// aba, valor mais novo do servidor, pedido descartado no meio), cada uma entra
// com a própria mudança: num campo que a anterior não mudou, a base e o valor
// são os da seguinte; num campo que a anterior mudou, a base é a dela. Se as
// duas mudam o mesmo campo para valores diferentes sem que a seguinte tenha
// partido do valor da anterior, não há composição (null).
// Edição que volta à base some do resultado.
export function comporEdicoes(listas){
 const mapa=new Map();
 for(const edicoes of listas)for(const e of edicoes){
  const chave=JSON.stringify([e.colecao,e.id]),anterior=mapa.get(chave);
  if(!anterior){mapa.set(chave,structuredClone(e));continue;}
  const juntar=(base,local,remoto)=>conciliarEdicoes(base,local,remoto,{},{colecao:e.colecao});
  const a0=lado(anterior.antes),a1=lado(anterior.depois),b0=lado(e.antes),b1=lado(e.depois);
  // A mudança da anterior sobre a tela da seguinte. Onde a tela trazia um
  // terceiro valor num campo que a anterior mudou, fica o valor da anterior.
  const sobre=juntar(a0,a1,b0).dados;
  const antes=juntar(a1,a0,sobre),depois=juntar(b0,b1,sobre);
  if(antes.conflitos.length||depois.conflitos.length)return null;
  mapa.set(chave,{...anterior,antes:valor(antes.dados),depois:valor(depois.dados)});
 }
 return [...mapa.values()].filter(e=>!igualSemantico(lado(e.antes),lado(e.depois)));
}

// Plano da composição que termina em `alvoId`, ou null quando não há o que
// compor. O alvo é a edição mais nova do registro: nunca saiu do aparelho, não
// está em revisão nem em reserva, e nenhum pedido vivo depois dele toca o
// registro. `membros` são os anteriores que entram, em ordem; `consultas`, os
// que já saíram do aparelho e exigem o `null` da consulta do pedido antes de
// qualquer arquivamento. `original` é o conteúdo do pedido novo (sem
// `protocolo`, que é da fila) e `dependencias`, o que ele passa a esperar: tudo
// o que os compostos esperavam, menos eles mesmos.
export function planoComposicao(itens,alvoId,agora){
 const lista=(Array.isArray(itens)?itens:[]).filter(i=>i?.original&&typeof i.estado==='string'),alvo=lista.find(i=>i.id===alvoId);
 if(provaParaCompor(alvo,agora)!=='nunca_enviado'||alvo.estado.startsWith('bloqueado'))return null;
 const recurso=registroUnico(alvo),vivos=lista.filter(i=>!terminal(i));
 const linha=vivos.filter(x=>x.id!==alvo.id&&(x.original.unidade===recurso||recursosEfetivosDaIntencao(x).includes(recurso))).sort((a,b)=>b.ordem-a.ordem);
 if(linha.some(x=>!(x.ordem<alvo.ordem)))return null;
 const membros=[],provas={};
 for(const x of linha){
  const prova=registroUnico(x)===recurso?provaParaCompor(x,agora):null;
  if(!prova)break;
  membros.unshift(x);provas[x.id]=prova;
 }
 if(!membros.length)return null;
 const cadeia=[...membros,alvo],ids=new Set(cadeia.map(i=>i.id));
 // Quem esperava um composto passa a esperar o pedido novo. Se o pedido novo
 // também esperasse por esse dependente (arquivo ou identidade em comum), os
 // dois ficariam presos um no outro: então não há composição.
 const porId=new Map(lista.map(i=>[i.id,i]));
 const resolver=id=>{let d=porId.get(id);const vistos=new Set();while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}return d;};
 const esperados=x=>[...dependenciasEfetivasDaIntencao(x).map(resolver),...vivos.filter(a=>a.ordem<x.ordem&&a.original.unidade===x.original.unidade)].filter(d=>d&&d.id!==x.id&&!terminal(d));
 const vistos=new Set(),pilha=cadeia.flatMap(esperados).filter(d=>!ids.has(d.id));
 while(pilha.length){
  const d=pilha.pop();
  if(vistos.has(d.id))continue;
  vistos.add(d.id);
  for(const e of esperados(d)){if(ids.has(e.id))return null;pilha.push(e);}
 }
 const edicoes=comporEdicoes(cadeia.map(i=>i.original.intencao.edicoes));
 if(!edicoes)return null;
 // De cada arquivo vale a versão mais nova, que já carrega a base da primeira
 // (agendarArquivo mantém `expected` enquanto a versão anterior não foi gravada).
 const arquivos=structuredClone(Object.assign({},...cadeia.map(i=>i.original.intencao.arquivos||{})));
 const temArquivos=Object.keys(arquivos).length>0,comRecusa=membros.some(m=>m.estado.startsWith('bloqueado'));
 // Sem recusa no caminho a composição só poupa um envio. Com arquivo ela
 // guardaria os mesmos bytes mais uma vez neste aparelho: os pedidos seguem
 // um atrás do outro, como antes.
 if(!comRecusa&&temArquivos)return null;
 const semMudanca=!edicoes.some(dado);
 // Nenhuma mudança contra a base: nada a enviar. Com arquivo, ou com registro
 // que a própria cadeia criaria (outro pedido pode citá-lo), fica como está.
 if(semMudanca&&(temArquivos||cadeia.some(i=>i.original.intencao.edicoes.some(e=>dado(e)&&!e.antes.existe))))return null;
 const original={unidade:recurso,modulo:alvo.original.modulo,dependencias:[],operacoes:[],base:{},intencao:{edicoes,arquivos},preparar:true,
  recursos:[recurso,...new Set(cadeia.flatMap(i=>i.original.recursos).filter(r=>r!==recurso))],
  referencias:referenciasIdentidades(edicoes),criadas:edicoes.filter(e=>!e.antes.existe).map(e=>e.id),compoe:cadeia.map(i=>i.id)};
 return {alvo,membros,provas,consultas:membros.filter(m=>provas[m.id]==='consulta_pedido'),comRecusa,semMudanca,original,
  dependencias:[...new Set(cadeia.flatMap(dependenciasEfetivasDaIntencao))].filter(id=>!ids.has(id)),
  // PEND-12: a nova preparação sobre a base de um pedido descartado já foi gasta por um dos compostos.
  baseDescartadaReavaliada:cadeia.some(i=>i.baseDescartadaReavaliada===true)};
}

// Composições que a passagem da fila pode fazer sozinha: as que tiram do
// caminho uma recusa. (Sem recusa, os pedidos nunca enviados seguem em ordem; a
// composição deles só é feita no enfileiramento, quando quem enfileira pede.)
export function composicoesPendentes(itens,agora){
 const lista=Array.isArray(itens)?itens:[];
 const recusados=new Set(lista.filter(i=>i?.estado?.startsWith?.('bloqueado_')&&provaParaCompor(i,agora)).map(registroUnico));
 if(!recusados.size)return [];
 return lista.filter(i=>i?.estado&&!terminal(i)&&!i.estado.startsWith('bloqueado')&&recusados.has(registroUnico(i)))
  .map(i=>planoComposicao(lista,i.id,agora)).filter(p=>p?.comRecusa);
}

// A linha de auditoria de uma gravação composta está no pedido arquivado e no
// pedido novo (a mesma coisa acontece na substituição feita pela revisão).
// Quem responde por ela é o pedido que ainda está vivo; encerrados todos, o
// mais novo.
export function pedidoDaAuditoria(itens,id){
 const com=(Array.isArray(itens)?itens:[]).filter(i=>(i?.original?.intencao?.edicoes||[]).some(e=>e?.colecao==='auditoria'&&e.id===id));
 return com.find(i=>!terminal(i))||com.at(-1)||null;
}
