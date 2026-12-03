// Junção PEND-25/29 (pacote do Campo e do Comercial por aparelho) com
// PEND-28/30 (fila gravada só com referências, poda em 30 dias, fotos em
// binário). Somente dados fictícios, sem rede real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,CONTA} from './apoio-sync-fila.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,confirmarArquivos,obterArquivo,podarArquivosLocais,
 consolidarPacotesAparelho,arquivosPendentesGravados} from '../src/arquivos-compartilhados.js';
import {idPacoteLegado,idPacoteAparelho,lerPacotesDoAparelho} from '../src/pacotes-aparelho.js';
import {metadadosDoArquivo} from '../src/formato-arquivos.js';
import {intencoesParaPodar} from '../src/poda-intencoes.js';

const DIA=24*60*60*1000;
const CAMPO='integracao-campo-offline-v1';
const INST='11111111-2222-4333-8444-555555555555',INST_ANTIGA='99999999-2222-4333-8444-555555555555';
const LEGADO=idPacoteLegado(CONTA,CAMPO),NOVO=idPacoteAparelho(CONTA,INST,CAMPO),OUTRA_ID=idPacoteAparelho(CONTA,INST_ANTIGA,CAMPO);
const FOTO='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',CHAVE_FOTO='integracao-foto-v4-f1';
const memoria=(inicial={})=>{const m=new Map(Object.entries(inicial));return {m,get:async k=>m.get(k),set:async(k,v)=>{m.set(k,v);}};};
const v2=d=>JSON.parse(d.m.get('integracao-fila-arquivos-v2-'+CONTA));
// Nenhuma chave fora dos registros de conteúdo guarda o valor por extenso.
const semValorInline=(d,valor)=>[...d.m.entries()].filter(([k])=>!k.startsWith(`integracao-arquivo-${CONTA}-`)).every(([,v])=>!String(v).includes(valor));
const linha=(dados,id)=>({colecao:'arquivos',registro_id:id,criado_por:CONTA,referencia_tabela:null,referencia_id:null,dados,updated_at:'2026-12-01T10:00:00Z'});

test('junção: a migração do pacote para a cópia desta instalação grava a fila no formato novo (v2 com referências) e esvazia a chave antiga',async()=>{
 const pacoteAntigo='{"pacote":"antigo da conta"}',pacoteOutraId='{"pacote":"depois do navegador apagado"}';
 const disco=memoria({['integracao-fila-arquivos-'+CONTA]:JSON.stringify({
  [LEGADO]:{key:CAMPO,value:pacoteAntigo,version:'a',expected:null},
  [OUTRA_ID]:{key:CAMPO,value:pacoteOutraId,version:'b',expected:null},
  [CHAVE_FOTO]:{key:CHAVE_FOTO,value:FOTO,version:'c',expected:null}})});
 try{
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  assert.deepEqual(Object.keys(capturarArquivos()).sort(),[NOVO,CHAVE_FOTO].sort());
  assert.equal(capturarArquivos()[NOVO].value,pacoteOutraId);
  const gravada=v2(disco);
  assert.deepEqual(Object.keys(gravada).sort(),[NOVO,CHAVE_FOTO].sort(),'as cópias antigas saem da fila gravada');
  assert.equal(gravada[NOVO].version,'b');assert.equal(gravada[NOVO].expected,null);assert.match(gravada[NOVO].ref.hash,/^[0-9a-f]{64}$/);
  assert.equal(disco.m.get('integracao-fila-arquivos-'+CONTA),'{}');
  assert.ok(semValorInline(disco,pacoteOutraId)&&semValorInline(disco,FOTO),'nenhum valor por extenso fora dos registros de conteúdo');
  assert.equal(await arquivosPendentesGravados(),true);
  // Reabrir lê as referências; nada a migrar de novo.
  fecharArquivos();
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  assert.equal(capturarArquivos()[NOVO].value,pacoteOutraId);assert.equal(capturarArquivos()[CHAVE_FOTO].value,FOTO);
  // A cópia antiga gravada só na v2 (sem chave antiga) também é movida, levando a referência.
  fecharArquivos();
  const ref=v2(disco)[NOVO].ref,d2=memoria(Object.fromEntries([...disco.m].filter(([k])=>k.startsWith(`integracao-arquivo-${CONTA}-`)||k.startsWith('integracao-arquivos-indice-'))));
  d2.m.set('integracao-fila-arquivos-v2-'+CONTA,JSON.stringify({[OUTRA_ID]:{key:CAMPO,version:'b',expected:null,ref}}));
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},d2,{instalacao:INST});
  assert.deepEqual(Object.keys(capturarArquivos()),[NOVO]);
  assert.deepEqual(v2(d2),{[NOVO]:{key:CAMPO,version:'b',expected:null,ref}});
  assert.equal(d2.m.has('integracao-fila-arquivos-'+CONTA),false,'a chave antiga não é recriada');
 }finally{fecharArquivos();}
});

test('junção: a versão antiga adotada do diário entra na fila v2 por referência, nunca na chave antiga',async()=>{
 const f=novaFila(),valor='{"pacote":"v3 do diário"}';
 for(let n=1;n<=3;n++)await f.fila.enfileirar({conta:CONTA,id:'pedido-'+n,unidade:'arquivo:'+LEGADO,recursos:['arquivo:'+LEGADO],modulo:'arquivos',operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[],arquivos:{[LEGADO]:{key:CAMPO,value:n===3?valor:'v'+n,version:'ver'+n,expected:null}}}});
 const disco=memoria();
 await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
 const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},carregar:async()=>({db:{},base:{}}),preparar:async()=>({}),enviar:async()=>({}),consultarRecibo:async()=>null,confirmar:async()=>{}});
 try{
  await diario.atualizar();
  assert.equal(await consolidarPacotesAparelho(diario),1);
  assert.equal(capturarArquivos()[NOVO].value,valor);
  const gravada=v2(disco);
  assert.equal(gravada[NOVO].value,undefined);assert.match(gravada[NOVO].ref.hash,/^[0-9a-f]{64}$/);
  assert.equal(disco.m.has('integracao-fila-arquivos-'+CONTA),false);
  assert.ok(semValorInline(disco,valor));
  assert.equal(await arquivosPendentesGravados(),true);
  assert.equal(await obterArquivo(CAMPO),valor);
  // Encerrado pela consolidação, o último pedido da cópia antiga não é podado aos 30 dias.
  const itens=await f.fila.listar(CONTA),dispensado=itens.find(i=>i.decisao?.tipo==='copia_do_pacote_por_aparelho');
  assert.ok(dispensado);
  assert.equal(intencoesParaPodar(itens,{agora:dispensado.decisao.em+31*DIA}).some(i=>i.id===dispensado.id),false);
  // As versões superadas no próprio diário (substituídas) seguem a regra D6.
  assert.equal(await f.fila.podarBytesConfirmados(CONTA,{dias:0}),2);
  assert.equal(f.ler(dispensado.id).original.intencao.arquivos[LEGADO].value,valor,'os bytes da última versão da cópia antiga ficam');
 }finally{diario.fechar();fecharArquivos();}
});

test('junção: a poda de 30 dias não apaga o pacote deste aparelho nem entradas vivas; foto confirmada é podada',async()=>{
 const disco=memoria(),pacote='{"n1":{"unidades":[]}}',pendente='{"pendente":true}';
 try{
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  await agendarArquivo(CAMPO,pacote);await agendarArquivo(CHAVE_FOTO,FOTO);await agendarArquivo('integracao-kml-v1-n1',pendente);
  const fila=capturarArquivos(),enviados={[NOVO]:fila[NOVO],[CHAVE_FOTO]:fila[CHAVE_FOTO]};
  const base={integracao_arquivos:[linha((await metadadosDoArquivo(CONTA,CAMPO,pacote)).dados,NOVO),linha((await metadadosDoArquivo(CONTA,CHAVE_FOTO,FOTO)).dados,CHAVE_FOTO)]};
  await confirmarArquivos(enviados,base);
  assert.deepEqual(Object.keys(capturarArquivos()),['integracao-kml-v1-n1']);
  const podados=await podarArquivosLocais({agora:Date.now()+31*DIA});
  assert.equal(podados.length,1,'só a foto confirmada perde os bytes');
  // Sem sessão (fora do ar): o pacote continua no aparelho; a foto precisa ser baixada de novo.
  assert.equal(await obterArquivo(CAMPO),pacote);
  await assert.rejects(obterArquivo(CHAVE_FOTO),/Conecte-se/);
  assert.equal(capturarArquivos()['integracao-kml-v1-n1'].value,pendente);
  fecharArquivos();
  await abrirArquivos({erpRef:CONTA},base,disco,{instalacao:INST});
  assert.equal(capturarArquivos()['integracao-kml-v1-n1'].value,pendente,'a entrada viva continua legível');
  assert.equal(await obterArquivo(CAMPO),pacote);
 }finally{fecharArquivos();}
});

test('junção: a cópia completa (PEND-29) lê as fotos não enviadas guardadas por referência',async()=>{
 const disco=memoria();
 const pacote=JSON.stringify({n1:{unidades:[{id:'u1',alterado:true,campo:{fotos:[{id:'f1',chave:CHAVE_FOTO}]}}]}});
 try{
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  await agendarArquivo(CHAVE_FOTO,FOTO);await agendarArquivo(CAMPO,pacote);
  fecharArquivos();
  assert.ok(semValorInline(disco,FOTO));
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  const copia=await lerPacotesDoAparelho(obterArquivo);
  assert.deepEqual(copia,{versao:1,pacotes:{[CAMPO]:pacote},fotos:{[CHAVE_FOTO]:FOTO},ausentes:[]});
 }finally{fecharArquivos();}
});
