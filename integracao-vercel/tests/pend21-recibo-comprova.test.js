import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reciboComprovaGravacao} from '../src/recibo-operacoes.js';
import {criarConfirmacoesMutacoes} from '../src/confirmacao-mutacoes.js';

// PEND-21 (decisão D2): o recibo tipado do servidor vale como comprovante.
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ops=[{table:'metas',key:{id:id(1)},changes:{titulo:'novo'}}],pedido=id(9);
const recibo=()=>({aliases:{},protocoloRecibo:1,pedido,confirmadoEm:'2026-12-03T12:00:00Z',resultados:[{indice:0,tipo:'registro',tabela:'metas',chave:{id:id(1)},removido:false,canonico:{titulo:'novo'},versao:'a'.repeat(32)}]});

test('recibo tipado válido do mesmo pedido comprova a gravação',()=>{
 assert.equal(reciboComprovaGravacao(recibo(),ops,pedido),true);
 // Registro que outra pessoa apagou depois: disponivel:false ainda prova a aplicação.
 const apagado=recibo();Object.assign(apagado.resultados[0],{disponivel:false,versao:null,canonico:null});
 assert.equal(reciboComprovaGravacao(apagado,ops,pedido),true);
});

test('recibo antigo, de outro pedido, incompleto ou sem operações não comprova',()=>{
 const {protocoloRecibo,...antigo}=recibo();
 assert.equal(reciboComprovaGravacao(antigo,ops,pedido),false);
 assert.equal(reciboComprovaGravacao(recibo(),ops,id(8)),false);
 assert.equal(reciboComprovaGravacao({...recibo(),resultados:[]},ops,pedido),false);
 assert.equal(reciboComprovaGravacao(recibo(),[],pedido),false);
 assert.equal(reciboComprovaGravacao(null,ops,pedido),false);
});

const base=()=>({nucleos:[{id:'n',memorial:{texto:'anterior'}}],auditoria:[]});
const mudar=(b,a,fn)=>{const d=structuredClone(b);fn(d);d.auditoria.unshift({id:a});return d;};

test('com comprovante, leitura com valor mais novo encerra como salvo e não bloqueia',async()=>{
 const c=criarConfirmacoesMutacoes(),antes=base(),depois=mudar(antes,'a',d=>{d.nucleos[0].memorial.texto='meu';});
 const p=c.aguardar('a',antes,depois);
 const remoto=mudar(depois,'x',d=>{d.nucleos[0].memorial.texto='colega escreveu depois';});
 c.confirmar(depois,remoto,{pedido:'p',comprovado:true});
 assert.equal((await p).confirmado,true);
});

test('sem comprovante (recibo antigo), a mesma leitura continua divergente',async()=>{
 const c=criarConfirmacoesMutacoes(),antes=base(),depois=mudar(antes,'a',d=>{d.nucleos[0].memorial.texto='meu';});
 const p=c.aguardar('a',antes,depois);
 c.confirmar(depois,antes,{pedido:'p'});
 await assert.rejects(p,{code:'LEITURA_DIVERGENTE'});
});

test('o diário só compara campo a campo quando o recibo não comprova',()=>{
 const src=readFileSync(new URL('../src/use-dados-compartilhados.js',import.meta.url),'utf8');
 assert.match(src,/const comprovado=reciboComprovaGravacao\(item\.recibo,item\.payload,item\.pedido\);/);
 assert.match(src,/if\(item\.preparado&&!comprovado&&!alteracoesConfirmadas\(/);
 assert.match(src,/if\(!comprovado\|\|e\.code!=='LEITURA_DIVERGENTE'\)throw e;/);
 assert.match(src,/operacoes:item\.payload\|\|\[\],comprovado\}\)/);
});
