// PEND-25 (decisão D1): os pacotes do Campo offline e do Comercial offline são
// a cópia de trabalho de cada aparelho. No servidor eles viram uma cópia por
// instalação (`<conta>|<instalação>|<chave>`), em que vale o último envio, e não
// mais um arquivo único da conta conferido pelo valor anterior. O levantamento
// de cada unidade continua indo ao servidor pela sua própria gravação.
// Funções puras: sem rede e sem armazenamento.
export const PACOTES_APARELHO=Object.freeze(['integracao-campo-offline-v1','integracao-comercial-offline-v1']);
export const ehPacoteAparelho=chave=>PACOTES_APARELHO.includes(chave);
export const idPacoteLegado=(conta,chave)=>`${conta}|${chave}`;
export const idPacoteAparelho=(conta,instalacao,chave)=>`${conta}|${instalacao}|${chave}`;
const ehInstalacao=v=>typeof v==='string'&&/^[0-9a-f-]{36}$/i.test(v);
export const instalacaoValida=ehInstalacao;
// Outra cópia do mesmo pacote desta conta: a do arquivo único antigo ou a de
// outra identificação deste aparelho (armazenamento do navegador apagado).
export function outraCopiaDoPacote(conta,chave,id,idAtual){
 if(typeof id!=='string'||id===idAtual||!ehPacoteAparelho(chave))return false;
 if(id===idPacoteLegado(conta,chave))return true;
 const meio=id.startsWith(conta+'|')&&id.endsWith('|'+chave)?id.slice(conta.length+1,id.length-chave.length-1):null;
 return ehInstalacao(meio);
}
const terminal=i=>['confirmado','substituido','dispensado'].includes(i?.estado);
// Pedido só de arquivo, com um único arquivo (mesma regra de
// arquivos-intencoes.js), devolvido como {id,arquivo}.
function arquivoUnico(item){
 const o=item?.original,arquivos=o?.intencao?.arquivos,ids=Object.keys(arquivos||{});
 if(o?.modulo!=='arquivos'||o.preparar!==true||o.operacoes?.length||o.intencao?.edicoes?.length||ids.length!==1)return null;
 const [id]=ids,arquivo=arquivos[id];
 return o.unidade==='arquivo:'+id&&typeof arquivo?.key==='string'?{id,arquivo}:null;
}
// Pedidos vivos de outras cópias do pacote, que a cópia por aparelho substitui.
export function pedidosDeCopiasAntigas(itens,conta,chave,idAtual){
 return (itens||[]).filter(i=>{
  if(i?.conta!==conta||terminal(i))return false;
  const a=arquivoUnico(i);
  return !!a&&a.arquivo.key===chave&&outraCopiaDoPacote(conta,chave,a.id,idAtual);
 });
}
// A versão mais nova que o aparelho guardou numa cópia antiga, quando ela ainda
// não foi enviada nem superada por uma gravação confirmada. `undefined` quando
// não há o que trazer para a cópia por aparelho.
export function versaoAntigaParaAdotar(itens,conta,chave,idAtual){
 let ultima=null;
 for(const i of itens||[]){
  if(i?.conta!==conta||i.estado==='substituido'||!Number.isSafeInteger(i.ordem))continue;
  const a=arquivoUnico(i);
  if(!a||a.arquivo.key!==chave||!outraCopiaDoPacote(conta,chave,a.id,idAtual))continue;
  if(!ultima||i.ordem>ultima.ordem)ultima=i;
 }
 if(!ultima||terminal(ultima))return undefined;
 const valor=arquivoUnico(ultima).arquivo.value;
 return typeof valor==='string'?valor:undefined;
}

const objeto=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const instante=v=>{const t=Date.parse(v||'');return Number.isFinite(t)?t:0;};
const comTrabalho=u=>objeto(u)&&typeof u.id==='string'&&!!(u.alterado||u.conflito);
const conhecidoEm=u=>Math.max(instante(u.alteradoEm),instante(u.sincronizadoEm),instante(u.campo?.data),instante(u.versaoBase));
const fotosDaUnidade=u=>(u.campo?.fotos||[]).map(f=>f?.chave).filter(c=>typeof c==='string'&&c);
// Revisão do pacote por unidade, em vez de escolher um lado inteiro: de outra
// cópia só entram as unidades com trabalho ainda não enviado (alteradas ou em
// conflito) que este aparelho não tem ou conhece só numa versão anterior. Uma
// unidade com trabalho não enviado neste aparelho nunca é trocada.
export function juntarPacotesCampo(local,remoto){
 const pacotes=structuredClone(objeto(local)?local:{}),resultado={pacotes,adotadas:[],mantidas:[],fotos:[]};
 const adotar=u=>{resultado.adotadas.push(u.id);resultado.fotos.push(...fotosDaUnidade(u));};
 for(const [nucleoId,pr] of Object.entries(objeto(remoto)?remoto:{})){
  if(!objeto(pr)||!Array.isArray(pr.unidades))continue;
  const trabalho=pr.unidades.filter(comTrabalho);
  if(!trabalho.length)continue;
  const pl=pacotes[nucleoId];
  if(!objeto(pl)||!Array.isArray(pl.unidades)){pacotes[nucleoId]=structuredClone(pr);trabalho.forEach(adotar);continue;}
  for(const u of trabalho){
   const k=pl.unidades.findIndex(x=>x?.id===u.id);
   if(k<0){pl.unidades.push(structuredClone(u));adotar(u);continue;}
   const lu=pl.unidades[k];
   if(comTrabalho(lu)){if(JSON.stringify(u)!==JSON.stringify(lu))resultado.mantidas.push(u.id);continue;}
   if(instante(u.alteradoEm)>conhecidoEm(lu)){pl.unidades[k]=structuredClone(u);adotar(u);}
  }
 }
 resultado.fotos=[...new Set(resultado.fotos)];
 return resultado;
}
const fotosPendentes=c=>(Array.isArray(c?.fotos)?c.fotos:[]).filter(f=>objeto(f)&&!f.enviada&&typeof f.chave==='string');
const CAMPOS_CLIENTE=['fotos','anotacao','pendencias','extras','respostas','alterado','enviadoEm'];
// Mesma regra para o Comercial, por cliente: cliente alterado só na outra cópia
// entra inteiro; alterado nos dois lados soma só as fotos ainda não enviadas.
export function juntarPacotesComercial(local,remoto){
 const pacotes=structuredClone(objeto(local)?local:{}),resultado={pacotes,adotadas:[],mantidas:[],fotos:[]};
 const adotar=c=>{resultado.adotadas.push(c.id);resultado.fotos.push(...fotosPendentes(c).map(f=>f.chave));};
 for(const [remessaId,pr] of Object.entries(objeto(remoto)?remoto:{})){
  if(!objeto(pr)||!Array.isArray(pr.clientes))continue;
  const alterados=pr.clientes.filter(c=>objeto(c)&&typeof c.id==='string'&&c.alterado),novos=(Array.isArray(pr.novos)?pr.novos:[]).filter(c=>objeto(c)&&typeof c.id==='string');
  if(!alterados.length&&!novos.length)continue;
  const pl=pacotes[remessaId];
  if(!objeto(pl)||!Array.isArray(pl.clientes)){pacotes[remessaId]=structuredClone(pr);[...alterados,...novos].forEach(adotar);continue;}
  for(const c of alterados){
   const lc=pl.clientes.find(x=>x?.id===c.id);
   if(!lc){pl.clientes.push(structuredClone(c));adotar(c);continue;}
   if(!lc.alterado){for(const k of CAMPOS_CLIENTE)if(Object.hasOwn(c,k))lc[k]=structuredClone(c[k]);adotar(c);continue;}
   const extras=fotosPendentes(c).filter(f=>!(lc.fotos||[]).some(x=>x?.id===f.id));
   if(extras.length){lc.fotos=[...(lc.fotos||[]),...structuredClone(extras)];resultado.fotos.push(...extras.map(f=>f.chave));resultado.adotadas.push(c.id);}
   else resultado.mantidas.push(c.id);
  }
  pl.novos=Array.isArray(pl.novos)?pl.novos:[];
  for(const c of novos)if(!pl.novos.some(x=>x?.id===c.id)){pl.novos.push(structuredClone(c));adotar(c);}
 }
 resultado.fotos=[...new Set(resultado.fotos)];
 return resultado;
}

const PREFIXOS_FOTOS=['integracao-foto-v4-','integracao-doc-offline-v1-'];
const ehFoto=chave=>typeof chave==='string'&&PREFIXOS_FOTOS.some(p=>chave.startsWith(p));
// PEND-29: o que uma cópia completa baixada traz para o Campo offline. Aceita o
// formato novo (`pacotesAparelho`) e os anteriores: a fila de arquivos
// (`arquivosPendentes`) e, por fim, a versão mais nova guardada no diário.
export function pacotesDaCopia(conteudo){
 const saida={pacotes:{},fotos:{}};
 if(!objeto(conteudo))return saida;
 const novo=objeto(conteudo.pacotesAparelho)?conteudo.pacotesAparelho:null;
 const pendentes=Object.values(objeto(conteudo.arquivosPendentes)?conteudo.arquivosPendentes:{}).filter(a=>objeto(a)&&typeof a.key==='string');
 const diario=(Array.isArray(conteudo.diario?.intencoes)?conteudo.diario.intencoes:[]).filter(i=>objeto(i)).sort((a,b)=>(a.ordem||0)-(b.ordem||0));
 const doDiario=[];
 for(const i of diario)for(const a of Object.values(i.original?.intencao?.arquivos||{}))if(objeto(a)&&typeof a.key==='string')doDiario.push(a);
 // Do mais antigo ao mais novo: o último valor de cada chave vence.
 for(const a of [...doDiario,...pendentes]){
  if(typeof a.value!=='string')continue;
  if(ehPacoteAparelho(a.key))saida.pacotes[a.key]=a.value;
  else if(ehFoto(a.key))saida.fotos[a.key]=a.value;
 }
 for(const [chave,valor] of Object.entries(objeto(novo?.pacotes)?novo.pacotes:{}))if(ehPacoteAparelho(chave)&&typeof valor==='string')saida.pacotes[chave]=valor;
 for(const [chave,valor] of Object.entries(objeto(novo?.fotos)?novo.fotos:{}))if(ehFoto(chave)&&typeof valor==='string')saida.fotos[chave]=valor;
 return saida;
}
// Chaves de fotos que o pacote ainda precisa (unidades e clientes com trabalho
// não enviado), para levar os bytes junto na cópia completa.
export function fotosComTrabalho(chave,valor){
 let p;try{p=JSON.parse(valor);}catch{return [];}
 if(!objeto(p))return [];
 const chaves=[];
 for(const pk of Object.values(p)){
  if(!objeto(pk))continue;
  if(chave==='integracao-campo-offline-v1')for(const u of Array.isArray(pk.unidades)?pk.unidades:[]){if(comTrabalho(u))chaves.push(...fotosDaUnidade(u));}
  else for(const c of [...(Array.isArray(pk.clientes)?pk.clientes:[]),...(Array.isArray(pk.novos)?pk.novos:[])])chaves.push(...fotosPendentes(c).map(f=>f.chave));
 }
 return [...new Set(chaves)];
}
// Lê, com o mesmo leitor da tela, os pacotes deste aparelho e as fotos ainda
// necessárias. Uma foto ilegível não impede a cópia: fica listada em `ausentes`.
export async function lerPacotesDoAparelho(ler){
 const saida={versao:1,pacotes:{},fotos:{},ausentes:[]};
 for(const chave of PACOTES_APARELHO){
  let valor;try{valor=await ler(chave);}catch{saida.ausentes.push(chave);continue;}
  if(typeof valor!=='string')continue;
  saida.pacotes[chave]=valor;
  for(const foto of fotosComTrabalho(chave,valor)){
   try{const v=await ler(foto);if(typeof v==='string')saida.fotos[foto]=v;else saida.ausentes.push(foto);}
   catch{saida.ausentes.push(foto);}
  }
 }
 return saida;
}
