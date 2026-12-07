import {enderecoDaUnidade,temEnderecoDaUnidade} from './endereco-unidade.js';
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
 const entrada=modalidade==='Entrada e parcelas'?'Em um pagamento inicial no valor de '+moedaExtenso(c.entrada)+' e mais ':'';
 const dia=Number(c.diaVencimento);
 return entrada+quantidadeParcelas(c.parcelas)+' de '+moedaExtenso(c.valorParcela)+(dia?' com vencimento no dia '+dia+' ('+numeroExtenso(dia)+') de cada mês':'')+(c.primeiroVencimento?', com primeiro vencimento em '+data(c.primeiroVencimento):'')+'.';
}
// Contrato sem custo para o morador (REURB-S isenta ou custeada pela prefeitura): cada cláusula
// de preço e pagamento tem texto próprio, em vez de repetir a mesma frase, e as cláusulas de
// boleto, mora e rescisão por atraso saem do contrato.
export const contratoGratuito=c=>/^(Isento|Custeado)/.test(c?.modalidade||'');
function textosGratuidade(c){
 const custeado=/^Custeado/.test(c?.modalidade||'');
 return {
  preco:custeado?'Os serviços objetivados no presente contrato são custeados integralmente pela Prefeitura Municipal, conforme o contrato firmado entre o município e a CONTRATADA, sem qualquer custo para a CONTRATANTE.':'Os serviços objetivados no presente contrato serão prestados sem custo para a CONTRATANTE, enquadrada na modalidade REURB-S, nos termos da Lei nº 13.465/2017.',
  reajuste:'Não há valor a ser reajustado, pois os serviços não geram custo para a CONTRATANTE.',
  faturamento:'Não haverá faturamento à CONTRATANTE, nem emissão de boleto ou carnê.',
  pagamento:'Nenhum pagamento é devido pela CONTRATANTE em razão deste contrato.',
 };
}
const COBRANCA_CONTRATO=['5.2. O pagamento referente à prestação dos serviços observará as condições e os vencimentos convencionados nesta cláusula.',
 '5.3. Fica desde já estabelecido que, o atraso no pagamento do boleto nas condições aqui convencionados, a CONTRATANTE estará automaticamente em mora, arcando com juros de 1% (um por cento) ao mês referente ao boleto mais multa de 5% (cinco por cento) sobre a parcela em atraso.',
 '5.4. Após a conclusão e entrega dos serviços pela CONTRATADA, dar-se-á como resolvido o objeto do contrato.',
 '5.5. Em caso de atraso consecutivo no pagamento de 4 (quatro) boletos, o presente contrato poderá ser rescindido automaticamente pela CONTRATADA com direito a cobrança de multa de 20% (vinte por cento) do valor integral do contrato estipulado na cláusula terceira, e poderá ser a CONTRATANTE executada judicialmente.'];
const COBRANCA_GRATUITA=['5.2. Após a conclusão e entrega dos serviços pela CONTRATADA, dar-se-á como resolvido o objeto do contrato.'];
// Itens 5.2 em diante da cláusula quinta, já como parágrafos do modelo.
export const cobrancaContrato=c=>(contratoGratuito(c)?COBRANCA_GRATUITA:COBRANCA_CONTRATO).map(t=>'{{p:'+esc(t)+'}}').join('\n');
// Cláusula 1.2: mantém a redação anterior se nenhuma unidade tem endereço próprio.
function enderecoProprioContrato(unidade){
 const e=enderecoDaUnidade({},unidade);
 return [e.logradouro,e.numero?`nº ${e.numero}`:'',e.complemento,e.bairro?`bairro ${e.bairro}`:'',e.localidade,
  [e.municipio,e.uf].filter(Boolean).join('/'),e.cep?`CEP ${e.cep}`:''].map(v=>String(v??'').trim()).filter(Boolean).join(', ');
}
export function clausulaUnidadesContrato(d){
 const lista=Array.isArray(d.listaUnidades)?d.listaUnidades:[],m2=a=>(a||'____________')+' m²',endereco=d.enderecoImovelContrato??'____________';
 const enderecoDa=(u)=>temEnderecoDaUnidade(u)?enderecoProprioContrato(u):endereco;
 if(lista.length<2)return 'A unidade imobiliária a ser regularizada, código de processo '+(d.codigo??'____________')+', possui área de '+m2(d.area)+' e está localizada na '+enderecoDa(lista[0])+'.';
 const itens=lista.map(u=>'unidade '+u.codigo+', com '+m2(u.area));
 if(lista.some(temEnderecoDaUnidade)){
  const identificadas=itens.map((item,i)=>`${item}, endereço: ${enderecoDa(lista[i])}`);
  return 'As unidades imobiliárias a serem regularizadas, código de processo '+(d.codigo??'____________')+', são: '+identificadas.join('; ')+'.';
 }
 return 'As unidades imobiliárias a serem regularizadas, código de processo '+(d.codigo??'____________')+', estão localizadas na '+endereco+' e possuem as seguintes áreas: '+itens.slice(0,-1).join('; ')+'; e '+itens.at(-1)+'.';
}
export function dadosContrato(d){
 const c=d.condicoes||{},valorGlobal=c.modalidade===ENTRADA_PARCELADA?calcularEntradaParcelada(c).total/100:c.valorTotal,total=parseNum(valorGlobal),gratuito=contratoGratuito(c),gratis=textosGratuidade(c);
 const empresa={razaoSocial:'INTEGRAL SOLUÇÕES EM ENGENHARIA',cnpj:'29.212.382/0001-07',endereco:'Rua Tiradentes, nº 262, 1º andar, Bairro Centro, Ibirama/SC, CEP 89.140-000',email:'documentos@minhacasalegal.com',...Object.fromEntries(Object.entries(d.elaboracao||{}).filter(([,v])=>v))};
 const ultima=ultimaParcela(c);
 const ajuste=c.modalidade!==ENTRADA_PARCELADA&&ultima&&parseNum(ultima)!==parseNum(c.valorParcela)?' A última parcela será de '+moeda(ultima)+' para completar o valor total.':'';
 const pagamento=d.condicoes?textoPagamentoCondicoes(c):d.pagamento||'____________';
 const assinatura=(nome,identificacao)=>'<p style="text-align:center;margin-top:30px">________________________________________<br/>'+esc(nome)+'<br/>'+esc(identificacao)+'</p>';
 return {
 contratada:esc(empresa.razaoSocial+', pessoa jurídica de direito privado, devidamente inscrita no CNPJ/MF nº '+empresa.cnpj+', endereço eletrônico '+empresa.email+', com sede em '+empresa.endereco),
 precoContrato:esc(gratuito?gratis.preco:'Pela prestação dos serviços objetivados no presente contrato, a CONTRATANTE se compromete a pagar à CONTRATADA o valor global de '+moedaExtenso(valorGlobal)+', que será pago conforme estipulado na cláusula quinta deste contrato.'),
 reajusteContrato:esc(gratuito?gratis.reajuste:!c.reajuste||c.reajuste==='Sem reajuste'?'O valor global ofertado pela CONTRATADA em sua proposta e constante da cláusula terceira deste contrato não sofrerá reajuste.':'O valor global será corrigido pelo '+c.reajuste.replace(' anual','')+', uma vez por ano.'),
 faturamentoContrato:esc(gratuito?gratis.faturamento:'O preço global acima consignado será pago à CONTRATADA, mediante boleto bancário em forma de carnê fornecido pela CONTRATADA, nos termos dos itens abaixo.'),
 pagamentoContrato:esc(gratuito?gratis.pagamento:pagamento+ajuste),
 cobrancaContrato:cobrancaContrato(c),
 unidadesContrato:esc(clausulaUnidadesContrato(d)),
 // Comarca cadastrada no município; em branco, a da própria cidade, como antes.
 foroContrato:esc(String(d.comarca||'').trim()?'Comarca de '+String(d.comarca).trim():'Comarca da cidade de '+(d.municipio??'____________')),
 valorAlteracaoContrato:esc(moedaExtenso(total==null?null:Math.round(total*30)/100)),
 assinatura_contrato:'<p style="text-align:center;margin-top:30px">'+esc(d.dataExtenso)+'.</p>'+(d.assinantes?.length?d.assinantes:[[d.nome,d.cpf]]).map(([nome,doc])=>assinatura(nome,'Contratante - CPF/CNPJ '+(doc||'____________'))).join('')+assinatura(empresa.razaoSocial,'Contratada')+assinatura('Testemunha 1: ________________________','CPF: ________________________')+assinatura('Testemunha 2: ________________________','CPF: ________________________')
 };
}
