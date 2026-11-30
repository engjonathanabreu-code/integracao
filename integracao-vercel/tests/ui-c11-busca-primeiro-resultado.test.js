import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {indiceAtivoBusca} from '../src/busca-clientes.js';

test('UI-C11: o primeiro resultado da busca de cliente já vem selecionado',()=>{
 const r=[{id:'a'},{id:'b'},{id:'c'}];
 assert.equal(indiceAtivoBusca(r,null),0,'sem escolha pelas setas, Enter abre o primeiro');
 assert.equal(indiceAtivoBusca(r,'c'),2,'escolha pelas setas é mantida');
 assert.equal(indiceAtivoBusca(r,'sumiu'),0,'escolha que saiu da lista volta ao primeiro');
 assert.equal(indiceAtivoBusca([],null),-1,'sem resultado, nada selecionado');
 assert.equal(indiceAtivoBusca(),-1);
});

test('UI-C11: a busca usa a regra no destaque, nas setas e no Enter',()=>{
 const tela=readFileSync(new URL('../src/BuscaClientes.jsx',import.meta.url),'utf8');
 assert.match(tela,/const ativo = indiceAtivoBusca\(resultados, clienteAtivo\);/);
 assert.match(tela,/e\.key === 'Enter' && visivel && resultados\[ativo\]/,'Enter abre o selecionado');
 assert.match(tela,/aria-selected=\{ativo === i\}/,'leitor de tela anuncia o primeiro como selecionado');
});
