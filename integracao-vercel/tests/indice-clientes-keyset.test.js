import test from 'node:test';
import assert from 'node:assert/strict';
import {lerIndiceClientes,lerPorChave,definirSessao} from '../src/dados-compartilhados.js';
const chave=n=>'r'+String(n).padStart(5,'0');
// Servidor fictício que respeita order/limit/gt como o PostgREST, e recusa offset.
function servidor(tabelas){
 const chamadas=[];
 const fetchImpl=async input=>{
  const u=new URL(input),tabela=u.pathname.split('/').pop();chamadas.push(u);
  assert.equal(u.searchParams.has('offset'),false,'nenhuma página por offset');
  const ordem=u.searchParams.get('order'),limite=Number(u.searchParams.get('limit')),depois=u.searchParams.get(ordem)?.replace(/^gt\./,'');
  const linhas=tabelas[tabela].filter(r=>depois==null||r[ordem]>depois).sort((a,b)=>a[ordem]<b[ordem]?-1:1).slice(0,limite);
  return Response.json(linhas);
 };
 return {fetchImpl,chamadas};
}
test('BD-C1: índice de clientes pagina pela última chave lida, sem repetir nem perder registros',async()=>{
 const complementos=Array.from({length:1001},(_,i)=>({registro_id:chave(1000-i),referencia_id:null,nome:'Pessoa '+i}));
 const clientes=Array.from({length:501},(_,i)=>({id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,nome:'Cliente '+i}));
 const {fetchImpl,chamadas}=servidor({integracao_moradores:complementos,fin_receb_clientes:clientes});
 const anterior=global.fetch;global.fetch=fetchImpl;definirSessao({user:{id:'keyset'},access_token:'ficticio',expires_in:3600});
 try{
  const indice=await lerIndiceClientes();
  assert.equal(indice.complementos.length,1001);assert.equal(new Set(indice.complementos.map(e=>e.registro_id)).size,1001);
  assert.equal(indice.clientes.length,501);
  const moradores=chamadas.filter(u=>u.pathname.endsWith('integracao_moradores'));
  assert.deepEqual(moradores.map(u=>u.searchParams.get('registro_id')),[null,'gt.'+chave(499),'gt.'+chave(999)]);
  assert.ok(moradores.every(u=>u.searchParams.get('colecao')==='eq.processos'&&u.searchParams.get('order')==='registro_id'));
  const fin=chamadas.filter(u=>u.pathname.endsWith('fin_receb_clientes'));
  assert.deepEqual(fin.map(u=>u.searchParams.get('id')),[null,'gt.'+clientes[499].id]);
  assert.ok(fin.every(u=>u.searchParams.get('select')==='id,nome,codigo,municipio_id,remessa_id'));
 }finally{global.fetch=anterior;definirSessao(null);}
});
test('BD-C1: chave com caractere reservado vai codificada e linha sem chave interrompe a leitura',async()=>{
 const anterior=global.fetch;definirSessao({user:{id:'keyset2'},access_token:'ficticio',expires_in:3600});
 try{
  const urls=[];global.fetch=async input=>{urls.push(String(input));return Response.json(urls.length===1?[{k:'a&b=c'},{k:'d e'}]:[]);};
  assert.deepEqual(await lerPorChave('tabela?select=k','k',2),[{k:'a&b=c'},{k:'d e'}]);
  assert.match(urls[1],/&k=gt\.d%20e$/);
  global.fetch=async()=>Response.json([{k:'x'},{}]);
  await assert.rejects(lerPorChave('tabela?select=k','k',2),/continuar a leitura/);
 }finally{global.fetch=anterior;definirSessao(null);}
});
test('desempenho: servidor que ignora o gt. não prende a leitura em laço',async()=>{
 const anterior=global.fetch;definirSessao({user:{id:'keyset3'},access_token:'ficticio',expires_in:3600});
 try{
  let chamadas=0;global.fetch=async()=>{chamadas++;return Response.json([{k:'a'},{k:'b'}]);};
  await assert.rejects(lerPorChave('tabela?select=k','k',2),/continuar a leitura/);
  assert.equal(chamadas,2);
  // Ordem de texto diferente da do JavaScript (collation) continua aceita.
  const paginas=[[{k:'b'},{k:'B'}],[{k:'a'}]];global.fetch=async()=>Response.json(paginas.shift()||[]);
  assert.deepEqual((await lerPorChave('tabela?select=k','k',2)).map(r=>r.k),['b','B','a']);
 }finally{global.fetch=anterior;definirSessao(null);}
});
