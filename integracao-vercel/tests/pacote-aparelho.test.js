// PEND-25 (decisão D1): o pacote do Campo offline e o do Comercial offline viram
// uma cópia por aparelho no servidor (vale o último envio), com uma única
// entrada "suja" por arquivo. Somente dados fictícios, sem rede real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {novaFila,CONTA} from './apoio-sync-fila.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {abrirArquivos,fecharArquivos,agendarArquivo,capturarArquivos,prepararArmazenamento,confirmarArquivos,obterArquivo,
 idsPacotesAparelho,semPacotesAparelho,consolidarPacotesAparelho,lerCopiaAntigaDoPacote,marcarCopiaAntigaJuntada} from '../src/arquivos-compartilhados.js';
import {definirSessao} from '../src/dados-compartilhados.js';
import {resumoDiagnostico} from '../src/diagnostico-sincronizacao.js';
import {idPacoteLegado,idPacoteAparelho,outraCopiaDoPacote,versaoAntigaParaAdotar,juntarPacotesCampo,juntarPacotesComercial,pacotesDaCopia,lerPacotesDoAparelho,fotosComTrabalho} from '../src/pacotes-aparelho.js';
import {somentePendencias} from '../src/exportar-somente-pendencias.js';

const CAMPO='integracao-campo-offline-v1',COMERCIAL='integracao-comercial-offline-v1';
const INST='11111111-2222-4333-8444-555555555555',INST_ANTIGA='99999999-2222-4333-8444-555555555555';
const LEGADO=idPacoteLegado(CONTA,CAMPO),NOVO=idPacoteAparelho(CONTA,INST,CAMPO);
const meta=(valor,key=CAMPO)=>{const bytes=new TextEncoder().encode(valor),hash=createHash('sha256').update(bytes).digest('hex');return {chave:key,path:CONTA+'/'+hash,hash,bytes:bytes.length};};
const linha=(dados,id)=>({colecao:'arquivos',registro_id:id,criado_por:CONTA,referencia_tabela:null,referencia_id:null,dados,updated_at:'2026-11-19T18:51:00Z'});
const OUTRO_APARELHO=meta('pacote gravado por outro aparelho');
const terminal=i=>['confirmado','substituido','dispensado'].includes(i.estado);
const memoria=(inicial={})=>{const m=new Map(Object.entries(inicial));return {m,get:async k=>m.get(k),set:async(k,v)=>{m.set(k,v);}};};
// Servidor fictício com as regras de `integracao_gravar` para integracao_arquivos:
// inserção conflita com linha existente de outro valor; atualização com
// `expected` compara o ponteiro atual; sem `expected`, vale o último envio.
function servidor(linhas){
 const s={linhas:new Map(linhas.map(l=>[l.registro_id,structuredClone(l)])),envios:[],recusas:0,uploads:0,leituras:0};
 s.gravar=payload=>{
  s.envios.push(structuredClone(payload));
  for(const op of payload){
   const id=op.key.registro_id,atual=s.linhas.get(id);
   if(op.insert){
    if(atual&&JSON.stringify(atual.dados)!==JSON.stringify(op.changes.dados)){s.recusas++;throw Object.assign(Error('O item já foi criado com outro valor'),{code:'PT409',status:409});}
    if(!atual)s.linhas.set(id,linha(op.changes.dados,id));continue;
   }
   if(!atual)throw Object.assign(Error('Registro indisponível'),{code:'P0001',status:400});
   if(op.expected&&JSON.stringify(op.expected.dados)!==JSON.stringify(atual.dados)){s.recusas++;throw Object.assign(Error('Alterações diferentes'),{code:'PT409',status:409});}
   atual.dados=op.changes.dados;
  }
  return {aliases:{}};
 };
 s.base=()=>({integracao_arquivos:[...s.linhas.values()].map(l=>structuredClone(l))});
 return s;
}
async function comRede(fn){
 const fetchOriginal=globalThis.fetch,s={uploads:0,leituras:new Map()};
 globalThis.fetch=async(url,o={})=>{
  if(String(url).includes('/storage/')){
   if(o.method==='POST'){s.uploads++;return Response.json({Key:'ok'});}
   const path=decodeURIComponent(String(url).split('/integracao/')[1]);
   return s.leituras.has(path)?new Response(s.leituras.get(path)):new Response('',{status:404});
  }
  return Response.json({});
 };
 definirSessao({user:{id:CONTA},access_token:'fixture-only',expires_in:3600});
 try{return await fn(s);}finally{fecharArquivos();definirSessao(null);globalThis.fetch=fetchOriginal;}
}
const versao=(fila,n,{id=LEGADO,key=CAMPO,value='pacote v'+n,expected=OUTRO_APARELHO}={})=>fila.enfileirar({conta:CONTA,id:'pedido-'+n,unidade:'arquivo:'+id,recursos:['arquivo:'+id],modulo:'arquivos',operacoes:[],preparar:true,base:{},intencao:{edicoes:[],arquivos:{[id]:{key,value,version:'ver'+n,expected}}}});

test('aparelho parado da Topografia: 300 versões do pacote viram uma entrada e o envio não conflita',async()=>{
 await comRede(async rede=>{
  const f=novaFila(),srv=servidor([linha(OUTRO_APARELHO,LEGADO)]),ids=[];
  // Como o aplicativo de 19-22/11 deixou a fila: a primeira versão recusada por
  // PT409 e as seguintes esperando, cada uma dependente de todas as anteriores.
  for(let n=1;n<=300;n++)ids.push((await versao(f.fila,n)).id);
  for(const [k,id] of ids.entries())f.editar(id,x=>{
   if(x.estado==='substituido'){x.estado=x.decisao.estadoAnterior;delete x.decisao;delete x.substituidaPor;}
   x.dependencias=ids.slice(0,k);
   if(k===0){x.estado='bloqueado_conflito';x.payload=[{table:'integracao_arquivos',key:{colecao:'arquivos',registro_id:LEGADO},expected:{dados:meta('x')},changes:{dados:meta('pacote v1')}}];x.enviadoEm=1;x.tentativas=1;x.tentativasTotais=1;x.erro={codigo:'PT409',rejeicaoConfirmada:true};}
  });
  const antes=ids.map(id=>f.ler(id));
  assert.deepEqual(resumoDiagnostico(antes).map(g=>[g.estado,g.quantidade]),[['bloqueado_conflito',1],['pendente_local',299]]);
  // A fila de arquivos do aparelho: uma entrada do arquivo único da conta.
  const disco=memoria({['integracao-fila-arquivos-'+CONTA]:JSON.stringify({[LEGADO]:{key:CAMPO,value:'pacote v300',version:'ver300',expected:OUTRO_APARELHO}})});
  await abrirArquivos({erpRef:CONTA},srv.base(),disco,{instalacao:INST});
  assert.deepEqual(Object.keys(capturarArquivos()),[NOVO]);
  assert.equal(capturarArquivos()[NOVO].value,'pacote v300');assert.equal(capturarArquivos()[NOVO].expected,null);
  // Junção com a PEND-28: a fila gravada fica na chave v2, só com referências; a antiga é esvaziada.
  const gravada=JSON.parse(disco.m.get('integracao-fila-arquivos-v2-'+CONTA));
  assert.deepEqual(Object.keys(gravada),[NOVO],'a migração da fila de arquivos fica gravada');
  assert.equal(gravada[NOVO].value,undefined);assert.match(gravada[NOVO].ref.hash,/^[0-9a-f]{64}$/);
  assert.equal(disco.m.get('integracao-fila-arquivos-'+CONTA),'{}');
  assert.deepEqual(idsPacotesAparelho(),{[CAMPO]:NOVO,[COMERCIAL]:idPacoteAparelho(CONTA,INST,COMERCIAL)});
  const fila=f.abrir();
  const diario=criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},
   carregar:async()=>({db:{},base:srv.base(),bindings:[]}),
   preparar:async(state,depois,arquivos)=>{const a=await prepararArmazenamento(state,depois,arquivos);return {operacoes:a.operations,sent:a.sent,identicos:a.identicos};},
   enviar:async payload=>srv.gravar(payload),consultarRecibo:async()=>null,
   confirmar:async(item,state)=>confirmarArquivos(item.preparado.sent,state.base),concluirArquivos:async()=>{},conferirArquivo:async()=>false});
  try{
   await diario.atualizar();
   assert.equal(await consolidarPacotesAparelho(diario),1,'só a última versão viva sobra para dispensar; as anteriores já foram superadas');
   await diario.adicionarArquivos({},capturarArquivos());
   await diario.executar();
   const itens=await fila.listar(CONTA);
   assert.equal(itens.length,301);
   assert.deepEqual(itens.filter(i=>!terminal(i)),[],'nenhuma pendência sobra');
   const antigos=itens.filter(i=>ids.includes(i.id));
   assert.equal(antigos.filter(i=>i.estado==='substituido').length,299);
   const ultima=antigos.find(i=>i.estado==='dispensado');
   assert.equal(ultima.id,ids.at(-1));
   assert.equal(ultima.decisao.tipo,'copia_do_pacote_por_aparelho');assert.equal(ultima.decisao.por,NOVO);
   assert.deepEqual(ultima.decisao.prova,{id:LEGADO,chave:CAMPO,version:'ver300',checksum:antes.at(-1).checksum,enviado:false,recibo:false});
   // Exportação mantida: identidade, bytes e checksum de cada versão no diário.
   for(const [k,i] of antigos.entries()){assert.deepEqual(i.original,antes[k].original);assert.equal(i.checksum,antes[k].checksum);}
   const exportado=await fila.exportar(CONTA);
   assert.equal(exportado.intencoes.length,301);assert.equal(exportado.intencoes.find(i=>i.id===ids[0]).original.intencao.arquivos[LEGADO].value,'pacote v1');
   const nova=itens.find(i=>!ids.includes(i.id));
   assert.equal(nova.estado,'confirmado');assert.deepEqual(Object.keys(nova.original.intencao.arquivos),[NOVO]);
   assert.equal(srv.envios.length,1,'um único envio');assert.equal(srv.recusas,0,'sem conflito');
   assert.deepEqual(srv.envios[0].map(op=>[op.key.registro_id,!!op.insert]),[[NOVO,true]]);
   assert.deepEqual(srv.linhas.get(NOVO).dados,meta('pacote v300'));
   assert.deepEqual(srv.linhas.get(LEGADO).dados,OUTRO_APARELHO,'o arquivo antigo da conta não é mais gravado');
   assert.equal(rede.uploads,1);assert.deepEqual(capturarArquivos(),{});
   // Idempotente: abrir de novo não dispensa nem cria nada.
   assert.equal(await consolidarPacotesAparelho(diario),0);
   await diario.adicionarArquivos({},capturarArquivos());assert.equal((await fila.listar(CONTA)).length,301);
  }finally{diario.fechar();}
 });
});

test('salvar o pacote várias vezes mantém uma entrada suja; o envio seguinte vale sobre o que esta instalação gravou antes',async()=>{
 await comRede(async()=>{
  const ANTES=meta('pacote enviado ontem'),disco=memoria();
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[linha(ANTES,NOVO)]},disco,{instalacao:INST});
  for(let n=1;n<=5;n++)await agendarArquivo(CAMPO,'pacote salvo '+n);
  await agendarArquivo('integracao-foto-v4-f1','data:foto');
  const fila=capturarArquivos();
  assert.deepEqual(Object.keys(fila).sort(),[NOVO,'integracao-foto-v4-f1'].sort());
  assert.equal(fila[NOVO].value,'pacote salvo 5');
  // Cada salvamento do pacote só regrava a entrada; nenhuma intenção por salvamento.
  assert.deepEqual(Object.keys(semPacotesAparelho(fila)),['integracao-foto-v4-f1']);
  // Último vence: a operação parte da linha desta instalação lida agora.
  const a=await prepararArmazenamento({base:{integracao_arquivos:[linha(ANTES,NOVO)]},bindings:[]},{},{[NOVO]:fila[NOVO]});
  assert.deepEqual(a.operations.map(op=>[op.key.registro_id,op.expected,op.changes.dados]),[[NOVO,{dados:ANTES},meta('pacote salvo 5')]]);
  assert.deepEqual(a.sent[NOVO].expected,ANTES);
  const b=await prepararArmazenamento({base:{integracao_arquivos:[]},bindings:[]},{},{[NOVO]:{...fila[NOVO],expected:ANTES}});
  assert.equal(b.operations[0].insert,true,'sem linha desta instalação, cria a cópia');
  // A cópia desta instalação nunca é a de outro aparelho nem o arquivo antigo da conta.
  const x=await prepararArmazenamento({base:{integracao_arquivos:[linha(OUTRO_APARELHO,LEGADO)]},bindings:[]},{},{[NOVO]:fila[NOVO]});
  assert.equal(x.operations[0].insert,true);
 });
 // Sem instalação conhecida, o desenho anterior continua igual.
 await comRede(async()=>{
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},memoria(),{instalacao:null});
  await agendarArquivo(CAMPO,'pacote');
  assert.deepEqual(Object.keys(capturarArquivos()),[LEGADO]);
  assert.deepEqual(Object.keys(semPacotesAparelho(capturarArquivos())),[LEGADO]);
  assert.deepEqual(idsPacotesAparelho(),{});
 });
});

test('o pacote mostrado vem deste aparelho: nunca baixa a cópia de outro aparelho nem o arquivo antigo da conta',async()=>{
 await comRede(async rede=>{
  const antigo=meta('pacote do arquivo antigo');rede.leituras.set(antigo.path,'pacote do arquivo antigo');
  const disco=memoria({[`integracao-cache-arquivo-${CONTA}-${CAMPO}`]:JSON.stringify({path:'outro/caminho',value:'pacote deste aparelho'})});
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[linha(antigo,LEGADO),linha(OUTRO_APARELHO,idPacoteAparelho(CONTA,INST_ANTIGA,CAMPO))]},disco,{instalacao:INST});
  assert.equal(await obterArquivo(CAMPO),'pacote deste aparelho');
  fecharArquivos();
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[linha(antigo,LEGADO)]},memoria(),{instalacao:INST});
  assert.equal(await obterArquivo(CAMPO),undefined,'sem cópia local, vale o que o próprio navegador guardou');
  // Uma cópia do arquivo antigo é lida uma vez por versão, para juntar por unidade.
  const lida=await lerCopiaAntigaDoPacote(CAMPO);
  assert.deepEqual(lida,{marca:antigo.path,value:'pacote do arquivo antigo'});
  await marcarCopiaAntigaJuntada(CAMPO,lida.marca);
  assert.equal(await lerCopiaAntigaDoPacote(CAMPO),null);
 });
});

test('a entrada de outra identificação deste aparelho e a do arquivo antigo viram a desta instalação',async()=>{
 await comRede(async()=>{
  const OUTRA_ID=idPacoteAparelho(CONTA,INST_ANTIGA,CAMPO);
  const disco=memoria({['integracao-fila-arquivos-'+CONTA]:JSON.stringify({
   [LEGADO]:{key:CAMPO,value:'mais antigo',version:'a',expected:null},
   [OUTRA_ID]:{key:CAMPO,value:'depois do navegador apagado',version:'b',expected:null},
   'integracao-foto-v4-f1':{key:'integracao-foto-v4-f1',value:'foto',version:'c',expected:null}})});
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},disco,{instalacao:INST});
  const fila=capturarArquivos();
  assert.deepEqual(Object.keys(fila).sort(),[NOVO,'integracao-foto-v4-f1'].sort());
  assert.equal(fila[NOVO].value,'depois do navegador apagado');
  assert.ok(outraCopiaDoPacote(CONTA,CAMPO,OUTRA_ID,NOVO));assert.ok(outraCopiaDoPacote(CONTA,CAMPO,LEGADO,NOVO));
  assert.ok(!outraCopiaDoPacote(CONTA,CAMPO,NOVO,NOVO));assert.ok(!outraCopiaDoPacote(CONTA,CAMPO,'outra-conta|'+CAMPO,NOVO));
 });
});

test('consolidação: pedido com reserva ativa espera; fotos e a cópia desta instalação não são tocadas; versão antiga só é adotada se for a mais nova',async()=>{
 const f=novaFila();
 const a=await versao(f.fila,1);
 const foto=await f.fila.enfileirar({conta:CONTA,id:'foto',unidade:'arquivo:integracao-foto-v4-f1',recursos:['arquivo:integracao-foto-v4-f1'],modulo:'arquivos',operacoes:[],preparar:true,base:{},intencao:{edicoes:[],arquivos:{'integracao-foto-v4-f1':{key:'integracao-foto-v4-f1',value:'x',version:'f',expected:null}}}});
 const propria=await versao(f.fila,2,{id:NOVO,expected:null});
 await f.fila.reservar(CONTA,{dono:'outra-aba',somenteId:a.id});
 assert.equal(await f.fila.consolidarPacotesAparelho(CONTA,{[CAMPO]:NOVO}),0);
 f.relogio.agora+=120000;
 assert.equal(await f.fila.consolidarPacotesAparelho(CONTA,{[CAMPO]:NOVO}),1);
 assert.deepEqual([a.id,foto.id,propria.id].map(id=>f.ler(id).estado),['dispensado','pendente_local','pendente_local']);
 const itens=await f.fila.listar(CONTA);
 assert.equal(versaoAntigaParaAdotar(itens,CONTA,CAMPO,NOVO),undefined,'a mais nova já foi dispensada');
 const g=novaFila();await versao(g.fila,1);await versao(g.fila,2,{value:'mais nova'});
 assert.equal(versaoAntigaParaAdotar(await g.fila.listar(CONTA),CONTA,CAMPO,NOVO),'mais nova');
 g.editar('pedido-2',x=>{x.estado='confirmado';});
 assert.equal(versaoAntigaParaAdotar(await g.fila.listar(CONTA),CONTA,CAMPO,NOVO),undefined,'a mais nova já foi gravada: nada a adotar');
});

test('sem entrada na fila de arquivos, a versão mais nova guardada no diário vira a entrada desta instalação',async()=>{
 await comRede(async()=>{
  const f=novaFila();for(let n=1;n<=3;n++)await versao(f.fila,n);
  await abrirArquivos({erpRef:CONTA},{integracao_arquivos:[]},memoria(),{instalacao:INST});
  const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},carregar:async()=>({db:{},base:{}}),preparar:async()=>({}),enviar:async()=>({}),consultarRecibo:async()=>null,confirmar:async()=>{}});
  try{
   await diario.atualizar();
   assert.equal(await consolidarPacotesAparelho(diario),1);
   assert.equal(capturarArquivos()[NOVO].value,'pacote v3');
  }finally{diario.fechar();}
 });
});

const unidade=(id,extra={})=>({id,codigo:id,alterado:false,alteradoEm:'',conflito:null,sincronizadoEm:'',versaoBase:'',campo:{data:'',fotos:[]},...extra});
test('revisão por unidade: só entram unidades com trabalho não enviado, sem trocar trabalho deste aparelho',async()=>{
 const local={n1:{nucleoId:'n1',unidades:[unidade('u1'),unidade('u2',{alterado:true,alteradoEm:'2026-11-20T10:00:00Z',campo:{data:'2026-11-20T10:00:00Z',fotos:[]}}),unidade('u3',{sincronizadoEm:'2026-11-22T10:00:00Z'})]}};
 const remoto={
  n1:{nucleoId:'n1',unidades:[
   unidade('u1',{alterado:true,alteradoEm:'2026-11-21T10:00:00Z',campo:{data:'2026-11-21T10:00:00Z',fotos:[{id:'f1',chave:'integracao-foto-v4-f1'}]}}),
   unidade('u2',{alterado:true,alteradoEm:'2026-11-21T10:00:00Z',campo:{data:'2026-11-21T10:00:00Z',fotos:[]}}),
   unidade('u3',{alterado:true,alteradoEm:'2026-11-21T10:00:00Z',campo:{data:'2026-11-21T10:00:00Z',fotos:[]}}),
   unidade('u4',{conflito:{motivo:'x'},alteradoEm:'2026-11-21T10:00:00Z'}),unidade('u5')]},
  n2:{nucleoId:'n2',unidades:[unidade('v1')]},
  n3:{nucleoId:'n3',unidades:[unidade('w1',{alterado:true,alteradoEm:'2026-11-21T10:00:00Z'}),unidade('w2')]}};
 const r=juntarPacotesCampo(local,remoto);
 assert.deepEqual(r.adotadas,['u1','u4','w1']);assert.deepEqual(r.mantidas,['u2']);assert.deepEqual(r.fotos,['integracao-foto-v4-f1']);
 assert.equal(r.pacotes.n1.unidades.find(u=>u.id==='u1').alterado,true);
 assert.equal(r.pacotes.n1.unidades.find(u=>u.id==='u2').campo.data,'2026-11-20T10:00:00Z','trabalho deste aparelho não é trocado');
 assert.equal(r.pacotes.n1.unidades.find(u=>u.id==='u3').alterado,false,'já enviado aqui depois: a versão antiga não volta');
 assert.ok(!r.pacotes.n1.unidades.some(u=>u.id==='u5'));assert.ok(!r.pacotes.n2,'núcleo sem trabalho não entra');
 assert.deepEqual(r.pacotes.n3.unidades.map(u=>u.id),['w1','w2']);
 assert.equal(local.n1.unidades[0].alterado,false,'a entrada não é alterada');
 assert.deepEqual(juntarPacotesCampo(r.pacotes,remoto).adotadas,[],'juntar de novo não muda nada');
 // Comercial: por cliente.
 const cl=(id,extra={})=>({id,fotos:[],anotacao:'',alterado:false,...extra});
 const c=juntarPacotesComercial({r1:{clientes:[cl('c1'),cl('c2',{alterado:true,fotos:[{id:'a',chave:'k-a'}]})],novos:[]}},
  {r1:{clientes:[cl('c1',{alterado:true,anotacao:'visitado',fotos:[{id:'b',chave:'integracao-doc-offline-v1-b'}]}),cl('c2',{alterado:true,fotos:[{id:'c',chave:'integracao-doc-offline-v1-c'},{id:'d',chave:'integracao-doc-offline-v1-d',enviada:true}]})],novos:[cl('novo_1',{alterado:true})]},
   r2:{clientes:[cl('x')],novos:[]}});
 assert.deepEqual(c.adotadas,['c1','c2','novo_1']);
 assert.equal(c.pacotes.r1.clientes[0].anotacao,'visitado');
 assert.deepEqual(c.pacotes.r1.clientes[1].fotos.map(f=>f.id),['a','c'],'fotos já enviadas não voltam');
 assert.deepEqual(c.fotos,['integracao-doc-offline-v1-b','integracao-doc-offline-v1-c']);assert.ok(!c.pacotes.r2);
});

test('cópia completa: leva os pacotes e as fotos pendentes, e a importação aceita o formato novo e os anteriores',async()=>{
 const pacote=JSON.stringify({n1:{unidades:[unidade('u1',{alterado:true,campo:{fotos:[{id:'f1',chave:'integracao-foto-v4-f1'},{id:'f2',chave:'integracao-foto-v4-f2'}]}}),unidade('u2',{campo:{fotos:[{id:'f3',chave:'integracao-foto-v4-f3'}]}})]}});
 assert.deepEqual(fotosComTrabalho(CAMPO,pacote),['integracao-foto-v4-f1','integracao-foto-v4-f2']);
 const lidos={[CAMPO]:pacote,'integracao-foto-v4-f1':'data:f1'};
 const copia=await lerPacotesDoAparelho(async k=>{if(k==='integracao-foto-v4-f2')throw Error('offline');return lidos[k]??null;});
 assert.deepEqual(copia,{versao:1,pacotes:{[CAMPO]:pacote},fotos:{'integracao-foto-v4-f1':'data:f1'},ausentes:['integracao-foto-v4-f2']});
 assert.deepEqual(pacotesDaCopia({pacotesAparelho:copia}),{pacotes:{[CAMPO]:pacote},fotos:{'integracao-foto-v4-f1':'data:f1'}});
 // Cópia de um aplicativo anterior: a fila de arquivos e, sem ela, o diário.
 const antiga={arquivosPendentes:{[LEGADO]:{key:CAMPO,value:'da fila'},x:{key:'integracao-foto-v4-f9',value:'data:f9'}},
  diario:{intencoes:[{ordem:2,original:{intencao:{arquivos:{[LEGADO]:{key:CAMPO,value:'diario 2'}}}}},{ordem:1,original:{intencao:{arquivos:{[LEGADO]:{key:CAMPO,value:'diario 1'},[COMERCIAL]:{key:COMERCIAL,value:'comercial'}}}}}]}};
 assert.deepEqual(pacotesDaCopia(antiga),{pacotes:{[CAMPO]:'da fila',[COMERCIAL]:'comercial'},fotos:{'integracao-foto-v4-f9':'data:f9'}});
 delete antiga.arquivosPendentes;
 assert.equal(pacotesDaCopia(antiga).pacotes[CAMPO],'diario 2');
 assert.deepEqual(pacotesDaCopia(null),{pacotes:{},fotos:{}});
});

test('exportar somente pendências reconhece a cópia do pacote por instalação',()=>{
 const conta='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',id=idPacoteAparelho(conta,INST,CAMPO),versaoId='bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
 const itens=[{conta,id:'p1',ordem:1,estado:'pendente_local',original:{modulo:'arquivos',unidade:'arquivo:'+id,intencao:{edicoes:[],arquivos:{[id]:{key:CAMPO,value:'x',version:versaoId}}}}}];
 const r=somentePendencias({conta,intencoes:itens});
 assert.equal(JSON.stringify(r).includes(id),true);
});
