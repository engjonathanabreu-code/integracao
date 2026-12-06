import * as residencias from '../src/endereco-requerente.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {dadosContrato,numeroExtensoFeminino,quantidadeParcelas,textoPagamentoCondicoes} from '../src/contrato-dados.js';
import {montar,dadosExemplo} from './documentos-comerciais.fixture.js';
import {parseNum} from '../src/requisitos-moradores.js';
import {numeroDinheiro} from '../src/leitor-dinheiro.js';
import {reaisPorExtenso} from '../src/contrato-dados.js';
import {textoAcertoDistrato} from '../src/distrato.js';
import {ENTRADA_PARCELADA,descreverEntradaParcelada} from '../src/condicoes-venda.js';

import {declaracoes,lerApp} from './helpers/fonte-src.mjs';
const fonte=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=ini=>fonte.slice(fonte.indexOf(ini),fonte.indexOf('\n}',fonte.indexOf(ini))+2);
const tela={parseNum,numeroDinheiro,reaisPorExtenso,textoPagamentoCondicoes,ENTRADA_PARCELADA,descreverEntradaParcelada,textoAcertoDistrato,dataBR:v=>v.split('-').reverse().join('/')};
vm.createContext(tela);
vm.runInContext(fonte.slice(fonte.indexOf('const reais = (v'),fonte.indexOf('function resumoCondicoes('))+declaracoes('AbaComercialCliente.jsx','porExtensoReais')+'\n'+trecho('function textoPagamento(')+';this.pagamento=textoPagamento;',tela);

test('DOC-C5: quantidade de parcelas no feminino e no singular',()=>{
 for(const [n,e] of [[1,'uma'],[2,'duas'],[12,'doze'],[21,'vinte e uma'],[22,'vinte e duas'],[200,'duzentas'],[232,'duzentas e trinta e duas'],[999,'novecentas e noventa e nove']])assert.equal(numeroExtensoFeminino(n),e,String(n));
 assert.equal(quantidadeParcelas('1'),'1 (uma) parcela');
 assert.equal(quantidadeParcelas('2'),'2 (duas) parcelas');
 assert.equal(quantidadeParcelas(''),'___ parcelas');
 const base={modalidade:'Parcelado sem entrada',valorTotal:'1.000,00',valorParcela:'1.000,00',diaVencimento:'1'};
 const um=dadosContrato({condicoes:{...base,parcelas:'1'},dataExtenso:'x'}).pagamentoContrato;
 assert.match(um,/^1 \(uma\) parcela de R\$/);assert.doesNotMatch(um,/\(um\) parcela|parcelas/);
 const dois=dadosContrato({condicoes:{...base,parcelas:'2',valorParcela:'500,00',modalidade:'Entrada e parcelas',entrada:'0,01'},dataExtenso:'x'}).pagamentoContrato;
 assert.match(dois,/mais 2 \(duas\) parcelas de R\$/);
 // O dia de vencimento continua no masculino ("dia 1 (um)").
 assert.match(um,/dia 1 \(um\) de cada mês/);
 // A prévia da tela usa o mesmo texto do contrato (COD-C5), já no singular e no feminino.
 assert.match(tela.pagamento({...base,parcelas:'1'}),/^1 \(uma\) parcela de R\$/);
 assert.match(tela.pagamento({...base,parcelas:'3'}),/^3 \(três\) parcelas de R\$/);
});

const texto=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const parcelado={modalidade:'Entrada e parcelas',valorTotal:'6.000,00',entrada:'1.200,00',parcelas:'12',valorParcela:'400,00',diaVencimento:'10',primeiroVencimento:'2026-12-10',reajuste:'Sem reajuste'};
test('DOC-C6: contrato gratuito tem texto próprio, sem repetir a frase nem cobrar boleto',()=>{
 for(const modalidade of ['Isento (REURB-S)','Custeado pela prefeitura']){
  const t=texto(montar('contrato',{...dadosExemplo,condicoes:{modalidade},pagamento:'Frase de gratuidade da tela.'},{modelosDoc:{}},{}));
  assert.doesNotMatch(t,/Frase de gratuidade da tela/,modalidade);
  assert.doesNotMatch(t,/boleto bancário|pagamento do boleto|juros de 1%|em mora|4 \(quatro\) boletos/,modalidade);
  assert.match(t,/5\. Não haverá faturamento à CONTRATANTE, nem emissão de boleto ou carnê\./);
  assert.match(t,/5\.1\. Nenhum pagamento é devido pela CONTRATANTE/);
  assert.match(t,/5\.2\. Após a conclusão e entrega dos serviços/);
  assert.doesNotMatch(t,/5\.[345]\./);
  assert.match(t,/4\. Não há valor a ser reajustado/);
  assert.match(t,modalidade.startsWith('Isento')?/3\. Os serviços .* sem custo para a CONTRATANTE, enquadrada na modalidade REURB-S/:/3\. Os serviços .* custeados integralmente pela Prefeitura Municipal/);
 }
});
test('DOC-C6: contrato pago mantém os itens 5.2 a 5.5 na ordem da transcrição',()=>{
 const t=texto(montar('contrato',{...dadosExemplo,condicoes:parcelado},{modelosDoc:{}},{}));
 const pos=['5.1. Em um pagamento inicial','5.2. O pagamento referente','5.3. Fica desde já','juros de 1% (um por cento)','5.4. Após a conclusão','5.5. Em caso de atraso consecutivo','CLÁUSULA SEXTA'].map(x=>t.indexOf(x));
 assert.ok(pos.every((x,i)=>x>0&&(!i||x>pos[i-1])),String(pos));
 assert.match(t,/O preço global acima consignado será pago à CONTRATADA, mediante boleto bancário/);
});

test('DOC-C7: distrato cita a data de assinatura informada e a empresa com CNPJ',async()=>{
 const {validarDistrato}=await import('../src/distrato.js');
 const {faltaNaTela,solteiro}=await import('./documentos-bloqueio.fixture.js');
 const t=texto(montar('distrato',dadosExemplo,{modelosDoc:{}},{}));
 assert.match(t,/CONTRATADA: Integral Soluções em Engenharia, pessoa jurídica de direito privado, devidamente inscrita no CNPJ\/MF nº 00\.000\.000\/0001-00, .*com sede em Município Exemplo\/SC, neste ato representada/);
 assert.doesNotMatch(t,/Santa Catarina/);
 assert.match(t,/firmado em 01\/09\/2026/);
 const base={tipo:'sem_acerto',motivo:'Encerramento solicitado pelas partes'};
 assert.match(validarDistrato(base,Number),/data de assinatura do contrato/);
 assert.equal(validarDistrato({...base,dataContrato:'2026-09-01'},Number),'');
 const p=solteiro();delete p.distrato.dataContrato;
 assert.deepEqual(faltaNaTela('distrato',p),['data de assinatura do contrato no distrato']);
 // A data não vem mais do último download do contrato.
 assert.doesNotMatch(lerApp(),/dataContrato: \(\(\) => \{ const g = \(p\.documentosGerados/);
});

// dadosDocumento real do App.jsx, com o restante da tela substituído por versões mínimas.
import {temConjuge,ehPJ,preenchido,unidadesDe,codigoUnidade} from '../src/requisitos-moradores.js';
import {flexionarGenero} from '../src/genero.js';
export function carregarDadosDocumento(extra={}){
 const ctx={flexionarGenero,temConjuge,ehPJ,preenchido,unidadesDe,parseNum,MESES:['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'],
  nucleoDe:()=>({codigo:'N1'}),nomeNucleo:n=>n.codigo,municipioDe:(db,id)=>(db.municipios||[]).find(m=>m.id===id),remessaDe:()=>null,condicoesDoCliente:()=>null,empresaDoMunicipio:()=>({}),
  temValor:o=>!!o&&Object.values(o).some(Boolean),fmtCPF:x=>x,fmtCNPJ:x=>x,dataBR:v=>String(v).slice(0,10).split('-').reverse().join('/'),
  gerarQualificacao:()=>({texto:'Qualificação.'}),assinantesDocumento:()=>[],textoDevolucao:()=>'',textoCompromissos:()=>'',codigosUnidades:p=>unidadesDe(p).map((_,i)=>codigoUnidade(p,i)),
  reais:v=>'R$ '+v,tempoDesde:()=>'',textoPagamento:()=>'',...extra};
 Object.assign(ctx,residencias);
vm.createContext(ctx);
 vm.runInContext(declaracoes('AbaComercialCliente.jsx','enderecoLinha','dadosDocumento')+';this.dados=dadosDocumento;',ctx);
 return ctx.dados;
}
export const morador=(extra={})=>({id:'p1',codigo:'TESTE_001',municipioId:'m1',requerente:{nome:'Titular Teste',cpf:'52998224725',estadoCivil:'Solteiro(a)'},conjuge:{nome:'Ex Cônjuge',cpf:'11144477735'},corequerentes:[],endereco:{logradouro:'Rua A',numero:'1'},enderecoImovel:{},imovel:{},social:{},...extra});
const db={municipios:[{id:'m1',nome:'Município Exemplo',uf:'SC'}]};

test('DOC-C9: cônjuge de cadastro antigo não entra em declarações e assinaturas',()=>{
 const dadosDocumento=carregarDadosDocumento();
 const solteiro=dadosDocumento(db,morador(),{nome:'Teste'});
 assert.equal(solteiro.conjuge,'');assert.equal(solteiro.cpfConjuge,'');
 for(const tipo of ['dec_estado_civil','procuracao','dec_posse','distrato']){
  const t=texto(montar(tipo,{...dadosExemplo,conjuge:solteiro.conjuge,cpfConjuge:solteiro.cpfConjuge},{modelosDoc:{}},{procuradores:'Representante'}));
  assert.doesNotMatch(t,/João Carlos|seu cônjuge/,tipo);
 }
 const casado=dadosDocumento(db,morador({requerente:{nome:'Titular Teste',cpf:'52998224725',estadoCivil:'Casado(a)'}}),{nome:'Teste'});
 assert.equal(casado.conjuge,'Ex Cônjuge');assert.equal(casado.cpfConjuge,'11144477735');
 const uniao=dadosDocumento(db,morador({requerente:{nome:'Titular Teste',cpf:'52998224725',estadoCivil:'União estável'}}),{nome:'Teste'});
 assert.equal(uniao.conjuge,'Ex Cônjuge');
 for(const estadoCivil of ['Divorciado(a)','Viúvo(a)','Separado(a)',''])assert.equal(dadosDocumento(db,morador({requerente:{nome:'T',cpf:'1',estadoCivil}}),{nome:'Teste'}).conjuge,'',estadoCivil);
});

test('DOC-C10: contrato lista todas as unidades do cliente, com a área de cada uma',()=>{
 const dadosDocumento=carregarDadosDocumento();
 const p=morador({unidades:[{id:'u1',area:'200,50'},{id:'u2',area:'150'},{id:'u3',area:''}]});
 const d=dadosDocumento(db,p,{nome:'Teste'});
 assert.deepEqual(JSON.parse(JSON.stringify(d.listaUnidades)),[{codigo:'TESTE_001A',area:'200,50'},{codigo:'TESTE_001B',area:'150'},{codigo:'TESTE_001C',area:''}]);
 const t=texto(montar('contrato',{...dadosExemplo,listaUnidades:d.listaUnidades,condicoes:parcelado},{modelosDoc:{}},{}));
 assert.match(t,/1\.2\. As unidades imobiliárias a serem regularizadas, código de processo TESTE-001, estão localizadas na Rua das Flores, nº 123, Município Exemplo\/SC e possuem as seguintes áreas: unidade TESTE_001A, com 200,50 m²; unidade TESTE_001B, com 150 m²; e unidade TESTE_001C, com ____________ m²\./);
 // Uma unidade: o texto da transcrição, sem mudança.
 const um=texto(montar('contrato',{...dadosExemplo,listaUnidades:[{codigo:'TESTE_001',area:'200'}],condicoes:parcelado},{modelosDoc:{}},{}));
 assert.match(um,/1\.2\. A unidade imobiliária a ser regularizada, código de processo TESTE-001, possui área de 200 m² e está localizada na Rua das Flores, nº 123, Município Exemplo\/SC\./);
});

test('contrato distingue endereço próprio do lote B do endereço do imóvel e da residência',()=>{
 const dadosDocumento=carregarDadosDocumento();
 const p=morador({endereco:{logradouro:'Rua de Residência'},enderecoImovel:{logradouro:'Rua do Imóvel'},unidades:[
  {id:'u1',area:'200'},{id:'u2',area:'150',enderecoImovel:{logradouro:'Rua do Lote B',municipio:'Cidade do Lote B',uf:'RS',cep:'90000-001'}},
 ]});
 const d=dadosDocumento(db,p,{nome:'Teste'});
 const t=texto(montar('contrato',{...dadosExemplo,...d,condicoes:parcelado},{},{}));
 assert.match(t,/unidade TESTE_001A, com 200 m², endereço: Rua do Imóvel, Município Exemplo\/SC; unidade TESTE_001B, com 150 m², endereço: Rua do Lote B, Cidade do Lote B\/RS, CEP 90000-001/);
 assert.doesNotMatch(t,/Rua de Residência/);
 const h=montar('contrato',{...dadosExemplo,...d,condicoes:parcelado,listaUnidades:d.listaUnidades.map((u,i)=>i?{...u,enderecoImovel:{logradouro:'Rua <a-test> & lote'}}:u)},{},{});
 assert.match(h,/Rua &lt;a-test&gt; &amp; lote/);
 assert.doesNotMatch(h,/<a-test>/);
});
test('DOC-C8: documento gerado guarda código do conteúdo e versão do modelo',async()=>{
 const {identificacaoDocumento,textoIdentificacao}=await import('../src/documento-registro.js');
 const a=await identificacaoDocumento({html:'<p>Contrato A</p>',modelo:'{{p:modelo}}',proprio:false});
 assert.match(a.codigo,/^[0-9A-F]{12}$/);assert.match(a.conteudoSha256,/^[0-9a-f]{64}$/);
 assert.equal(a.codigo,a.conteudoSha256.slice(0,12).toUpperCase());
 assert.deepEqual(a.modelo,{origem:'padrao',versao:(await identificacaoDocumento({html:'outro',modelo:'{{p:modelo}}'})).modelo.versao});
 const b=await identificacaoDocumento({html:'<p>Contrato B</p>',modelo:'{{p:modelo editado}}',proprio:true});
 assert.notEqual(a.codigo,b.codigo);assert.notEqual(a.modelo.versao,b.modelo.versao);assert.equal(b.modelo.origem,'personalizado');
 assert.equal((await identificacaoDocumento({html:'<p>Contrato A</p>',modelo:'{{p:modelo}}'})).codigo,a.codigo);
 assert.equal(textoIdentificacao(a),`Código ${a.codigo}, modelo padrão (versão ${a.modelo.versao})`);
 assert.equal(textoIdentificacao({tipo:'contrato'}),'');
 // Os dois downloads de documento do cliente gravam a identificação no histórico.
 assert.equal((lerApp().match(/const ident = await identificacaoDocumento\(/g)||[]).length,2);
 assert.equal((lerApp().match(/\.\.\.ident \}\]/g)||[]).length,2);
});

test('DOC-C11: gênero pelo campo Sexo do cadastro; sem ele, o texto genérico',async()=>{
 const {flexionarGenero}=await import('../src/genero.js');
 const t='brasileiro(a), casado(a), portador(a) do RG, inscrito(a) no CPF, filho(a) de X, residente e domiciliado(a), advogado(a)';
 assert.equal(flexionarGenero(t,'Feminino'),'brasileira, casada, portadora do RG, inscrita no CPF, filha de X, residente e domiciliada, advogada');
 assert.equal(flexionarGenero(t,'Masculino'),'brasileiro, casado, portador do RG, inscrito no CPF, filho de X, residente e domiciliado, advogado');
 assert.equal(flexionarGenero(t,''),t);assert.equal(flexionarGenero(t,undefined),t);
 const {qualificar,solteiro,casado}=await import('./documentos-bloqueio.fixture.js');
 const p=solteiro();p.requerente.sexo='Feminino';
 const q=qualificar(p).texto;
 assert.match(q,/^Titular Teste, brasileira, solteira, analista, portadora do RG/);assert.match(q,/filha de Mãe de Teste/);assert.match(q,/residente e domiciliada na Rua A/);assert.doesNotMatch(q,/\(a\)/);
 assert.match(qualificar(solteiro()).texto,/brasileiro\(a\), solteiro\(a\)/);
 // No casal, cada pessoa concorda com o próprio cadastro.
 const c=casado();c.requerente.sexo='Masculino';c.conjuge.sexo='Feminino';
 const qc=qualificar(c).texto;
 assert.match(qc,/^Titular Teste, brasileiro, casado, analista, portador do RG/);assert.match(qc,/e Conjuge Teste, brasileira, analista, portadora do RG/);assert.match(qc,/residentes e domiciliados/);
 const dadosDocumento=carregarDadosDocumento();
 assert.equal(dadosDocumento(db,morador({requerente:{nome:'T',cpf:'1',estadoCivil:'Viúvo(a)',sexo:'Feminino'}}),{nome:'Teste'}).estadoCivil,'Viúva');
});
test('DOC-C11: foro pela comarca cadastrada no município; em branco, a da própria cidade',()=>{
 const dadosDocumento=carregarDadosDocumento();
 const comarca={municipios:[{id:'m1',nome:'Presidente Getúlio',uf:'SC',comarca:' Ibirama/SC '}]};
 const d=dadosDocumento(comarca,morador({distrato:{}}),{nome:'Teste'});
 assert.equal(d.comarca,'Ibirama/SC');assert.equal(d.comarca_distrato,'Ibirama/SC');
 const t=texto(montar('contrato',{...dadosExemplo,comarca:d.comarca,condicoes:parcelado},{modelosDoc:{}},{}));
 assert.match(t,/9\. Fica eleito o foro da Comarca de Ibirama\/SC, com expressa renúncia/);
 const sem=dadosDocumento(db,morador({distrato:{}}),{nome:'Teste'});
 assert.equal(sem.comarca,'');assert.equal(sem.comarca_distrato,'Município Exemplo');
 assert.match(texto(montar('contrato',{...dadosExemplo,condicoes:parcelado},{modelosDoc:{}},{})),/9\. Fica eleito o foro da Comarca da cidade de Município Exemplo\/SC, com/);
 // A comarca escrita no distrato continua valendo acima da do município.
 assert.equal(dadosDocumento(comarca,morador({distrato:{comarca:'Rio do Sul'}}),{nome:'Teste'}).comarca_distrato,'Rio do Sul');
});
