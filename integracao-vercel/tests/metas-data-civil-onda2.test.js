import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diaCivilEvento} from '../src/calendario-ocorrencias.js';

// COD-M3: depois das 21h (horário de Brasília) o toISOString já é o dia seguinte.
const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=(ini,fim)=>{const a=fonte.indexOf(ini);assert.ok(a>0,ini);return fonte.slice(a,fonte.indexOf(fim,a+ini.length));};
class Noite extends Date { constructor(...a){super(...(a.length?a:['2026-11-17T22:30:00-03:00']));} }

test('chegada padrão da devolutiva usa o dia civil nos dois formulários',()=>{
 const analise=trecho('function ModalAnaliseDevolutiva(','\n}\n').match(/const \[chegada, setChegada\] = useState\(([^;]+)\);/)[1];
 const meta=trecho('function ModalMetaERP(','\n}\n').match(/chegadaDev: ([^,]+\)),/)[1];
 for(const expr of [analise,meta]){
  assert.doesNotMatch(expr,/toISOString/);
  const valor=new Function('Date','diaCivilEvento','meta',`return ${expr}`)(Noite,diaCivilEvento,null);
  assert.equal(valor,'2026-11-17',expr);
 }
});

test('meta que vence hoje não aparece atrasada na aba Metas do núcleo depois das 21h',()=>{
 const aba=trecho('function AbaMetasNucleo(','\n}\n');
 const hoje=aba.match(/const hoje = ([^;]+);/)[1];
 const atrasada=aba.match(/atrasada=\{([^}]+\))\}/)[1];
 const avaliar=new Function('Date','diaCivilEvento','m',`const hoje=${hoje}; return !!(${atrasada})`);
 assert.equal(avaliar(Noite,diaCivilEvento,{prazo:'2026-11-17',status:'Em andamento'}),false);
 assert.equal(avaliar(Noite,diaCivilEvento,{prazo:'2026-11-16',status:'Em andamento'}),true);
 assert.equal(avaliar(Noite,diaCivilEvento,{prazo:'2026-11-16',status:'Concluído'}),false);
});
