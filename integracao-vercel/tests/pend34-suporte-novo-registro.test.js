// PEND-34: aparelho cuja identidade de suporte o servidor não reconhece mais
// ("Instalação indisponível" no contatar) se registra de novo, uma vez, pelo
// mesmo contatar autenticado, em vez de repetir a recusa a cada passo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {criarApiSuporte} from '../src/suporte-remoto-api.js';
import {criarExecutorSuporte,PAUSA_INSTALACAO_RECUSADA_MS} from '../src/suporte-remoto-executor.js';
import {renovarVinculoSuporte} from '../src/suporte-remoto-vinculo.js';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const recusa=(message='Instalação indisponível')=>Object.assign(Error(message),{status:403,code:'42501',details:'linha privada'});

test('PEND-34 API: só "Instalação indisponível" vira o motivo fixo; mensagem e detalhes não saem',async()=>{
 const api=m=>criarApiSuporte({habilitado:true,requisitar:async()=>{throw recusa(m);}});
 await assert.rejects(api().chamar('contatar',{}),e=>e.code==='SUPORTE_RECUSADO'&&e.motivo==='INSTALACAO_INDISPONIVEL'&&e.status===403&&!JSON.stringify(e).includes('linha privada')&&!e.message.includes('Instalação'));
 for(const m of ['Suporte desativado','Suporte não autorizado','Instalação indisponível; outra coisa'])
  await assert.rejects(api(m).chamar('contatar',{}),e=>e.code==='SUPORTE_RECUSADO'&&!('motivo' in e));
 const outroStatus=criarApiSuporte({habilitado:true,requisitar:async()=>{throw Object.assign(recusa(),{status:400});}});
 await assert.rejects(outroStatus.chamar('contatar',{}),e=>!('motivo' in e));
});

function cenario({recusar=new Set([id(2)]),motivo='INSTALACAO_INDISPONIVEL'}={}){
 let tempo=1000,renovacoes=[];const calls=[];
 const scope={owner:id(1),signal:new AbortController().signal,conferir:()=>{}};
 const api={chamar:async(acao,args)=>{
  calls.push({acao,args:structuredClone(args)});
  if(acao==='contatar'&&recusar.has(args.instalacao_id))throw Object.assign(Error('O suporte remoto não está disponível para esta solicitação.'),{code:'SUPORTE_RECUSADO',status:403,...(motivo?{motivo}:{})});
  return acao==='contatar'?{habilitado:true}:acao==='receber'?{habilitado:true,comando:null}:{};
 }};
 let proximo=10;
 const executor=criarExecutorSuporte({usuario:id(1),habilitado:true,api,sync:{diagnosticoPronto:()=>true},capturarSessao:()=>scope,
  obterVinculo:async()=>({conta:id(1),instalacao_id:id(2),prova_instalacao:'a'.repeat(64)}),
  renovarVinculo:async(conta,anterior)=>{renovacoes.push({conta,anterior});return {conta,instalacao_id:id(proximo++),prova_instalacao:'b'.repeat(64)};},
  diagnosticoInstalacao:id(9),consumidor:id(3),agora:()=>tempo,ambiente:()=>true});
 return {executor,calls,renovacoes,get tempo(){return tempo;},set tempo(v){tempo=v;}};
}

test('PEND-34 executor: identidade recusada se registra de novo uma vez e segue pelo mesmo fluxo autenticado',async()=>{
 const c=cenario();
 assert.equal(await c.executor.passo(),null);
 assert.deepEqual(c.calls.map(x=>[x.acao,x.args.instalacao_id]),[['contatar',id(2)],['contatar',id(10)],['receber',id(10)]]);
 assert.equal(c.renovacoes.length,1);assert.equal(c.renovacoes[0].anterior.instalacao_id,id(2));
 // A nova identidade usa prova nova e o mesmo identificador de diagnóstico.
 assert.deepEqual(c.calls[1].args,{instalacao_id:id(10),diagnostico_instalacao_id:id(9),prova_instalacao:'b'.repeat(64),versao:c.calls[0].args.versao,protocolo:1});
 assert.equal(c.calls[2].args.prova_instalacao,'b'.repeat(64));
 c.calls.length=0;await c.executor.passo();
 assert.deepEqual(c.calls.map(x=>[x.acao,x.args.instalacao_id]),[['contatar',id(10)],['receber',id(10)]]);
 assert.equal(c.renovacoes.length,1);
});

test('PEND-34 executor: se a nova identidade também é recusada, para de repetir por 30 min e não gira de novo',async()=>{
 const c=cenario({recusar:{has:()=>true}});
 assert.equal(await c.executor.passo(),null);
 assert.equal(c.calls.filter(x=>x.acao==='contatar').length,2);assert.equal(c.renovacoes.length,1);
 for(let i=0;i<10;i++){c.tempo+=60000;assert.equal(await c.executor.passo(),null);}
 assert.equal(c.calls.length,2,'nenhuma chamada durante a pausa');
 c.tempo+=PAUSA_INSTALACAO_RECUSADA_MS;await c.executor.passo();
 assert.deepEqual(c.calls.slice(2).map(x=>[x.acao,x.args.instalacao_id]),[['contatar',id(10)]]);
 assert.equal(c.renovacoes.length,1,'uma única troca de identidade por execução do aplicativo');
 c.tempo+=60000;await c.executor.passo();assert.equal(c.calls.length,3);
});

test('PEND-34 executor: outras recusas (suporte desativado, sessão) não trocam a identidade',async()=>{
 const c=cenario({motivo:null});
 for(let i=0;i<3;i++)assert.equal(await c.executor.passo(),null);
 assert.equal(c.renovacoes.length,0);
 assert.deepEqual(c.calls.map(x=>x.args.instalacao_id),[id(2),id(2),id(2)]);
});

test('PEND-34 vínculo: sem identidade anterior válida não renova (falha de leitura nunca gera identidade nova)',async()=>{
 const capturarSessao=()=>({owner:id(1),signal:new AbortController().signal,conferir:()=>{}});
 let aberturas=0;const indexedDB={open:()=>{aberturas++;throw Error('não deveria abrir');}};
 for(const anterior of [null,{instalacao_id:'x',prova_instalacao:'a'.repeat(64)},{instalacao_id:id(2),prova_instalacao:'curta'}])
  await assert.rejects(renovarVinculoSuporte(id(1),anterior,{indexedDB,capturarSessao}),{code:'PERSISTENCIA_INDISPONIVEL'});
 assert.equal(aberturas,0);
});
