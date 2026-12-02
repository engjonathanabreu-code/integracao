// PEND-16: depois da religação pela Diretoria, a edição presa por SVINC naquela ficha
// ganha um rearme único (padrão de podeRearmarCadastro), sem laço. Fila fictícia real
// (IndexedDB em memória, relógio simulado); somente dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,blank,id} from './fixture.js';
import {projetar} from '../src/dados-compartilhados.js';
import {fichasReligadas,podeRearmarVinculo} from '../src/vinculo-ficha.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {carregarFilaFicticia,CONTA} from './apoio-fila-ficticia.js';

const FICHA=id(211);
// Estado lido do servidor com a ficha da pendência ligada (ou não) ao cliente.
function estado(ligada){
 const base=fixture();
 base.fin_receb_clientes.push({id:FICHA,municipio_id:id(2),remessa_id:id(3),codigo:'TST01_111',nome:'Cliente Fictício 11',cpf_cnpj:'',ativo:true});
 base.integracao_moradores=[{colecao:'processos',registro_id:FICHA,criado_por:id(1),referencia_tabela:ligada?'fin_receb_clientes':'processos_kanban',referencia_id:ligada?FICHA:id(70),dados:{codigo:'TST01_111',remessaId:id(3)}}];
 return projetar(base,blank());
}
const semMudanca=(a,b)=>{const {estado,proximaTentativa,vinculoReligadoRearmado,atualizadoEm,...r}=a;const {estado:e2,proximaTentativa:p2,vinculoReligadoRearmado:v2,atualizadoEm:u2,...s}=b;return [r,s];};

test('só com o vínculo confirmado no servidor a ficha presa por SVINC é candidata ao rearme',async()=>{
 const f=await carregarFilaFicticia();
 try{
  const itens=await f.fila.listar(CONTA),preso=itens.find(i=>i.id===f.id('recusa-vinculo'));
  assert.equal(preso.erro.codigo,'CLIENTE_SEM_VINCULO_CANONICO');
  assert.deepEqual(fichasReligadas(itens,estado(false)),[],'ainda sem vínculo: nada a rearmar');
  assert.deepEqual(fichasReligadas(itens,estado(true)),[FICHA]);
  assert.deepEqual(fichasReligadas(itens,null),[],'sem estado lido, nada');
  assert.deepEqual(fichasReligadas(itens.map(i=>i===preso?{...i,leaseAte:f.relogio.agora-1}:i),estado(true),f.relogio.agora),[FICHA],'reserva antiga, já vencida, não impede');
  assert.deepEqual(fichasReligadas(itens.map(i=>i===preso?{...i,leaseAte:f.relogio.agora+1}:i),estado(true),f.relogio.agora),[],'reservado agora');
  // Pedido já fixado, já enviado ou já rearmado não é candidato.
  for(const muda of [{payload:[{table:'x'}]},{enviadoEm:1},{recibo:{}},{vinculoReligadoRearmado:true},{estado:'pendente_local'},{erro:{codigo:'PT409'}}])
   assert.equal(podeRearmarVinculo({...preso,...muda},[FICHA],f.relogio.agora),false,JSON.stringify(muda));
  assert.equal(podeRearmarVinculo({...preso,leaseAte:f.relogio.agora+1000},[FICHA],f.relogio.agora),false,'reservado por outra aba');
 }finally{await f.fila.fechar();}
});

test('rearme único: volta a ser tentado uma vez, sem mudar identidade, contadores nem outros itens',async()=>{
 const f=await carregarFilaFicticia(),alvo=f.id('recusa-vinculo');
 try{
  await f.fila.listar(CONTA);
  const antes=f.fotografia();
  assert.equal(await f.fila.rearmarVinculo(CONTA,[id(999)]),0,'outra ficha: nada muda');
  assert.deepEqual(f.fotografia(),antes);
  assert.equal(await f.fila.rearmarVinculo(CONTA,[FICHA]),1);
  const item=f.ler('recusa-vinculo'),original=antes.intencoes.find(i=>i.conta===CONTA&&i.id===alvo);
  assert.equal(item.estado,'pendente_local');assert.equal(item.proximaTentativa,f.relogio.agora);assert.equal(item.vinculoReligadoRearmado,true);
  const [r,s]=semMudanca(item,original);assert.deepEqual(r,s,'pedido, original, erro, contadores e marcas anteriores intactos');
  const depois=f.fotografia();
  assert.deepEqual(depois.intencoes.filter(i=>!(i.conta===CONTA&&i.id===alvo)),antes.intencoes.filter(i=>!(i.conta===CONTA&&i.id===alvo)),'outros itens intactos');
  assert.deepEqual(depois.originais,antes.originais);
  assert.equal(await f.fila.rearmarVinculo(CONTA,[FICHA]),0,'a segunda chamada não rearma de novo');
 }finally{await f.fila.fechar();}
});

test('sem laço: se a preparação recusa de novo, a pendência fica parada e não é rearmada outra vez',async()=>{
 const f=await carregarFilaFicticia(),alvo=f.id('recusa-vinculo'),eventos=[];
 // O servidor ainda não confirma o vínculo na leitura da preparação.
 const d=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{eventos.push('leitura');return {db:{processos:[]},base:{fin_receb_clientes:[],integracao_moradores:[]}};},
  preparar:async()=>{eventos.push('preparar');return {operacoes:[]};},enviar:async()=>{eventos.push('envio');return {};},
  consultarRecibo:async()=>{eventos.push('recibo');return null;},confirmar:async()=>{}});
 try{
  await d.atualizar();
  const religadas=fichasReligadas(d.itens(),estado(true));
  assert.equal(await d.rearmarVinculo(religadas),1);
  await d.executar({id:alvo});
  const item=f.ler('recusa-vinculo');
  assert.deepEqual(eventos,['leitura'],'preparou de novo, sem enviar nada');
  assert.equal(item.estado,'bloqueado_validacao');assert.equal(item.erro.codigo,'CLIENTE_SEM_VINCULO_CANONICO');
  assert.equal(item.vinculoReligadoRearmado,true);
  assert.deepEqual(fichasReligadas(d.itens(),estado(true)),[],'não é candidato de novo');
  assert.equal(await d.rearmarVinculo([FICHA]),0);
  assert.equal(item.payload,undefined);assert.equal(item.enviadoEm,undefined);
 }finally{d.fechar();}
});
