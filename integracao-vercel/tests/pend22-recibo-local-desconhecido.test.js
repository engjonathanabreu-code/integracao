// PEND-22 (auditoria de 30/11/2026, C-confirmacao correção 8): recibo que só
// existe no aparelho e que o servidor diz, duas vezes, não conhecer.
// Somente dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {processarIntencao} from '../src/fila-intencoes.js';
import {reciboLocalDescartavel} from '../src/recibo-operacoes.js';
import {CONTA,uuid,novaFila,enfileirarMeta} from './apoio-sync-fila.js';

const sessao={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null};
const ops=[{table:'metas',key:{id:uuid(1)},changes:{titulo:'Depois'}}];

async function comReciboLocal(recibo){
 const t=novaFila(),p=await enfileirarMeta(t.fila);
 t.editar(p.id,i=>{Object.assign(i,{payload:structuredClone(ops),recibo,estado:'confirmado_aguardando_leitura',fase:'releitura',proximaTentativa:0,
  erro:{codigo:'LEITURA_DIVERGENTE',categoria:'leitura',fase:'releitura'}});});
 return {...t,p};
}

test('null explícito duas vezes: o recibo local sai de cena e o mesmo pedido é enviado',async()=>{
 const {fila,ler,relogio,p}=await comReciboLocal({aliases:{}});
 let envios=0,consultas=0;const pedidos=[];
 const opcoes={...sessao,consultarRecibo:async()=>{consultas++;return null;},reler:async()=>{},
  enviar:async i=>{envios++;pedidos.push(i.pedido);assert.deepEqual(i.payload,ops);return {aliases:{}};}};
 // Primeira resposta null: continua guardando o recibo, sem envio.
 await assert.rejects(processarIntencao(fila,opcoes),{code:'RECIBO_INCONCLUSIVO'});
 assert.equal(envios,0);assert.ok(ler(p.id).recibo);assert.equal(ler(p.id).reciboAusenteServidor,1);
 // Segunda resposta null em outra passagem: recibo guardado à parte, volta a resultado desconhecido.
 relogio.agora+=10*60_000;
 const solto=await processarIntencao(fila,opcoes);
 assert.equal(envios,0);assert.equal(solto.estado,'resultado_desconhecido');
 const guardado=ler(p.id);
 assert.equal(guardado.recibo,undefined);assert.deepEqual(guardado.reciboLocalDescartado.recibo,{aliases:{}});
 // Próxima passagem: consulta de novo e, com null, envia o MESMO pedido.
 const final=await processarIntencao(fila,opcoes);
 assert.equal(envios,1);assert.deepEqual(pedidos,[p.pedido]);assert.ok(final.recibo);
 assert.equal(consultas,3);
});

test('recibo tipado, consulta inconclusiva ou recibo encontrado nunca descartam o recibo local',async()=>{
 const tipado={aliases:{},protocoloRecibo:1,pedido:'x',confirmadoEm:'2026-12-03T00:00:00Z',resultados:[]};
 assert.equal(reciboLocalDescartavel({estado:'confirmado_aguardando_leitura',recibo:tipado,payload:ops}),false);
 assert.equal(reciboLocalDescartavel({estado:'confirmado_aguardando_leitura',recibo:{aliases:{}},payload:[]}),false);
 assert.equal(reciboLocalDescartavel({estado:'confirmado_aguardando_leitura',recibo:{aliases:{}},payload:ops}),true);
 for(const resposta of [undefined,false,{aliases:{outro:'a'}}]){
  const {fila,ler,relogio,p}=await comReciboLocal({aliases:{}});let envios=0;
  const opcoes={...sessao,consultarRecibo:async()=>resposta,reler:async()=>{},enviar:async()=>{envios++;return {aliases:{}};}};
  for(let n=0;n<3;n++){await assert.rejects(processarIntencao(fila,opcoes),{code:'RECIBO_INCONCLUSIVO'});relogio.agora+=10*60_000;}
  assert.equal(envios,0);assert.deepEqual(ler(p.id).recibo,{aliases:{}});assert.equal(ler(p.id).reciboAusenteServidor,undefined);
 }
});
