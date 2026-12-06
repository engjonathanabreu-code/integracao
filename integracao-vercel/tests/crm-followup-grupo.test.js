import test from 'node:test';
import assert from 'node:assert/strict';
import {elegiveisFollowUpGrupo,prepararFollowUpGrupo,agendarFollowUpGrupo} from '../src/crm-followup-grupo.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const i=n=>({card:{id:id(n)},nome:`Cliente ${n}`});
const carregar=()=>prepararFollowUpGrupo([id(1),id(2),id(3)],[i(1),i(2),i(3)],5,(()=>{let n=10;return()=>id(n++);})());

test('grupo usa só os cartões carregados e exclui pendências existentes; limite e prazo validados',()=>{
 const itens=elegiveisFollowUpGrupo([i(1),i(2),i(2),i(3),{card:{id:'externo'}}],[{card_id:id(1),status:'pendente'},{card_id:id(2),status:'feito'}]);
 assert.deepEqual(itens,[i(2),i(3)]);
 const criar=(ids,itens,dias)=>prepararFollowUpGrupo(ids,itens,dias,()=>id(10));
 assert.throws(()=>criar([id(2),id(4)],itens,5),/carteira mudou/);
 assert.throws(()=>criar([id(2),id(2)],itens,5),/2 a 20/);
 assert.throws(()=>criar([id(2),id(3)],itens,0),/prazo/);
 assert.deepEqual(criar([id(2),id(3),id(2)],itens,3650).map(x=>x.id),[id(2),id(3)]);
});

test('resposta perdida para um cliente não envia os seguintes; repete só com UUID original sem duplicar',async()=>{
 const estado=carregar(), chamadas=[], gravados=new Map();let simularPerda=true;
 const gravar=async(r,p)=>{
  chamadas.push(p);
  assert.equal(r,'integracao_crm_followup');
  assert.equal(p.p_anterior,null);
  assert.equal(p.p_resumo,'');
  assert.equal(p.p_dias,5);
  if(!gravados.has(p.p_pedido))gravados.set(p.p_pedido,id(100+gravados.size));
  if(p.p_card===id(2)&&simularPerda){simularPerda=false;throw new TypeError('Sem resposta');}
  return gravados.get(p.p_pedido);
 };
 const primeira=await agendarFollowUpGrupo(estado,{gravar});
 assert.deepEqual(primeira.map(x=>x.estado),['confirmado','revisar','aguardando']);
 const segunda=await agendarFollowUpGrupo(primeira,{gravar});
 assert.deepEqual(segunda.map(x=>x.estado),['confirmado','confirmado','confirmado']);
 assert.equal(gravados.size,3);
 assert.deepEqual(chamadas.map(p=>p.p_pedido),[id(10),id(11),id(11),id(12)]);
});

test('conflito de um cliente não altera o follow-up existente e não apaga os confirmados',async()=>{
 const estado=carregar();
 const resultado=await agendarFollowUpGrupo(estado,{gravar:async(_,p)=>{if(p.p_card===id(2))throw Object.assign(Error('O FollowUp recebeu outro prazo'),{status:409});return id(100);}});
 assert.deepEqual(resultado.map(x=>x.estado),['confirmado','revisar','confirmado']);
 assert.match(resultado[1].erro,/outro prazo/);
});

test('não envia o próximo cliente após mudança de conta',async()=>{
 let ativa=true, chamadas=0;
 await assert.rejects(()=>agendarFollowUpGrupo(carregar(),{gravar:async()=>{chamadas++;ativa=false;return id(100);},conferir:()=>{if(!ativa)throw Error('Sessão alterada');}}),/Sessão alterada/);
 assert.equal(chamadas,1);
});

test('não desloca um prazo de calendário após virada de dia em Brasília',async()=>{
 const itens=[i(1),i(2)],plano=prepararFollowUpGrupo([id(1),id(2)],itens,1,()=>id(11),'2026-12-06');
 await assert.rejects(()=>agendarFollowUpGrupo(plano,{gravar:async()=>assert.fail('não deve enviar'),obterDia:()=> '2026-12-07'}),/O dia mudou em Brasília/);
});
