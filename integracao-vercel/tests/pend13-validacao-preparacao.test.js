// PEND-13: na preparação, o registro de validadores só anota as regras para o
// diagnóstico. O item já guardado no aparelho segue para o servidor como antes:
// nada é bloqueado, descartado ou reescrito por causa da validação.
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {diagnosticoOperacao} from '../src/diagnostico-sincronizacao.js';
import {novaFila,CONTA,uuid} from './apoio-sync-fila.js';

const M=uuid(1),N=uuid(2);
const abertos=[];after(()=>{for(const d of abertos)d.fechar();});
function ambiente(){
 const f=novaFila(),servidor={metas:[{id:M,titulo:'Meta A',status:'Em andamento'},{id:N,titulo:'Meta B',status:'Em andamento'}]},enviados=[];
 const d=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>({db:structuredClone(servidor),bindings:[],base:{}}),
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:depois.metas.filter(r=>JSON.stringify(state.db.metas.find(x=>x.id===r.id))!==JSON.stringify(r)).map(r=>({table:'metas',key:{id:r.id},changes:r}))}),
  enviar:async(payload,pedido)=>{enviados.push(pedido);for(const op of payload)Object.assign(servidor.metas.find(r=>r.id===op.key.id),op.changes);return {aliases:{}};},
  consultarRecibo:async()=>null,confirmar:async()=>{}});
 abertos.push(d);
 // Item guardado como nos aparelhos de hoje (sem a barreira da tela): status fora da lista.
 const guardar=(id,de,para)=>f.fila.enfileirar({conta:CONTA,id:crypto.randomUUID(),unidade:JSON.stringify(['metas',id]),recursos:[JSON.stringify(['metas',id])],modulo:'metas',dependencias:[],operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[{colecao:'metas',id,antes:{existe:true,valor:{...servidor.metas.find(m=>m.id===id),status:de}},depois:{existe:true,valor:{...servidor.metas.find(m=>m.id===id),status:para}}}],arquivos:{}}});
 return {...f,d,servidor,enviados,guardar,itens:()=>f.fila.listar(CONTA)};
}

test('preparação anota a regra encontrada e não bloqueia o item já guardado',async()=>{
 const a=ambiente();
 const invalido=await a.guardar(M,'Em andamento','Pendente'),valido=await a.guardar(N,'Em andamento','Concluído');
 const original=structuredClone(invalido.original);
 await a.d.executar();
 const itens=await a.itens(),i=itens.find(x=>x.id===invalido.id),v=itens.find(x=>x.id===valido.id);
 assert.equal(a.enviados.length,2,'os dois seguem para o servidor, como antes');
 assert.deepEqual(i.preparado.validacaoLocal,[{regra:'metas_status_check',campo:'status'}],'só regra e campo, sem valores');
 assert.equal(Object.hasOwn(v.preparado,'validacaoLocal'),false,'nada anotado quando não há problema');
 assert.deepEqual(i.original,original,'o original guardado não muda');
 assert.deepEqual(diagnosticoOperacao(i).validacao,['metas_status_check']);
 assert.deepEqual(diagnosticoOperacao(v).validacao,[]);
 // Chave fora do registro (item adulterado ou de outra versão) não entra no diagnóstico.
 assert.deepEqual(diagnosticoOperacao({...i,preparado:{validacaoLocal:[{regra:'texto livre',campo:'x'}]}}).validacao,[]);
});
