import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verificarTudo,verificarArquivo,contagem} from '../scripts/verificador-codigo.mjs';

// COD-C8: verificador de código dentro do npm test (e portanto do build).
const base=JSON.parse(readFileSync(new URL('./fixtures/verificador-codigo-base.json',import.meta.url),'utf8'));
const resultados=verificarTudo();

test('nenhum nome é usado sem declaração em src, api e server',()=>{
 const achados=Object.entries(resultados).flatMap(([a,r])=>r.naoDeclarados.map(n=>`${a}:${n.linha} ${n.nome}`));
 assert.deepEqual(achados,[],'Nome sem declaração vira ReferenceError quando a linha roda. Declare, importe ou corrija:\n'+achados.join('\n'));
});

const novos=(campo)=>{
 const atual=contagem(resultados,campo),lista=[];
 for(const [k,n] of Object.entries(atual))if(n>(base[campo][k]||0)){
  const arquivo=campo==='botoesSemAcao'?k:k.slice(0,k.lastIndexOf(':')),nome=k.slice(k.lastIndexOf(':')+1);
  const linhas=resultados[arquivo][campo].filter(x=>campo==='botoesSemAcao'||x.nome===nome).map(x=>x.linha);
  lista.push(`${k} (linhas ${linhas.join(', ')})`);
 }
 return lista;
};
test('nada novo declarado e sem uso',()=>{
 const lista=novos('naoUsados');
 assert.deepEqual(lista,[],'Variável, função ou import sem uso. Remova, ou use o que falta:\n'+lista.join('\n'));
});
test('nenhum botão novo sem ação',()=>{
 const lista=novos('botoesSemAcao');
 assert.deepEqual(lista,[],'<button> sem onClick, sem type="submit" e fora de <form>:\n'+lista.join('\n'));
});

test('o verificador acusa os três tipos de problema',()=>{
 const r=verificarArquivo('exemplo.jsx',`import {usado,sobra} from './x.js';
export function Tela({a}){ const resto=1; try { usado(); } catch (e) {} const {x,...outros}=a;
 return <div><button>Sem ação</button><button onClick={()=>naoExiste()}>Ok</button><form><button>Enviar</button></form><Lucide.Icone/>{typeof talvez}{outros}</div>; }`);
 assert.deepEqual(r.naoDeclarados.map(x=>x.nome),['naoExiste','Lucide']);
 assert.deepEqual(r.naoUsados.map(x=>x.nome).sort(),['resto','sobra']);
 assert.equal(r.botoesSemAcao.length,1);
});
