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
