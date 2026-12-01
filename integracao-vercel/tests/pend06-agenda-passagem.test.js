// PEND-06: fim da passagem a cada 3 segundos (auditoria A-fila, achado 4).
// Regra pura em src/agenda-passagem.js, exercitada contra a fila real em memória.
// Somente dados fictícios; nenhuma rede ou armazenamento real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {processarIntencao} from '../src/fila-intencoes.js';
import {atrasoProximaPassagem,vencimentoDoItem,itensQueSeguram,PISO_PASSAGEM_MS} from '../src/agenda-passagem.js';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';

const MAX=Number.MAX_SAFE_INTEGER,MIN=60000;
const semRede=()=>{throw new Error('callback de rede não esperado neste teste');};
// A regra que estava em use-dados-compartilhados.js:233 até esta correção: outra
// passagem em 3 s enquanto existir item não bloqueado fora de MAX_SAFE_INTEGER.
const regraAnterior=itens=>itens.filter(i=>!['confirmado','substituido','dispensado'].includes(i.estado))
 .some(i=>!i.estado.startsWith('bloqueado')&&!['persistencia_falhou','legado_revisao'].includes(i.estado)&&i.proximaTentativa!==MAX)?3000:null;
// A mesma malha do hook: a passagem tenta tudo o que a fila entrega e, no fim,
// pergunta à regra quando voltar. O relógio simulado só anda pelo agendamento.
async function simular({fila,relogio,regra,duracao,preparar=semRede}){
 const fim=relogio.agora+duracao,tentativas=[];let passagens=0;
 for(;;){
  passagens++;const tentados=[];
  for(let n=0;n<20;n++){
   let r;
   try{r=await processarIntencao(fila,{conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,consultarRecibo:semRede,enviar:semRede,reler:semRede,preparar,ignorarIds:tentados,
    aoReservar:id=>{tentados.push(id);tentativas.push({id,em:relogio.agora});}});}catch{r=true;}
   if(!r)break;
  }
  const atraso=regra(await fila.listar(CONTA),relogio.agora);
  if(atraso===null||relogio.agora+atraso>fim)break;
  relogio.agora+=atraso;
 }
 return {passagens,tentativas};
}
const recusar=async()=>{throw erroCom('new row violates check constraint',{status:400,code:'23514'});};
async function bloqueadoComDependente(){
 const f=novaFila();
 const raiz=await enfileirarMeta(f.fila,{metaId:uuid(1)});
 await assert.rejects(processarIntencao(f.fila,{conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,consultarRecibo:semRede,enviar:semRede,reler:semRede,preparar:recusar}));
 const dependente=await enfileirarMeta(f.fila,{metaId:uuid(1),de:'Depois',para:'Outra'});
 assert.equal(f.ler(raiz.id).estado,'bloqueado_validacao');
 assert.deepEqual([f.ler(dependente.id).estado,f.ler(dependente.id).proximaTentativa,f.ler(dependente.id).dependencias],['pendente_local',0,[raiz.id]]);
 return {...f,raiz,dependente};
}

test('PEND-06: 1 bloqueado com 1 dependente não agenda passagem nenhuma',async()=>{
 const {fila,relogio,dependente}=await bloqueadoComDependente();
 const itens=await fila.listar(CONTA);
 assert.equal(regraAnterior(itens),3000,'a regra anterior agendava outra passagem em 3 s');
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),null);
 assert.equal(vencimentoDoItem(itens.find(i=>i.id===dependente.id),itens,relogio.agora),null,'quem só espera outro não tem vencimento próprio');
 // Não é um item esquecido: a fila também não entrega nada, agora nem um dia depois.
 relogio.agora+=24*60*MIN;
 assert.equal(await fila.reservar(CONTA,{dono:'consumidor-teste'}),null);
 assert.equal(atrasoProximaPassagem(await fila.listar(CONTA),relogio.agora),null);
 await fila.fechar();
});

test('PEND-06: medição — passagens em 10 minutos com 1 bloqueado e 1 dependente, antes e depois',async()=>{
 const antes=await bloqueadoComDependente(),depois=await bloqueadoComDependente();
 const a=await simular({...antes,regra:regraAnterior,duracao:10*MIN});
 const d=await simular({...depois,regra:atrasoProximaPassagem,duracao:10*MIN});
 assert.equal(a.passagens,201,'antes: a primeira e mais uma a cada 3 s');
 assert.equal(d.passagens,1,'depois: só a passagem que encontrou o bloqueio');
 assert.deepEqual([a.tentativas.length,d.tentativas.length],[0,0],'nenhuma delas tinha o que tentar');
 console.log(`PEND-06 medição: passagens em 10 min com 1 bloqueado + 1 dependente = ${a.passagens} antes, ${d.passagens} depois`);
 await antes.fila.fechar();await depois.fila.fechar();
});

test('PEND-06: o dependente é acordado quando a raiz muda de estado',async()=>{
 const {fila,relogio,raiz,dependente}=await bloqueadoComDependente();
 // A pessoa descarta a recusa na revisão: a passagem que segue essa ação encontra o dependente pronto.
 await fila.aceitarRemoto(CONTA,raiz.id);
 const itens=await fila.listar(CONTA);
 assert.equal(vencimentoDoItem(itens.find(i=>i.id===dependente.id),itens,relogio.agora),0);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),PISO_PASSAGEM_MS);
 assert.equal((await fila.reservar(CONTA,{dono:'consumidor-teste'}))?.id,dependente.id);
 await fila.fechar();
});

test('PEND-06: item em recuo de rede continua sendo tentado no prazo, sem passagens vazias',async()=>{
 const semRedeNoAparelho=async()=>{throw new TypeError('fetch failed');};
 const medir=async regra=>{
  const f=novaFila({aleatorio:()=>1}),item=await enfileirarMeta(f.fila),prazos=[];
  const r=await simular({...f,regra,duracao:20*MIN,preparar:async()=>{prazos.push(f.ler(item.id).proximaTentativa);return semRedeNoAparelho();}});
  const final=f.ler(item.id);await f.fila.fechar();
  return {...r,prazos,final};
 };
 const antes=await medir(regraAnterior),depois=await medir(atrasoProximaPassagem);
 assert.equal(depois.final.estado,'resultado_desconhecido');assert.notEqual(depois.final.proximaTentativa,MAX);
 assert.ok(depois.tentativas.length>=8,`tentativas em 20 min: ${depois.tentativas.length}`);
 // Cada nova tentativa acontece no vencimento gravado pela fila (ou no piso de 3 s, quando o recuo é menor).
 // A primeira é a do item recém-criado (sem vencimento); as demais vêm do recuo.
 for(const [n,t] of depois.tentativas.entries()){
  if(!n){assert.equal(depois.prazos[0],0);continue;}
  const atraso=t.em-depois.prazos[n];
  assert.ok(atraso>=0&&atraso<PISO_PASSAGEM_MS,`tentativa ${n+1}: ${atraso} ms depois do vencimento`);
 }
 assert.equal(depois.passagens,depois.tentativas.length,'toda passagem tentou o item');
 // O recuo não ficou mais lento: no máximo uma tentativa a menos que o relógio de 3 s na mesma janela.
 assert.ok(depois.tentativas.length>=antes.tentativas.length-1,`${depois.tentativas.length} tentativas agora, ${antes.tentativas.length} antes`);
 assert.ok(antes.passagens>10*antes.tentativas.length,`antes: ${antes.passagens} passagens para ${antes.tentativas.length} tentativas`);
 console.log(`PEND-06 medição: item em recuo de rede por 20 min = ${antes.passagens} passagens/${antes.tentativas.length} tentativas antes, ${depois.passagens}/${depois.tentativas.length} depois`);
});

test('PEND-06: quem espera um item em recuo é atendido pelo vencimento da raiz, na mesma passagem',async()=>{
 const f=novaFila({aleatorio:()=>1}),{fila,relogio}=f;
 const raiz=await enfileirarMeta(fila,{metaId:uuid(1)});
 await assert.rejects(processarIntencao(fila,{conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,consultarRecibo:semRede,enviar:semRede,reler:semRede,preparar:async()=>{throw new TypeError('fetch failed');}}));
 // Outro registro que referencia o primeiro: unidade diferente, dependência explícita.
 const dependente=await enfileirarMeta(fila,{metaId:uuid(2),dependencias:[raiz.id]});
 let itens=await fila.listar(CONTA);
 const prazo=f.ler(raiz.id).proximaTentativa;
 assert.ok(prazo>relogio.agora&&prazo!==MAX);
 assert.equal(vencimentoDoItem(itens.find(i=>i.id===dependente.id),itens,relogio.agora),null);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),Math.max(PISO_PASSAGEM_MS,prazo-relogio.agora));
 // Rede de volta: no vencimento a raiz é a primeira entregue; enquanto ela não fecha, o dependente continua esperando.
 relogio.agora+=atrasoProximaPassagem(itens,relogio.agora);
 const reservada=await fila.reservar(CONTA,{dono:'consumidor-teste'});
 assert.equal(reservada.id,raiz.id);
 assert.equal(await fila.reservar(CONTA,{dono:'consumidor-teste'}),null);
 // Reserva ativa (outra aba ou passagem interrompida): volta quando ela vence, não a cada 3 s.
 itens=await fila.listar(CONTA);
 assert.equal(atrasoProximaPassagem(itens,relogio.agora),reservada.leaseAte-relogio.agora);
 await fila.fechar();
});

test('PEND-06: revisão, retomada manual e histórico não agendam; releitura reparável e edição sendo guardada agendam o piso',()=>{
 const agora=5_000_000;
 const item=(id,extra={})=>({id,ordem:Number(id),estado:'pendente_local',proximaTentativa:0,dependencias:[],original:{unidade:'u'+id,dependencias:[]},...extra});
 const parados=[
  item('1',{estado:'bloqueado_conflito',proximaTentativa:agora-1}),
  item('2',{estado:'bloqueado_validacao',proximaTentativa:MAX}),
  item('3',{estado:'resultado_desconhecido',proximaTentativa:MAX}),
  item('4',{estado:'persistencia_falhou',proximaTentativa:MAX}),
  item('5',{estado:'legado_revisao'}),
  item('6',{estado:'confirmado'}),item('7',{estado:'dispensado'}),item('8',{estado:'substituido'}),
 ];
 assert.equal(atrasoProximaPassagem(parados,agora),null);
 assert.equal(atrasoProximaPassagem([],agora),null);
 // Dependência ausente segura para sempre, como na fila: não vira relógio.
 assert.equal(atrasoProximaPassagem([...parados,item('9',{dependencias:['ausente']})],agora),null);
 // Dependência substituída vale pelo item que a substituiu, mesmo já encerrado e fora da lista de vivos.
 const troca=[item('1',{estado:'substituido',substituidaPor:'2'}),item('2',{estado:'confirmado'}),item('3',{dependencias:['1']})];
 assert.equal(atrasoProximaPassagem(troca,agora),PISO_PASSAGEM_MS);
 troca[1].estado='bloqueado_conflito';troca[1].proximaTentativa=MAX;
 assert.equal(atrasoProximaPassagem(troca,agora),null);
 // Pronto agora (item novo, ou raiz encerrada nesta passagem): piso de 3 s, nunca imediato.
 assert.equal(atrasoProximaPassagem([...parados,item('9')],agora),PISO_PASSAGEM_MS);
 assert.equal(atrasoProximaPassagem([...parados,item('9',{dependencias:['6','7']})],agora),PISO_PASSAGEM_MS);
 // O mais próximo entre os que podem andar; vencido há tempo não vira atraso negativo.
 assert.equal(atrasoProximaPassagem([item('1',{proximaTentativa:agora+90_000}),item('2',{estado:'falha_transitoria',proximaTentativa:agora+40_000})],agora),40_000);
 assert.equal(atrasoProximaPassagem([item('1',{proximaTentativa:agora-90_000})],agora),PISO_PASSAGEM_MS);
 // Acima do limite do setTimeout o navegador dispararia na hora: o atraso é limitado.
 assert.equal(atrasoProximaPassagem([item('1',{proximaTentativa:agora+2**40})],agora),2147483647);
 // Releitura esgotada com reparo único: reaberta na próxima passagem, fora de uma edição.
 const releitura=item('1',{estado:'confirmado_aguardando_leitura',proximaTentativa:MAX,recibo:{aliases:{}},payload:[{table:'metas'}],
  erro:{fase:'releitura',categoria:'transitoria',codigo:'TRANSPORTE',status:503}});
 assert.equal(atrasoProximaPassagem([releitura],agora),PISO_PASSAGEM_MS);
 assert.equal(atrasoProximaPassagem([releitura],agora,{editando:true}),null);
 assert.equal(atrasoProximaPassagem([{...releitura,releituraTemporariaVerificada:true}],agora),null);
 // Edição ainda sendo guardada neste aparelho: a passagem que a perdeu volta no piso.
 assert.equal(atrasoProximaPassagem(parados,agora,{gravando:true}),PISO_PASSAGEM_MS);
});

test('PEND-06: o histórico encerrado fica fora da conta sem mudar o resultado (filas sorteadas)',()=>{
 // Gerador determinístico: filas com histórico, unidades repetidas, dependências, substituições e itens ausentes.
 let semente=20261130;const sorteio=n=>{semente=(Math.imul(semente,1664525)+1013904223)>>>0;return (semente>>>8)%n;};
 const estados=['confirmado','confirmado','dispensado','substituido','pendente_local','pendente_local','resultado_desconhecido','falha_transitoria','confirmado_aguardando_leitura','bloqueado_validacao','bloqueado_conflito'];
 const agora=9_000_000,PISO=PISO_PASSAGEM_MS;
 let comEspera=0,comVencimento=0,trocas=0,encerrados=0;
 for(let fila=0;fila<300;fila++){
  const itens=[],total=5+sorteio(30);
  for(let n=0;n<total;n++){
   const estado=estados[sorteio(estados.length)],anteriores=itens.map(i=>i.id);
   const dependencias=anteriores.filter(()=>sorteio(6)===0);
   if(sorteio(25)===0)dependencias.push('ausente-'+n);
   const i={id:'i'+n,ordem:n+1,estado,dependencias,original:{unidade:'u'+sorteio(8),dependencias:[]},
    proximaTentativa:estado.startsWith('bloqueado')||sorteio(9)===0?MAX:[0,agora-5000,agora+7000,agora+200_000][sorteio(4)]};
   if(sorteio(12)===0)i.leaseAte=agora+30_000;
   if(sorteio(10)===0)i.escopoArquivos={versao:1,dependencias:anteriores.filter(()=>sorteio(8)===0)};
   itens.push(i);
  }
  // Substituições apontam para um item posterior, como na revisão e na fusão de versões de arquivo.
  for(const [n,i] of itens.entries())if(i.estado==='substituido'&&n+1<itens.length&&sorteio(4)){i.substituidaPor=itens[n+1+sorteio(itens.length-n-1)].id;trocas++;}
  // Referência: a mesma regra, item a item, sobre a fila inteira.
  const vivos=itensQueSeguram(itens);
  assert.deepEqual(itens.filter(i=>!vivos.includes(i)).filter(i=>!['confirmado','dispensado','substituido'].includes(i.estado)),[],'nenhum item vivo sai da conta');
  encerrados+=itens.length-vivos.length;
  for(const i of vivos)assert.equal(vencimentoDoItem(i,vivos,agora),vencimentoDoItem(i,itens,agora),`fila ${fila}, item ${i.id}: ${JSON.stringify(itens)}`);
  const vencimentos=itens.map(i=>vencimentoDoItem(i,itens,agora)).filter(v=>v!==null);
  const esperado=vencimentos.length?Math.max(PISO,Math.min(...vencimentos)-agora):null;
  assert.equal(atrasoProximaPassagem(itens,agora),esperado,`fila ${fila}: ${JSON.stringify(itens)}`);
  if(esperado===null)comEspera++;else comVencimento++;
 }
 assert.ok(comEspera>20&&comVencimento>20&&trocas>100&&encerrados>500,`o sorteio cobre os casos: ${comEspera} sem agenda, ${comVencimento} com agenda, ${trocas} substituições, ${encerrados} encerrados fora da conta`);
});
