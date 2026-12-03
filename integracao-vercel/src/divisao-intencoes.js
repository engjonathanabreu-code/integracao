// PEND-10 (completo): uma gravação que mexe em vários cadastros vira um pedido
// por cadastro (decisão do dono, F1-A, 01/12/2026). Antes: um cadastro recusado
// segurava todos os outros da mesma gravação, porque iam no mesmo pedido.
// Agora cada cadastro vai no seu pedido e os outros gravam. Ficam "tudo ou
// nada" (no mesmo pedido) só os 4 grupos confirmados pelo dono
// (docs/auditoria-pendencias-20261130/fase1-gravacoes-varios-registros.md):
//  G1 a ação e a linha dela no histórico de ações: a linha de auditoria vai no
//     pedido do cadastro principal (o primeiro registro da gravação);
//  G2 o cadastro e o arquivo que ele cita (selecionarArquivosDaEdicao): quem
//     cita o mesmo arquivo fica junto;
//  G3 e G4 o núcleo e a(s) ficha(s) do cliente na mesma gravação (vínculo de
//     lote do levantamento, revogação de memorial, ficha que põe um núcleo sem
//     remessa na remessa do cliente): nenhuma gravação da tela mexe em ficha e
//     núcleo juntos fora desses casos, então a regra é estrutural.
// Aviso (notificação) é separado do cadastro que o gerou e só sai depois que
// ele gravar (resposta B do dono): o pedido do aviso declara dependência de
// todos os cadastros da gravação e é encerrado junto, sem envio, se algum deles
// for encerrado sem gravar (avisoSemOrigemGravada). Listas e importações gravam
// o que der certo (resposta C): cada cadastro é um pedido; quem cita um
// cadastro criado por outro pedido da mesma gravação vem depois dele.
// Regras puras; quem enfileira é o diário (diario-compartilhado.js) e quem
// encerra o aviso é a fila, dentro da própria transação (fila-intencoes.js).
// Não dividem: tentativa congelada do rascunho antigo, substituição (um por
// um), retomada remota do CRM e itens já gravados nos aparelhos.
import {selecionarArquivosDaEdicao} from './arquivos-intencoes.js';
import {referenciasIdentidades} from './aliases-tipados.js';
import {terminal,revisaoDeRecusa} from './estado-sincronizacao.js';
import {nuncaSaiuDoAparelho} from './saidas-pendencias.js';

const AVISO='notificacoes',VINCULO=['processos','nucleos'];
// Every text value of a record, in any field. Who cites a record created by
// another part is found by these, not only by the alias fields: the AI rule
// cites the new document type in `tipos` (item 16 of the approved list).
const textos=(v,saida=new Set())=>{if(typeof v==='string')saida.add(v);else if(Array.isArray(v))v.forEach(x=>textos(x,saida));else if(v&&typeof v==='object')Object.values(v).forEach(x=>textos(x,saida));return saida;};
const chaveDe=e=>JSON.stringify([e.colecao,e.id??null]);
const valida=e=>e&&typeof e.colecao==='string'&&e.antes&&e.depois&&(e.id===undefined||typeof e.id==='string');

// Partes da gravação, em ordem de envio: [{edicoes, arquivos, aviso, depende}]. Uma
// parte só quando não há o que dividir (ou a lista não é a esperada): nesse
// caso a parte é exatamente a gravação recebida, como antes.
export function dividirIntencao(edicoes,arquivos={}){
 const lista=Array.isArray(edicoes)?edicoes:[],todos=arquivos&&typeof arquivos==='object'?arquivos:{};
 const inteira=[{edicoes:lista,arquivos:todos,aviso:lista.length>0&&lista.every(e=>e?.colecao===AVISO||e?.colecao==='auditoria')&&lista.some(e=>e?.colecao===AVISO)}];
 if(!lista.every(valida))return inteira;
 const dados=lista.filter(e=>e.colecao!=='auditoria'),chaves=[...new Set(dados.map(chaveDe))];
 if(chaves.length<2)return inteira;
 const pai=new Map(chaves.map(c=>[c,c]));
 const raiz=c=>{while(pai.get(c)!==c)c=pai.get(c);return c;};
 // A raiz de um grupo é sempre a chave que aparece primeiro.
 const unir=(a,b)=>{const x=raiz(a),y=raiz(b);if(x===y)return;if(chaves.indexOf(x)<chaves.indexOf(y))pai.set(y,x);else pai.set(x,y);};
 const colecao=c=>JSON.parse(c)[0];
 // G3/G4.
 const vinculo=chaves.filter(c=>VINCULO.includes(colecao(c)));
 if(VINCULO.every(v=>vinculo.some(c=>colecao(c)===v)))for(const c of vinculo)unir(vinculo[0],c);
 // G2: quem cita o mesmo arquivo anda junto; o arquivo vai com quem o cita.
 const donos=new Map();
 for(const e of dados)for(const id of Object.keys(selecionarArquivosDaEdicao([e],todos)))donos.set(id,[...(donos.get(id)||[]),chaveDe(e)]);
 for(const d of donos.values())for(const c of d)unir(d[0],c);
 const grupos=[...new Set(chaves.map(raiz))].map(r=>{
  const membros=new Set(chaves.filter(c=>raiz(c)===r)),eds=dados.filter(e=>membros.has(chaveDe(e)));
  return {membros,eds,aviso:[...membros].every(c=>colecao(c)===AVISO),
   criadas:eds.filter(e=>e.id&&!e.antes.existe).map(e=>e.id),referencias:new Set([...referenciasIdentidades(eds),...textos(eds.map(e=>e.depois.valor))])};
 });
 if(grupos.length<2)return inteira;
 // Ordem: quem cita um cadastro criado por outra parte vem depois dela; aviso
 // depois de todo cadastro. Ciclo: não divide (fica como antes).
 const antesDe=(a,b)=>a!==b&&(!a.aviso&&b.aviso||a.criadas.some(id=>b.referencias.has(id)));
 const ordem=[],restantes=[...grupos];
 while(restantes.length){
  const k=restantes.findIndex(g=>!restantes.some(o=>antesDe(o,g)));
  if(k<0)return inteira;
  ordem.push(...restantes.splice(k,1));
 }
 // G1: o cadastro principal é o primeiro registro da gravação (a lista da tela
 // fica na ordem do servidor, intencoes-edicao.js), não o primeiro a sair: a
 // regra da IA que cita um tipo novo leva a linha da ação "Regra criada" e só
 // sai depois do tipo. Nunca o aviso, que sai por último.
 const principal=grupos.find(g=>!g.aviso)||grupos[0],usados=new Set();
 return ordem.map(g=>{
  const arquivosDaParte={};
  for(const [id,d] of donos)if(g.membros.has(d[0])){arquivosDaParte[id]=structuredClone(todos[id]);usados.add(id);}
  return {g,arquivos:arquivosDaParte};
 }).map(({g,arquivos:a})=>{
  // G1, e arquivo sem cadastro que o cite: com o cadastro principal.
  if(g===principal)for(const [id,arquivo] of Object.entries(todos))if(!usados.has(id))a[id]=structuredClone(arquivo);
  // Ordem obrigatória: `depende` são as partes anteriores cujo cadastro criado
  // esta cita. O diário declara a dependência e a origem (a parte vai junto,
  // sem envio, se a que cria for encerrada sem gravar).
  const depende=g.aviso?[]:ordem.map((o,k)=>o!==g&&o.criadas.some(id=>g.referencias.has(id))?k:-1).filter(k=>k>=0);
  return {edicoes:lista.filter(e=>e.colecao==='auditoria'?g===principal:g.membros.has(chaveDe(e))),arquivos:a,aviso:g.aviso,depende};
 });
}

// Cadastros ([colecao,id]) que o "Salvo" do formulário confere: os da parte
// que leva a linha de auditoria (G1; não é sempre a primeira a sair). null
// quando a gravação não se divide:
// então confere tudo, como antes.
// A retenção local de avisos (remoção que nunca é enviada) fica de fora, como
// no diário (adicionar), para a divisão ser a mesma que a fila recebe.
const retencaoLocal=e=>e?.colecao===AVISO&&e.id&&e.antes?.existe===true&&e.antes.valor?.id===e.id&&e.depois?.existe===false;
export function registrosDaConfirmacao(edicoes,arquivos={}){
 const partes=dividirIntencao((Array.isArray(edicoes)?edicoes:[]).filter(e=>!retencaoLocal(e)),arquivos);
 const principal=partes.find(p=>p.edicoes.some(e=>e.colecao==='auditoria'))||partes[0];
 return partes.length<2?null:[...new Set(principal.edicoes.filter(e=>e.colecao!=='auditoria').map(chaveDe))];
}
export const mudancaDoRegistro=(registros,caminho)=>!Array.isArray(registros)||registros.some(r=>{
 const [colecao,id]=JSON.parse(r);
 return caminho[0]===colecao&&(id===null||typeof caminho[1]==='object'&&String(caminho[1]?.id)===id);
});

// Identificador de cada parte quando a gravação já tem identificador calculado
// (rascunho antigo, importado de novo a cada abertura): o mesmo conteúdo dá os
// mesmos identificadores, e nenhum repete o da gravação inteira, que o aparelho
// pode já ter importado como um item só.
export function idDaParte(idGravacao,parte){
 const texto=idGravacao+'|'+JSON.stringify([...new Set(parte.edicoes.filter(e=>e.colecao!=='auditoria').map(chaveDe))]);
 let h='';
 for(const semente of [0x811c9dc5,0x01000193,0x9e3779b9,0x85ebca6b]){
  let x=semente>>>0;
  for(let i=0;i<texto.length;i++){x^=texto.charCodeAt(i);x=Math.imul(x,0x01000193)>>>0;}
  h+=x.toString(16).padStart(8,'0');
 }
 return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
}

// O aviso separado do cadastro (original.divisao.origens) que nunca saiu do
// aparelho é encerrado sem envio quando um dos cadastros de origem foi
// encerrado sem gravar (descartado, mantido o valor do servidor, composto sem
// mudança). Devolve o id dessa origem, ou null. Origem gravada (confirmada, ou
// encerrada por já estar no servidor ou com recibo, como o lote vazio do
// PEND-03), viva ou ausente: null (a dependência declarada continua segurando o
// aviso enquanto ela não grava).
const gravou=d=>d.estado==='confirmado'||!!d.recibo||d.estado==='dispensado'&&/ja_presente/.test(String(d.decisao?.tipo||''));
export function avisoSemOrigemGravada(item,itens,agora){
 const origens=item?.original?.divisao?.origens;
 if(!Array.isArray(origens)||!origens.length||typeof item.estado!=='string'||terminal(item)||item.leaseAte>agora||!nuncaSaiuDoAparelho(item))return null;
 const porId=new Map((Array.isArray(itens)?itens:[]).map(i=>[i.id,i]));
 for(const id of origens){
  let d=porId.get(id);const vistos=new Set();
  while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}
  if(d&&terminal(d)&&!gravou(d))return d.id;
 }
 return null;
}

// PEND-12 com PEND-10: as outras partes da mesma gravação dividida
// (original.divisao.gravacao), seguindo substituidaPor. true quando todas
// terminaram sem gravar nada (ou a gravação não foi dividida); uma parte ainda
// aberta, gravada ou desconhecida dá false. O "Nada a enviar" do formulário só
// vale para a gravação inteira.
export function outrasPartesSemGravar(item,itens){
 const g=item?.original?.divisao?.gravacao;if(!g)return true;
 const lista=Array.isArray(itens)?itens:[],porId=new Map(lista.map(i=>[i?.id,i]));
 return lista.filter(i=>i&&i.id!==item.id&&i.original?.divisao?.gravacao===g).every(i=>{
  let d=i;const vistos=new Set();
  while(d?.substituidaPor&&!vistos.has(d.id)){vistos.add(d.id);d=porId.get(d.substituidaPor);}
  return !!d&&terminal(d)&&!gravou(d);
 });
}

// Fase 3 (parte 2), decisão do dono de 02/12/2026: pedido antigo recusado que
// junta vários cadastros (de antes do PEND-10, como o do aparelho do Marcelo,
// 37 fichas e 2 reservas do HB20) é dividido uma vez, pelas mesmas regras de
// uma gravação nova (dividirIntencao), com prova de que nada foi gravado: a
// consulta do pedido responde null explícito. Cada parte é preparada de novo
// contra a leitura atual; o que passa grava e só a parte recusada fica em
// Pendências, com o próprio motivo. Não divide: parte de gravação já dividida
// (uma vez só), pedido com recibo, em reserva, ou recusa não comprovada
// (revisaoDeRecusa). Regras puras; quem divide é a fila (dividirRecusada).
export function partesDaRecusa(item,agora){
 if(!item||typeof item.estado!=='string'||terminal(item)||!revisaoDeRecusa(item)||item.recibo||item.leaseAte>agora||item.original?.divisao)return null;
 const edicoes=item.original?.intencao?.edicoes;
 if(!Array.isArray(edicoes))return null;
 const partes=dividirIntencao(edicoes.filter(e=>!retencaoLocal(e)),item.original.intencao.arquivos||{});
 return partes.length>1?partes:null;
}
