// SYNC-C8: ficha com rascunho aberto confere só ela no servidor e avisa
// quando outra pessoa a alterou; a tela não é trocada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fichaMudouNoServidor} from '../src/atualizacoes-adiadas.js';

const base={
 fin_receb_clientes:[{id:'f1',nome:'Ana',municipio_id:'m',valor_global:1500,cpf_cnpj:'1',extra_rpc:'x'},{id:'f2',nome:'Bia'}],
 integracao_moradores:[{colecao:'processos',registro_id:'p1',referencia_tabela:'fin_receb_clientes',referencia_id:'f1',dados:{telefone:'1',requerente:{nome:'Ana'}}}],
};
const ficha={id:'p1',financeiroRef:'f1'};
const igual=()=>({clientes:[{id:'f1',nome:'Ana',municipio_id:'m',valor_global:'1500.00',cpf_cnpj:'1'}],complementos:[{colecao:'processos',registro_id:'p1',referencia_tabela:'fin_receb_clientes',referencia_id:'f1',dados:{requerente:{nome:'Ana'},telefone:'1'},updated_at:'2026-11-29'}]});

test('mesma ficha (colunas diferentes entre leituras, número em texto) não é mudança',()=>{
 assert.equal(fichaMudouNoServidor(base,igual(),ficha),false);
});
test('mudança no Financeiro, no complemento, ficha removida ou oculta é mudança',()=>{
 const a=igual();a.clientes[0].nome='Ana Souza';assert.equal(fichaMudouNoServidor(base,a,ficha),true);
 const b=igual();b.complementos[0].dados.telefone='2';assert.equal(fichaMudouNoServidor(base,b,ficha),true);
 const c=igual();c.complementos.push({colecao:'processos',registro_id:'p1b',referencia_id:'f1',dados:{}});assert.equal(fichaMudouNoServidor(base,c,ficha),true);
 assert.equal(fichaMudouNoServidor(base,{clientes:[],complementos:[],indisponivel:true},ficha),true);
});
test('outra ficha alterada não acende o aviso desta',()=>{
 assert.equal(fichaMudouNoServidor(base,igual(),ficha),false);
 assert.equal(fichaMudouNoServidor(base,null,ficha),false);
});
