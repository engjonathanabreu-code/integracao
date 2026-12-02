// PEND-17: CPF/CNPJ antigo fora da regra do banco. A CHECK NOT VALID de 30/11
// (fin_receb_clientes_cpf_cnpj_tamanho_check) é conferida em todo UPDATE da linha, então
// mudar nome, código, remessa, situação ou condições de venda de um dos 22 clientes
// antigos é recusado por um documento que ninguém tocou. Enquanto o SQL que só confere
// o documento quando ele muda não for aplicado, a tela recusa essa gravação antes de ela
// virar pendência e diz como corrigir; a ficha avisa sempre. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validarRegistro,avisoDocumentoGravado,BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,REGRAS_VALIDADORES} from '../src/validadores.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';

const ficha=(requerente={},extra={})=>({id:'c1',codigo:'ABC01_001',municipioId:'m1',remessaId:'r1',situacao:'Ativo',
 requerente:{nome:'Cliente Fictício',cpf:'123.456.789',...requerente},comercial:{valorTotal:'1000',parcelas:'10',diaVencimento:'5',primeiroVencimento:''},endereco:{logradouro:'Rua A'},...extra});
const com=(r,caminho,valor)=>{const c=structuredClone(r),k=caminho.split('.'),u=k.pop();k.reduce((x,p)=>x[p],c)[u]=valor;return c;};

test('o banco ainda confere o documento em toda gravação (sem o SQL do gatilho aplicado)',()=>{
 assert.equal(BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,true);
});

test('documento antigo fora da regra: mudar coluna da linha do cliente é recusado, apontando o documento',()=>{
 const antes=ficha();
 for(const [caminho,valor] of [['requerente.nome','Outro Nome'],['codigo','ABC01_002'],['municipioId','m2'],['remessaId','r2'],['situacao','Inativo'],
  ['comercial.valorTotal','2000'],['comercial.entrada','100'],['comercial.parcelas','12'],['comercial.valorParcela','90'],['comercial.diaVencimento','10'],['comercial.primeiroVencimento','2027-01-10']]){
  const problemas=validarRegistro('processos',com(antes,caminho,valor),antes);
  assert.equal(problemas.length,1,caminho);
  const [p]=problemas;
  assert.deepEqual([p.campo,p.regra],['requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check'],caminho);
  assert.ok(REGRAS_VALIDADORES.has(p.regra));
  assert.match(p.mensagem,/^CPF do requerente: o CPF gravado deste cliente não tem 11 dígitos.*Corrija o CPF na aba Cadastro.*Financeiro\.$/,caminho);
  assert.doesNotMatch(p.mensagem,/123/,'a mensagem não repete o documento');
 }
});

test('documento antigo fora da regra: o que não grava na linha do cliente passa',()=>{
 const antes=ficha();
 for(const [caminho,valor] of [['endereco.logradouro','Rua B'],['requerente.telefone','(48) 99999-9999'],['requerente.statusCRM','Negociação'],['comercial.observacoes','Combinado por telefone']])
  assert.deepEqual(validarRegistro('processos',com(antes,caminho,valor),antes),[],caminho);
 assert.deepEqual(validarRegistro('processos',{...antes,conjuge:{nome:'Cônjuge'}},antes),[]);
 assert.deepEqual(validarRegistro('processos',antes,antes),[],'gravação sem mudança');
});

test('documento corrigido ou apagado na mesma gravação libera as outras mudanças',()=>{
 const antes=ficha();
 for(const cpf of ['123.456.789-09','12.345.678/0001-95','',null]){
  const depois=com(com(antes,'requerente.cpf',cpf),'situacao','Inativo');
  assert.deepEqual(validarRegistro('processos',depois,antes),[],String(cpf));
 }
 // Trocado por outro valor fora da regra: só a regra do documento novo, uma vez.
 const [p,...resto]=validarRegistro('processos',com(com(antes,'requerente.cpf','1234'),'requerente.nome','Outro'),antes);
 assert.equal(resto.length,0);
 assert.match(p.mensagem,/^CPF do requerente: o CPF precisa ter 11 dígitos/);
});

test('pessoa jurídica: o CNPJ gravado é o documento conferido',()=>{
 const antes=ficha({tipoPessoa:'juridica',cpf:'',cnpj:'12.345.678/0001'});
 const [p]=validarRegistro('processos',com(antes,'requerente.nome','Empresa Fictícia'),antes);
 assert.deepEqual([p.campo,p.regra],['requerente.cnpj','fin_receb_clientes_cpf_cnpj_tamanho_check']);
 assert.match(p.mensagem,/^CNPJ do requerente: o CNPJ gravado deste cliente não tem 14 dígitos/);
 assert.deepEqual(validarRegistro('processos',com(antes,'requerente.cnpj','12.345.678/0001-95'),antes),[]);
});

test('troca de tipo de pessoa sem o documento novo mantém o antigo gravado: continua recusado',()=>{
 const antes=ficha();
 const depois=com(com(com(antes,'requerente.tipoPessoa','juridica'),'requerente.cnpj',''),'requerente.nome','Empresa Fictícia');
 assert.deepEqual(validarRegistro('processos',depois,antes).map(p=>[p.campo,p.regra]),[['requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check']]);
 // Com o CNPJ novo válido, a coluna recebe o CNPJ e a gravação passa.
 assert.deepEqual(validarRegistro('processos',com(depois,'requerente.cnpj','12.345.678/0001-95'),antes),[]);
});

test('documento gravado dentro da regra, vazio, ou cliente novo: esta regra não se aplica',()=>{
 for(const cpf of ['','123.456.789-09','12.345.678/0001-95']){
  const antes=ficha({cpf});
  assert.deepEqual(validarRegistro('processos',com(antes,'situacao','Inativo'),antes),[],cpf);
 }
 assert.deepEqual(validarRegistro('processos',ficha({cpf:''}),null),[],'cliente novo sem documento');
});

test('aviso da ficha: aponta o documento, diz o tamanho e como corrigir, sem repetir o número',()=>{
 assert.equal(avisoDocumentoGravado(ficha({cpf:''})),null);
 assert.equal(avisoDocumentoGravado(ficha({cpf:'529.982.247-25'})),null);
 assert.equal(avisoDocumentoGravado({}),null);
 const a=avisoDocumentoGravado(ficha());
 assert.equal(a.campo,'requerente.cpf');
 assert.match(a.mensagem,/^O CPF gravado deste cliente tem 9 dígitos, e o banco só aceita CPF com 11 ou CNPJ com 14\. Até ele ser corrigido, não dá para salvar mudanças de nome, código, remessa, situação ou condições de venda deste cliente\. Corrija o CPF na aba Cadastro/);
 assert.doesNotMatch(a.mensagem,/123/);
 const pj=avisoDocumentoGravado(ficha({tipoPessoa:'juridica',cnpj:'1'}));
 assert.equal(pj.campo,'requerente.cnpj');assert.match(pj.mensagem,/^O CNPJ gravado deste cliente tem 1 dígito,/);
 // Com o gatilho aplicado, o banco só confere o documento quando ele muda: o aviso não promete bloqueio.
 const depoisDoSql=avisoDocumentoGravado(ficha(),{bancoConfereSempre:false});
 assert.doesNotMatch(depoisDoSql.mensagem,/não dá para salvar/);
 assert.match(depoisDoSql.mensagem,/Corrija o CPF na aba Cadastro ou, se não tiver o documento certo, peça ao Financeiro\.$/);
});

test('na fila: a gravação recusada não cria pendência e não toca o que já estava guardado',async()=>{
 const guardado={id:'p1',estado:'bloqueado_validacao',original:{modulo:'clientes',intencao:{edicoes:[]}}};
 const copia=structuredClone(guardado),itens=[guardado];
 const fila={itens,enfileirar:async p=>{itens.push(p);return p;},listar:async()=>itens,fechar:()=>{}};
 const d=criarDiarioCompartilhado({conta:'fixture',ativo:()=>true,atualizou:()=>{},fila});
 try{
  await d.atualizar();
  const antes={processos:[ficha()]};
  let erro;
  try{d.adicionar(antes,{processos:[com(ficha(),'situacao','Inativo')]},{}, {validar:true});}catch(e){erro=e;}
  assert.equal(erro?.code,'VALIDACAO_LOCAL');
  assert.deepEqual(erro.problemas.map(p=>[p.colecao,p.id,p.campo]),[['processos','c1','requerente.cpf']]);
  await d.esperar();
  assert.equal(itens.length,1,'nenhuma pendência nova');
  assert.deepEqual(itens[0],copia,'a pendência já guardada não mudou');
  // Mudança que não grava na linha do cliente segue para a fila normalmente.
  await d.adicionar(antes,{processos:[com(ficha(),'endereco.logradouro','Rua B')]},{}, {validar:true});
  assert.equal(itens.length,2);
 }finally{d.fechar();}
});
