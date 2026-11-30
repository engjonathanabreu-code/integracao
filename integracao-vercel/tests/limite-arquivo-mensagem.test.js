// PEND-08: a mensagem de tamanho precisa dizer o limite que o código aplica.
// "passa de 3 MB" e "passa de 8 MB" apareciam em checagens feitas com MAX_ARQUIVO (25 MB).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler=nome=>fs.readFileSync(new URL('../src/'+nome,import.meta.url),'utf8');
const app=ler('App.jsx');
const limite=app.match(/^const MAX_ARQUIVO = (\d+) \* 1024 \* 1024;$/m);

test('PEND-08: nenhuma checagem com MAX_ARQUIVO anuncia outro limite em MB',()=>{
 assert.ok(limite,'MAX_ARQUIVO deve continuar declarado em MB inteiros no App.jsx');
 const mb=Number(limite[1]);
 assert.equal(mb,25);
 let checagens=0;
 for(const arquivo of fs.readdirSync(new URL('../src/',import.meta.url)).filter(n=>/\.jsx?$/.test(n))){
  ler(arquivo).split('\n').forEach((linha,i)=>{
   if(!/>\s*MAX_ARQUIVO\b/.test(linha))return;
   checagens++;
   for(const [,anunciado] of linha.matchAll(/(\d+(?:[.,]\d+)?)\s*MB/g))
    assert.equal(Number(anunciado.replace(',','.')),mb,`${arquivo}:${i+1} recusa acima de ${mb} MB, mas a mensagem diz ${anunciado} MB`);
  });
 }
 assert.ok(checagens>=2,'as checagens de tamanho com MAX_ARQUIVO deveriam ter sido encontradas');
});

test('PEND-08: o rótulo do modelo do município anuncia o mesmo limite da checagem',()=>{
 const rotulo=app.split('\n').find(l=>l.includes('htmlFor="prfmun"'));
 assert.ok(rotulo,'rótulo do envio de modelo do município');
 assert.match(rotulo,/até \{MAX_ARQUIVO \/ 1024 \/ 1024\} MB\)/);
 assert.doesNotMatch(rotulo,/\d\s*MB/);
});
