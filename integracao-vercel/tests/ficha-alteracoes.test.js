import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {achatar,camposAlteradosFicha} from '../src/ficha-alteracoes.js';

test('COD-C7: vazio, ausente e número em texto não contam como alteração',()=>{
 const salvo={codigo:'A1',requerente:{nome:'Ana',renda:1500},endereco:{}};
 assert.deepEqual(camposAlteradosFicha({codigo:'A1',requerente:{nome:'Ana',renda:'1500',telefone:''},endereco:{numero:null}},salvo),[]);
 assert.deepEqual(camposAlteradosFicha({...salvo,requerente:{nome:'Ana Maria',renda:1500}},salvo),['requerente.nome']);
 assert.deepEqual(camposAlteradosFicha(salvo,null),['codigo','requerente.nome','requerente.renda']);
 assert.deepEqual(achatar({a:{b:[1,{c:2}]}}),{'a.b.0':1,'a.b.1.c':2});
});

test('COD-C7: aviso de rascunho e atualização vinda dos colegas usam a mesma comparação',()=>{
 const fonte=readFileSync(new URL('../src/PaginaProcesso.jsx',import.meta.url),'utf8');
 const pagina=fonte.slice(fonte.indexOf('function PaginaProcesso('),fonte.indexOf('  const confirmarCadastro = async () => {'));
 const efeito=pagina.slice(pagina.indexOf('useEffect(()=>{'),pagina.indexOf('},[p]);'));
 assert.match(efeito,/if \(camposAlteradosFicha\(rascunho, baseFormulario\.current\)\.length\) return;/);
 assert.doesNotMatch(efeito,/JSON\.stringify/);
 assert.match(pagina,/const alterados = camposAlteradosFicha\(rascunho, baseFormulario\.current\);/);
 // Antes: um campo tocado e esvaziado (''), sem nada a salvar, parava a ficha de receber a mudança do colega.
 const rascunho={codigo:'A1',requerente:{nome:'Ana',telefone:''}},base={codigo:'A1',requerente:{nome:'Ana'}};
 assert.notEqual(JSON.stringify(rascunho),JSON.stringify(base));
 assert.equal(camposAlteradosFicha(rascunho,base).length,0);
});
