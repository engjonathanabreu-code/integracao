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
// Único gerador do texto da forma de pagamento: a prévia da tela, o campo
// {{pagamento}} dos modelos e a cláusula de pagamento do contrato.
export function textoPagamentoCondicoes(c){
 if(!c)return '____________';
 const modalidade=c.modalidade||'';
 if(modalidade===ENTRADA_PARCELADA)return descreverEntradaParcelada(c,{formatar:n=>moedaExtenso(n/100)})||'____________';
 if(modalidade.startsWith('Isento'))return 'O beneficiário está enquadrado na REURB-S e não paga pelos serviços, conforme a Lei 13.465/2017.';
 if(modalidade.startsWith('Custeado'))return 'Os serviços são custeados integralmente pela prefeitura, conforme o contrato firmado com o município.';
 const data=v=>v.split('-').reverse().join('/');
 if(modalidade==='À vista')return 'O valor de '+moedaExtenso(c.valorTotal)+' será pago à vista'+(c.primeiroVencimento?', até '+data(c.primeiroVencimento):'')+'.';
 const entrada=modalidade==='Entrada e parcelas'?'Em um pagamento inicial no valor de '+moedaExtenso(c.entrada)+', a ser pago no ato da assinatura deste contrato, mais ':'';
 const qtd=Number(c.parcelas),dia=Number(c.diaVencimento);
 return entrada+(c.parcelas||'___')+(numeroExtenso(qtd)?' ('+numeroExtenso(qtd)+')':'')+' parcelas de '+moedaExtenso(c.valorParcela)+(dia?' com vencimento no dia '+dia+' ('+numeroExtenso(dia)+') de cada mês':'')+(c.primeiroVencimento?', com primeiro vencimento em '+data(c.primeiroVencimento):'')+'.';
}
export function dadosContrato(d){
 const c=d.condicoes||{},valorGlobal=c.modalidade===ENTRADA_PARCELADA?calcularEntradaParcelada(c).total/100:c.valorTotal,total=parseNum(valorGlobal),gratuito=/^(Isento|Custeado)/.test(c.modalidade||'');
 const empresa={razaoSocial:'INTEGRAL SOLUÇÕES EM ENGENHARIA',cnpj:'29.212.382/0001-07',endereco:'Rua Tiradentes, nº 262, 1º andar, Bairro Centro, Ibirama/SC, CEP 89.140-000',email:'documentos@minhacasalegal.com',...Object.fromEntries(Object.entries(d.elaboracao||{}).filter(([,v])=>v))};
 const ultima=ultimaParcela(c);
 const ajuste=c.modalidade!==ENTRADA_PARCELADA&&ultima&&parseNum(ultima)!==parseNum(c.valorParcela)?' A última parcela será de '+moeda(ultima)+' para completar o valor total.':'';
 const pagamento=d.condicoes?textoPagamentoCondicoes(c):d.pagamento||'____________';
 const assinatura=(nome,identificacao)=>'<p style="text-align:center;margin-top:30px">________________________________________<br/>'+esc(nome)+'<br/>'+esc(identificacao)+'</p>';
 return {
 contratada:esc(empresa.razaoSocial+', pessoa jurídica de direito privado, devidamente inscrita no CNPJ/MF nº '+empresa.cnpj+', endereço eletrônico '+empresa.email+', com sede em '+empresa.endereco),
 precoContrato:esc(gratuito?pagamento:'Pela prestação dos serviços objetivados no presente contrato, a CONTRATANTE se compromete a pagar à CONTRATADA o valor global de '+moedaExtenso(valorGlobal)+', que será pago conforme estipulado na cláusula quinta deste contrato.'),
 reajusteContrato:esc(!c.reajuste||c.reajuste==='Sem reajuste'?'O valor global ofertado pela CONTRATADA em sua proposta e constante da cláusula terceira deste contrato não sofrerá reajuste.':'O valor global será corrigido pelo '+c.reajuste.replace(' anual','')+', uma vez por ano.'),
 faturamentoContrato:esc(gratuito?pagamento:'O preço global acima consignado será pago à CONTRATADA, mediante boleto bancário em forma de carnê fornecido pela CONTRATADA, nos termos dos itens abaixo.'),
 pagamentoContrato:esc(pagamento+ajuste),
 valorAlteracaoContrato:esc(moedaExtenso(total==null?null:Math.round(total*30)/100)),
 assinatura_contrato:'<p style="text-align:center;margin-top:30px">'+esc(d.dataExtenso)+'.</p>'+(d.assinantes?.length?d.assinantes:[[d.nome,d.cpf]]).map(([nome,doc])=>assinatura(nome,'Contratante - CPF/CNPJ '+(doc||'____________'))).join('')+assinatura(empresa.razaoSocial,'Contratada')+assinatura('Testemunha 1: ________________________','CPF: ________________________')+assinatura('Testemunha 2: ________________________','CPF: ________________________')
 };
}
