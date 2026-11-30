// PEND-04: gravação com recibo cuja leitura diverge nunca estaciona.
// Relógio simulado e dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,enfileirarMeta,CONTA,uuid,erroCom} from './apoio-sync-fila.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {requerRevisaoFila,leituraDivergenteComRecibo,atrasoReleituraDivergente,releituraAntecipada,orientacaoPendencia,
 podeRetomarLeituraAutomaticamente,VERSAO_REGRAS_CONFIRMACAO,ESPERA_RELEITURA_TETO_MS,ESPERA_RELEITURA_LONGA_MS,PISO_RELEITURA_MS} from '../src/estado-sincronizacao.js';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
import {atrasoProximaPassagem,PISO_PASSAGEM_MS} from '../src/agenda-passagem.js';
import {fixture,blank,id} from './fixture.js';
import {projetar,prepararEdicao} from '../src/dados-compartilhados.js';
import {build} from 'esbuild';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const MAX=Number.MAX_SAFE_INTEGER,MIN=60000,HORA=3600000;
const PAYLOAD=[{table:'metas',key:{id:uuid(1)},changes:{titulo:'Depois'}}];
const RECIBO={aliases:{}};
const sessao={conta:CONTA,dono:'d',sessaoAtual:()=>true,travas:null};
const divergencia=()=>erroCom('diverge',{code:'LEITURA_DIVERGENTE',status:409});
// Servidor fictício: grava uma vez, guarda o recibo e devolve a leitura que o teste mandar.
function servidor(){
 const s={envios:0,leituras:0,consultas:0,confere:false,recibo:null};
 s.opcoes={...sessao,
  preparar:async()=>({operacoes:PAYLOAD,antes:{metas:[]},depois:{metas:[]}}),
  consultarRecibo:async()=>{s.consultas++;return s.recibo;},
  enviar:async()=>{s.envios++;s.recibo=RECIBO;return RECIBO;},
  reler:async()=>{s.leituras++;if(!s.confere)throw divergencia();}};
 return s;
}
const esperando=(i,agora,extra={})=>Object.assign(i,{estado:'confirmado_aguardando_leitura',fase:'releitura',recibo:structuredClone(RECIBO),payload:structuredClone(PAYLOAD),
 preparado:{antes:{metas:[]},depois:{metas:[]}},tentativas:1,tentativasTotais:1,falhas:12,falhouEm:agora,proximaTentativa:agora+6*HORA,enviadoEm:1,confirmadoEm:2,
 erro:{status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'}},extra);

test('espera da releitura: dobra até 30 min, depois a cada 6 h, e nunca é infinita',()=>{
 const cheio=()=>1,minimo=()=>0;
 assert.deepEqual([1,2,5,6,10].map(n=>atrasoReleituraDivergente(n,cheio)),[2000,4000,32000,64000,1024000]);
 assert.equal(atrasoReleituraDivergente(1,minimo),1000,'a variação aleatória nunca zera a espera');
 assert.equal(atrasoReleituraDivergente(11,cheio),ESPERA_RELEITURA_TETO_MS);assert.equal(ESPERA_RELEITURA_TETO_MS,30*MIN);
 assert.equal(atrasoReleituraDivergente(11,minimo),30*MIN);
 for(const n of [12,13,50,5000])assert.equal(atrasoReleituraDivergente(n,minimo),ESPERA_RELEITURA_LONGA_MS);
 assert.equal(ESPERA_RELEITURA_LONGA_MS,6*HORA);
 for(const n of [undefined,null,-3,NaN])assert.equal(atrasoReleituraDivergente(n,cheio),1000);
});

test('aceite: com recibo e leitura divergente o item volta a ser comparado, sem reenvio, e fecha quando a leitura confere',async()=>{
 const {fila,ler,relogio}=novaFila(),it=await enfileirarMeta(fila),s=servidor(),inicio=relogio.agora,esperas=[];
 for(let n=1;n<=20;n++){
  await assert.rejects(()=>processarIntencao(fila,s.opcoes),{code:'LEITURA_DIVERGENTE'});
  const d=await ler(it.id);
  assert.equal(d.estado,'confirmado_aguardando_leitura');assert.equal(d.falhas,n);
  assert.notEqual(d.proximaTentativa,MAX,`divergência ${n} estacionou o item`);
  assert.equal(requerRevisaoFila(d),false,`divergência ${n} passou a pedir revisão`);
  assert.equal(leituraDivergenteComRecibo(d),true);
  esperas.push(d.proximaTentativa-relogio.agora);
  // Antes do prazo nada é reservado; no prazo a mesma leitura é refeita.
  relogio.agora=d.proximaTentativa-1;
  assert.equal(await fila.reservar(CONTA,{dono:'d'}),null,`comparação ${n+1} antes do prazo`);
  relogio.agora=d.proximaTentativa;
 }
 // aleatorio=()=>1 na fila de teste: a espera é o valor cheio de cada degrau.
 assert.deepEqual(esperas.slice(0,11),[2000,4000,8000,16000,32000,64000,128000,256000,512000,1024000,30*MIN]);
 assert.deepEqual(esperas.slice(11),Array(9).fill(6*HORA));
 assert.deepEqual([s.envios,s.leituras],[1,20],'uma única gravação; só a leitura se repete');
 assert.ok(relogio.agora-inicio>2*24*HORA,'o relógio simulado passou de dois dias');
 s.confere=true;
 const fim=await processarIntencao(fila,s.opcoes);
 assert.equal(fim.estado,'confirmado');assert.equal(fim.lidoEm,relogio.agora);
 const d=await ler(it.id);
 assert.deepEqual([d.estado,d.pedido,d.recibo,d.payload,s.envios,s.leituras],['confirmado',it.id,RECIBO,PAYLOAD,1,21]);
 assert.equal(await fila.reservar(CONTA,{dono:'d'}),null);
});

test('falhas anteriores ao recibo (rede, versão) não encurtam a progressão: a primeira leitura divergente é refeita em segundos',async()=>{
 const {fila,ler,relogio}=novaFila(),it=await enfileirarMeta(fila),s=servidor();
 // Aparelho com conexão ruim: 12 falhas de transporte antes de conseguir gravar.
 let rede=false;
 const opcoes={...s.opcoes,consultarRecibo:async()=>{if(!rede)throw new TypeError('fetch failed');return s.opcoes.consultarRecibo();},enviar:async()=>{if(!rede)throw new TypeError('fetch failed');return s.opcoes.enviar();}};
 for(let n=0;n<12;n++){await assert.rejects(()=>processarIntencao(fila,opcoes),TypeError);relogio.agora=(await ler(it.id)).proximaTentativa;}
 assert.deepEqual([(await ler(it.id)).falhas,(await ler(it.id)).estado,s.envios],[12,'resultado_desconhecido',0]);
 rede=true;const esperas=[];
 for(let n=1;n<=13;n++){
  await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'LEITURA_DIVERGENTE'});
  const d=await ler(it.id);
  assert.deepEqual([d.falhas,d.divergencias],[12+n+(n>3?1:0),n]);
  esperas.push(d.proximaTentativa-relogio.agora);relogio.agora=d.proximaTentativa;
  // Uma queda de rede no meio das conferências não recomeça nem adianta a progressão.
  if(n===3){rede=false;await assert.rejects(()=>processarIntencao(fila,opcoes),TypeError);rede=true;relogio.agora=(await ler(it.id)).proximaTentativa;assert.equal((await ler(it.id)).divergencias,3);}
 }
 assert.deepEqual(esperas,[2000,4000,8000,16000,32000,64000,128000,256000,512000,1024000,30*MIN,6*HORA,6*HORA]);
 assert.equal(s.envios,1);
 // "Repetir somente a leitura" recomeça a progressão, como já recomeçava as falhas.
 await fila.retomar(CONTA,it.id);
 await assert.rejects(()=>processarIntencao(fila,opcoes),{code:'LEITURA_DIVERGENTE'});
 assert.deepEqual([(await ler(it.id)).divergencias,(await ler(it.id)).proximaTentativa-relogio.agora,s.envios],[1,2000,1]);
});

test('item estacionado por versão anterior é reaberto mesmo com o marcador da versão atual, e não estaciona de novo',async()=>{
 const {fila,editar,ler,relogio}=novaFila(),it=await enfileirarMeta(fila),s=servidor();s.recibo=RECIBO;
 await editar(it.id,i=>esperando(i,relogio.agora,{falhas:5,tentativas:5,proximaTentativa:MAX,releituraDivergenteVerificada:true,releituraRegrasVersao:VERSAO_REGRAS_CONFIRMACAO}));
 const parado=await ler(it.id);
 assert.equal(requerRevisaoFila(parado),false,'gravado e conferindo não conta como revisão, mesmo antes de ser reaberto');
 assert.equal(podeRetomarLeituraAutomaticamente(parado,relogio.agora),true,'sem limite de uma comparação por versão de regras');
 assert.equal(await fila.reabrirReleiturasTemporarias(CONTA),1);
 await assert.rejects(()=>processarIntencao(fila,{...s.opcoes,preparar:async()=>assert.fail('não prepara')}),{code:'LEITURA_DIVERGENTE'});
 let d=await ler(it.id);
 assert.deepEqual([d.estado,d.falhas,d.proximaTentativa-relogio.agora,s.envios,s.leituras],['confirmado_aguardando_leitura',6,64000,0,1]);
 assert.equal(await fila.reabrirReleiturasTemporarias(CONTA),0,'já está agendado; nada a reabrir');
 relogio.agora=d.proximaTentativa;s.confere=true;
 assert.equal((await processarIntencao(fila,s.opcoes)).estado,'confirmado');
 d=await ler(it.id);assert.deepEqual([d.recibo,s.envios],[RECIBO,0]);
});

test('o que continua como antes: sem recibo, sem as imagens de comparação ou com outra falha, o limite de tentativas vale',async()=>{
 // Releitura divergente de item sem as imagens antes/depois (legado): 5 falhas e para.
 const {fila,editar,ler,relogio}=novaFila(),it=await enfileirarMeta(fila),s=servidor();s.recibo=RECIBO;
 await editar(it.id,i=>esperando(i,relogio.agora,{falhas:4,proximaTentativa:0,preparado:{sent:{}},erro:undefined}));
 await assert.rejects(()=>processarIntencao(fila,s.opcoes),{code:'LEITURA_DIVERGENTE'});
 const d=await ler(it.id);
 assert.deepEqual([d.proximaTentativa,leituraDivergenteComRecibo(d),requerRevisaoFila(d)],[MAX,false,true]);
 // Recusa de validação no envio continua em revisão.
 const {fila:f2,ler:ler2}=novaFila(),outro=await enfileirarMeta(f2);
 await assert.rejects(()=>processarIntencao(f2,{...servidor().opcoes,enviar:async()=>{throw erroCom('recusa',{status:422,code:'23514'});}}),{code:'23514'});
 const r=await ler2(outro.id);
 assert.deepEqual([r.estado,r.proximaTentativa,requerRevisaoFila(r)],['bloqueado_validacao',MAX,true]);
});

test('aviso do tempo real do mesmo grupo, foco e reconexão antecipam a comparação; outros grupos e rajadas não',async()=>{
 const {fila,editar,ler,relogio}=novaFila(),it=await enfileirarMeta(fila),t0=relogio.agora;
 await editar(it.id,i=>esperando(i,t0));
 assert.equal(await fila.anteciparReleituras(CONTA,{grupo:'clientes'}),0,'aviso de outro módulo não antecipa');
 assert.equal((await ler(it.id)).proximaTentativa,t0+6*HORA);
 assert.equal(await fila.anteciparReleituras(CONTA,{grupo:'metas'}),1);
 assert.equal((await ler(it.id)).proximaTentativa,t0+PISO_RELEITURA_MS,'nunca antes do piso depois da última comparação');
 for(let n=0;n<50;n++)assert.equal(await fila.anteciparReleituras(CONTA,{grupo:'metas'}),0,'rajada de avisos não encurta de novo');
 relogio.agora=t0+PISO_RELEITURA_MS-1;
 assert.equal(await fila.reservar(CONTA,{dono:'d'}),null);
 // Foco ou reconexão (sem grupo), já passado o piso: a comparação fica para agora.
 relogio.agora=t0+20*MIN;
 await editar(it.id,i=>{i.proximaTentativa=t0+6*HORA;});
 assert.equal(await fila.anteciparReleituras(CONTA),1);
 let d=await ler(it.id);
 assert.deepEqual([d.proximaTentativa,d.falhas,d.tentativas,d.recibo,d.payload,d.estado],[relogio.agora,12,1,RECIBO,PAYLOAD,'confirmado_aguardando_leitura']);
 const s=servidor();s.recibo=RECIBO;s.confere=true;
 assert.equal((await processarIntencao(fila,s.opcoes)).estado,'confirmado');assert.equal(s.envios,0);
});

test('antecipação só toca gravação com recibo conferindo a leitura',()=>{
 const agora=1e6,base=esperando({},agora-HORA);
 assert.equal(releituraAntecipada(base,agora),agora);
 // Parado por versão anterior: quem reabre é a retomada automática, que respeita a edição em andamento.
 assert.equal(releituraAntecipada({...base,proximaTentativa:MAX},agora),null);
 assert.equal(podeRetomarLeituraAutomaticamente({...base,proximaTentativa:MAX},agora),true);
 assert.equal(releituraAntecipada({...base,falhouEm:agora-MIN},agora),agora-MIN+PISO_RELEITURA_MS);
 assert.equal(releituraAntecipada(base,agora,'metas'),agora);assert.equal(releituraAntecipada(base,agora,'calendario'),null);
 // Operação cujo grupo não é conhecido (ação do servidor): qualquer aviso serve.
 assert.equal(releituraAntecipada({...base,payload:[{action:'evento',payload:{}}]},agora,'calendario'),agora);
 for(const outro of [{recibo:null},{payload:[]},{preparado:null},{leaseAte:agora+1},{proximaTentativa:agora},{proximaTentativa:0},{estado:'resultado_desconhecido'},{estado:'bloqueado_validacao'},{estado:'confirmado'},
  {erro:{...base.erro,categoria:'transitoria',codigo:'TRANSPORTE'}},{erro:{...base.erro,fase:'envio'}},{erro:undefined}])
  assert.equal(releituraAntecipada({...base,...outro},agora),null,JSON.stringify(outro));
 assert.equal(releituraAntecipada(null,agora),null);
});

test('espera longa não mantém a passagem de 3 s: a fila só volta no vencimento da conferência (PEND-06)',async()=>{
 const agora=1e6,item=esperando({id:'a',ordem:1,original:{unidade:'u1'}},agora);
 // 6 h de espera: uma única passagem marcada para o vencimento, não o relógio de 3 s.
 assert.equal(atrasoProximaPassagem([item],agora),6*HORA);
 assert.equal(atrasoProximaPassagem([{...item,proximaTentativa:agora+120001}],agora),120001);
 // As primeiras comparações (espera curta) continuam no próprio vencimento, com o piso de 3 s.
 for(const [ms,esperado] of [[64000,64000],[3001,3001],[2000,PISO_PASSAGEM_MS],[0,PISO_PASSAGEM_MS],[-5000,PISO_PASSAGEM_MS]])
  assert.equal(atrasoProximaPassagem([{...item,proximaTentativa:agora+ms}],agora),esperado,String(ms));
 // Com outro item pronto, a passagem é dele; a conferência distante não a adianta nem a atrasa.
 assert.equal(atrasoProximaPassagem([item,{id:'b',ordem:2,estado:'pendente_local',proximaTentativa:agora+10000,original:{unidade:'u2'}}],agora),10000);
 const fonte=await readFile(new URL('../src/use-dados-compartilhados.js',import.meta.url),'utf8');
 assert.match(fonte,/const atraso=atrasoProximaPassagem\(d\.itens\(\),Date\.now\(\),\{editando:temEdicaoEmAndamento\(\),gravando:gravacoesLocais\.current>0\}\);\s*if\(atraso!==null\)\{clearTimeout\(timer\.current\);timer\.current=setTimeout\(flush,atraso\);\}/);
 assert.doesNotMatch(fonte,/setTimeout\(flush,3000\);\}\}\}\s*\};\s*\n\s*const atualizarPreservando/,'o relógio fixo de 3 s do fim da passagem não volta');
 assert.match(fonte,/retomarEEnviar\('tick'\)/);
});

test('tela: gravado e conferindo não conta como revisão nem como aguardando envio',()=>{
 const item=esperando({id:'a',original:{modulo:'metas',intencao:{edicoes:[]}}},1000);
 for(const i of [item,{...item,proximaTentativa:MAX}]){
  assert.equal(requerRevisaoFila(i),false);
  assert.equal(avisoAguardandoEnvio([i]),'');
  assert.match(orientacaoPendencia(i),/já foi gravada no servidor.*conferindo a leitura sozinho.*nenhuma ação é necessária/);
 }
 // Sem as condições acima, parado em MAX continua pedindo revisão.
 assert.equal(requerRevisaoFila({...item,proximaTentativa:MAX,erro:{...item.erro,categoria:'transitoria',codigo:'TRANSPORTE'}}),true);
 assert.equal(requerRevisaoFila({...item,proximaTentativa:MAX,recibo:null,estado:'resultado_desconhecido'}),true);
 // Com recibo e ainda sem divergência (primeira leitura em curso) o aviso de envio não muda.
 assert.notEqual(avisoAguardandoEnvio([{...item,erro:undefined,proximaTentativa:0}]),'');
 assert.match(avisoAguardandoEnvio([item,{id:'b',estado:'pendente_local',proximaTentativa:0,original:{modulo:'metas'}}]),/^1 alteração guardada/);
});

test('tela: a lista de pendências mostra "Gravado; conferindo", sem os botões de revisão da fila',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend-04-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
    import Aviso from './src/AvisoSincronizacao.jsx';import Pendencias from './src/PendenciasSincronizacao.jsx';
    export const render=sync=>renderToStaticMarkup(<><Aviso sync={sync}/><Pendencias sync={sync}/></>);`,
    resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  const {render}=createRequire(import.meta.url)(arquivo);
  const item=esperando({id:uuid(7),original:{modulo:'metas',intencao:{edicoes:[]}}},1000);
  for(const i of [item,{...item,proximaTentativa:MAX}]){
   const html=render({status:'',error:'',erroGlobal:'',pendencias:[i]});
   assert.match(html,/metas · Gravado; conferindo · tentativa 1/);
   assert.match(html,/já foi gravada no servidor e tem recibo/);
   assert.doesNotMatch(html,/Retomar tentativas automáticas|ainda não foi confirmada pelo servidor|role="alert"/);
   assert.match(html,/Revisar esta alteração/,'a prévia continua disponível para quem quiser conferir');
  }
  // Com recibo mas parado por falha de transporte antiga, a tela não muda.
  const outro=render({status:'',error:'',erroGlobal:'',pendencias:[{...item,proximaTentativa:MAX,erro:{...item.erro,categoria:'transitoria',codigo:'TRANSPORTE'}}]});
  assert.match(outro,/Confirmada; aguardando leitura/);assert.match(outro,/Retomar tentativas automáticas/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

// Diário real sobre a fila real: o mesmo caminho que o aplicativo usa.
const baseMorador=bairro=>{const b=fixture();b.integracao_moradores=[{colecao:'processos',registro_id:id(4),dados:{nucleoId:'',endereco:{bairro}},criado_por:id(1),referencia_tabela:'fin_receb_clientes',referencia_id:id(4)}];return b;};
test('diário: foco e reconexão refazem só a leitura; o tique periódico não; fecha quando a leitura confere',async()=>{
 const antes=projetar(baseMorador(''),blank()).db,depois=structuredClone(antes);depois.processos[0].endereco.bairro='Centro';
 // O diário consulta o relógio do sistema antes de abrir a fila: os dois partem do mesmo instante.
 const {fila,relogio,ler}=novaFila({inicio:Date.now()}),c={envios:0,leituras:0,confere:false,recibo:null};
 const d=criarDiarioCompartilhado({conta:CONTA,ativo:()=>true,fila,atualizou(){},estadoSessao:()=>'valida',
  carregar:async()=>projetar(structuredClone(baseMorador('')),blank()),
  preparar:async(st,dep)=>({operacoes:prepararEdicao(st.db,dep,st,st.db.usuarios[0]),sent:{},identicos:{}}),
  enviar:async()=>{c.envios++;c.recibo={aliases:{}};return c.recibo;},consultarRecibo:async()=>c.recibo,
  confirmar:async()=>{c.leituras++;if(!c.confere)throw divergencia();}});
 const item=await d.adicionar(antes,depois);
 let f=(await d.executar()).find(i=>i.id===item.id);
 assert.deepEqual([f.estado,f.erro.codigo,c.envios,c.leituras,requerRevisaoFila(f)],['confirmado_aguardando_leitura','LEITURA_DIVERGENTE',1,1,false]);
 // Seis falhas depois o código anterior já teria parado; aqui o item segue com espera longa.
 for(let n=0;n<12;n++){relogio.agora=(await ler(item.id)).proximaTentativa;await d.executar();}
 f=await ler(item.id);
 assert.deepEqual([f.falhas,f.proximaTentativa-relogio.agora,c.envios,c.leituras],[13,6*HORA,1,13]);
 assert.deepEqual(await d.retomarTransitorias('tick'),{motivo:'tick',total:0,leituras:0});
 assert.equal((await ler(item.id)).proximaTentativa,relogio.agora+6*HORA,'o tique de 120 s não refaz a leitura');
 assert.equal(await d.anteciparReleituras('metas'),0,'aviso de outro módulo');
 assert.equal((await d.retomarTransitorias('foco')).leituras,1);
 assert.equal((await ler(item.id)).proximaTentativa,relogio.agora+PISO_RELEITURA_MS);
 await d.executar();assert.equal(c.leituras,13,'antes do piso nada é lido');
 relogio.agora+=PISO_RELEITURA_MS;c.confere=true;
 f=(await d.executar()).find(i=>i.id===item.id);
 assert.deepEqual([f.estado,c.envios,c.leituras,f.recibo],['confirmado',1,14,{aliases:{}}]);
 d.fechar();
});
