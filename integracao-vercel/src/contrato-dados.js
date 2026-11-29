import {numeroExtenso} from './cadastros-prf.js';
import {numeroDinheiro as parseNum} from './leitor-dinheiro.js';
import {ENTRADA_PARCELADA,calcularEntradaParcelada,descreverEntradaParcelada,ultimaParcela} from './condicoes-venda.js';
const esc=v=>String(v??'____________').replaceAll('&','&amp;').replaceAll(String.fromCharCode(60),'&lt;').replaceAll(String.fromCharCode(62),'&gt;');
const moeda=v=>parseNum(v)==null?'____________':parseNum(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function moedaExtenso(v){
 const n=parseNum(v);if(n==null)return '____________';
 const palavras=reaisPorExtenso(v);
 return palavras?moeda(v)+' ('+palavras+')':moeda(v);
}
// Só as palavras ("seis mil reais"); '' quando não há valor ou ele não cabe no extenso.
export function reaisPorExtenso(v){
 const n=parseNum(v);if(n==null||n<0)return '';
 const cents=Math.round(n*100),inteiro=Math.floor(cents/100),fracao=cents%100;
 const ext=numeroExtenso(inteiro);if(!ext)return '';
 return (inteiro||!fracao?ext+(inteiro===1?' real':inteiro>0&&inteiro%1000000===0?' de reais':' reais'):'')+(fracao?(inteiro?' e ':'')+numeroExtenso(fracao)+(fracao===1?' centavo':' centavos'):'');
}
// Extenso no feminino, para concordar com "parcela": 1 (uma), 2 (duas), 200 (duzentas).
export function numeroExtensoFeminino(n){
 const ext=numeroExtenso(n);if(!ext||n>=1000000)return ext;
 return ext.replace(/\bum\b/g,'uma').replace(/\bdois\b/g,'duas').replace(/(duz|trez|quatroc|quinh|seisc|setec|oitoc|novec)entos\b/g,'$1entas');
}
// "12 (doze) parcelas", "1 (uma) parcela"; sem quantidade válida, "___ parcelas".
export function quantidadeParcelas(v){
 const qtd=Number(v),ext=Number.isInteger(qtd)&&qtd>0?numeroExtensoFeminino(qtd):'';
 return (v||'___')+(ext?' ('+ext+')':'')+(qtd===1?' parcela':' parcelas');
}
// O que dadosContrato deixaria em branco nas cláusulas de preço e pagamento. A entrada
// parcelada tem validação própria (validarCondicoesVenda) e as modalidades gratuitas não têm valores.
export function pendenciasPagamento(c){
 if(!c||c.modalidade===ENTRADA_PARCELADA||/^(Isento|Custeado)/.test(c.modalidade||''))return [];
 const positivo=v=>parseNum(v)>0,f=[];
 if(!positivo(c.valorTotal))f.push('Valor total do contrato');
 if(c.modalidade==='À vista')return f;
 if(c.modalidade==='Entrada e parcelas'&&!positivo(c.entrada))f.push('Valor da entrada (ou troque a forma de venda para Parcelado sem entrada)');
 if(!(Number.isInteger(Number(c.parcelas))&&Number(c.parcelas)>0))f.push('Quantidade de parcelas');
 if(!positivo(c.valorParcela))f.push('Valor da parcela');
 return f;
}
export function dadosContrato(d){
 const c=d.condicoes||{},valorGlobal=c.modalidade===ENTRADA_PARCELADA?calcularEntradaParcelada(c).total/100:c.valorTotal,total=parseNum(valorGlobal),gratuito=/^(Isento|Custeado)/.test(c.modalidade||'');
 const empresa={razaoSocial:'INTEGRAL SOLUÇÕES EM ENGENHARIA',cnpj:'29.212.382/0001-07',endereco:'Rua Tiradentes, nº 262, 1º andar, Bairro Centro, Ibirama/SC, CEP 89.140-000',email:'documentos@minhacasalegal.com',...Object.fromEntries(Object.entries(d.elaboracao||{}).filter(([,v])=>v))};
 const ultima=ultimaParcela(c);
 const ajuste=c.modalidade!==ENTRADA_PARCELADA&&ultima&&parseNum(ultima)!==parseNum(c.valorParcela)?' A última parcela será de '+moeda(ultima)+' para completar o valor total.':'';
 let pagamento=d.pagamento||'____________';
 if(c.modalidade===ENTRADA_PARCELADA)pagamento=descreverEntradaParcelada(c,{formatar:n=>moedaExtenso(n/100)})||'____________';
 if(c.modalidade==='Entrada e parcelas'||c.modalidade==='Parcelado sem entrada'){
  const entrada=c.modalidade==='Entrada e parcelas'?'Em um pagamento inicial no valor de '+moedaExtenso(c.entrada)+', a ser pago no ato da assinatura deste contrato, mais ':'';
  const dia=Number(c.diaVencimento);
  pagamento=entrada+quantidadeParcelas(c.parcelas)+' de '+moedaExtenso(c.valorParcela)+(dia?' com vencimento no dia '+dia+' ('+numeroExtenso(dia)+') de cada mês':'')+(c.primeiroVencimento?', com primeiro vencimento em '+c.primeiroVencimento.split('-').reverse().join('/'):'')+'.';
 }
 const assinatura=(nome,identificacao)=>'<p style="text-align:center;margin-top:30px">________________________________________<br/>'+esc(nome)+'<br/>'+esc(identificacao)+'</p>';
 return {
 contratada:esc(empresa.razaoSocial+', pessoa jurídica de direito privado, devidamente inscrita no CNPJ/MF nº '+empresa.cnpj+', endereço eletrônico '+empresa.email+', com sede em '+empresa.endereco),
 precoContrato:esc(gratuito?d.pagamento:'Pela prestação dos serviços objetivados no presente contrato, a CONTRATANTE se compromete a pagar à CONTRATADA o valor global de '+moedaExtenso(valorGlobal)+', que será pago conforme estipulado na cláusula quinta deste contrato.'),
 reajusteContrato:esc(!c.reajuste||c.reajuste==='Sem reajuste'?'O valor global ofertado pela CONTRATADA em sua proposta e constante da cláusula terceira deste contrato não sofrerá reajuste.':'O valor global será corrigido pelo '+c.reajuste.replace(' anual','')+', uma vez por ano.'),
 faturamentoContrato:esc(gratuito?d.pagamento:'O preço global acima consignado será pago à CONTRATADA, mediante boleto bancário em forma de carnê fornecido pela CONTRATADA, nos termos dos itens abaixo.'),
 pagamentoContrato:esc(pagamento+ajuste),
 valorAlteracaoContrato:esc(moedaExtenso(total==null?null:Math.round(total*30)/100)),
 assinatura_contrato:'<p style="text-align:center;margin-top:30px">'+esc(d.dataExtenso)+'.</p>'+(d.assinantes?.length?d.assinantes:[[d.nome,d.cpf]]).map(([nome,doc])=>assinatura(nome,'Contratante - CPF/CNPJ '+(doc||'____________'))).join('')+assinatura(empresa.razaoSocial,'Contratada')+assinatura('Testemunha 1: ________________________','CPF: ________________________')+assinatura('Testemunha 2: ________________________','CPF: ________________________')
 };
}
