// PEND-13: a gravação da tela que o banco recusaria é recusada no diário, antes
// de entrar na fila, apontando o campo. Nada é guardado, nada é dividido, e o que
// já está na fila não muda.
import test from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';

const filaFalsa=(iniciais=[])=>{
 const itens=[...iniciais];
 return {itens,enfileirar:async p=>{itens.push(p);return p;},listar:async()=>itens,fechar:()=>{}};
};
const diario=fila=>criarDiarioCompartilhado({conta:'fixture',ativo:()=>true,atualizou:()=>{},fila});
const meta=(status,extra={})=>({id:'m1',titulo:'Meta',status,...extra});

test('gravação inválida da tela não cria item na fila e aponta o campo',async()=>{
 const fila=filaFalsa(),d=diario(fila);
 try{
  const antes={metas:[meta('Em andamento')],processos:[]};
  const depois={metas:[meta('Feito')],processos:[{id:'c1',codigo:'ABC 01',requerente:{cpf:'123'}}]};
  let erro;
  try{d.adicionar(antes,depois,{}, {validar:true});}catch(e){erro=e;}
  assert.ok(erro,'recusa síncrona, antes de qualquer gravação');
  assert.equal(erro.code,'VALIDACAO_LOCAL');assert.equal(erro.naoEnviada,true);
  assert.deepEqual(erro.problemas.map(p=>[p.colecao,p.id,p.campo]),[['metas','m1','status'],['processos','c1','codigo'],['processos','c1','requerente.cpf']]);
  assert.match(erro.message,/Status da meta: .* Código do cliente: .* CPF do requerente: /);
  await d.esperar();
  assert.equal(fila.itens.length,0,'nenhum item na fila');
  assert.equal(d.itens().length,0,'nenhuma gravação pendente no aparelho');
  // A mesma gravação, corrigida, entra na fila normalmente (um pedido por registro).
  const corrigido={metas:[meta('Concluído')],processos:[{id:'c1',codigo:'ABC01_001',requerente:{cpf:'123.456.789-09'}}]};
  await d.adicionar(antes,corrigido,{}, {validar:true});
  assert.equal(fila.itens.length,2);
 }finally{d.fechar();}
});

test('sem a marca da tela (abertura, rascunho antigo, retomada) nada é recusado',async()=>{
 const fila=filaFalsa(),d=diario(fila);
 try{
  await d.adicionar({metas:[]},{metas:[meta('Status antigo')]});
  await d.adicionar({metas:[]},{metas:[meta('Outro antigo',{id:'m2'})]},{}, {substituirId:'x'});
  assert.equal(fila.itens.length,2);
 }finally{d.fechar();}
});

test('item já guardado com valor inválido continua na fila, sem mudança',async()=>{
 const guardado={id:'p1',estado:'bloqueado_validacao',original:{modulo:'metas',intencao:{edicoes:[{colecao:'metas',id:'m1',antes:{existe:true,valor:meta('Em andamento')},depois:{existe:true,valor:meta('Feito')}}]}}};
 const copia=structuredClone(guardado),fila=filaFalsa([guardado]),d=diario(fila);
 try{
  await d.atualizar();
  // Outra alteração da mesma meta, que não toca no status antigo: aceita.
  await d.adicionar({metas:[meta('Feito')]},{metas:[meta('Feito',{titulo:'Meta revisada'})]},{}, {validar:true});
  // Nova tentativa de gravar um status inválido: recusada, sem tocar no item guardado.
  assert.throws(()=>d.adicionar({metas:[meta('Feito')]},{metas:[meta('Pendente')]},{}, {validar:true}),{code:'VALIDACAO_LOCAL'});
  await d.esperar();
  assert.equal(fila.itens.length,2);
  assert.deepEqual(fila.itens[0],copia,'o item guardado não foi alterado');
 }finally{d.fechar();}
});

test('gravação válida dividida por registro: validada uma vez, antes de dividir',async()=>{
 const fila=filaFalsa(),d=diario(fila);
 try{
  let erro;
  try{d.adicionar({metas:[]},{metas:[meta('Em andamento'),meta('Errado',{id:'m2'})]},{}, {validar:true});}catch(e){erro=e;}
  assert.equal(erro?.code,'VALIDACAO_LOCAL');
  await d.esperar();
  assert.equal(fila.itens.length,0,'nem a parte válida entra: a gravação é uma só para quem salvou');
 }finally{d.fechar();}
});
