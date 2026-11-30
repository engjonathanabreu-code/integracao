import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {secaoSemDados,secaoRecolhida,progressoFichaContrato,SECOES_RECOLHIVEIS} from '../src/ficha-progresso.js';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const cadastro=readFileSync(new URL('../src/AbaCadastro.jsx',import.meta.url),'utf8');
const aba=cadastro.slice(cadastro.indexOf('function AbaCadastro('));
const vazio=()=>({social:{ocupantes:'',rendaFamiliar:'',possuiImovel:'',modalidade:'',cadUnico:''},imovel:{area:'',comprovantePosse:'',historicoPosse:''},extras:{}});

test('USO-C6: Social e Imóvel ficam recolhidos só enquanto não têm nenhum dado',()=>{
 assert.deepEqual(SECOES_RECOLHIVEIS,['social','imovel']);
 const r=vazio();
 assert.equal(secaoSemDados(r,'social'),true);assert.equal(secaoSemDados(r,'imovel'),true);
 assert.equal(secaoSemDados(r,'requerente'),false,'outras seções nunca recolhem');
 assert.equal(secaoSemDados({...r,social:{...r.social,cadUnico:'nao'}},'social'),false);
 assert.equal(secaoSemDados({...r,imovel:{...r.imovel,area:'120'}},'imovel'),false);
 const defs=[{id:'cp_uso',secao:'imovel',ativo:true},{id:'cp_off',secao:'social',ativo:false}];
 assert.equal(secaoSemDados({...r,extras:{cp_uso:'Residencial'}},'imovel',defs),false,'campo personalizado da seção conta');
 assert.equal(secaoSemDados({...r,extras:{cp_off:'x'}},'social',defs),true,'campo desativado não conta');
});

test('USO-C6: seção aberta pela pessoa, apontada pelo Salvar ou com sugestão da IA não recolhe',()=>{
 const r=vazio();
 assert.equal(secaoRecolhida({rascunho:r,secao:'social'}),true);
 assert.equal(secaoRecolhida({rascunho:r,secao:'social',abertas:['social']}),false);
 assert.equal(secaoRecolhida({rascunho:r,secao:'imovel',destacados:['imovel.historicoPosse']}),false);
 assert.equal(secaoRecolhida({rascunho:r,secao:'imovel',destacados:['requerente.cpf']}),true);
});

test('USO-C6: indicador de ficha completa usa a mesma régua que libera o contrato',()=>{
 const incompleta=progressoFichaContrato({requerente:{nome:'Ana'},conjuge:{},endereco:{}});
 assert.equal(incompleta.completa,false);assert.ok(incompleta.faltando.includes('Estado civil do requerente principal'));
 const completa=progressoFichaContrato({requerente:{nome:'Ana Souza',estadoCivil:'Solteiro(a)',profissao:'Costureira',rg:'123',cpf:'529.982.247-25',mae:'Maria'},conjuge:{},
  endereco:{logradouro:'Rua A',numero:'1',bairro:'Centro',municipio:'Itá',uf:'SC',cep:'89760-000'}},new Date('2026-11-29'));
 assert.deepEqual(completa,{completa:true,faltando:[]});
 assert.match(aba,/progresso\.completa \? <Tag tipo="ok"><Check size=\{12\} \/>Ficha completa para o contrato<\/Tag>/);
 assert.match(aba,/recolhida\(sec\.id\) \? <Secao titulo=/,'seção recolhida vira um cabeçalho com Preencher');
 assert.match(aba,/onClick=\{\(\) => setAbertas\(\(a\) => \[\.\.\.a, sec\.id\]\)\}><ChevronDown size=\{14\} \/>Preencher<\/button>/);
});

import {cepDoNucleo} from '../src/ficha-progresso.js';
test('USO-C7: o CEP do núcleo é oferecido só quando o núcleo tem CEP válido e o endereço ainda não tem',()=>{
 const nucleo={endereco:{cep:'89760000'}};
 assert.equal(cepDoNucleo(nucleo,{cep:''}),'89760-000');
 assert.equal(cepDoNucleo({endereco:{cep:'89760-000'}},{}),'89760-000');
 assert.equal(cepDoNucleo(nucleo,{cep:'88000-000'}),'','não substitui CEP já informado');
 assert.equal(cepDoNucleo({endereco:{cep:'8976'}},{cep:''}),'','CEP incompleto do núcleo não é oferecido');
 assert.equal(cepDoNucleo(null,{cep:''}),'');
 assert.match(aba,/onClick=\{\(\) => form\.set\("endereco\.cep", cepDoNucleo\(nucleoDraft, rascunho\.endereco\)\)\}/,'residência: só com toque');
 assert.match(aba,/onClick=\{\(\) => form\.set\("enderecoImovel\.cep", cepDoNucleo\(nucleoDraft, rascunho\.enderecoImovel\)\)\}/,'imóvel: só com toque');
});
test('USO-C7: a ficha lista, no topo, os dados exigidos pelo contrato que ainda faltam',()=>{
 const {faltando}=progressoFichaContrato({requerente:{nome:'Ana',estadoCivil:'Solteiro(a)',rg:'1',cpf:'529.982.247-25',mae:'Maria'},conjuge:{},endereco:{logradouro:'Rua A',numero:'1',bairro:'B',municipio:'Itá',uf:'SC'}},new Date('2026-11-29'));
 assert.deepEqual(faltando,['Profissão do requerente principal','Endereço do requerente (CEP)']);
 assert.match(aba,/\{!progresso\.completa && <div className="ajuda" style=\{\{ margin: 0 \}\}>Exigido pelo contrato: \{progresso\.faltando\.join\("; "\)\}\.<\/div>\}/);
});
