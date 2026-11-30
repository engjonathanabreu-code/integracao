import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {conciliarEdicoes} from '../src/concorrencia.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
const codigo=transformSync(readFileSync(new URL('../src/RevisaoConcorrencia.jsx',import.meta.url),'utf8'),{loader:'jsx',jsx:'transform',format:'cjs'}).code;
const modulo={exports:{}};
new Function('require','module','exports','React',codigo)(()=>React,modulo,modulo.exports,React);
const RevisaoConcorrencia=modulo.exports.default;

const base={requerente:{nome:'Maria',telefone:'47 3333-4444',email:''},conjuge:{nome:''}};
const meu={requerente:{nome:'Maria Souza',telefone:'47 99999-0000',email:''},conjuge:{nome:''}};
const atual={requerente:{nome:'Maria de Souza',telefone:'47 3333-4444',email:'maria@exemplo.com'},conjuge:{nome:''}};

test('EDI-C7/SYNC-C6: conflito no mesmo campo vem com meu valor e o valor atual, e a escolha resolve',()=>{
 const {conflitos,dados}=conciliarEdicoes(base,meu,atual);
 assert.deepEqual(conflitos.map(c=>[c.caminho.join('.'),c.local,c.remoto]),[['requerente.nome','Maria Souza','Maria de Souza']]);
 assert.equal(dados.requerente.telefone,'47 99999-0000','campo que só eu mudei segue');
 assert.equal(dados.requerente.email,'maria@exemplo.com','campo que só o colega mudou segue');
 const chave=conflitos[0].chave;
 assert.equal(conciliarEdicoes(base,meu,atual,{[chave]:'local'}).dados.requerente.nome,'Maria Souza');
 const ficouAtual=conciliarEdicoes(base,meu,atual,{[chave]:'remoto'});
 assert.equal(ficouAtual.dados.requerente.nome,'Maria de Souza');assert.deepEqual(ficouAtual.conflitos,[]);
 assert.equal(ficouAtual.dados.requerente.telefone,'47 99999-0000','escolher o atual num campo não desfaz o resto da edição');
});

test('EDI-C7/SYNC-C6: a revisão mostra cada campo com o nome da ficha, meu valor e o atual',()=>{
 const {conflitos}=conciliarEdicoes({requerente:{nome:'Maria',email:''}},{requerente:{nome:'Maria Souza',email:'a@b.com'}},{requerente:{nome:'Maria de Souza',email:''+'c@d.com'}});
 const html=renderToStaticMarkup(React.createElement(RevisaoConcorrencia,{conflitos,dados:{},resolver(){},rotular:c=>`Rótulo ${c.caminho.join('.')}`}));
 assert.match(html,/<legend>Rótulo requerente\.nome<\/legend>/);
 assert.match(html,/<legend>Rótulo requerente\.email<\/legend>/);
 assert.match(html,/Sua alteração: Maria Souza/);
 assert.match(html,/Valor atual compartilhado: Maria de Souza/);
 assert.match(html,/Base original: Não informado/,'texto vazio aparece como Não informado');
 assert.match(html,/Salvar escolhas e continuar/);
 assert.match(renderToStaticMarkup(React.createElement(RevisaoConcorrencia,{conflitos,dados:{},resolver(){}})),/<legend>Nome<\/legend>/,'sem rotular, o rótulo genérico continua');
});

test('EDI-C7/SYNC-C6: a ficha lista os campos em conflito e salva de novo com as escolhas',()=>{
 assert.match(ficha,/conciliarEdicoes\(baseFormulario\.current, rascunho, remoto, escolhas\)/);
 assert.match(ficha,/throw Object\.assign\(new Error\(`A ficha mudou nos mesmos campos \(\$\{conflitos\.length\}\)\. Escolha abaixo qual valor fica em cada um\.`\), \{ conflitosFicha: conflitos \}\);/);
 assert.match(ficha,/const conflitos = e\?\.conflitosFicha \|\| e\?\.cause\?\.conflitosFicha;/,'o erro chega embrulhado pela gravação confirmada');
 assert.match(ficha,/<RevisaoConcorrencia conflitos=\{conflitosCadastro\} dados=\{rascunho\} rotular=\{\(c\) => rotuloCaminho\(c\.caminho\.join\("\."\), \[\.\.\.defs, \.\.\.CONFRONTANTES\]\)\}/);
 assert.match(ficha,/resolver=\{async \(novas\) => \{ escolhasCadastro\.current = \{ \.\.\.escolhasCadastro\.current, \.\.\.novas \}; setConflitosCadastro\(\[\]\); setErroCadastro\(""\); await salvar\(\); \}\}/);
 assert.match(ficha,/escolhasCadastro\.current = \{\}; setConflitosCadastro\(\[\]\); \} \}\)\}>Descartar<\/button>/,'descartar limpa as escolhas');
});
