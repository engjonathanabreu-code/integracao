// PEND-02 (auditoria de 30/11/2026, A-fila achado 3 e C-confirmacao correção 1):
// a gravação que o servidor já aplicou (tem recibo) e cuja releitura terminou
// divergente, ou não tem mais tentativa automática, deixa de segurar as
// seguintes do mesmo registro e as que dependem dela. Sem recibo, ou enquanto a
// releitura ainda pode conferir sozinha, continua segurando.
// Somente dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {processarIntencao} from '../src/fila-intencoes.js';
import * as estado from '../src/estado-sincronizacao.js';
import {motivoEspera} from '../src/estado-sincronizacao.js';
import {diagnosticoOperacao} from '../src/diagnostico-sincronizacao.js';
import {arquivosDaIntencao} from '../src/arquivos-intencoes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {projetar,prepararEdicao} from '../src/dados-compartilhados.js';
import {igualSemantico} from '../src/igualdade-semantica.js';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';
import {fixture,blank,id} from './fixture.js';

const MAX=Number.MAX_SAFE_INTEGER;
const sessao={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null};
const divergiu=()=>erroCom('O recibo existe, mas a leitura ainda diverge.',{code:'LEITURA_DIVERGENTE',status:409});
const op=titulo=>[{table:'metas',key:{id:uuid(1)},changes:{titulo}}];
const comRecibo=(i,extra={})=>Object.assign(i,{estado:'confirmado_aguardando_leitura',fase:'releitura',recibo:{aliases:{}},payload:op('Um'),preparado:{antes:{},depois:{}},
 tentativas:1,tentativasTotais:1,enviadoEm:1,confirmadoEm:2},extra);
const erroLeitura={status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'};
const erroRede={status:null,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'releitura'};

test('PEND-02: o sucessor do mesmo registro é enviado enquanto o antecessor, com recibo, ainda aguarda leitura',async()=>{
 const {fila,ler,relogio}=novaFila();
 const p=await enfileirarMeta(fila,{para:'Um'}),s=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
 assert.deepEqual(s.dependencias,[p.id],'mesma unidade: o sucessor nasce dependente do antecessor');
 const envios=[],preparos=[];let leituraConfere=false;
 const opcoes={...sessao,
  preparar:async item=>{preparos.push(item.id);return {operacoes:op(item.id===p.id?'Um':'Dois'),antes:{},depois:{}};},
  consultarRecibo:async item=>ler(item.id).recibo??null,
  enviar:async item=>{envios.push(item.pedido);return {aliases:{}};},
  reler:async item=>{if(item.id===p.id&&!leituraConfere)throw divergiu();}};
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'LEITURA_DIVERGENTE'});
 let antecessor=ler(p.id);
 assert.deepEqual([antecessor.estado,!!antecessor.recibo,antecessor.erro.codigo],['confirmado_aguardando_leitura',true,'LEITURA_DIVERGENTE']);
 assert.ok(antecessor.proximaTentativa>relogio.agora,'o antecessor está em intervalo de nova leitura');
 // Sem avançar o relógio: o antecessor não é elegível e mesmo assim não segura.
 const enviado=await processarIntencao(fila,opcoes);
 assert.equal(enviado?.id,s.id,'o sucessor não foi reservado: continua preso atrás de uma gravação que o servidor já aplicou');
 assert.equal(enviado.estado,'confirmado');
 assert.deepEqual(envios,[p.id,s.id],'ordem de envio preservada: o sucessor só sai depois do recibo do antecessor');
 assert.deepEqual(preparos,[p.id,s.id],'o sucessor foi preparado depois do recibo, com leitura nova');
 antecessor=ler(p.id);
 assert.deepEqual([antecessor.estado,antecessor.pedido,antecessor.recibo,antecessor.payload],['confirmado_aguardando_leitura',p.id,{aliases:{}},op('Um')],'o antecessor continua pendente de leitura, intocado');
 // A releitura do antecessor segue por conta própria e fecha quando confere.
 relogio.agora=antecessor.proximaTentativa+1;leituraConfere=true;
 assert.equal((await processarIntencao(fila,opcoes)).estado,'confirmado');
 assert.deepEqual(envios,[p.id,s.id],'nenhum reenvio');
 await fila.fechar();
});

test('PEND-02: item sem recibo continua segurando, e com recibo segura enquanto a releitura ainda pode conferir sozinha',async()=>{
 const casos={
  'nunca enviado, em intervalo':i=>Object.assign(i,{proximaTentativa:9e15}),
  'enviado sem resposta (resultado desconhecido)':i=>Object.assign(i,{estado:'resultado_desconhecido',fase:'envio',payload:op('Um'),preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,falhas:1,proximaTentativa:9e15,erro:{...erroRede,fase:'envio'}}),
  'recusado pelo servidor':i=>Object.assign(i,{estado:'bloqueado_validacao',fase:'envio',payload:op('Um'),preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,falhas:1,proximaTentativa:MAX,erro:{status:400,codigo:'P0001',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}}),
  'conflito':i=>Object.assign(i,{estado:'bloqueado_conflito',fase:'envio',payload:op('Um'),preparado:{antes:{},depois:{}},enviadoEm:1,tentativas:1,falhas:1,proximaTentativa:MAX,erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}}),
  'leitura divergente sem recibo (estado inválido)':i=>Object.assign(i,{estado:'confirmado_aguardando_leitura',payload:op('Um'),proximaTentativa:MAX,erro:erroLeitura}),
  'recibo e primeira leitura ainda não tentada, em outra aba':i=>comRecibo(i,{proximaTentativa:0,dono:'outra-aba',reserva:'r',leaseAte:9e15}),
  'recibo e leitura com falha de rede, em intervalo':i=>comRecibo(i,{falhas:1,proximaTentativa:9e15,erro:erroRede}),
  'recibo e leitura parada pela regra antiga de rede':i=>comRecibo(i,{falhas:5,proximaTentativa:MAX,erro:erroRede}),
 };
 for(const [nome,montar] of Object.entries(casos)){
  const {fila,editar,ler}=novaFila();
  const p=await enfileirarMeta(fila,{para:'Um'}),s=await enfileirarMeta(fila,{de:'Um',para:'Dois'});
  // Outra unidade, dependente só pelo vínculo explícito.
  const d=await enfileirarMeta(fila,{metaId:uuid(2),dependencias:[p.id]});
  editar(p.id,montar);
  assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,`${nome}: um item seguinte passou à frente`);
  assert.deepEqual([ler(s.id).estado,ler(d.id).estado],['pendente_local','pendente_local'],nome);
  assert.equal(motivoEspera(ler(s.id),[ler(p.id),ler(s.id),ler(d.id)])?.itemId,p.id,`${nome}: motivoEspera deixou de apontar o antecessor`);
  assert.equal(motivoEspera(ler(d.id),[ler(p.id),ler(s.id),ler(d.id)])?.itemId,p.id,`${nome}: dependente`);
  await fila.fechar();
 }
});

test('PEND-02: dependente de outra unidade anda e recebe as identidades do recibo de quem ainda aguarda leitura',async()=>{
 const {fila,editar}=novaFila();
 const p=await enfileirarMeta(fila,{para:'Um'});
 const d=await fila.enfileirar({conta:CONTA,unidade:JSON.stringify(['metas',uuid(2)]),recursos:[JSON.stringify(['metas',uuid(2)])],modulo:'metas',dependencias:[p.id],
  operacoes:[{table:'meta_comentarios',key:{id:uuid(9)},changes:{meta_id:'temporario-1',texto:'temporario-1'}}],preparar:false,base:{},intencao:{edicoes:[],arquivos:{}}});
 editar(p.id,i=>comRecibo(i,{recibo:{aliases:{'temporario-1':uuid(50)}},falhas:5,proximaTentativa:MAX,erro:erroLeitura}));
 const reservado=await fila.reservar(CONTA,{dono:'d'});
 assert.equal(reservado?.id,d.id,'o dependente continua esperando a leitura de uma gravação que já tem recibo');
 assert.deepEqual(reservado.payload,[{table:'meta_comentarios',key:{id:uuid(9)},changes:{meta_id:uuid(50),texto:'temporario-1'}}],'identidade criada pelo antecessor vem do recibo dele');
 assert.equal(reservado.fase,'envio');
 await fila.fechar();
});

test('PEND-02: regra pura — só recibo com leitura divergente ou sem tentativa automática libera os seguintes',()=>{
 const libera=estado.reciboLiberaSeguintes;
 assert.equal(typeof libera,'function','reciboLiberaSeguintes não é exportada por estado-sincronizacao');
 const base={estado:'confirmado_aguardando_leitura',recibo:{aliases:{}},proximaTentativa:5000};
 for(const [esperado,nome,item] of [
  [true,'divergente em intervalo',{...base,erro:erroLeitura}],
  [true,'divergente esgotada',{...base,erro:erroLeitura,proximaTentativa:MAX}],
  [true,'divergente gravada por cliente antigo, sem categoria',{...base,erro:{codigo:'LEITURA_DIVERGENTE',status:409},proximaTentativa:MAX}],
  [true,'parada por permissão na leitura',{...base,erro:{status:403,codigo:'42501',categoria:'permissao',fase:'releitura'},proximaTentativa:MAX}],
  [true,'recibo sem gravação (lote vazio) parado',{...base,payload:[],erro:{status:null,codigo:'INTENCAO_SEM_OPERACOES',categoria:'validacao',fase:'releitura'},proximaTentativa:MAX}],
  [false,'sem erro: primeira leitura ainda não terminou',{...base,proximaTentativa:0}],
  [false,'falha de rede em intervalo',{...base,erro:erroRede}],
  [false,'falha de rede parada pela regra antiga (volta sozinha ao abrir)',{...base,erro:erroRede,proximaTentativa:MAX}],
  [false,'sessão expirada',{...base,erro:{status:401,codigo:'SESSAO_EXPIRADA',categoria:'sessao',informativo:true},proximaTentativa:MAX}],
  [false,'recibo local ainda não conferido no servidor',{...base,erro:{status:null,codigo:'RECIBO_INCONCLUSIVO',categoria:'transitoria',fase:'recibo'}}],
  [false,'sem recibo',{...base,recibo:undefined,erro:erroLeitura,proximaTentativa:MAX}],
  [false,'outro estado com recibo',{...base,estado:'bloqueado_validacao',erro:erroLeitura,proximaTentativa:MAX}],
  [false,'confirmado',{...base,estado:'confirmado'}],
  [false,'ausente',undefined],
 ])assert.equal(libera(item),esperado,nome);
});

test('PEND-02: motivoEspera e o diagnóstico deixam de apontar o item com recibo e continuam apontando quem segura de fato',()=>{
 const item=(idItem,ordem,unidade,extra={})=>({id:idItem,ordem,estado:'pendente_local',proximaTentativa:0,dependencias:[],original:{unidade,dependencias:[]},...extra});
 const p=item(uuid(101),1,'u1',comRecibo({},{falhas:5,proximaTentativa:MAX,erro:erroLeitura}));
 const s=item(uuid(102),2,'u1',{dependencias:[p.id]});
 const neto=item(uuid(103),3,'u2',{dependencias:[s.id]});
 const itens=[p,s,neto];
 assert.equal(motivoEspera(s,itens),null,'o sucessor não espera mais o antecessor com recibo');
 assert.deepEqual(diagnosticoOperacao(s,10,itens).espera,{motivo:'pronto_para_verificacao'});
 const m=motivoEspera(neto,itens);
 assert.deepEqual([m?.itemId,m?.causaRaiz.itemId,m?.causaRaiz.estado],[s.id,s.id,'pendente_local'],'a causa raiz para no sucessor, não no item com recibo');
 assert.deepEqual(diagnosticoOperacao(neto,10,itens).espera,{motivo:'dependencia',pedidos:[{id:s.id,estado:'pendente_local'}]});
 assert.deepEqual(diagnosticoOperacao(p,10,itens).espera,{motivo:'retomada_manual'},'o item com recibo continua relatado como está');
 // Enquanto a releitura ainda pode conferir sozinha, o relato não muda.
 const rede={...p,falhas:1,proximaTentativa:5000,erro:erroRede},comRede=[rede,s,neto];
 assert.equal(motivoEspera(s,comRede)?.itemId,p.id);
 assert.deepEqual(diagnosticoOperacao(s,10,comRede).espera,{motivo:'pedido_anterior',pedido:p.id});
 const outraUnidade={...s,ordem:2,original:{unidade:'u9',dependencias:[p.id]}};
 assert.deepEqual(diagnosticoOperacao(outraUnidade,10,[rede,outraUnidade]).espera,{motivo:'dependencia',pedidos:[{id:p.id,estado:'confirmado_aguardando_leitura'}]});
 assert.deepEqual(diagnosticoOperacao(outraUnidade,10,[p,outraUnidade]).espera,{motivo:'pronto_para_verificacao'});
});

// Mesmo formato de tests/arquivos-intencoes.test.js.
const chave='fixture-key',meta=hash=>({chave,hash});
const alvo=(base,dependencias)=>({id:'root',conta:'owner',ordem:10,dependencias,original:{intencao:{arquivos:{arquivo:{key:chave,expected:base,value:'root',version:'v'}}}}});
const anterior=(idItem,ordem,de,para,{typed=false,estado:situacao='confirmado'}={})=>{
 const arquivo={key:chave,expected:de,value:'texto '+idItem,version:idItem};
 const operacao={table:'integracao_arquivos',key:{colecao:'arquivos',registro_id:'arquivo'},...(de===null?{insert:true}:{expected:{dados:de}}),changes:{dados:para}};
 const recibo=typed?{protocoloRecibo:1,pedido:idItem,confirmadoEm:'2026-11-20T00:00:00Z',aliases:{},resultados:[{indice:0,tipo:'registro',tabela:operacao.table,chave:operacao.key,removido:false,disponivel:true,versao:'1'.repeat(32),canonico:{...operacao.key,dados:para}}]}:{aliases:{}};
 return {id:idItem,pedido:idItem,conta:'owner',ordem,estado:situacao,recibo,original:{intencao:{arquivos:{arquivo}}},preparado:{sent:{arquivo:{...arquivo,expected:de}}},payload:[operacao]};
};
const base=(item,items)=>arquivosDaIntencao(item,items).arquivo.expected;
test('PEND-02: a base do arquivo avança pela gravação com recibo tipado que ainda aguarda leitura; sem prova exata fica a base capturada',()=>{
 const [A,B,C,X]=['a','b','c','x'].map(meta),aguardando={typed:true,estado:'confirmado_aguardando_leitura'};
 const a=anterior('a',1,A,B,{typed:true}),b=anterior('b',2,B,C,aguardando),item=alvo(A,['a','b']);
 assert.deepEqual(base(item,[a,b]),C,'a versão seguinte do arquivo seria enviada sobre uma base anterior à gravação já aplicada');
 assert.deepEqual(base(alvo(A,['a']),[anterior('a',1,A,B,aguardando)]),B);
 // Recibo antigo (só aliases) não descreve o que o servidor gravou: só vale depois da leitura.
 assert.deepEqual(base(item,[a,anterior('b',2,B,C,{estado:'confirmado_aguardando_leitura'})]),A);
 for(const mudar of [
  x=>{delete x.recibo;},
  x=>{x.recibo.pedido='outro';},
  x=>{x.recibo.resultados[0].canonico.dados=X;},
  x=>{x.recibo.resultados[0].disponivel=false;x.recibo.resultados[0].canonico=null;x.recibo.resultados[0].versao=null;},
  x=>{x.estado='resultado_desconhecido';},x=>{x.estado='bloqueado_conflito';},x=>{x.estado='pendente_local';},
 ]){const x=structuredClone(b);mudar(x);assert.deepEqual(base(item,[a,x]),A);}
 // Pedido de dados com recibo, aguardando leitura, cujo escopo congelado deixou este arquivo de fora: não rompe a cadeia.
 const semArquivo={id:'dados',pedido:'dados',conta:'owner',ordem:2,estado:'confirmado_aguardando_leitura',recibo:{aliases:{}},payload:[{table:'metas',key:{id:'m'},changes:{titulo:'x'}}],
  escopoArquivos:{versao:1,ids:[],dependencias:[]},original:{intencao:{arquivos:{arquivo:{key:chave,expected:A,value:'x',version:'d'}}}}};
 assert.deepEqual(base(alvo(A,['a','dados']),[a,semArquivo]),B);
 assert.deepEqual(base(alvo(A,['a','dados']),[a,{...semArquivo,recibo:undefined}]),A,'sem recibo continua incerto');
 assert.deepEqual(base(alvo(A,['a','dados']),[a,{...semArquivo,escopoArquivos:undefined}]),A,'sem escopo congelado continua incerto');
});

const baseMorador=endereco=>{const b=fixture();b.integracao_moradores=[{colecao:'processos',registro_id:id(4),dados:{nucleoId:'',endereco},criado_por:id(1),referencia_tabela:'fin_receb_clientes',referencia_id:id(4)}];return b;};
// Servidor fictício com a mesma comparação do valor anterior usada na gravação real.
function servidorFicticio(inicial,{reescrever=d=>d,perderResposta=()=>false}={}){
 const s={base:inicial,envios:[]};
 s.enviar=async(payload,pedido)=>{
  s.envios.push(pedido);
  if(perderResposta(pedido))throw new TypeError('fetch failed');
  for(const o of payload){
   const linha=s.base.integracao_moradores.find(r=>r.registro_id===o.key.registro_id);
   if(!igualSemantico(linha.dados,o.expected.dados))throw erroCom('Registro alterado por outra pessoa.',{code:'PT409',status:409});
   linha.dados=reescrever(structuredClone(o.changes.dados));
  }
  return {aliases:{}};
 };
 return s;
}
function diarioCom(servidor,fila,{antesDeConferir=()=>{}}={}){
 return criarDiarioCompartilhado({conta:CONTA,ativo:()=>true,fila,atualizou(){},estadoSessao:()=>'valida',
  carregar:async()=>projetar(structuredClone(servidor.base),blank()),
  preparar:async(st,dep)=>({operacoes:prepararEdicao(st.db,dep,st,st.db.usuarios[0]),sent:{},identicos:{}}),
  enviar:servidor.enviar,consultarRecibo:async item=>fila.listar(CONTA).then(l=>l.find(i=>i.id===item.id)?.recibo??null),
  confirmar:async(item,st)=>{antesDeConferir(item);if(!alteracoesConfirmadas(item.preparado.antes,item.preparado.depois,st.db,item.recibo?.aliases||{},item.payload||[]))throw divergiu();}});
}
const edicoesDaFicha=()=>{
 const v0=projetar(baseMorador({bairro:'',rua:''}),blank()).db,v1=structuredClone(v0),v2=structuredClone(v0);
 v1.processos[0].endereco.bairro='Centro';v2.processos[0].endereco.bairro='Centro';v2.processos[0].endereco.rua='Rua A';
 return [v0,v1,v2];
};
test('PEND-02 no diário: a segunda edição da mesma ficha é gravada na mesma passagem em que a primeira fica com leitura divergente',async()=>{
 const [v0,v1,v2]=edicoesDaFicha();
 // O servidor aceita a gravação e reescreve o valor: a releitura nunca confere.
 const servidor=servidorFicticio(baseMorador({bairro:'',rua:''}),{reescrever:d=>({...d,endereco:{...d.endereco,bairro:d.endereco.bairro.toUpperCase()}})});
 const {fila}=novaFila(),d=diarioCom(servidor,fila);
 try{
  const p=await d.adicionar(v0,v1),s=await d.adicionar(v1,v2);
  const itens=await d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(p).estado,de(p).erro?.codigo,!!de(p).recibo],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE',true]);
  assert.deepEqual(servidor.envios,[p.id,s.id],'a segunda edição não foi enviada: ficou atrás de uma gravação que o servidor já aplicou');
  assert.equal(de(s).estado,'confirmado');
  assert.deepEqual(servidor.base.integracao_moradores[0].dados.endereco,{bairro:'CENTRO',rua:'Rua A'},'a segunda edição foi juntada por campo sobre o valor que o servidor tem');
 }finally{d.fechar();}
});
test('PEND-02 no diário: se a leitura da primeira só falhou por rede, a segunda espera e as duas conferem em ordem',async()=>{
 const [v0,v1]=edicoesDaFicha(),v2=structuredClone(v1);v2.processos[0].endereco.bairro='Vila';
 const servidor=servidorFicticio(baseMorador({bairro:'',rua:''}));
 const {fila,relogio}=novaFila();let quedas=1;
 const d=diarioCom(servidor,fila,{antesDeConferir:()=>{if(quedas-->0)throw new TypeError('fetch failed');}});
 try{
  // As duas edições mudam o mesmo campo: se a segunda passasse antes da leitura
  // da primeira, essa leitura nunca mais conferiria.
  const p=await d.adicionar(v0,v1),s=await d.adicionar(v1,v2);
  let itens=await d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(p).estado,de(p).erro?.categoria,!!de(p).recibo,de(s).estado],['confirmado_aguardando_leitura','transitoria',true,'pendente_local']);
  assert.deepEqual(servidor.envios,[p.id],'a segunda edição passou à frente de uma leitura que ainda ia conferir');
  relogio.agora=de(p).proximaTentativa+1;
  itens=await d.executar();
  assert.deepEqual([de(p).estado,de(s).estado],['confirmado','confirmado']);
  assert.deepEqual(servidor.envios,[p.id,s.id]);
  assert.equal(servidor.base.integracao_moradores[0].dados.endereco.bairro,'Vila');
 }finally{d.fechar();}
});
test('PEND-02 no diário: segunda edição do mesmo campo, depois de leitura divergente, vira conflito para revisão e não sobrescreve',async()=>{
 const [v0,v1]=edicoesDaFicha(),v2=structuredClone(v1);v2.processos[0].endereco.bairro='Vila';
 const servidor=servidorFicticio(baseMorador({bairro:'',rua:''}),{reescrever:d=>({...d,endereco:{...d.endereco,bairro:d.endereco.bairro.toUpperCase()}})});
 const {fila}=novaFila(),d=diarioCom(servidor,fila);
 try{
  const p=await d.adicionar(v0,v1),s=await d.adicionar(v1,v2);
  const itens=await d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(p).estado,de(p).erro?.codigo],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE']);
  assert.deepEqual([de(s).estado,de(s).erro?.codigo,de(s).erro?.fase,de(s).payload],['bloqueado_conflito','PT409','preparacao',undefined]);
  assert.deepEqual(servidor.envios,[p.id],'nada foi enviado por cima do valor que o servidor devolveu');
  assert.equal(servidor.base.integracao_moradores[0].dados.endereco.bairro,'CENTRO');
  assert.equal(motivoEspera(de(s),itens),null,'a segunda edição pede revisão por conta própria');
 }finally{d.fechar();}
});
test('PEND-02 e 04 no diário: desfazer o campo depois de uma gravação que segue conferindo não traz o valor antigo de volta à tela',async()=>{
 const v0=projetar(baseMorador({bairro:'',rua:''}),blank()).db,v1=structuredClone(v0);
 v1.processos[0].endereco.bairro='Centro';v1.processos[0].endereco.rua='Rua a';
 // O servidor regrava a rua em maiúsculas: a leitura da primeira gravação nunca confere.
 const servidor=servidorFicticio(baseMorador({bairro:'',rua:''}),{reescrever:d=>({...d,endereco:{...d.endereco,rua:String(d.endereco.rua||'').toUpperCase()}})});
 const {fila,relogio}=novaFila(),d=diarioCom(servidor,fila);
 const tela=()=>d.materializar(projetar(structuredClone(servidor.base),blank()).db).processos[0].endereco;
 try{
  const p=await d.adicionar(v0,v1);
  let itens=await d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(p).estado,de(p).erro?.codigo],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE']);
  assert.deepEqual(tela(),{bairro:'Centro',rua:'RUA A'});
  // Sem gravação posterior, a edição que aguarda continua visível (contrato C4).
  const antes=structuredClone(servidor.base);antes.integracao_moradores[0].dados.endereco={bairro:'',rua:''};
  assert.deepEqual(d.materializar(projetar(antes,blank()).db).processos[0].endereco,{bairro:'Centro',rua:'Rua a'});
  // O usuário desfaz o bairro; a segunda gravação não espera a primeira e é confirmada.
  const visto=d.materializar(projetar(structuredClone(servidor.base),blank()).db),v2=structuredClone(visto);
  v2.processos[0].endereco.bairro='';
  const s=await d.adicionar(visto,v2);
  relogio.agora+=10;itens=await d.executar();
  assert.deepEqual([de(p).estado,de(p).erro?.codigo,de(s).estado],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE','confirmado']);
  assert.deepEqual(servidor.base.integracao_moradores[0].dados.endereco,{bairro:'',rua:'RUA A'});
  assert.deepEqual(tela(),{bairro:'',rua:'RUA A'},'a tela mostrava de novo o bairro que a gravação seguinte desfez');
  // E continua assim a cada nova conferência da primeira, que não reenvia nada.
  relogio.agora=de(p).proximaTentativa;itens=await d.executar();
  assert.deepEqual([de(p).estado,servidor.envios.length],['confirmado_aguardando_leitura',2]);
  assert.deepEqual(tela(),{bairro:'',rua:'RUA A'});
 }finally{d.fechar();}
});
test('PEND-02 no diário: sem recibo (resposta perdida) a segunda edição continua esperando',async()=>{
 const [v0,v1,v2]=edicoesDaFicha();
 const servidor=servidorFicticio(baseMorador({bairro:'',rua:''}),{perderResposta:()=>true});
 const {fila}=novaFila(),d=diarioCom(servidor,fila);
 try{
  const p=await d.adicionar(v0,v1),s=await d.adicionar(v1,v2);
  const itens=await d.executar(),de=x=>itens.find(i=>i.id===x.id);
  assert.deepEqual([de(p).estado,de(p).recibo,de(s).estado,de(s).payload],['resultado_desconhecido',undefined,'pendente_local',undefined]);
  assert.deepEqual(servidor.envios,[p.id]);
  assert.equal(motivoEspera(de(s),itens)?.itemId,p.id);
 }finally{d.fechar();}
});

test('PEND-02 na tela: a alteração que não espera mais o item com recibo aparece com a própria ação',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend02-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
    import Pendencias from './src/PendenciasSincronizacao.jsx';
    export const render=sync=>renderToStaticMarkup(<Pendencias sync={sync}/>);`,
    resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  const {render}=createRequire(import.meta.url)(arquivo);
  const metaUi=(idMeta,titulo)=>({modulo:'metas',unidade:JSON.stringify(['metas',idMeta]),dependencias:[],intencao:{edicoes:[{colecao:'metas',id:idMeta,antes:{existe:true,valor:{id:idMeta,titulo:'x'}},depois:{existe:true,valor:{id:idMeta,titulo}}}]}});
  const p={id:'a',ordem:1,estado:'confirmado_aguardando_leitura',tentativas:1,falhas:5,dependencias:[],recibo:{aliases:{}},payload:op('Um'),proximaTentativa:MAX,erro:erroLeitura,original:metaUi('m1','Primeira')};
  const s={id:'b',ordem:2,estado:'bloqueado_conflito',tentativas:0,falhas:1,dependencias:['a'],proximaTentativa:MAX,erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'preparacao'},original:{...metaUi('m1','Segunda'),dependencias:['a']}};
  const html=render({pendencias:[p,s]});
  assert.equal(html.match(/>Revisar esta alteração</g)?.length,2,'a segunda alteração ficou sem ação, como se ainda esperasse o item com recibo');
  assert.doesNotMatch(html,/aguardando metas “Primeira”|alteraç(ão|ões) seguintes? aguarda/);
  // Enquanto a releitura ainda pode conferir sozinha, o agrupamento continua.
  const esperando=render({pendencias:[{...p,falhas:1,proximaTentativa:Date.now()+60000,erro:erroRede},{...s,estado:'pendente_local',erro:null,proximaTentativa:0}]});
  assert.match(esperando,/aguardando metas “Primeira”/);
  assert.match(esperando,/1 alteração seguinte aguarda este item e será enviada automaticamente depois dele\./);
 }finally{await rm(dir,{recursive:true,force:true});}
});
