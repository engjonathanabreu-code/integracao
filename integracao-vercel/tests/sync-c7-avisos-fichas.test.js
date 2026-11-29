// SYNC-C7: aviso de Clientes com o id da ficha editada relê só as fichas
// abertas neste aparelho, sem baixar o município aberto de novo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {acumularAviso,planejarAvisos,fichasDoAviso} from '../src/avisos-registros.js';
import {atualizarFichas} from '../src/sincronizacao-clientes.js';

test('fichasDoAviso: casa pelo id da ficha ou pelo id financeiro e ignora resumos',()=>{
 const processos=[{id:'p1',financeiroRef:'f1'},{id:'p2',financeiroRef:'f2',_resumo:true},{id:'p3'},{id:'p4',financeiroRef:'f4'}];
 assert.deepEqual(fichasDoAviso(['f1','p3','f2','fx'],processos).map(p=>p.id),['p1','p3']);
 assert.deepEqual(fichasDoAviso([],processos),[]);assert.deepEqual(fichasDoAviso(null,processos),[]);
});

test('Clientes com ids viram releitura de fichas; sem ids, o grupo como antes',()=>{
 const p=acumularAviso(new Map(),'clientes',['f1']);acumularAviso(p,'clientes',['f2']);
 assert.deepEqual(planejarAvisos(p),{completo:false,grupos:[],registros:{clientes:['f1','f2']}});
 acumularAviso(p,'clientes',null);
 assert.deepEqual(planejarAvisos(p),{completo:false,grupos:['clientes'],registros:{}});
});

test('releitura da ficha avisada troca só as linhas dela na base',async()=>{
 const base={fin_receb_clientes:[{id:'f1',nome:'Ana',municipio_id:'m'},{id:'f9',nome:'Outro',municipio_id:'m'}],
  integracao_moradores:[{colecao:'processos',registro_id:'p1',referencia_tabela:'fin_receb_clientes',referencia_id:'f1',dados:{telefone:'1'}},{colecao:'processos',registro_id:'p9',referencia_tabela:'fin_receb_clientes',referencia_id:'f9',dados:{}}],integracao_complementos:[]};
 const lidas=[];
 const ler=async c=>{lidas.push(c.id);return {clientes:[{id:'f1',nome:'Ana Souza',municipio_id:'m'}],complementos:[{colecao:'processos',registro_id:'p1',referencia_tabela:'fin_receb_clientes',referencia_id:'f1',dados:{telefone:'2'}}]};};
 const alvo=fichasDoAviso(['f1'],[{id:'p1',financeiroRef:'f1'},{id:'p9',financeiroRef:'f9'}]);
 await atualizarFichas(base,alvo,ler,{isolarFalhas:true,anterior:structuredClone(base)});
 assert.deepEqual(lidas,['p1']);
 assert.equal(base.fin_receb_clientes.find(c=>c.id==='f1').nome,'Ana Souza');
 assert.equal(base.fin_receb_clientes.find(c=>c.id==='f9').nome,'Outro');
 assert.equal(base.integracao_moradores.find(e=>e.registro_id==='p1').dados.telefone,'2');
 assert.equal(base.integracao_moradores.length,2);
});
