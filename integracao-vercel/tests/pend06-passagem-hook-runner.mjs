import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../package.json',import.meta.url));
const {parseHTML}=require('linkedom');
// Relógio acelerado e coerente: Date.now e setTimeout andam ACELERACAO vezes mais
// rápido, para medir dezenas de segundos do hook em poucos segundos reais.
// setInterval fica no tempo real: o relógio de 120 s do hook não entra na medição.
const ACELERACAO=20,real=Date.now.bind(Date),t0=real(),temporizar=globalThis.setTimeout;
Date.now=()=>t0+(real()-t0)*ACELERACAO;
globalThis.setTimeout=(fn,ms=0,...args)=>temporizar(fn,ms/ACELERACAO,...args);
const {window}=parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const cache=new Map();
const localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
Object.assign(globalThis,{window,document:window.document,location:new URL('http://localhost/?cenario=concorrente-independente&diario'),localStorage,HTMLElement:window.HTMLElement,CustomEvent:window.CustomEvent});
Object.defineProperty(globalThis,'navigator',{value:{onLine:true,userAgent:'Node isolated test'},configurable:true});
window.localStorage=localStorage;window.location=globalThis.location;document.visibilityState='visible';
globalThis.fetch=(...args)=>window.fetch(...args);
await import(process.argv[2]);
// Esperas em milissegundos do relógio acelerado.
const esperar=ms=>new Promise(r=>setTimeout(r,ms));
const ate=async(condicao,limite)=>{for(const fim=Date.now()+limite;Date.now()<fim;){if(condicao())return true;await esperar(250);}return condicao();};
assert.ok(await ate(()=>window.syncHarness?.ready,60000),'hook ready');
const h=window.syncHarness,t=globalThis.diarioTeste,MAX=Number.MAX_SAFE_INTEGER;
const item=(id,ordem,extra={})=>({id,pedido:id,conta:'conta-teste',ordem,estado:'pendente_local',proximaTentativa:0,tentativas:0,tentativasTotais:0,falhas:0,dependencias:[],
 original:{unidade:'unidade-'+id,modulo:'processos',dependencias:[],recursos:[],intencao:{edicoes:[],arquivos:{}}},...extra});
// A fila só "anda" como a real: o dependente espera a raiz encerrar; o recuo só é tentado no vencimento.
const tentativas=[];
t.aoExecutar=()=>{
 const agora=Date.now(),raiz=t.itens.find(i=>i.id==='raiz'),dependente=t.itens.find(i=>i.id==='dependente'),recuo=t.itens.find(i=>i.id==='recuo');
 if(dependente?.estado==='pendente_local'&&['confirmado','dispensado'].includes(raiz?.estado)){dependente.estado='confirmado';tentativas.push({id:'dependente',em:agora});}
 if(recuo&&recuo.estado!=='confirmado'&&recuo.proximaTentativa<=agora){
  tentativas.push({id:'recuo',em:agora,prazo:recuo.proximaTentativa});
  if(recuo.falhas<4){recuo.falhas++;recuo.falhouEm=agora;recuo.proximaTentativa=agora+25000;}else recuo.estado='confirmado';
 }
};
// Passagens iniciadas num intervalo do relógio acelerado.
const passagensEm=async ms=>{const inicio=t.passagens.length;await esperar(ms);return t.passagens.length-inicio;};
// Deixa a abertura assentar (leituras e passagens próprias dela).
await ate(()=>false,8000);

// 1) 1 bloqueado + 1 dependente. Antes: outra passagem a cada 3 s, para sempre.
t.itens=[
 item('raiz',1,{estado:'bloqueado_validacao',proximaTentativa:MAX,fase:'envio',erro:{status:400,codigo:'23514',categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}}),
 item('dependente',2,{dependencias:['raiz']}),
];
await t.atualizar();await h.sync.flush();
assert.ok(t.passagens.length>=1,'a passagem pedida aconteceu');
// Tolera uma passagem avulsa pedida por outra origem (leitura que termina); o relógio antigo dava ~10.
const repetidas=await passagensEm(30000);
assert.ok(repetidas<=1,`passagens em 30 s com 1 bloqueado e 1 dependente: ${repetidas}`);
assert.equal(tentativas.length,0);

// 2) A raiz muda de estado em outra aba: o aviso do diário leva a uma passagem que atende o dependente.
t.itens.find(i=>i.id==='raiz').estado='dispensado';
t.notificar();
assert.ok(await ate(()=>tentativas.some(x=>x.id==='dependente'),30000),'dependente não foi acordado pela mudança da raiz');
await ate(()=>false,8000);

// 3) Item em recuo de rede: nada antes do vencimento, tentativa no vencimento.
const prazo=Date.now()+25000;
t.itens=[item('recuo',3,{estado:'resultado_desconhecido',falhas:3,falhouEm:Date.now(),proximaTentativa:prazo,erro:{status:null,codigo:'TRANSPORTE',categoria:'transitoria',rejeicaoConfirmada:false,fase:'preparacao'}})];
await t.atualizar();await h.sync.flush();
const antesDoPrazo=t.passagens.length;
assert.ok(await ate(()=>tentativas.filter(x=>x.id==='recuo').length>=2,120000),'o item em recuo não voltou a ser tentado');
const [primeira,segunda]=tentativas.filter(x=>x.id==='recuo');
assert.equal(primeira.prazo,prazo);
for(const x of [primeira,segunda])assert.ok(x.em>=x.prazo&&x.em-x.prazo<12000,`tentativa ${x.em-x.prazo} ms depois do vencimento`);
// Entre o agendamento e a segunda tentativa: as duas passagens úteis (antes eram ~17, uma a cada 3 s).
// A folga cobre o temporizador que dispara 1 ms antes do vencimento e volta no piso de 3 s.
const ateSegunda=t.passagens.filter(p=>p<=segunda.em).length-antesDoPrazo;
assert.ok(ateSegunda<=5,`passagens até a segunda tentativa: ${ateSegunda}`);
console.log(JSON.stringify({ok:true,repetidas,ateSegunda,atrasos:[primeira,segunda].map(x=>Math.round(x.em-x.prazo))}));
process.exit(0);
