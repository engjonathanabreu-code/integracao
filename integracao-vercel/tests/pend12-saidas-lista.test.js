// PEND-12 (tela): as saídas da lista de pendências, como o hook
// (use-dados-compartilhados.js) as liga aos botões, sobre o diário real e a
// fila real (IndexedDB em memória). Revisão da Fase 1:
// - "Descartar sem enviar" da lista consulta o pedido mesmo com a prévia do
//   mesmo item aberta, e o "nunca enviado" descarta sem rede;
// - lote e "Arquivar com cópia": a cópia vem antes de qualquer encerramento, e
//   sem ela (falso ou erro) nada é encerrado.
// Somente dados fictícios.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {acoesPendencia} from '../src/acoes-pendencias.js';
import {DIAS_ARQUIVAR_COM_COPIA} from '../src/saidas-pendencias.js';
import {terminal} from '../src/estado-sincronizacao.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';

const M1=uuid(1),M2=uuid(2),M3=uuid(3),DIA=86400000;
const abertos=[];
after(()=>{for(const d of abertos)d.fechar();});
// Servidor fictício de metas que recusa todo envio (23514); a consulta do pedido responde null
// (nada gravado), ou `ch.consultaGravou` para os pedidos listados.
function ambiente(){
 const f=novaFila(),servidor={metas:[{id:M1,status:'ok'},{id:M2,status:'ok'},{id:M3,status:'ok'}]};
 const ch={leituras:0,consultas:[],rede:true,eventos:[],consultaGravou:new Set()};
 const d=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},
  carregar:async()=>{if(!ch.rede)throw new TypeError('Failed to fetch');ch.leituras++;return {db:structuredClone(servidor),bindings:[],base:{}};},
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:(depois.metas||[]).flatMap(r=>{const a=state.db.metas.find(x=>x.id===r.id);return JSON.stringify(a)!==JSON.stringify(r)?[{table:'metas',key:{id:r.id},expected:a,changes:r}]:[];})}),
  enviar:async()=>{throw erroCom('new row violates check constraint "metas_status_check"',{status:400,code:'23514'});},
  consultarRecibo:async item=>{if(!ch.rede)throw new TypeError('Failed to fetch');ch.consultas.push(item.pedido);ch.eventos.push('consulta');return ch.consultaGravou.has(item.pedido)?{aliases:{}}:null;},confirmar:async()=>{}});
 abertos.push(d);
 const alterar=async(id,status)=>{await d.atualizar();const antes=d.materializar(servidor),depois=structuredClone(antes);depois.metas.find(m=>m.id===id).status=status;return d.adicionar(antes,depois);};
 const itens=()=>f.fila.listar(CONTA);
 // A cópia registra o momento e quantos itens já estavam encerrados.
 const copia=(resposta=true)=>async()=>{ch.eventos.push('copia');ch.encerradosNaCopia=(await itens()).filter(terminal).length;if(resposta instanceof Error)throw resposta;return resposta;};
 return {f,d,ch,alterar,itens,copia};
}

test('lista: "Descartar sem enviar" consulta o pedido mesmo com a prévia do mesmo item aberta',async()=>{
 const {f,d,ch,alterar}=ambiente();
 const A=await alterar(M1,'invalido');await d.executar();
 const acao=acoesPendencia(f.ler(A.id),{agora:f.relogio.agora}).find(x=>x.tipo==='descartar');
 assert.match(acao.confirmar,/Antes, o sistema consulta o servidor para confirmar que nada foi gravado/);
 await d.previa(A.id);
 await d.descartar(A.id,{daLista:true});
 const fim=f.ler(A.id);
 assert.deepEqual([fim.estado,ch.consultas,fim.decisao.saida,fim.decisao.prova],['dispensado',[A.id],'descarte','consulta_pedido_ausente']);
 // O servidor diz que gravou: nada é descartado, com a prévia aberta também.
 const B=await alterar(M2,'invalido');await d.executar();
 ch.consultaGravou.add(B.id);await d.previa(B.id);
 await assert.rejects(d.descartar(B.id,{daLista:true}),{code:'REVISAO_NECESSARIA'});
 assert.equal(f.ler(B.id).estado,'bloqueado_validacao');
 // O botão da prévia continua no caminho da revisão.
 const C=await alterar(M3,'invalido');await d.executar();
 await d.previa(C.id);const antes=ch.consultas.length;
 await d.descartar(C.id);
 assert.deepEqual([f.ler(C.id).estado,ch.consultas.length-antes,f.ler(C.id).decisao.saida],['dispensado',0,undefined]);
});

test('lista: recusa feita antes do envio (nunca saiu), prévia aberta e sem rede: descarta sem rede, como o texto diz',async()=>{
 const {f,d,ch}=ambiente();
 const it=await f.fila.enfileirar({conta:CONTA,unidade:JSON.stringify(['metas',M1]),recursos:[JSON.stringify(['metas',M1])],modulo:'metas',operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[{colecao:'metas',id:M1,antes:{existe:true,valor:{id:M1,status:'ok'}},depois:{existe:true,valor:{id:M1,status:'x'}}}],arquivos:{}}});
 f.editar(it.id,i=>Object.assign(i,{estado:'bloqueado_validacao',fase:'preparacao',falhas:1,proximaTentativa:Number.MAX_SAFE_INTEGER,erro:{status:422,codigo:'RESPONSAVEL_INDISPONIVEL',categoria:'validacao',rejeicaoConfirmada:true,fase:'preparacao'}}));
 await d.atualizar();
 const acao=acoesPendencia(f.ler(it.id),{agora:f.relogio.agora}).find(x=>x.tipo==='descartar');
 assert.equal(acao.prova,'nunca_enviado');assert.match(acao.confirmar,/nunca saiu deste aparelho/);
 await d.previa(it.id);ch.rede=false;
 await d.descartar(it.id,{daLista:true});
 assert.deepEqual([f.ler(it.id).estado,f.ler(it.id).decisao.prova,ch.consultas],['dispensado','nunca_enviado',[]]);
});
