import test from 'node:test';
import assert from 'node:assert/strict';
import {alterarFunil,descreverHistorico,funilVazio} from '../src/funil-institucional.js';
const contexto={institucionais:[],municipios:[],nucleos:[],autor:'Pessoa fictícia',data:'2026-10-14T12:00:00Z'};
const cidade=(i,etapa='prospeccao')=>({tipo:'cidade',id:`c${i}`,nome:`Cidade ${i}`,uf:'SC',etapa});
test('cadastro institucional independente de Clientes, relação 1:N sem teto de núcleos',()=>{
 const vazio=funilVazio(),snapshot=structuredClone(contexto);let f=alterarFunil(vazio,cidade(0),contexto);
 for(let i=0;i<30;i++)f=alterarFunil(f,{tipo:'nucleo',nucleoId:`n${i}`,cidadeId:'c0',nome:`Núcleo ${i}`,carteira:'reserva'},contexto);
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',carteira:'venda'},contexto);
 assert.equal(f.nucleos.length,30);assert.ok(f.nucleos.every(n=>n.cidadeId==='c0'));assert.equal(f.nucleos[0].carteira,'venda');assert.equal(f.cidades[0].etapa,'carteiras');assert.equal(vazio.cidades.length,0);assert.deepEqual(contexto,snapshot);
});
test('Prospecção acompanha quatro municípios sem nenhum cadastro externo',()=>{
 let f=funilVazio();for(let i=0;i<4;i++)f=alterarFunil(f,cidade(i),contexto);
 assert.throws(()=>alterarFunil(f,cidade(4),contexto),/quatro municípios/);
 assert.throws(()=>alterarFunil(f,{...cidade(4),institucionalId:'ausente'},contexto),/não crie novos vínculos/);
 assert.throws(()=>alterarFunil(f,{...cidade(4),institucionalId:null},contexto),/quatro municípios/);
 assert.throws(()=>alterarFunil(f,{...cidade(4),municipioId:'m0'},contexto),/não crie novos vínculos/);assert.equal(f.cidades.length,4);
});
test('candidata legada mantém campos e histórico sem associação por nome',()=>{
 const base={versao:1,cidades:[{id:'c0',nome:'Cidade antiga',uf:'RS',municipioId:null,etapa:'nuvens',extra:'preservar'}],nucleos:[],historico:[{id:'hist',data:'2026-01-01'}]},original=structuredClone(base);
 const f=alterarFunil(base,{...base.cidades[0],tipo:'cidade',etapa:'prospeccao'},contexto);
 assert.equal(f.cidades[0].nome,'Cidade antiga');assert.equal(f.cidades[0].extra,'preservar');assert.equal(f.cidades[0].municipioId,null);assert.deepEqual(f.historico[0],base.historico[0]);assert.deepEqual(base,original);
});
test('núcleo legado preserva identificadores e município ao mover etapa',()=>{
 const base={versao:1,cidades:[{id:'c0',nome:'Cidade antiga',uf:'SC',municipioId:'m0',etapa:'carteiras'}],nucleos:[{nucleoId:'n0',municipioId:'m0',carteira:'reserva',extra:'preservar'}],historico:[]};
 const f=alterarFunil(base,{tipo:'nucleo',nucleoId:'n0',carteira:'venda'},contexto);assert.deepEqual(f.cidades,base.cidades);assert.deepEqual(f.nucleos,[{...base.nucleos[0],carteira:'venda'}]);assert.equal(base.nucleos[0].carteira,'reserva');
});
test('núcleos exigem Prospecção e continuam independentes de cadastros externos',()=>{
 let f=alterarFunil(null,cidade(0,'nuvens'),contexto);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',cidadeId:'c0',nome:'Núcleo',carteira:'reserva'},contexto),/Prospecção/);
 f=alterarFunil(f,cidade(0),contexto);f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',cidadeId:'c0',nome:'Núcleo',carteira:'reserva'},contexto);
 assert.throws(()=>alterarFunil(f,{...cidade(0,'carteiras'),institucionalId:'i1'},contexto),/não crie novos vínculos/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n1',cidadeId:'c0',nome:'Núcleo',carteira:'reserva'},contexto),/já está/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',carteira:'invalida'},contexto),/etapa válida/);
});

test('referência institucional anterior não exige disponibilidade nem é apagada ao avançar',()=>{
 const base={versao:1,cidades:[{id:'c0',nome:'Cidade antiga',uf:'RS',institucionalId:'i-antigo',municipioId:'m-antigo',etapa:'nuvens'}],nucleos:[],historico:[]};
 const f=alterarFunil(base,{...base.cidades[0],tipo:'cidade',etapa:'prospeccao'},contexto);assert.equal(f.cidades[0].institucionalId,'i-antigo');assert.equal(f.cidades[0].municipioId,'m-antigo');assert.equal(f.cidades[0].etapa,'prospeccao');assert.equal(base.cidades[0].etapa,'nuvens');
});

test('cards nas três etapas com título, município e detalhes do vendedor',()=>{
 let f=alterarFunil(null,cidade(0),contexto);
 for(const [i,carteira] of ['reserva','preparacao','venda'].entries())f=alterarFunil(f,{tipo:'nucleo',nucleoId:`n${i}`,cidadeId:'c0',nome:`Card ${i}`,carteira,descricao:`  Contexto ${i}  `},contexto);
 assert.deepEqual(f.nucleos.map(n=>[n.carteira,n.descricao]),[['reserva','Contexto 0'],['preparacao','Contexto 1'],['venda','Contexto 2']]);
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',descricao:'Novo passo'},contexto);assert.equal(f.nucleos[0].descricao,'Novo passo');assert.equal(f.nucleos[0].carteira,'reserva');
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',descricao:'   '},contexto);assert.equal('descricao' in f.nucleos[0],false);
 const semDetalhes=alterarFunil(f,{tipo:'nucleo',nucleoId:'n9',cidadeId:'c0',nome:'Sem detalhes',carteira:'venda'},contexto).nucleos.at(-1);assert.equal('descricao' in semDetalhes,false);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',descricao:'x'.repeat(2001)},contexto),/2000/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n5',cidadeId:'c0',nome:'Sem etapa'},contexto),/etapa válida/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0'},contexto),/Nada a alterar/);
});
test('arquivar tira município das Nuvens/Prospecção do quadro, libera vaga e preserva tudo para restaurar',()=>{
 let f=funilVazio();for(let i=0;i<4;i++)f=alterarFunil(f,cidade(i),contexto);
 f=alterarFunil(f,cidade(4,'nuvens'),contexto);
 f=alterarFunil(f,{tipo:'arquivo',id:'c0',nome:'Cidade 0',arquivar:true},contexto);
 const c0=f.cidades.find(c=>c.id==='c0');assert.deepEqual(c0.arquivado,{em:contexto.data,por:contexto.autor});assert.equal(c0.etapa,'prospeccao');assert.equal(f.cidades.length,5);
 f=alterarFunil(f,cidade(4),contexto);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',id:'c0',arquivar:false},contexto),/Libere uma vaga/);
 assert.throws(()=>alterarFunil(f,{...cidade(0,'nuvens')},contexto),/arquivado/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n',cidadeId:'c0',nome:'Card',carteira:'reserva'},contexto),/Prospecção/);
 f=alterarFunil(f,{tipo:'arquivo',id:'c4',arquivar:true},contexto);
 f=alterarFunil(f,{tipo:'arquivo',id:'c0',arquivar:false},contexto);assert.equal('arquivado' in f.cidades.find(c=>c.id==='c0'),false);
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n',cidadeId:'c1',nome:'Card',carteira:'reserva'},contexto);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',id:'c1',arquivar:true},contexto),/Nuvens ou em Prospecção/);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',id:'c4',arquivar:true},contexto),/já está arquivado/);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',id:'zz',arquivar:true},contexto),/não encontrado/);
 assert.equal(f.historico.filter(h=>h.acao.tipo==='arquivo').length,3);
});
test('arquivar card de Reserva, Preparação ou Venda preserva etapa e detalhes e permite restaurar',()=>{
 let f=alterarFunil(funilVazio(),cidade(0),contexto);
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',cidadeId:'c0',nome:'Card A',carteira:'preparacao',descricao:'Contato'},contexto);
 for(const [i,carteira] of [[1,'reserva'],[2,'venda']])f=alterarFunil(f,{tipo:'nucleo',nucleoId:`n${i}`,cidadeId:'c0',nome:`Card ${i}`,carteira},contexto);
 for(const id of ['n0','n1','n2'])f=alterarFunil(f,{tipo:'arquivo',nucleoId:id,nome:id,arquivar:true},contexto);
 const n0=f.nucleos.find(n=>n.nucleoId==='n0');
 assert.deepEqual(n0.arquivado,{em:contexto.data,por:contexto.autor});assert.equal(n0.carteira,'preparacao');assert.equal(n0.descricao,'Contato');
 assert.equal(f.nucleos.length,3);assert.equal(f.cidades[0].etapa,'carteiras');
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',carteira:'venda'},contexto),/Restaure-o/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',descricao:'Outra'},contexto),/Restaure-o/);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',nucleoId:'n0',arquivar:true},contexto),/já está arquivado/);
 assert.throws(()=>alterarFunil(f,{tipo:'nucleo',nucleoId:'n9',cidadeId:'c0',nome:'card a',carteira:'reserva'},contexto),/card arquivado com este título/);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',nucleoId:'zz',arquivar:true},contexto),/Card não encontrado/);
 f=alterarFunil(f,{tipo:'arquivo',nucleoId:'n0',nome:'Card A',arquivar:false},contexto);
 assert.equal('arquivado' in f.nucleos.find(n=>n.nucleoId==='n0'),false);
 assert.throws(()=>alterarFunil(f,{tipo:'arquivo',nucleoId:'n0',arquivar:false},contexto),/não está arquivado/);
 f=alterarFunil(f,{tipo:'nucleo',nucleoId:'n0',carteira:'venda'},contexto);assert.equal(f.nucleos.find(n=>n.nucleoId==='n0').carteira,'venda');
 assert.equal(descreverHistorico({tipo:'arquivo',nucleoId:'n0',nome:'Card A',arquivar:true}),'Card “Card A” arquivado');
 assert.equal(descreverHistorico({tipo:'arquivo',nucleoId:'n0',nome:'Card A',arquivar:false}),'Card “Card A” restaurado');
 assert.equal(descreverHistorico({tipo:'arquivo',id:'c0',nome:'Cidade 0',arquivar:true}),'Cidade 0 arquivado');
});
