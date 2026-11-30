import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {podeMoverClientes,destinosMover,movimentoDoCliente,planejarMovimento,aplicarMovimento,resumoMovimento} from '../src/mover-clientes.js';
import {permissoes} from '../src/permissoes.js';
import {lerApp} from './helpers/fonte-src.mjs';

const base=()=>({
 remessas:[{id:'r1',municipioId:'m',numero:1},{id:'r2',municipioId:'m',numero:2},{id:'rx',municipioId:'outro',numero:1}],
 nucleos:[{id:'n1',municipioId:'m',remessaId:'r1',codigo:'N1'},{id:'n2',municipioId:'m',remessaId:'r2',codigo:'N2'},{id:'nl',municipioId:'m',remessaId:null,codigo:'NL'}],
 processos:[
  {id:'a',codigo:'GUA01_001',municipioId:'m',remessaId:'r1',nucleoId:'n1',situacao:'Ativo'},
  {id:'b',codigo:'GUA01_002',municipioId:'m',remessaId:'r1',nucleoId:'nl',situacao:'Ativo'},
  {id:'c',codigo:'GUA01_003',municipioId:'m',remessaId:'r1',nucleoId:'',situacao:'Cancelado'},
  {id:'d',codigo:'GUA01_004',municipioId:'m',remessaId:'r1',nucleoId:'',situacao:'Ativo',_resumo:true},
  {id:'e',codigo:'GUA02_001',municipioId:'m',remessaId:'r2',nucleoId:'n2',situacao:'Ativo'},
 ],
});

test('EDI-C12: quem edita a ficha pode mover; Consulta não',()=>{
 assert.equal(podeMoverClientes(permissoes({setor:'comercial',ativo:true})),true);
 assert.equal(podeMoverClientes(permissoes({setor:'consulta',ativo:true})),false);
 assert.equal(podeMoverClientes(permissoes({setor:'comercial',ativo:false})),false);
 assert.equal(podeMoverClientes(null),false);
});

test('EDI-C12: destinos são as remessas do município e os núcleos que já têm remessa',()=>{
 const {remessas,nucleos}=destinosMover(base(),'m');
 assert.deepEqual(remessas.map(r=>r.id),['r1','r2']);
 assert.deepEqual(nucleos.map(n=>n.id),['n1','n2']);
});

test('EDI-C12: mover para remessa segue a ficha: sai do núcleo de outra remessa, mantém o núcleo sem remessa',()=>{
 const db=base();
 const {mover,ignorados}=planejarMovimento(db,db.processos,{tipo:'remessa',id:'r2'});
 assert.deepEqual(mover.map(m=>[m.id,m.remessaId,m.nucleoId,m.saiDoNucleo]),[['a','r2','',true],['b','r2','nl',false]]);
 assert.deepEqual(ignorados.map(i=>i.id),['c','d','e']);
 assert.match(ignorados[0].motivo,/cancelado/);assert.match(ignorados[1].motivo,/carregado/);assert.match(ignorados[2].motivo,/Já está/);
 assert.deepEqual(mover[0].de,{remessaId:'r1',nucleoId:'n1'});
 assert.match(movimentoDoCliente(db,db.processos[0],{tipo:'remessa',id:'rx'}).motivo,/município/);
});

test('EDI-C12: mover para núcleo leva também à remessa do núcleo; núcleo sem remessa não é destino',()=>{
 const db=base();
 const {mover,ignorados}=planejarMovimento(db,[db.processos[0],db.processos[1],db.processos[4]],{tipo:'nucleo',id:'n2'});
 assert.deepEqual(mover.map(m=>[m.id,m.remessaId,m.nucleoId]),[['a','r2','n2'],['b','r2','n2']]);
 assert.deepEqual(ignorados.map(i=>i.id),['e']);
 assert.match(movimentoDoCliente(db,db.processos[0],{tipo:'nucleo',id:'nl'}).motivo,/ainda não está em uma remessa/);
 assert.match(movimentoDoCliente(db,db.processos[0],null).motivo,/destino/);
});

test('EDI-C12: a gravação confere de novo na versão atual e não muda o código',()=>{
 const d=base();
 aplicarMovimento(d,'a',{tipo:'nucleo',id:'n2'});
 assert.deepEqual([d.processos[0].remessaId,d.processos[0].nucleoId,d.processos[0].codigo],['r2','n2','GUA01_001']);
 assert.throws(()=>aplicarMovimento(d,'a',{tipo:'nucleo',id:'n2'}),/Já está/);
 d.processos[1].situacao='Inativo';
 assert.throws(()=>aplicarMovimento(d,'b',{tipo:'remessa',id:'r2'}),/inativo/);
 assert.throws(()=>aplicarMovimento(d,'sumiu',{tipo:'remessa',id:'r2'}),/não encontrado/);
});

test('EDI-C12: resumo diz quantos foram, onde parou e quantos ficaram de fora',()=>{
 assert.equal(resumoMovimento({movidos:3,total:3}),'3 clientes movidos de 3.');
 assert.equal(resumoMovimento({movidos:1,total:4,ignorados:2,erro:'Sem conexão.',codigoErro:'GUA01_002'}),'1 cliente movido de 4. Parou em GUA01_002: Sem conexão. Esse e os seguintes não foram alterados. 2 ficaram de fora.');
 assert.equal(resumoMovimento({movidos:0,total:1,erro:'Recusado',codigoErro:'X'}),'0 clientes movidos de 1. Parou em X: Recusado. Esse não foi alterado.');
 assert.equal(resumoMovimento({movidos:0,total:3,erro:'Sem resposta.',codigoErro:'X',pendente:true}),'0 clientes movidos de 3. Parou em X: Sem resposta. A gravação de X não foi confirmada pelo servidor: confira em Pendências de sincronização. Os seguintes não foram alterados.');
});

test('EDI-C12: a lista de moradores usa a seleção e grava um cliente por vez, confirmado',async()=>{
 const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 const modal=app.slice(app.indexOf('function ModalMoverClientes('),app.indexOf('function TabProcessos('));
 assert.match(modal,/AMBIENTE\.DEMO \? mutar : mutar\.confirmado/);
 assert.match(modal,/for \(const item of plano\.mover\) \{/);
 assert.match(modal,/await gravar\(\(d\) => aplicarMovimento\(d, item\.id, destino\)/);
 assert.match(modal,/break; \}/,'para no primeiro erro');
 const tabela=app.slice(app.indexOf('function TabProcessos('),app.indexOf('function TabQuadro('));
 assert.match(tabela,/podeMoverClientes\(permissoes\(usuario\)\)/);
 assert.match(tabela,/e\.stopPropagation\(\)/,'marcar não abre a ficha');
 assert.equal((lerApp().match(/<TabProcessos [^>]*usuario=\{usuario\} mutar=\{mutar\} setToast=\{setToast\}/g)||[]).length,2);
});
