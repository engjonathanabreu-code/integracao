// SYNC-M7: com uma janela ou formulário aberto a atualização continua adiada,
// mas a pessoa fica sabendo que há mudanças de colegas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {acumularAviso} from '../src/avisos-registros.js';
import {resumoAdiadas,definirAdiadas,adiadaParaMeta,adiadaParaFicha,aplicarAdiadas,registrarAdiadas} from '../src/atualizacoes-adiadas.js';

test('resumo: só grupos visíveis com aviso de colega; eco próprio, presença e "*" não acendem',()=>{
 const p=new Map();
 acumularAviso(p,'usuarios',null);acumularAviso(p,'auxiliar',null);acumularAviso(p,'*');
 assert.equal(resumoAdiadas(p,new Set(['usuarios','auxiliar'])).pendente,false);
 acumularAviso(p,'metas',['m1']);
 assert.equal(resumoAdiadas(p,new Set()).pendente,false,'eco da própria gravação');
 const r=resumoAdiadas(p,new Set(['metas']),3);
 assert.deepEqual(r,{pendente:true,grupos:[],registros:{metas:['m1']},contador:3});
 assert.equal(adiadaParaMeta(r,'m1'),true);assert.equal(adiadaParaMeta(r,'m2'),false);
 acumularAviso(p,'clientes',null);
 const c=resumoAdiadas(p,new Set(['metas','clientes']));
 assert.equal(adiadaParaFicha(c,{id:'qualquer'}),true,'sem ids, qualquer ficha pode ter mudado');
 const f=resumoAdiadas(acumularAviso(new Map(),'clientes',['fin1']),new Set(['clientes']));
 assert.equal(adiadaParaFicha(f,{id:'p1',financeiroRef:'fin1'}),true);assert.equal(adiadaParaFicha(f,{id:'p2'}),false);
});

test('estado compartilhado: aplicar usa o hook registrado e some sem ele',async()=>{
 assert.equal(await aplicarAdiadas(),false);
 let chamadas=0;registrarAdiadas({aplicar:()=>{chamadas++;return true;}});
 assert.equal(await aplicarAdiadas(),true);assert.equal(chamadas,1);
 registrarAdiadas({aplicar:()=>{throw new Error('x');}});assert.equal(await aplicarAdiadas(),false);
 registrarAdiadas();definirAdiadas(null);
});
