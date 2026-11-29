// SYNC-M8: sair com alterações guardadas avisa, e a tela de entrada mostra
// quantas cada conta guarda neste aparelho (sem tocar na fila).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {abrirFilaIntencoes} from '../src/fila-intencoes.js';
import {criarIndexedDBMemoria} from './apoio-indexeddb-memoria.js';
import {contarPendenciasPorConta,textoPendenciasLogin,textoSairComPendencias} from '../src/pendencias-por-conta.js';
import {uuid} from './apoio-sync-fila.js';

const meta=(fila,conta,id=crypto.randomUUID())=>fila.enfileirar({conta,id,unidade:JSON.stringify(['metas',id]),recursos:[JSON.stringify(['metas',id])],modulo:'metas',dependencias:[],operacoes:[],preparar:true,base:{},
 intencao:{edicoes:[{colecao:'metas',id,antes:{existe:true,valor:{id,titulo:'a'}},depois:{existe:true,valor:{id,titulo:'b'}}}],arquivos:{}}});

test('contagem por conta lê a fila sem alterar itens e ignora os encerrados',async()=>{
 const mem=criarIndexedDBMemoria(),nome='fila-m8',fila=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome});
 const A=uuid(1),B=uuid(2);
 await meta(fila,A);await meta(fila,A);const fechado=await meta(fila,B);
 mem.editar(nome,B,fechado.id,i=>{i.estado='confirmado';});
 await meta(fila,B);
 const antes=JSON.stringify(await fila.listar(A));
 assert.deepEqual(await contarPendenciasPorConta({fila}),{[A]:2,[B]:1});
 assert.equal(JSON.stringify(await fila.listar(A)),antes);
 assert.deepEqual(await contarPendenciasPorConta({fila:abrirFilaIntencoes({indexedDB:criarIndexedDBMemoria().indexedDB,nome:'vazia'})}),{});
});

test('textos de saída e de entrada',()=>{
 assert.equal(textoSairComPendencias(0),'');
 assert.match(textoSairComPendencias(1),/^Há 1 alteração guardada neste aparelho que ainda não foi enviada\. Ela fica guardada para esta conta e só será enviada quando você entrar de novo nesta conta, conectado, neste aparelho\. Sair mesmo assim\?$/);
 assert.match(textoSairComPendencias(3),/^Há 3 alterações guardadas .* ainda não foram enviadas\. Elas ficam guardadas .* só serão enviadas/);
 assert.equal(textoPendenciasLogin({}),'');
 const usuarios=[{erpRef:'a',nome:'Ana'}];
 assert.equal(textoPendenciasLogin({a:1},usuarios),'Este aparelho guarda 1 alteração ainda não enviada de Ana. Ela só é enviada quando a mesma conta entrar conectada neste aparelho.');
 assert.equal(textoPendenciasLogin({a:2,b:1},usuarios),'Este aparelho guarda 2 alterações ainda não enviadas de Ana; 1 alteração ainda não enviada de outra conta. Elas só são enviadas quando a mesma conta entrar conectada neste aparelho.');
});

test('Sair pergunta antes de deixar alterações guardadas; a entrada mostra a contagem',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(app,/if\(naoEnviadas&&!AMBIENTE\.DEMO&&!window\.confirm\(textoSairComPendencias\(naoEnviadas\)\)\)return;/);
 assert.match(app,/guardadas=\{guardadasLogin\}/);
});
