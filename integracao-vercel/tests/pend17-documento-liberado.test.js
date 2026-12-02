// PEND-17 depois do SQL do gatilho (aplicado em 02/12/2026): o banco só confere o CPF/CNPJ
// quando ele muda. Para os clientes antigos com documento fora da regra, a ficha só avisa;
// mudar nome, código, remessa, situação ou condições de venda volta a gravar. O documento
// novo continua conferido. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validarRegistro,avisoDocumentoGravado,BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO} from '../src/validadores.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {erroMovimentoMunicipio} from '../src/mover-municipio.js';

const ficha=(requerente={},extra={})=>({id:'c1',codigo:'ABC01_001',municipioId:'m1',remessaId:'r1',situacao:'Ativo',
 requerente:{nome:'Cliente Fictício',cpf:'123.456.789',...requerente},comercial:{valorTotal:'1000',parcelas:'10',diaVencimento:'5',primeiroVencimento:''},endereco:{logradouro:'Rua A'},...extra});
const com=(r,caminho,valor)=>{const c=structuredClone(r),k=caminho.split('.'),u=k.pop();k.reduce((x,p)=>x[p],c)[u]=valor;return c;};

test('a regra que barrava o cliente pelo documento antigo vem desligada',()=>{
 assert.equal(BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,false);
});

test('documento antigo fora da regra: mudar a linha do cliente passa',()=>{
 const antes=ficha();
 for(const [caminho,valor] of [['requerente.nome','Outro Nome'],['codigo','ABC01_002'],['municipioId','m2'],['remessaId','r2'],['situacao','Inativo'],
  ['comercial.valorTotal','2000'],['comercial.parcelas','12'],['comercial.diaVencimento','10'],['comercial.primeiroVencimento','2027-01-10']])
  assert.deepEqual(validarRegistro('processos',com(antes,caminho,valor),antes),[],caminho);
 const pj=ficha({tipoPessoa:'juridica',cpf:'',cnpj:'12.345'});
 assert.deepEqual(validarRegistro('processos',com(pj,'situacao','Inativo'),pj),[]);
});

test('o documento novo continua conferido',()=>{
 const antes=ficha();
 const problemas=validarRegistro('processos',com(antes,'requerente.cpf','111.222'),antes);
 assert.equal(problemas.length,1);
 assert.equal(problemas[0].campo,'requerente.cpf');
 assert.deepEqual(validarRegistro('processos',com(antes,'requerente.cpf','529.982.247-25'),antes),[]);
});

test('aviso da ficha continua, sem prometer bloqueio',()=>{
 const a=avisoDocumentoGravado(ficha());
 assert.equal(a.campo,'requerente.cpf');
 assert.match(a.mensagem,/^O CPF gravado deste cliente tem 9 dígitos, e o banco só aceita CPF com 11 ou CNPJ com 14\. Corrija o CPF na aba Cadastro ou, se não tiver o documento certo, peça ao Financeiro\.$/);
 assert.doesNotMatch(a.mensagem,/não dá para salvar/);
});

test('mover de município não é barrado pelo documento antigo',()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const erro=erroMovimentoMunicipio({usuario:{id:'u',nome:'Diretora',setor:'diretoria',ativo:true},cliente:{...ficha(),id,financeiroRef:id},
  remessa:{id:'00000000-0000-4000-8000-0000000000b2',municipioId:'m2',numero:1},motivo:'Cadastrado no município errado',exigirVinculo:true});
 assert.equal(erro,'');
});

test('na fila: a mudança da linha do cliente com documento antigo vira pendência normal',async()=>{
 const itens=[];
 const fila={itens,enfileirar:async p=>{itens.push(p);return p;},listar:async()=>itens,fechar:()=>{}};
 const d=criarDiarioCompartilhado({conta:'fixture',ativo:()=>true,atualizou:()=>{},fila});
 try{
  await d.atualizar();
  await d.adicionar({processos:[ficha()]},{processos:[com(ficha(),'situacao','Inativo')]},{}, {validar:true});
  await d.esperar();
  assert.equal(itens.length,1);
 }finally{d.fechar();}
});
