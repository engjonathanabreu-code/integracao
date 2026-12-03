// PEND-08: o envio ao bucket `integracao` (fotos, pacote do Campo, KML, devolutivas)
// tem tempo-limite proporcional ao tamanho, combinado ao sinal da sessão.
// Um envio pendurado vira falha transitória e a fila segue. Dados fictícios.
import nodeTest from 'node:test';
const test=(nome,fn)=>nodeTest(nome,{timeout:5000},fn);
import assert from 'node:assert/strict';
import {setImmediate as turno} from 'node:timers/promises';
import {definirSessao,invalidarSessao,conteudoStorage} from '../src/dados-compartilhados.js';
import {tempoLimiteEnvioMs} from '../src/envio-anexos.js';
import {classificarFalha,requerRevisaoFila} from '../src/estado-sincronizacao.js';
import {processarIntencao} from '../src/fila-intencoes.js';
import {CONTA,uuid,novaFila,enfileirarMeta} from './apoio-sync-fila.js';

const sessao=(id='u')=>({user:{id},access_token:'fixture',refresh_token:'r',expires_in:3600});
// Relógio simulado: AbortSignal.timeout só dispara quando o teste avança o tempo.
function relogio(t){
 let agora=0;const limites=[];
 t.mock.method(AbortSignal,'timeout',ms=>{const c=new AbortController();limites.push({ms,em:agora+ms,c});return c.signal;});
 return {limites,avancar(ms){agora+=ms;for(const l of limites)if(!l.c.signal.aborted&&l.em<=agora)l.c.abort(new DOMException('The operation timed out.','TimeoutError'));}};
}
// Servidor que aceita a conexão e nunca responde ao POST do Storage.
// PEND-30: `semRetomavel` simula servidor sem envio retomável (TUS), o caminho do POST único.
function storagePendurado(t,{semRetomavel=false}={}){
 const envios=[];
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  if(String(url).includes('/rpc/'))return Response.json({});
  if(semRetomavel&&String(url).includes('/upload/resumable'))return new Response(null,{status:404});
  envios.push({url:String(url),options});
  const {signal}=options;
  if(!(signal instanceof AbortSignal))throw new Error('envio sem signal: ficaria pendurado para sempre');
  return new Promise((_,rejeitar)=>{if(signal.aborted)rejeitar(signal.reason);else signal.addEventListener('abort',()=>rejeitar(signal.reason),{once:true});});
 });
 return envios;
}
const ate=async(condicao,mensagem)=>{for(let n=0;n<200&&!condicao();n++)await turno();assert.ok(condicao(),mensagem);};
const acompanhar=promessa=>{const estado={fim:false};promessa.then(v=>{estado.fim=true;estado.valor=v;},e=>{estado.fim=true;estado.erro=e;});return estado;};

for(const [rotulo,tamanho] of [['foto pequena',7],['arquivo de 1 MB',1024*1024]])
test(`PEND-08: envio pendurado (${rotulo}) estoura só no tempo-limite do tamanho e é falha transitória`,async t=>{
 const clock=relogio(t),envios=storagePendurado(t);
 definirSessao(sessao());t.after(()=>definirSessao(null));
 const bytes=new Uint8Array(tamanho),limite=tempoLimiteEnvioMs(tamanho);
 assert.equal(limite,60000+Math.ceil(tamanho/50));
 const envio=acompanhar(conteudoStorage('fixture/hash',bytes));
 await ate(()=>envios.length===1||envio.fim,'o POST do Storage não começou');
 assert.equal(envio.erro,undefined,`o envio falhou antes do tempo-limite: ${envio.erro?.message}`);
 assert.equal(envios[0].options.method,'POST');
 assert.equal(clock.limites.at(-1).ms,limite,'tempo-limite proporcional ao tamanho enviado');
 clock.avancar(limite-1);await turno();await turno();
 assert.equal(envio.fim,false,'não pode estourar antes do tempo-limite');
 clock.avancar(1);
 await ate(()=>envio.fim,'o envio continuou pendurado depois do tempo-limite');
 assert.equal(envio.erro?.name,'TimeoutError');
 assert.deepEqual(classificarFalha(envio.erro),{status:null,codigo:'TRANSPORTE',categoria:'transitoria'});
});

test('PEND-08: devolutiva de 25 MB sobe em base64 (+33%) e não é cortada aos 10 min; o limite segue o tamanho enviado',async t=>{
 // Servidor sem envio retomável: o POST único de 33 MB é o caminho de queda da PEND-30.
 const clock=relogio(t),envios=storagePendurado(t,{semRetomavel:true});
 definirSessao(sessao());t.after(()=>definirSessao(null));
 // Tamanho do texto data-URL de um original de 25 MB (limite de MAX_ARQUIVO).
 const tamanho=Math.ceil(25*1024*1024/3)*4+37,bytes=new Uint8Array(tamanho),limite=60000+Math.ceil(tamanho/50);
 assert.ok(limite>10*60*1000,'o limite do tamanho enviado passa do teto de 10 min do binário');
 assert.equal(tempoLimiteEnvioMs(tamanho),10*60*1000,'o teto continua valendo para o binário do bucket documentos');
 assert.equal(tempoLimiteEnvioMs(tamanho,Infinity),limite);
 const envio=acompanhar(conteudoStorage('fixture/devolutiva',bytes));
 await ate(()=>envios.length===1||envio.fim,'o POST do Storage não começou');
 assert.equal(clock.limites.at(-1).ms,limite,'mesmo piso de ~400 kbit/s dos arquivos menores');
 // Envio lento, mas vivo, a 400 kbit/s: aos 10 min ainda está subindo e não pode ser abortado.
 clock.avancar(10*60*1000);await turno();await turno();
 assert.equal(envio.fim,false,'envio vivo cortado aos 10 min: recomeçaria do zero para sempre');
 clock.avancar(limite-10*60*1000-1);await turno();await turno();assert.equal(envio.fim,false);
 // Pendurado de verdade continua virando falha transitória no fim do limite.
 clock.avancar(1);
 await ate(()=>envio.fim,'o envio continuou pendurado depois do tempo-limite');
 assert.equal(envio.erro?.name,'TimeoutError');
});

test('PEND-30: acima de 6 MB, com envio retomável, cada pedaço tem o limite do próprio tamanho; pendurado é falha transitória',async t=>{
 const clock=relogio(t),envios=[];
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  url=String(url);
  if(url.includes('/rpc/'))return Response.json({});
  envios.push({url,options});
  if(options.method==='POST')return new Response(null,{status:201,headers:{Location:'https://erp.exemplo/storage/v1/upload/resumable/fixture'}});
  const {signal}=options;
  return new Promise((_,rejeitar)=>signal.addEventListener('abort',()=>rejeitar(signal.reason),{once:true}));
 });
 definirSessao(sessao());t.after(()=>definirSessao(null));
 const bytes=new Uint8Array(Math.ceil(25*1024*1024/3)*4+37),pedaco=6*1024*1024;
 const envio=acompanhar(conteudoStorage('fixture/devolutiva-retomavel',bytes));
 await ate(()=>envios.some(e=>e.options.method==='PATCH')||envio.fim,'o primeiro pedaço não começou');
 assert.equal(envio.erro,undefined);
 assert.equal(clock.limites.at(-1).ms,tempoLimiteEnvioMs(pedaco),'limite do pedaço de 6 MB, não do arquivo inteiro');
 clock.avancar(tempoLimiteEnvioMs(pedaco));
 await ate(()=>envio.fim,'o pedaço continuou pendurado depois do tempo-limite');
 assert.equal(envio.erro?.name,'TimeoutError');
 assert.equal(classificarFalha(envio.erro).categoria,'transitoria');
});

test('PEND-08: o sinal da sessão também interrompe o envio pendurado; troca de conta é SESSAO_ALTERADA',async t=>{
 relogio(t);const envios=storagePendurado(t);
 definirSessao(sessao());t.after(()=>definirSessao(null));
 const invalidada=acompanhar(conteudoStorage('fixture/a',new Uint8Array(3)));
 await ate(()=>envios.length===1||invalidada.fim,'o POST do Storage não começou');
 invalidarSessao('teste');
 await ate(()=>invalidada.fim,'a sessão invalidada não interrompeu o envio');
 assert.equal(invalidada.erro?.name,'AbortError');
 assert.equal(classificarFalha(invalidada.erro).categoria,'transitoria');
 definirSessao(sessao());
 const trocada=acompanhar(conteudoStorage('fixture/b',new Uint8Array(3)));
 await ate(()=>envios.length===2||trocada.fim,'o segundo POST do Storage não começou');
 definirSessao(sessao('outra-conta'));
 await ate(()=>trocada.fim,'a troca de conta não interrompeu o envio');
 assert.equal(trocada.erro?.code,'SESSAO_ALTERADA');
});

test('PEND-08: resposta dentro do prazo continua valendo, e o relógio não a desfaz',async t=>{
 const clock=relogio(t);let sinal;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{if(String(url).includes('/rpc/'))return Response.json({});sinal=options.signal;return Response.json({Key:'ok'});});
 definirSessao(sessao());t.after(()=>definirSessao(null));
 assert.equal(await conteudoStorage('fixture/hash',new Uint8Array(10)),'fixture/hash');
 assert.ok(sinal instanceof AbortSignal,'o POST do Storage precisa de signal');
 clock.avancar(10*60*1000);
 assert.equal(await conteudoStorage('fixture/hash',new Uint8Array(10)),'fixture/hash');
});

test('PEND-08: na fila, o envio pendurado libera o item com nova tentativa marcada e o próximo item é atendido',async t=>{
 const clock=relogio(t),envios=storagePendurado(t);
 definirSessao(sessao());t.after(()=>definirSessao(null));
 const {fila,relogio:tempo,ler}=novaFila();t.after(()=>fila.fechar());
 const preso=await enfileirarMeta(fila,{metaId:uuid(1)}),seguinte=await enfileirarMeta(fila,{metaId:uuid(2)});
 const bytes=new Uint8Array(4096),preparados=[];
 const opcoes={conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,
  consultarRecibo(){throw new Error('nada foi enviado: não há recibo a consultar');},
  enviar(){throw new Error('o item não chegou a ser preparado');},reler(){throw new Error('idem');},
  preparar:async item=>{preparados.push(item.id);if(item.id!==preso.id)throw new TypeError('fetch failed');await conteudoStorage('fixture/hash',bytes);throw new Error('o envio pendurado não pode concluir');}};
 const passagem=acompanhar(processarIntencao(fila,opcoes));
 await ate(()=>envios.length===1||passagem.fim,'o POST do Storage não começou');
 assert.ok(envios[0].options.signal instanceof AbortSignal,'sem signal o envio seguraria a reserva sem fim');
 await turno();await turno();
 assert.equal(passagem.fim,false,`a passagem terminou antes do tempo-limite: ${passagem.erro?.message}`);
 clock.avancar(tempoLimiteEnvioMs(bytes.length)-1);await turno();await turno();
 assert.equal(passagem.fim,false,'o item não pode ser liberado antes do tempo-limite');
 clock.avancar(1);
 await ate(()=>passagem.fim,'a passagem continuou presa depois do tempo-limite');
 const atual=ler(preso.id);
 assert.equal(atual.erro.categoria,'transitoria');assert.equal(atual.erro.codigo,'TRANSPORTE');assert.equal(atual.erro.fase,'preparacao');
 assert.equal(atual.erro.rejeicaoConfirmada,false);
 assert.equal(atual.estado,'resultado_desconhecido');assert.equal(atual.payload,undefined,'nada foi fixado nem enviado');
 assert.equal(atual.falhas,1);assert.equal(requerRevisaoFila(atual),false,'tempo-limite nunca pede revisão');
 assert.ok(atual.proximaTentativa>tempo.agora&&atual.proximaTentativa<=tempo.agora+300000,'nova tentativa marcada com espera limitada');
 assert.ok(!atual.reserva&&!atual.dono,'a reserva foi solta');
 // Outra unidade não espera o arquivo lento: a passagem seguinte atende o próximo item.
 await processarIntencao(fila,opcoes).catch(()=>{});
 assert.deepEqual(preparados,[preso.id,seguinte.id]);
 // Passado o intervalo, o mesmo pedido é preparado de novo (mesmo id; o caminho no Storage é imutável).
 tempo.agora=ler(preso.id).proximaTentativa+1;
 const nova=acompanhar(processarIntencao(fila,opcoes));
 await ate(()=>envios.length===2||nova.fim,'o envio não foi tentado de novo');
 assert.equal(preparados.at(-1),preso.id);
 clock.avancar(tempoLimiteEnvioMs(bytes.length));
 await ate(()=>nova.fim,'a segunda passagem continuou presa');
 assert.equal(ler(preso.id).falhas,2);
});
