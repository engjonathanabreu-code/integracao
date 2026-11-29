import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=(inicio,fim)=>fonte.slice(fonte.indexOf(inicio),fonte.indexOf(fim));

test('UI-M6: Devolutivas liga e desliga como os outros botões da barra de Metas',()=>{
 const pagina=trecho('function PaginaMetas(','function AbaMetasNucleo(');
 const botao=pagina.match(/<button[^\n]*?<Reply size=\{16\} \/>Devolutivas<\/button>/)[0];
 assert.match(botao,/onClick=\{\(\) => setTela\(tela === "devolutivas" \? "home" : "devolutivas"\)\}/,'segundo toque volta à visão atual, para qualquer perfil');
 for(const [tela,rotulo] of [['os','Ordens de Serviço'],['ativas','Metas Ativas']])
  assert.match(pagina,new RegExp(`setTela\\(tela === "${tela}" \\? "home" : "${tela}"\\)[^\\n]*${rotulo}`),`${rotulo} segue o mesmo padrão`);
});

test('UI-M7: a barra geral de Metas esconde semana, busca, setor e densidade onde eles não têm efeito',async()=>{
 const {controlesBarraMetas}=await import('../src/interface-regras-onda2.js');
 assert.deepEqual(controlesBarraMetas('home'),{semana:true,filtros:true});
 for(const tela of ['ativas','os'])assert.deepEqual(controlesBarraMetas(tela),{semana:false,filtros:true},tela);
 for(const tela of ['planejamento','devolutivas','oficios',undefined])assert.deepEqual(controlesBarraMetas(tela),{semana:false,filtros:false},String(tela));
 const pagina=trecho('function PaginaMetas(','function AbaMetasNucleo(');
 const barra=pagina.slice(pagina.indexOf('const barra = ('),pagina.indexOf('  return (\n'));
 assert.match(pagina,/const controles = controlesBarraMetas\(tela\);\n  const barra = \(/);
 assert.match(barra,/\{controles\.semana && <><button[^\n]*aria-label="Semana anterior"/);
 assert.match(barra,/\{controles\.filtros && <label className="metas-busca-titulo">/);
 assert.match(barra,/\{controles\.filtros && <select className="inp"[^\n]*aria-label="Filtrar por setor"/);
 assert.match(barra,/\{controles\.filtros && <button className="btn btn-sm" onClick=\{\(\) => setCompacto/);
 // Os filtros escondidos não alteram o que o Planejamento futuro mostra: ele lê db.metas direto.
 assert.match(pagina,/tela==='planejamento' && gerencia && <PlanejamentoMetas db=\{db\}/);
 // Botões de troca de visão e de criação continuam sempre à vista.
 for(const r of ['Ordens de Serviço','Devolutivas','Ofícios','Metas Ativas','Nova Meta'])assert.match(barra,new RegExp(`\\n        (\\{gerencia && )?<button[^\\n]*${r}</button>`),r);
});
