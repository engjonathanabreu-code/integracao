// PEND-18: número do cliente reservado no servidor.
//
// Antes: o próximo número do cliente vinha só dos dados do aparelho. Dois aparelhos
// cadastrando na mesma remessa calculavam o mesmo número; o servidor recusava o segundo
// (23505, "Este código já pertence a outro morador") e o cadastro ficava parado em
// Pendências até alguém trocar o código à mão.
//
// Agora:
// - com internet, o Novo cliente reserva o número antes de gravar
//   (public.integracao_cliente_reservar_numero, SQL preparado em
//   supabase/operacoes/pendencias-20261130/20261202060000_codigo_cliente_reserva.sql);
// - sem internet (ou sem resposta em 8 s, ou sem a função no banco), segue o número
//   calculado no aparelho, como antes. Se o servidor recusar esse cadastro por código
//   repetido, o aplicativo renumera sozinho, uma vez: reserva um número e grava a troca
//   do código na ficha; a composição da Fase 1 (composicao-intencoes.js) junta essa troca
//   com a gravação recusada num pedido novo. Nada da pendência gravada é alterado: a
//   troca é uma gravação nova, como a do "Corrigir e reenviar".
//
// Por que renumerar a recusa, e não número provisório trocado na gravação: o número
// definitivo na gravação exigiria o servidor reescrever o código que o aparelho enviou
// (a releitura veria outro código e a repetição do mesmo pedido conflitaria consigo
// mesma) ou o aparelho alterar o pedido já guardado. A renumeração reaproveita o caminho
// que já existe para corrigir uma recusa, sem mudar o que a fila garante.
//
// Funções puras; quem chama injeta a chamada ao servidor (`chamar`).
import {normalizarCodigoMorador} from './codigo-morador.js';
import {correcaoPelaTela} from './correcao-pendencia.js';
import {composicoesPendentes} from './composicao-intencoes.js';

export const RPC_RESERVA_CODIGO_CLIENTE='rpc/integracao_cliente_reservar_numero';
export const TEMPO_RESERVA_CODIGO_MS=8000;
export const REGRA_CODIGO_REPETIDO='codigo_cliente_repetido';
export const ACAO_RENUMERACAO='Código do cliente renumerado';

// Chamada ao servidor, a partir da `requisicao` de dados-compartilhados.js.
export const chamadaReservaCodigo=requisicao=>corpo=>requisicao(RPC_RESERVA_CODIGO_CLIENTE,{method:'POST',body:JSON.stringify(corpo)});

// Prefixo e largura com que o aplicativo monta o código (codigoCliente, App.jsx):
// ABC01_ + número com zeros à esquerda até 3 dígitos. Lidos do próprio montador, para o
// servidor montar exatamente o mesmo código. null quando o montador não segue esse molde.
export function formatoDoCodigo(montarCodigo){
 try{
  const grande=String(montarCodigo(123456789)),um=String(montarCodigo(1));
  if(!grande.endsWith('123456789'))return null;
  const prefixo=grande.slice(0,-9),largura=um.length-prefixo.length;
  if(!prefixo||largura<1||largura>12||um!==prefixo+'1'.padStart(largura,'0'))return null;
  return {prefixo,largura};
 }catch{return null;}
}

const numeroValido=n=>typeof n==='number'?Number.isSafeInteger(n)&&n>0:typeof n==='string'&&/^[1-9]\d{0,17}$/.test(n);
const numeroDaResposta=n=>typeof n==='string'&&Number.isSafeInteger(Number(n))?Number(n):n;

// Reserva no servidor. Devolve {numero,codigo} ou null (sem internet, sem resposta no
// tempo, função ausente, recusa, ou resposta que não bate com o código que o aplicativo
// montaria): quem chama segue com o número do aparelho.
export async function reservarCodigoCliente({pedido,remessaId,montarCodigo,minimo},chamar,{tempoLimite=TEMPO_RESERVA_CODIGO_MS}={}){
 const formato=formatoDoCodigo(montarCodigo);
 if(!formato||!pedido||!remessaId||typeof chamar!=='function')return null;
 let relogio;
 try{
  const resposta=await Promise.race([
   chamar({p_pedido:pedido,p_remessa:remessaId,p_prefixo:formato.prefixo,p_largura:formato.largura,p_minimo:numeroValido(minimo)?minimo:null}),
   new Promise((_,falhar)=>{relogio=setTimeout(()=>falhar(Object.assign(new Error('tempo esgotado'),{name:'TimeoutError'})),tempoLimite);}),
  ]);
  const numero=numeroDaResposta(resposta?.numero);
  if(!numeroValido(numero)||resposta?.remessa_id!==remessaId)return null;
  const codigo=montarCodigo(numero);
  return normalizarCodigoMorador(codigo)===normalizarCodigoMorador(resposta.codigo)?{numero,codigo}:null;
 }catch{return null;}
 finally{clearTimeout(relogio);}
}

// Cadastros novos que o servidor recusou por código repetido e que a renumeração
// automática pode tratar: recusa comprovada sem recibo, de um registro só, que a correção
// pela tela fecharia (correcaoPelaTela), criação da ficha (não edição), sem troca de código
// já guardada atrás dela, e primeira vez: pedido composto que já junta uma renumeração, ou
// que substitui outro, fica para a pessoa revisar.
// Gravação posterior que não mexe no código (a pessoa continuou preenchendo a ficha) não
// impede: a troca do código entra atrás dela e a composição junta todas.
// -> [{itemId, fichaId, codigo, remessaId, municipioId}]
const trocaCodigo=(item,fichaId)=>(item?.original?.intencao?.edicoes||[]).some(e=>e?.colecao==='processos'&&e.id===fichaId
 &&(e.antes?.existe===false||e.depois?.existe===false||normalizarCodigoMorador(e.antes?.valor?.codigo)!==normalizarCodigoMorador(e.depois?.valor?.codigo)));
const renumerado=item=>(item?.original?.intencao?.edicoes||[]).some(e=>e?.colecao==='auditoria'&&e.depois?.valor?.acao===ACAO_RENUMERACAO);
const codigoJaCorrigido=(item,itens,agora,fichaId)=>composicoesPendentes(itens,agora)
 .some(p=>p.membros.some(m=>m.id===item.id)&&[...p.membros,p.alvo].some(x=>x.id!==item.id&&trocaCodigo(x,fichaId)));
export function renumeracoesPendentes(itens,agora=Date.now()){
 const lista=Array.isArray(itens)?itens:[];
 return lista.flatMap(i=>{
  if(i?.estado!=='bloqueado_validacao'||i.erro?.codigo!=='23505'||i.erro?.regra!==REGRA_CODIGO_REPETIDO)return [];
  // Pedido composto entra só se nenhuma das gravações que ele junta é uma renumeração
  // (a passagem pode juntar a criação e a gravação seguinte antes de a renumeração agir).
  if(i.original?.substitui||(i.original?.compoe?.length&&renumerado(i)))return [];
  const c=correcaoPelaTela(i,agora);
  if(c?.colecao!=='processos'||codigoJaCorrigido(i,lista,agora,c.id))return [];
  const e=i.original.intencao.edicoes.find(x=>x.colecao==='processos'&&x.id===c.id);
  const v=e?.antes?.existe===false?e.depois?.valor:null;
  if(!v?.remessaId||!normalizarCodigoMorador(v.codigo))return [];
  return [{itemId:i.id,fichaId:c.id,codigo:v.codigo,remessaId:v.remessaId,municipioId:v.municipioId}];
 });
}

// A ficha local ainda é a que foi recusada (mesmo código e remessa)? Só então troca.
export const fichaAindaRecusada=(db,plano)=>{
 const q=(db?.processos||[]).find(p=>p.id===plano.fichaId);
 return !!q&&q.remessaId===plano.remessaId&&normalizarCodigoMorador(q.codigo)===normalizarCodigoMorador(plano.codigo);
};
// Troca o código na ficha local (dentro do mutar). true quando trocou.
export function aplicarRenumeracao(db,plano,reserva){
 if(!fichaAindaRecusada(db,plano)||!reserva?.codigo)return false;
 const q=db.processos.find(p=>p.id===plano.fichaId);
 q.codigo=reserva.codigo;q.numeroCliente=reserva.numero;
 return true;
}
export const textoRenumeracao=(plano,reserva)=>`O código ${normalizarCodigoMorador(plano.codigo)} já pertencia a outro cliente no servidor. O cadastro recebeu ${reserva.codigo} e será enviado de novo.`;
