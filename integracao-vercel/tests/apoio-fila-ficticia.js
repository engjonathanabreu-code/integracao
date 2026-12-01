// PEND-12 (Fase 1): carrega a fila fictícia de referência
// (tests/fixtures/fila-ficticia-fase1.json) numa fila real, com IndexedDB em
// memória e relógio simulado. É a fila no formato que os aparelhos têm hoje,
// gerada pelo código do commit f0ef086 (tests/fixtures/gerar-fila-ficticia.mjs):
// todo código novo da fila tem de abri-la sem perder nem mudar item sem motivo.
//
// Uso (mesma forma de novaFila em apoio-sync-fila.js):
//   const f=await carregarFilaFicticia();
//   const itens=await f.fila.listar(CONTA);          // abre: roda a migração da abertura
//   f.id('recusa-varios')                            // identificador pelo rótulo
//   f.ler('dep-b')                                   // item como está gravado agora
//   f.editar('dep-b',i=>{...})                       // monta um estado a partir dele
//   f.relogio.agora+=60000                           // o relógio só anda aqui
//   f.consultarRecibo(item)                          // o que o servidor responderia
// Os rótulos, com a descrição de cada item, estão em `rotulos` no arquivo.
// O relógio começa no momento da fotografia (`geradaEm`): reservas e intervalos
// de tentativa da fila são relativos a ele.
// Somente dados inventados; nenhuma rede ou armazenamento real.
import {readFileSync} from 'node:fs';
import {abrirFilaIntencoes} from '../src/fila-intencoes.js';
import {criarIndexedDBMemoria} from './apoio-indexeddb-memoria.js';

const ARQUIVO=new URL('./fixtures/fila-ficticia-fase1.json',import.meta.url);
const LOJAS=['intencoes','originais','sequencias'];
// A: aparelho de uso diário, com todos os estados. B: rascunho antigo importado
// com recibo. C: só o rascunho antigo ilegível. D: aparelho de campo parado.
export const CONTA='conta-fixture',CONTA_B='conta-fixture-b',CONTA_C='conta-fixture-c',CONTA_CAMPO='conta-fixture-campo';
export const CONTAS=[CONTA,CONTA_B,CONTA_C,CONTA_CAMPO];
// Cópia nova a cada chamada: quem altera não contamina outro teste.
export const lerFilaFicticia=()=>JSON.parse(readFileSync(ARQUIVO,'utf8'));
// Mesma ordem do arquivo, para comparar com deepEqual.
export const ordenarBanco=({intencoes,originais,sequencias})=>({
 intencoes:[...intencoes].sort((a,b)=>a.conta.localeCompare(b.conta)||a.ordem-b.ordem||a.id.localeCompare(b.id)),
 originais:[...originais].sort((a,b)=>a.conta.localeCompare(b.conta)||a.checksum.localeCompare(b.checksum)),
 sequencias:[...sequencias].sort((a,b)=>a.conta.localeCompare(b.conta))});
const pedido=p=>new Promise((ok,falha)=>{p.onsuccess=()=>ok(p.result);p.onerror=()=>falha(p.error);});

export async function carregarFilaFicticia({agora=null,aleatorio=()=>1}={}){
 const dados=lerFilaFicticia(),mem=criarIndexedDBMemoria(),relogio={agora:agora??dados.geradaEm};
 const nome='fila-ficticia-'+Math.random().toString(36).slice(2);
 const abrir=()=>abrirFilaIntencoes({indexedDB:mem.indexedDB,nome,agora:()=>relogio.agora,aleatorio});
 // As lojas são criadas pelo código em teste (contarPorConta só lê, não migra);
 // os registros entram pela própria API do IndexedDB, com as chaves que ele definiu.
 const criadora=abrir();await criadora.contarPorConta();await criadora.fechar();
 const banco=await pedido(mem.indexedDB.open(nome,1));
 await new Promise((ok,falha)=>{
  const tx=banco.transaction(LOJAS,'readwrite');tx.oncomplete=ok;tx.onabort=()=>falha(tx.error||new Error('A fila fictícia não foi carregada.'));
  for(const loja of LOJAS)for(const registro of dados.banco[loja])tx.objectStore(loja).put(registro);
 });
 const rotulo=nomeOuId=>dados.rotulos[nomeOuId]||null;
 const alvo=(nomeOuId,conta)=>rotulo(nomeOuId)||{conta:conta||CONTA,id:nomeOuId};
 const linhas=loja=>[...(mem.registros(nome,loja)?.values()||[])].map(v=>structuredClone(v));
 return {fila:abrir(),abrir,mem,relogio,nome,dados,
  // Identificador do item pelo rótulo do arquivo.
  id:nomeDoRotulo=>{const r=rotulo(nomeDoRotulo);if(!r)throw new Error('Rótulo ausente na fila fictícia: '+nomeDoRotulo);return r.id;},
  rotuloDe:(itemId,conta=CONTA)=>Object.entries(dados.rotulos).find(([,r])=>r.id===itemId&&r.conta===conta)?.[0]||null,
  // Aceitam rótulo ou identificador (este, na conta A ou na conta informada).
  ler:(nomeOuId,conta)=>{const a=alvo(nomeOuId,conta);return mem.ler(nome,a.conta,a.id);},
  editar:(nomeOuId,fn,conta)=>{const a=alvo(nomeOuId,conta);return mem.editar(nome,a.conta,a.id,fn);},
  // Conteúdo atual das três lojas, na ordem do arquivo.
  fotografia:()=>ordenarBanco(Object.fromEntries(LOJAS.map(loja=>[loja,linhas(loja)]))),
  // Resposta de integracao_consultar_pedido no servidor fictício que gerou a
  // fila: o recibo emitido para o pedido, ou null explícito (nada foi gravado).
  consultarRecibo:async item=>structuredClone(dados.recibosNoServidor[item.pedido]??null),
  // Texto do rascunho do protocolo 1 que o aparelho ainda guarda (diario.migrar).
  rascunhoLegado:(conta=CONTA)=>dados.rascunhosLegados[conta]??null};
}
