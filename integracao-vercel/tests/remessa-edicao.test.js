import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {numeroRemessaEditavel,dadosRemessaAoSalvar,remessaNoFinanceiro,AVISO_NUMERO_REMESSA_TRAVADO} from '../src/remessa-edicao.js';

const doFinanceiro={id:'00000000-0000-4000-8000-000000000001',municipioId:'m',numero:3,titulo:'Dalbérgia',origem:['ERP'],externo:{financeiro:'00000000-0000-4000-8000-000000000001'}};
const local={id:'r1',municipioId:'m',numero:2,titulo:'',origem:[]};

test('EDI-C10: remessa do Financeiro tem o número travado; nova e local continuam livres',()=>{
 assert.equal(remessaNoFinanceiro(doFinanceiro),true);
 assert.equal(numeroRemessaEditavel(doFinanceiro),false);
 assert.equal(numeroRemessaEditavel(undefined),true,'remessa nova escolhe o número');
 assert.equal(numeroRemessaEditavel(local),true,'demonstração sem Financeiro');
 assert.match(AVISO_NUMERO_REMESSA_TRAVADO,/Financeiro/);
});

test('EDI-C10: salvar a remessa do Financeiro mantém o número e grava o título',()=>{
 assert.deepEqual(dadosRemessaAoSalvar(doFinanceiro,{numero:7,titulo:'Novo título'}),{numero:3,titulo:'Novo título'});
 assert.deepEqual(dadosRemessaAoSalvar(local,{numero:7,titulo:'x'}),{numero:7,titulo:'x'});
 assert.deepEqual(dadosRemessaAoSalvar(undefined,{numero:1,titulo:''}),{numero:1,titulo:''});
});

test('EDI-C10: Editar remessa usa a trava no campo e no salvar',async()=>{
 const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 const modal=app.slice(app.indexOf('function ModalRemessa('),app.indexOf('function ModalNucleo('));
 assert.match(modal,/numeroRemessaEditavel\(inicial\)/);
 assert.match(modal,/id="rnum"[^>]*disabled=\{numeroTravado\}/);
 assert.match(modal,/AVISO_NUMERO_REMESSA_TRAVADO/);
 assert.match(app,/const dados = dadosRemessaAoSalvar\(inicial, dadosTela\)/);
});
