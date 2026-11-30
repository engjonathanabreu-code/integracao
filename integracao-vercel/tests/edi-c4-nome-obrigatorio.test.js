import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {avisoErrosCadastro,campoFaltando,MENSAGEM_NOME_FALTANDO,MENSAGEM_CAMPO_FALTANDO} from '../src/interface-regras.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
const cadastro=readFileSync(new URL('../src/AbaCadastro.jsx',import.meta.url),'utf8');
const bloco=cadastro.slice(cadastro.indexOf('function BlocoPessoa('),cadastro.indexOf('function BlocoEndereco('));

test('EDI-C4: nome vazio impede salvar e o campo de nome fica destacado',()=>{
 const aviso=avisoErrosCadastro(['Nome do requerente, que é obrigatório','CEP da residência']);
 assert.equal(aviso.mensagem,'Corrija antes de salvar: Nome do requerente, que é obrigatório, CEP da residência.');
 assert.deepEqual(aviso.faltando,['requerente.nome']);
 assert.deepEqual(avisoErrosCadastro(['Razão social do requerente, que é obrigatória','CNPJ do requerente, que é obrigatório a partir da etapa Contrato']).faltando,['requerente.nome','requerente.cnpj']);
 const form={faltando:['requerente.nome']};
 assert.equal(campoFaltando(form,'requerente.nome','',MENSAGEM_NOME_FALTANDO),MENSAGEM_NOME_FALTANDO);
 assert.equal(campoFaltando(form,'requerente.nome','   ',MENSAGEM_NOME_FALTANDO),MENSAGEM_NOME_FALTANDO,'só espaços conta como vazio');
 assert.equal(campoFaltando(form,'requerente.nome','Maria',MENSAGEM_NOME_FALTANDO),'');
 assert.equal(campoFaltando({faltando:['requerente.cpf']},'requerente.cpf',''),MENSAGEM_CAMPO_FALTANDO,'a mensagem padrão do CPF não muda');
});

test('EDI-C4: o Salvar da ficha confere o nome antes de enviar',()=>{
 for(const msg of ['"Nome do requerente, que é obrigatório"','"Razão social do requerente, que é obrigatória"'])assert.ok(ficha.includes(msg),msg);
 assert.match(ficha,/if \(!String\(rascunho\.requerente\.nome \|\| ""\)\.trim\(\)\) invalidos\.push\(/);
 assert.ok(ficha.indexOf('rascunho.requerente.nome || ""')<ficha.indexOf('if (invalidos.length) {'),'a conferência entra antes do bloqueio');
 assert.equal((bloco.match(/campoFaltando\(form, P\("nome"\), x\.nome, MENSAGEM_NOME_FALTANDO\)/g)||[]).length,2,'nome completo e razão social');
});
