import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {achatar,camposAlteradosFicha,rascunhoAposRecarga} from '../src/ficha-alteracoes.js';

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
 assert.match(efeito,/setRascunho\(\(atual\)=>\{ const r=rascunhoAposRecarga\(atual, base, proximo\);/);
 assert.doesNotMatch(efeito,/camposAlteradosFicha\(rascunho,/);
 assert.doesNotMatch(efeito,/JSON\.stringify/);
 assert.match(pagina,/const alterados = camposAlteradosFicha\(rascunho, baseFormulario\.current\);/);
 // Antes: um campo tocado e esvaziado (''), sem nada a salvar, parava a ficha de receber a mudança do colega.
 const rascunho={codigo:'A1',requerente:{nome:'Ana',telefone:''}},base={codigo:'A1',requerente:{nome:'Ana'}};
 assert.notEqual(JSON.stringify(rascunho),JSON.stringify(base));
 assert.equal(camposAlteradosFicha(rascunho,base).length,0);
});

test('ficha chega de novo logo depois de a pessoa escolher um valor: a escolha fica',()=>{
 const base={codigo:'A1',requerente:{statusCRM:'Proposta enviada'}};
 const proximo={codigo:'A1',requerente:{statusCRM:'Proposta enviada'}};
 const escolhido={codigo:'A1',requerente:{statusCRM:'Negociação'}};
 // Antes, o efeito decidia com o rascunho da renderização em que a ficha mudou (ainda sem a escolha) e a apagava.
 assert.equal(rascunhoAposRecarga(escolhido,base,proximo),escolhido);
 // Sem alteração, a tela adota a versão nova, inclusive a mudança do colega.
 const doColega={codigo:'A1',requerente:{statusCRM:'Contrato'}};
 assert.equal(rascunhoAposRecarga({...base},base,doColega),doColega);
 assert.equal(rascunhoAposRecarga({codigo:'A1',requerente:{statusCRM:'Proposta enviada',telefone:''}},base,doColega),doColega);
});
