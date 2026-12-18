import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// 07/12/2026: a tela de Configurações deixou de abrir ("undefined is not an object
// (evaluating 'y.nome.split')") porque havia um usuário guardado sem nome. A lista
// e o formulário de usuários não podem depender de o nome existir.
const c=readFileSync(new URL('../src/PaginaConfig.jsx',import.meta.url),'utf8');

test('Configurações: usuário sem nome não derruba a lista nem o formulário',()=>{
 assert.doesNotMatch(c,/\b[a-z]\.nome\.split\(/,'nenhum nome é dividido sem antes virar texto');
 assert.match(c,/String\(u\.nome \|\| ""\)\.split\(" "\)\.filter\(Boolean\)/);
 assert.match(c,/u\.nome \|\| "Usuário sem nome"/);
 assert.match(c,/nome: String\(inicial\.nome \|\| ""\), email: String\(inicial\.email \|\| ""\)/);
});

test('iniciais do cartão: nome ausente, vazio ou com espaços sobrando',()=>{
 const iniciais=nome=>String(nome || "").split(" ").filter(Boolean).map((x) => x[0]).slice(0, 2).join("").toUpperCase() || "?";
 assert.equal(iniciais(undefined),'?');assert.equal(iniciais(null),'?');assert.equal(iniciais(''),'?');
 assert.equal(iniciais('  pessoa   ficticia de teste '),'PF');assert.equal(iniciais('Único'),'Ú');
});
