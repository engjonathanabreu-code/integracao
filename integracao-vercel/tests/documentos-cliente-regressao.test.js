import * as residencias from '../src/endereco-requerente.js';
import {cpfDispensado} from '../src/pessoa-menor.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {numeroDinheiro} from '../src/leitor-dinheiro.js';
import {parseHTML} from 'linkedom';
import {montar,dadosExemplo} from './documentos-comerciais.fixture.js';
import {preenchido,ehPJ} from '../src/requisitos-moradores.js';
import {documentoPorDeclarante,modeloRendaRotulaValorComoFamiliar} from '../src/declarantes-comerciais.js';
import {assinantesDocumento,documentoComBloqueio,pendenciasDocumento,unirPendencias} from '../src/documentos-bloqueio.js';
import {ENTRADA_PARCELADA,validarCondicoesVenda} from '../src/condicoes-venda.js';
import {declaracoes} from './helpers/fonte-src.mjs';
const ctx={numeroDinheiro,preenchido,ehPJ,cpfDispensado,documentoPorDeclarante,modeloRendaRotulaValorComoFamiliar,ENTRADA_PARCELADA,validarCondicoesVenda,documentoComBloqueio,pendenciasDocumento,unirPendencias};Object.assign(ctx,residencias);
vm.createContext(ctx);
vm.runInContext(declaracoes('AbaComercialCliente.jsx','faltandoPara')+';this.verificar=faltandoPara;',ctx);
test('CNPJ satisfaz identificação de PJ sem exigir CPF, endereço ausente vira pendência',()=>{
 const doc={precisa:['nome','cpf','endereco']},p={requerente:{tipoPessoa:'juridica',nome:'Empresa',cnpj:'29212382000107'}};
 assert.deepEqual(Array.from(ctx.verificar(doc,{},p)),['endereço']);p.endereco={logradouro:'Rua A'};
 assert.equal(ctx.verificar(doc,{},p).length,0);p.requerente.cnpj='';assert.deepEqual(Array.from(ctx.verificar(doc,{},p)),['CNPJ']);
});
test('todos os modelos preservam texto especial sem interpretá-lo como HTML',()=>{
 const nome='Maria & Filhos <Teste>',d={...dadosExemplo,nome,qualificacaoCompleta:nome,qualificacaoCompromisso:nome,assinantes:[[nome,'123']],historicoPosse:'Área <frente> & fundos'};
 for(const tipo of ['contrato','procuracao','requerimento','dec_estado_civil','dec_renda','termo_veracidade','dec_endereco','dec_posse','distrato','termo_compromisso']){
  const html=montar(tipo,d,{}, {procuradores:nome}),doc=parseHTML('<html><body>'+html+'</body></html>').document;
  assert.ok(doc.body.textContent.includes(nome),tipo);assert.equal(doc.querySelector('teste'),null,tipo);assert.ok(!html.includes('&amp;amp;'),tipo);
 }
});
test('assinatura e qualificação de PJ usam CNPJ',()=>{
 const html=montar('procuracao',{...dadosExemplo,tipoDocumento:'CNPJ',qualificacaoCompleta:'',nome:'Empresa',cpf:'29.212.382/0001-07'},{},{procuradores:'Representante'});
 assert.match(html,/CNPJ 29\.212/);assert.doesNotMatch(html,/inscrito\(a\) no CPF|Empresa, brasileira/);
});
test('renda individual ausente ou inválida bloqueia mesmo com valor familiar; zero é válido',()=>{
 const doc={id:'dec_renda',precisa:['nome','cpf','renda']};
 const p={requerente:{nome:'Titular Teste',renda:'700,00'},social:{rendaFamiliar:'8500,00'}};
 const declarante={pessoa:{nome:'Outro requerente'},falta:[]};
 const faltas=()=>Array.from(ctx.verificar(doc,{},p,declarante));
 for(const invalido of [undefined,'','-3','texto',-3]){
  declarante.pessoa.renda=invalido;
  assert.deepEqual(faltas(),['renda mensal individual válida no cadastro do declarante']);
 }
 for(const valido of [0,'0,00','3.750,50',1250]){declarante.pessoa.renda=valido;assert.deepEqual(faltas(),[]);}
});
test('modelo de posse reserva quatro espaços para testemunhas; termo contextualiza sem declarar crime automático',()=>{
 const posse=montar('dec_posse',dadosExemplo,{},{});
 assert.deepEqual([...posse.matchAll(/<strong>Testemunha (\d)<\/strong>/g)].map(x=>x[1]),['1','2','3','4']);
 assert.equal(Array.from(posse.matchAll(/CPF: _+ · Assinatura: _+/g)).length,4);
 const termo=montar('termo_veracidade',dadosExemplo,{},{});
 assert.match(termo,/art\. 28 da Lei nº 13\.465\/2017/);
 assert.match(termo,/pode configurar falsidade ideológica.*art\. 299.*quando presentes os requisitos legais/);
 assert.match(termo,/não substitui a análise do Município/);
});
test('modelo próprio que rotula o valor como familiar impede emitir renda individual',()=>{
 const doc={id:'dec_renda',precisa:['renda']},p={requerente:{nome:'Titular'}},declarante={pessoa:{nome:'Outra pessoa',renda:1234.56},falta:[]};
 const antigos=[
  '{{titulo:DECLARAÇÃO DE RENDA FAMILIAR}}\n{{p:Valor informado {{renda}}.}}',
  '<h1>Declaração de Renda Familiar</h1><p>Valor {{renda}}</p>',
  '{{p:O valor de {{renda}} corresponde à renda familiar.}}',
  '{{p:Declaro que meu grupo familiar recebe {{renda}} por mês.}}',
  '{{p:Declaro que a renda mensal do seu grupo familiar é de\n<strong>{{renda}}</strong>.}}',
 ];
 for(const modelo of antigos){
  assert.equal(modeloRendaRotulaValorComoFamiliar(modelo),true,modelo);
  assert.match(Array.from(ctx.verificar(doc,{},p,declarante,modelo))[0],/revisar o modelo personalizado em Configurações/);
  assert.deepEqual(Array.from(ctx.verificar({id:'dec_endereco',precisa:[]},{},p,declarante,modelo)),[]);
 }
 for(const modelo of [
  '{{titulo:Declaração de renda individual}}\n{{p:Renda individual de {{renda}}. Renda familiar apurada separadamente.}}',
  '{{p:Para apuração de renda familiar, declaro renda mensal individual de {{renda}}.}}',
  '{{p:Renda pessoal: {{renda}}.}}\n{{p:Para a renda familiar, serão solicitados outros documentos.}}',
 ])assert.deepEqual(Array.from(ctx.verificar(doc,{},p,declarante,modelo)),[],modelo);
});

test('procuração imprime os quatro signatários da ficha no padrão e nos modelos salvos',()=>{
 const p={requerente:{nome:'Titular Exemplo',estadoCivil:'Casado(a)'},conjuge:{nome:'Cônjuge do Titular',beneficiario:'sim'},corequerentes:[
  {pessoa:{nome:'Outro Requerente',estadoCivil:'Casado(a)'},conjuge:{nome:'Cônjuge do Outro',beneficiario:'sim'}},
  {pessoa:{nome:'Pessoa Não Beneficiária'},beneficiario:'nao'},
 ]};
 const assinantes=assinantesDocumento(p,{fmtCPF:v=>v||''});
 const nomes=assinantes.map(a=>a[0]);
 assert.deepEqual(nomes,['Titular Exemplo','Cônjuge do Titular','Outro Requerente','Cônjuge do Outro']);
 const d={...dadosExemplo,nome:p.requerente.nome,conjuge:p.conjuge.nome,assinantes,qualificacaoCompleta:nomes.join('; ')};
 for(const marcador of [null,'assinatura','assinatura_com_conjuge','assinatura_todos']){
  const db=marcador?{modelosDoc:{procuracao:`{{p:{{qualificacao}}}}\n{{${marcador}}}`}}:{};
  const html=montar('procuracao',d,db,{procuradores:'Profissional Exemplo'});
  const dom=parseHTML('<html><body>'+html+'</body></html>').document;
  const tabelas=dom.querySelectorAll('[data-assinaturas]');
  assert.equal(tabelas.length,1,String(marcador));
  assert.deepEqual([...tabelas[0].querySelectorAll('td')].map(x=>x.textContent.trim()),nomes);
  assert.doesNotMatch(html,/Pessoa Não Beneficiária|\{\{/);
 }
 const outro=montar('dec_estado_civil',d,{},{});
 assert.doesNotMatch(outro.split('<table')[1],/Outro Requerente|Cônjuge do Outro/);
});

test('procuração usa apenas a lista elegível, sem reintroduzir cônjuges excluídos',()=>{
 const d={...dadosExemplo,nome:'Titular Exemplo',conjuge:'Cônjuge Excluído',conjugeBeneficiario:false,
  assinantes:[['Titular Exemplo',''],['Outro Requerente','']]};
 const html=montar('procuracao',d,{}, {procuradores:'Profissional Exemplo'});
 const dom=parseHTML('<html><body>'+html+'</body></html>').document;
 assert.deepEqual([...dom.querySelectorAll('[data-assinaturas] td')].map(x=>x.textContent.trim()),['Titular Exemplo','Outro Requerente']);
 assert.doesNotMatch(html,/Cônjuge Excluído/);
});
