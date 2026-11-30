import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatarTelefone} from '../src/telefone-mascara.js';
import {telefoneValido} from '../src/ficha-validacao.js';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');

test('UI-C12: telefone completo com DDD é formatado ao digitar',()=>{
 assert.equal(formatarTelefone('11988887777'),'(11) 98888-7777');
 assert.equal(formatarTelefone('1133334444'),'(11) 3333-4444');
 assert.equal(formatarTelefone('(11) 9888-87777'),'(11) 98888-7777','o 11º dígito move o hífen');
 assert.equal(formatarTelefone('(11) 98888-777'),'(11) 9888-8777','apagar volta ao fixo');
 assert.equal(formatarTelefone('(11) 9888-877'),'(11) 9888-877','incompleto fica como está: o apagar não trava');
 assert.equal(formatarTelefone('11 98888.7777'),'(11) 98888-7777');
 for(const v of ['(11) 98888-7777','(11) 3333-4444'])assert.ok(telefoneValido(formatarTelefone(v)),v);
});

test('UI-C12: o que não é número brasileiro completo fica exatamente como digitado',()=>{
 for(const v of ['','1','119','9888-7777','98888-7777','+55 11 98888-7777','0800 123 4567','011988887777','(11) 98888-7777 / (11) 3333-4444','ramal 22','551198888777766'])
  assert.equal(formatarTelefone(v),v,v);
 assert.equal(formatarTelefone(undefined),'');
 assert.equal(formatarTelefone(null),'');
});

test('UI-C12: os campos de telefone do cliente usam a máscara',()=>{
 assert.match(fonte,/import \{ formatarTelefone \} from "\.\/telefone-mascara\.js";/);
 assert.equal((fonte.match(/<Campo form=\{form\} rot="Telefone" path=\{P\("telefone"\)\} im="tel" fmt=\{formatarTelefone\}/g)||[]).length,2,'requerente e outras pessoas da ficha');
 assert.match(fonte,/id="mtel"[^\n]*onChange=\{\(e\) => setTelefone\(formatarTelefone\(e\.target\.value\)\)\}/,'Novo morador');
 assert.match(fonte,/id="cnt"[^\n]*onChange=\{\(e\) => setTelefoneNovo\(formatarTelefone\(e\.target\.value\)\)\}/,'Novo cliente em campo');
 assert.match(fonte,/c\.tipo === "telefone" \? formatarTelefone\(e\.target\.value\)/,'campo extra do tipo telefone');
});

test('UI-C12: no celular os campos de digitação usam 16 px, para o iPhone não dar zoom',()=>{
 const css=fonte.slice(fonte.indexOf('const CSS'),fonte.indexOf('function Modal('));
 const regra=css.match(/@media \(max-width:640px\),\(pointer:coarse\) and \(max-height:500px\)\{\.rb :is\(([^{]*)\)\{font-size:16px!important\}\}/);
 assert.ok(regra,'regra de 16 px no celular, também deitado');
 assert.match(regra[1],/^input:not\(\[type=checkbox\],\[type=radio\]/,'caixas de marcar não mudam');
 assert.match(regra[1],/,select,textarea$/);
});
