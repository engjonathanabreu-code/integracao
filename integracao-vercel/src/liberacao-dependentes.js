// PEND-10 (passo imediato): dependente que não toca o registro recusado anda.
// Antes a espera era transitiva: A recusado <- B (mesmo registro de A e mais
// outro) <- C (só o outro registro). C esperava por B, que esperava por A, sem
// prazo. Agora C passa à frente de B quando, ao mesmo tempo:
//  - B nunca saiu do aparelho e só espera, direta ou indiretamente, por recusas
//    comprovadas e sem recibo (nada foi gravado). Qualquer item no caminho com
//    resultado desconhecido, em envio, em reserva ou ausente mantém a espera;
//  - C e B são edições comuns de registros que já existem (sem anexo, sem
//    criação ou remoção, sem identidade criada por um e citada pelo outro, sem
//    dependência explícita);
//  - no registro que os dois editam, as edições não se cruzam: aplicar C antes
//    de B dá o mesmo resultado que aplicar na ordem, pela mesma junção por campo
//    que a preparação usa (conciliarEdicoes). Se cruzam, C espera e a ordem
//    entre gravações do mesmo registro continua valendo.
// Quem divide registro, arquivo ou identidade criada com a própria recusa tem a
// recusa como dependência direta, e ela nunca é ultrapassada.
// O item que passou à frente guarda `ultrapassados` (ids). Com a carga já
// fixada ele não volta a esperar por esses itens; e eles, enquanto não saírem,
// esperam o resultado dele: dois pedidos do mesmo registro nunca ficam em
// curso juntos. Nada aqui reenvia, compõe ou encerra pedido.
import {conciliarEdicoes} from './concorrencia.js';
import {igualSemantico} from './igualdade-semantica.js';

const encerrado=i=>['confirmado','substituido','dispensado'].includes(i?.estado);
const reservado=(i,agora)=>i.leaseAte>agora;
// Recusa comprovada e sem recibo: o servidor respondeu recusando (ou a
// preparação recusou antes de enviar). Nada desse pedido foi gravado.
const recusaSemGravacao=(i,agora)=>!!i&&typeof i.estado==='string'&&i.estado.startsWith('bloqueado_')&&
 i.erro?.rejeicaoConfirmada===true&&i.erro.categoria!=='sessao'&&!i.recibo&&!reservado(i,agora);
// Nunca saiu do aparelho e ninguém o está preparando agora.
const nuncaSaiu=(i,agora)=>i?.estado==='pendente_local'&&i.payload==null&&i.preparado==null&&i.recibo==null&&
 i.enviadoEm==null&&!reservado(i,agora);
// Edição comum: preparada contra leitura nova, sem operações fixas, sem anexo,
// sem dependência explícita e sem ordem pedida (`apos`).
const simples=i=>{
 const o=i?.original;
 return o?.preparar===true&&!o.operacoes?.length&&Array.isArray(o.intencao?.edicoes)&&!Object.keys(o.intencao.arquivos||{}).length&&
  !o.dependencias?.length&&!o.apos?.length&&!i.escopoArquivos?.ids?.length;
};
const recursos=i=>[...new Set([i.original.unidade,...(i.original.recursos||[])].filter(r=>typeof r==='string'))];
// `item` (posterior) e `antes` têm pelo menos um registro em comum e, em todos,
// as duas edições dão o mesmo resultado nas duas ordens, sem conflito.
export function edicoesComutam(item,antes){
 const a=item.original,b=antes.original;
 if(a.criadas?.some(r=>b.referencias?.includes(r))||b.criadas?.some(r=>a.referencias?.includes(r)))return false;
 const dele=new Set(recursos(antes)),comuns=recursos(item).filter(r=>dele.has(r));
 // Sem recurso em comum não se sabe por que um espera o outro: continua esperando.
 if(!comuns.length)return false;
 for(const r of comuns){
  let chave;try{chave=JSON.parse(r);}catch{return false;}
  if(!Array.isArray(chave)||chave.length!==2||typeof chave[1]!=='string'||chave[1]==='*')return false;
  const [colecao,id]=chave;
  const edicao=o=>{const es=o.intencao.edicoes.filter(e=>e?.colecao===colecao&&e.id===id);return es.length===1&&es[0].antes?.existe===true&&es[0].depois?.existe===true?es[0]:null;};
  const minha=edicao(a),dela=edicao(b);
  if(!minha||!dela)return false;
  const juntar=(e,remoto)=>conciliarEdicoes(e.antes.valor,e.depois.valor,remoto,{},{colecao});
  const naOrdem=juntar(minha,dela.depois.valor),primeiro=juntar(minha,dela.antes.valor),invertido=juntar(dela,primeiro.dados);
  if(naOrdem.conflitos.length||primeiro.conflitos.length||invertido.conflitos.length||!igualSemantico(naOrdem.dados,invertido.dados))return false;
 }
 return true;
}
// Uma avaliação da fila em um instante. `reciboLibera` é reciboLiberaSeguintes
// (PEND-02), recebida de quem chama para este módulo não depender daquele.
// `somenteVivos`: a lista recebida só tem os itens não encerrados (tela de
// Pendências); dependência fora dela já foi encerrada. Sem isso, dependência
// que não está na lista é ausente e mantém a espera.
export function criarLiberacao(itens,agora,reciboLibera=()=>false,{somenteVivos=false}={}){
 const lista=Array.isArray(itens)?itens:[],porId=new Map(lista.map(i=>[i.id,i]));
 const resolver=id=>{let d=porId.get(id);const vistos=new Set();while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}return d;};
 const concluido=d=>encerrado(d)||reciboLibera(d);
 // Quem segura `x` pela regra de sempre: dependências (seguindo substituições)
 // e anteriores da mesma unidade. `undefined` é dependência ausente.
 const seguram=x=>{
  const deps=(x.escopoArquivos?.dependencias||x.dependencias||x.original?.dependencias||[]).map(resolver);
  const unidade=x.original?.unidade?lista.filter(a=>a.ordem<x.ordem&&a.original?.unidade===x.original.unidade):[];
  return [...new Set([...deps,...unidade])].filter(d=>d?d.id!==x.id&&!concluido(d):!somenteVivos);
 };
 const adiantados=lista.filter(x=>Array.isArray(x.ultrapassados)&&x.ultrapassados.length);
 // O registro guarda ids; se o ultrapassado for substituído, vale para o substituto.
 const passouDe=(x,d)=>Array.isArray(x.ultrapassados)&&x.ultrapassados.some(id=>id===d.id||resolver(id)?.id===d.id);
 const emCurso=x=>!encerrado(x)&&(reservado(x,agora)||Array.isArray(x.payload))&&!recusaSemGravacao(x,agora)&&!reciboLibera(x);
 // Item posterior que passou à frente de `d` e cujo resultado ainda pode chegar.
 const retidoPor=d=>nuncaSaiu(d,agora)?adiantados.find(x=>x.id!==d.id&&passouDe(x,d)&&emCurso(x)):undefined;
 // `x` nunca saiu e tudo o que o segura é recusa comprovada ou outro item preso.
 const presos=new Map();
 const preso=x=>{
  if(presos.has(x.id))return presos.get(x.id);
  presos.set(x.id,false);
  let r=false;
  if(nuncaSaiu(x,agora)&&!retidoPor(x)){
   const quem=seguram(x);
   r=quem.every(b=>b&&(recusaSemGravacao(b,agora)||preso(b)))&&quem.some(b=>!ultrapassa(x,b));
  }
  presos.set(x.id,r);return r;
 };
 // `item` pode andar sem esperar por `d`.
 function ultrapassa(item,d){
  if(!item||!d||!nuncaSaiu(d,agora))return false;
  // Carga já fixada: só vale o que ficou gravado quando ele passou à frente.
  if(item.payload!=null)return Array.isArray(item.payload)&&passouDe(item,d);
  if(encerrado(item)||!simples(item)||!simples(d)||!(d.ordem<item.ordem))return false;
  return preso(d)&&edicoesComutam(item,d);
 }
 const passados=item=>seguram(item).filter(d=>d&&ultrapassa(item,d)).map(d=>d.id);
 return {ultrapassa,retidoPor,passados};
}
