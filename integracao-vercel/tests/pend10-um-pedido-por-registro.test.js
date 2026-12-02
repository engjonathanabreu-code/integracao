// PEND-10 (completo): uma gravação que mexe em vários cadastros vira um pedido
// por cadastro (decisão do dono F1-A, 01/12/2026). Um cadastro recusado não
// segura os outros da mesma gravação. Ficam no mesmo pedido só os grupos G1 a
// G4 (docs/auditoria-pendencias-20261130/fase1-gravacoes-varios-registros.md).
// O aviso sai depois do cadastro e não sai se o cadastro não gravar.
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício;
// relógio simulado; somente dados fictícios.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {checksumIntencao} from '../src/fila-intencoes.js';
import {terminal,motivoEspera} from '../src/estado-sincronizacao.js';
import {extrairIntencao} from '../src/intencoes-edicao.js';
import {pedidoDaAuditoria,registroUnico} from '../src/composicao-intencoes.js';
import {criarConfirmacoesMutacoes} from '../src/confirmacao-mutacoes.js';
import {dividirIntencao,registrosDaConfirmacao,idDaParte,avisoSemOrigemGravada} from '../src/divisao-intencoes.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';
import {carregarFilaFicticia,CONTAS} from './apoio-fila-ficticia.js';

const M=uuid(1),N=uuid(2),P=uuid(3),Q=uuid(4),NUC=uuid(5),AV=uuid(6),MUN=uuid(7),REM=uuid(8);
const diariosAbertos=[];
after(()=>{for(const d of diariosAbertos)d.fechar();});
const chave=(c,id)=>JSON.stringify([c,id]);
const e=(colecao,id,de,para)=>({colecao,id,antes:de===undefined?{existe:false}:{existe:true,valor:{id,...de}},depois:para===undefined?{existe:false}:{existe:true,valor:{id,...para}}});
const aud=id=>e('auditoria',id,undefined,{acao:'Cadastro alterado'});
const registros=parte=>[...new Set(parte.edicoes.filter(x=>x.colecao!=='auditoria').map(x=>chave(x.colecao,x.id)))];

test('divisão pura: um pedido por cadastro, com a auditoria no principal (G1) e o aviso por último',()=>{
 const edicoes=[aud('a1'),e('metas',M,{status:'ok'},{status:'feito'}),e('metas',N,{status:'ok'},{status:'novo'}),e('notificacoes',AV,undefined,{texto:'Meta concluída',rota:{pag:'metas'}})];
 const partes=dividirIntencao(edicoes,{});
 assert.deepEqual(partes.map(registros),[[chave('metas',M)],[chave('metas',N)],[chave('notificacoes',AV)]]);
 assert.deepEqual(partes.map(p=>p.aviso),[false,false,true]);
 assert.ok(partes[0].edicoes.includes(edicoes[0]),'G1: a linha de auditoria vai com o cadastro principal');
 assert.ok(!partes.slice(1).some(p=>p.edicoes.some(x=>x.colecao==='auditoria')));
 assert.deepEqual(registrosDaConfirmacao(edicoes),[chave('metas',M)]);
 // Aviso antes do cadastro na lista: continua saindo por último.
 assert.deepEqual(dividirIntencao([edicoes[3],edicoes[1],edicoes[0]]).map(registros),[[chave('metas',M)],[chave('notificacoes',AV)]]);
 // Nada a dividir: a mesma gravação, sem mudança (inclusive o mesmo objeto de edições).
 const um=[aud('a2'),e('metas',M,{status:'ok'},{status:'feito'})];
 assert.equal(dividirIntencao(um)[0].edicoes,um);
 assert.equal(dividirIntencao(um).length,1);
 assert.equal(registrosDaConfirmacao(um),null);
 // Avisos de metas vencidas (só avisos, sem histórico): cada um por si, sem ordem.
 const avisos=dividirIntencao([e('notificacoes','n1',undefined,{texto:'a'}),e('notificacoes','n2',undefined,{texto:'b'})]);
 assert.deepEqual(avisos.map(registros),[[chave('notificacoes','n1')],[chave('notificacoes','n2')]]);
});

test('G2: cadastros que citam o mesmo arquivo ficam juntos, e o arquivo vai com eles',()=>{
 const arquivos={f1:{key:'kml-1',version:'v1',value:'abc'},f2:{key:'foto-2',version:'v1',value:'xyz'}};
 const edicoes=[aud('a1'),e('metas',M,{anexo:''},{anexo:'kml-1'}),e('setoresMeta',P,{nome:'A'},{nome:'B'}),e('metas',N,{status:'ok'},{status:'ok',capa:'kml-1'}),e('planos',Q,{foto:''},{foto:'foto-2'})];
 const partes=dividirIntencao(edicoes,arquivos);
 assert.deepEqual(partes.map(registros),[[chave('metas',M),chave('metas',N)],[chave('setoresMeta',P)],[chave('planos',Q)]]);
 assert.deepEqual(partes.map(p=>Object.keys(p.arquivos)),[['f1'],[],['f2']]);
});

test('G3 e G4: núcleo e ficha(s) do cliente na mesma gravação ficam num pedido só',()=>{
 // G3: vínculo de lote (um ou vários), revogação de memorial. G4: ficha que põe o núcleo na remessa do cliente.
 const g3=[aud('a1'),e('nucleos',NUC,{lotes:[]},{lotes:[{id:'l1',unidade:M}]}),e('processos',M,{memorial:''},{memorial:'m1'}),e('processos',N,{memorial:''},{memorial:'m2'})];
 assert.equal(dividirIntencao(g3).length,1);
 const g4=[aud('a1'),e('processos',M,{nucleoId:''},{nucleoId:NUC}),e('nucleos',NUC,{remessaId:null},{remessaId:REM})];
 assert.equal(dividirIntencao(g4).length,1);
 // Com um aviso junto, só o aviso se separa.
 assert.deepEqual(dividirIntencao([...g4,e('notificacoes',AV,undefined,{texto:'x'})]).map(registros),[[chave('processos',M),chave('nucleos',NUC)],[chave('notificacoes',AV)]]);
 // Duas fichas sem núcleo (lista de clientes): cada uma por si.
 assert.equal(dividirIntencao([e('processos',M,{a:1},{a:2}),e('processos',N,{a:1},{a:2})]).length,2);
});

test('importação: quem cita um cadastro criado na mesma gravação vem depois dele; ciclo não divide',()=>{
 // Ordem das chaves do banco local trocada de propósito: núcleo, remessa, município.
 const edicoes=[aud('a1'),e('nucleos',NUC,undefined,{municipioId:MUN,remessaId:REM}),e('remessas',REM,undefined,{municipioId:MUN}),e('municipios',MUN,undefined,{nome:'X'}),e('municipios',P,{nome:'Y'},{nome:'Z'})];
 const partes=dividirIntencao(edicoes);
 assert.deepEqual(partes.map(registros),[[chave('municipios',MUN)],[chave('remessas',REM)],[chave('nucleos',NUC)],[chave('municipios',P)]]);
 // G1: a auditoria vai com o primeiro registro da gravação (aqui o núcleo), que só sai depois de quem ele cita.
 assert.deepEqual(partes.map(p=>p.edicoes.some(x=>x.colecao==='auditoria')),[false,false,true,false]);
 assert.deepEqual(registrosDaConfirmacao(edicoes),[chave('nucleos',NUC)]);
 const ciclo=[e('metas',M,undefined,{metaId:N}),e('metas',N,undefined,{metaId:M})];
 assert.equal(dividirIntencao(ciclo).length,1);
});

test('identificador da parte: calculado do conteúdo, nunca o da gravação inteira',()=>{
 const partes=dividirIntencao([e('metas',M,{a:1},{a:2}),e('metas',N,{a:1},{a:2})]);
 const g='11111111-2222-4333-8444-555555555555';
 const ids=partes.map(p=>idDaParte(g,p));
 assert.deepEqual(ids,partes.map(p=>idDaParte(g,p)));
 assert.equal(new Set([...ids,g]).size,3);
 for(const id of ids)assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('"Salvo" do formulário confere os cadastros do pedido da auditoria; sem divisão, tudo como antes',async()=>{
 const antes={metas:[{id:M,status:'ok'}],notificacoes:[],auditoria:[]};
 const depois={metas:[{id:M,status:'feito'}],notificacoes:[{id:AV,texto:'Aviso'}],auditoria:[{id:'a1'}]};
 // O servidor releu a meta gravada; o aviso ainda não saiu (pedido próprio).
 const remoto={metas:[{id:M,status:'feito'}],notificacoes:[],auditoria:[{id:'a1'}]};
 const c=criarConfirmacoesMutacoes({timeout:60000});
 const espera=c.aguardar('a1',antes,depois,{registros:registrosDaConfirmacao(extrairIntencao(antes,depois))});
 c.confirmar({metas:depois.metas,auditoria:depois.auditoria},remoto,{});
 assert.equal((await espera).confirmado,true);
 // Antes desta frente (e sem divisão) o aviso não lido no servidor reprovava a confirmação.
 const c2=criarConfirmacoesMutacoes({timeout:60000});
 const espera2=c2.aguardar('a1',antes,depois);
 c2.confirmar({metas:depois.metas,auditoria:depois.auditoria},remoto,{});
 await assert.rejects(espera2,{code:'LEITURA_DIVERGENTE'});
 // O registro do pedido continua conferido: meta divergente reprova mesmo com a divisão.
 const c3=criarConfirmacoesMutacoes({timeout:60000});
 const espera3=c3.aguardar('a1',antes,depois,{registros:[chave('metas',M)]});
 c3.confirmar({auditoria:depois.auditoria},{...remoto,metas:[{id:M,status:'ok'}]},{});
 await assert.rejects(espera3,{code:'LEITURA_DIVERGENTE'});
});

test('aviso separado: só é encerrado quando a origem foi encerrada sem gravar e ele nunca saiu do aparelho',()=>{
 const T=1000,aviso=(extra={})=>({id:'av',estado:'pendente_local',original:{divisao:{gravacao:'o1',parte:2,partes:2,origens:['o1']}},...extra});
 const origem=extra=>({id:'o1',estado:'pendente_local',...extra});
 const fechar=(o,a=aviso(),mais=[])=>avisoSemOrigemGravada(a,[a,o,...mais],T);
 assert.equal(fechar(origem({estado:'dispensado',decisao:{tipo:'manter_remoto'}})),'o1','descartada sem gravar: encerra');
 assert.equal(fechar(origem({estado:'confirmado'})),null,'gravada: o aviso segue');
 assert.equal(fechar(origem({estado:'dispensado',decisao:{tipo:'campo_ja_presente_no_servidor'}})),null,'já estava no servidor');
 assert.equal(fechar(origem({estado:'dispensado',recibo:{aliases:{}},decisao:{tipo:'recibo_sem_gravacao'}})),null,'lote vazio com recibo (PEND-03): nada faltava no servidor');
 assert.equal(fechar(origem({estado:'bloqueado_validacao',erro:{rejeicaoConfirmada:true}})),null,'recusa ainda viva: a dependência segura, não encerra');
 assert.equal(fechar(origem({estado:'dispensado'}),aviso({enviadoEm:T-1})),null,'aviso que já saiu do aparelho não é encerrado');
 assert.equal(fechar(origem({estado:'dispensado'}),aviso({leaseAte:T+1})),null,'aviso em reserva não é encerrado');
 // Origem composta (PEND-09): vale o pedido novo.
 const composta=origem({estado:'substituido',substituidaPor:'n1'});
 assert.equal(fechar(composta,aviso(),[{id:'n1',estado:'confirmado'}]),null);
 assert.equal(fechar(composta,aviso(),[{id:'n1',estado:'dispensado',decisao:{tipo:'composicao_sem_mudanca'}}]),'n1');
 assert.equal(fechar(composta,aviso(),[{id:'n1',estado:'pendente_local'}]),null);
 // Item sem divisão (formato atual dos aparelhos): nunca.
 assert.equal(avisoSemOrigemGravada({id:'x',estado:'pendente_local',original:{}},[origem({estado:'dispensado'})],T),null);
});

// Servidor fictício genérico: cada coleção é uma tabela. Recusa o registro com
// status "invalido" (23514, HTTP 400), guarda o recibo por pedido.
function ambiente(inicial){
 const f=novaFila(),servidor={metas:[],notificacoes:[],processos:[],nucleos:[],auditoria:[],...structuredClone(inicial)};
 const chamadas={envios:[],consultas:[]},recibos=new Map();
 const linhas=(db,c)=>Array.isArray(db[c])?db[c]:[];
 const abrir=fila=>{const d=criarDiarioCompartilhado({conta:CONTA,fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>({db:structuredClone(servidor),bindings:[],base:{}}),
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:Object.keys(servidor).flatMap(c=>[
   ...linhas(depois,c).filter(r=>JSON.stringify(linhas(state.db,c).find(x=>x.id===r.id))!==JSON.stringify(r)).map(r=>({table:c,key:{id:r.id},changes:r})),
   ...linhas(state.db,c).filter(x=>!linhas(depois,c).some(r=>r.id===x.id)).map(x=>({table:c,key:{id:x.id},remove:true}))])}),
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);
   if(payload.some(op=>String(op.changes?.status).startsWith('invalido')))throw erroCom('new row violates check constraint',{status:400,code:'23514'});
   for(const op of payload){servidor[op.table]=linhas(servidor,op.table).filter(r=>r.id!==op.key.id);if(!op.remove)servidor[op.table].push(structuredClone(op.changes));}
   const recibo={aliases:{}};recibos.set(pedido,recibo);return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);return recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});diariosAbertos.push(d);return d;};
 const diario=abrir(f.fila);
 let n=0;
 // Como a tela (mutate): base é o que está materializado, com a linha de auditoria.
 const salvar=async(mudar,d=diario)=>{
  await d.atualizar();
  const antes=d.materializar(servidor),depois=structuredClone(antes);
  mudar(depois);depois.auditoria=[{id:'aud-'+(++n),acao:'Ação'},...depois.auditoria];
  return d.adicionar(antes,depois);
 };
 return {...f,diario,abrirDiario:abrir,servidor,chamadas,salvar,itens:()=>f.fila.listar(CONTA)};
}
const metas=()=>[{id:M,titulo:'Ana',status:'ok'},{id:N,titulo:'Bia',status:'ok'}];
const porRegistro=(itens,c,id)=>itens.find(i=>i.original.intencao.edicoes.some(x=>x.colecao===c&&x.id===id));

test('aceite: um cadastro recusado não segura os outros da mesma gravação; o aviso espera e não sai',async()=>{
 const a=ambiente({metas:metas()});
 await a.salvar(db=>{db.metas.find(m=>m.id===M).status='invalido';db.metas.find(m=>m.id===N).titulo='Bia 2';
  db.notificacoes.push({id:AV,texto:'Metas alteradas',rota:{pag:'metas'}});});
 let itens=await a.itens();
 assert.equal(itens.length,3,'um pedido por cadastro');
 const [im,in_,iav]=[porRegistro(itens,'metas',M),porRegistro(itens,'metas',N),porRegistro(itens,'notificacoes',AV)];
 assert.ok(im.original.intencao.edicoes.some(x=>x.colecao==='auditoria'),'G1: auditoria no pedido principal');
 assert.equal(pedidoDaAuditoria(itens,'aud-1').id,im.id);
 assert.deepEqual(iav.original.dependencias.sort(),[im.id,in_.id].sort(),'o aviso declara os cadastros de que depende');
 assert.deepEqual(iav.original.divisao,{gravacao:im.id,parte:3,partes:3,origens:[im.id,in_.id]});
 assert.equal(registroUnico(im),JSON.stringify(['metas',M]),'o pedido de um cadastro entra na composição e no "Corrigir e reenviar"');
 assert.equal(registroUnico(in_),JSON.stringify(['metas',N]));
 for(const i of [im,in_,iav])assert.equal(i.reenvioVersao??i.conciliacaoAutomatica??i.ultrapassados??null,null,'pedido novo sem marcadores herdados');
 await a.diario.executar();
 itens=await a.itens();
 assert.equal(porRegistro(itens,'metas',M).estado,'bloqueado_validacao');
 assert.equal(porRegistro(itens,'metas',N).estado,'confirmado','o outro cadastro gravou');
 assert.equal(a.servidor.metas.find(m=>m.id===N).titulo,'Bia 2');
 const aviso=porRegistro(itens,'notificacoes',AV);
 assert.equal(aviso.estado,'pendente_local');
 assert.equal(motivoEspera(aviso,itens,a.relogio.agora)?.itemId,im.id,'o aviso espera o cadastro recusado');
 assert.ok(!a.chamadas.envios.includes(aviso.pedido)&&!a.servidor.notificacoes.length,'o aviso não sai com o cadastro recusado');
 // Várias passagens com o relógio andando: o aviso continua parado, sem laço.
 for(let k=0;k<5;k++){a.relogio.agora+=3600000;await a.diario.executar();}
 itens=await a.itens();
 assert.equal(porRegistro(itens,'notificacoes',AV).estado,'pendente_local');
 assert.equal(a.chamadas.envios.filter(p=>p===aviso.pedido).length,0);
 // O usuário descarta a recusa (a consulta do pedido responde null): o aviso é encerrado junto, sem envio.
 await a.diario.descartar(im.id);
 await a.diario.executar();
 itens=await a.itens();
 const fechado=porRegistro(itens,'notificacoes',AV);
 assert.deepEqual([porRegistro(itens,'metas',M).estado,fechado.estado,fechado.decisao.tipo,fechado.decisao.origem],['dispensado','dispensado','aviso_sem_cadastro_gravado',im.id]);
 assert.deepEqual(fechado.original,aviso.original,'o original do aviso continua guardado');
 assert.ok(!a.chamadas.envios.includes(aviso.pedido)&&!a.servidor.notificacoes.length);
});

test('aviso sai depois que o cadastro grava, inclusive cadastro que já existia (dependência declarada)',async()=>{
 const a=ambiente({metas:metas()});
 await a.salvar(db=>{db.metas.find(m=>m.id===M).status='aguardando';db.notificacoes.push({id:AV,texto:'Aprovar meta'});});
 let itens=await a.itens();
 assert.equal(itens.length,2);
 const [im,iav]=[porRegistro(itens,'metas',M),porRegistro(itens,'notificacoes',AV)];
 await a.diario.executar();
 itens=await a.itens();
 assert.deepEqual([porRegistro(itens,'metas',M).estado,porRegistro(itens,'notificacoes',AV).estado],['confirmado','confirmado']);
 assert.deepEqual(a.chamadas.envios,[im.pedido,iav.pedido],'o cadastro antes do aviso');
 assert.equal(a.servidor.notificacoes.length,1);
 // Recusa só do aviso: o cadastro fica gravado e só o aviso aparece em Pendências.
 const b=ambiente({metas:metas()});
 await b.salvar(db=>{db.metas.find(m=>m.id===M).titulo='Ana 2';db.notificacoes.push({id:AV,texto:'x',status:'invalido'});});
 await b.diario.executar();
 itens=await b.itens();
 assert.deepEqual([porRegistro(itens,'metas',M).estado,porRegistro(itens,'notificacoes',AV).estado],['confirmado','bloqueado_validacao']);
 assert.equal(b.servidor.metas.find(m=>m.id===M).titulo,'Ana 2');
});

test('item 16: tipo de documento novo antes da regra da IA que o cita em `tipos`; recusado e descartado o tipo, a regra vai junto sem envio',async()=>{
 const T='tipo-novo-1',R='regra-1';
 // Divisão pura, com a ordem real das chaves do banco local (regrasIA antes de tiposDocumento).
 const pura=dividirIntencao([aud('a1'),e('regrasIA',R,undefined,{nome:'Regra nova',tipos:['rg',T]}),e('tiposDocumento',T,undefined,{nome:'Certidão X'})]);
 assert.deepEqual(pura.map(registros),[[chave('tiposDocumento',T)],[chave('regrasIA',R)]]);
 assert.deepEqual(pura.map(p=>p.depende),[[],[0]]);
 // G1: a linha "Regra de IA criada" vai com a regra, que só grava depois do tipo.
 assert.deepEqual(pura.map(p=>p.edicoes.some(x=>x.colecao==='auditoria')),[false,true]);
 // Pela fila: o servidor recusa o tipo; a regra espera e não grava citando um tipo que não existe.
 const a=ambiente({regrasIA:[{id:'r0',nome:'Padrão',tipos:['rg']}],tiposDocumento:[]});
 await a.salvar(db=>{db.regrasIA.push({id:R,nome:'Regra nova',tipos:['rg',T]});db.tiposDocumento.push({id:T,nome:'Certidão X',status:'invalido'});});
 let itens=await a.itens();
 const [it,ir]=[porRegistro(itens,'tiposDocumento',T),porRegistro(itens,'regrasIA',R)];
 assert.ok(it.ordem<ir.ordem,'o tipo vai antes');
 assert.deepEqual([ir.original.dependencias,ir.original.divisao.origens,it.original.dependencias],[[it.id],[it.id],[]]);
 await a.diario.executar();
 itens=await a.itens();
 assert.deepEqual([porRegistro(itens,'tiposDocumento',T).estado,porRegistro(itens,'regrasIA',R).estado],['bloqueado_validacao','pendente_local']);
 assert.equal(motivoEspera(porRegistro(itens,'regrasIA',R),itens,a.relogio.agora)?.itemId,it.id);
 assert.ok(!a.chamadas.envios.includes(ir.pedido)&&!a.servidor.regrasIA.some(r=>r.id===R),'a regra não sai antes do tipo gravar');
 // Descartado o tipo, a regra é encerrada junto, sem envio, com o original guardado.
 await a.diario.descartar(it.id);
 await a.diario.executar();
 itens=await a.itens();
 const fechada=porRegistro(itens,'regrasIA',R);
 assert.deepEqual([fechada.estado,fechada.decisao.tipo,fechada.decisao.origem,fechada.original],['dispensado','parte_sem_cadastro_gravado',it.id,ir.original]);
 assert.ok(!a.chamadas.envios.includes(ir.pedido)&&!a.servidor.regrasIA.some(r=>r.id===R));
 // Sem recusa: o tipo grava primeiro e a regra sai depois.
 const b=ambiente({regrasIA:[],tiposDocumento:[]});
 await b.salvar(db=>{db.regrasIA.push({id:R,nome:'Regra nova',tipos:[T]});db.tiposDocumento.push({id:T,nome:'Certidão X'});});
 await b.diario.executar();
 itens=await b.itens();
 assert.deepEqual(b.chamadas.envios,[porRegistro(itens,'tiposDocumento',T).pedido,porRegistro(itens,'regrasIA',R).pedido]);
 assert.ok(itens.every(i=>i.estado==='confirmado'));
});

test('G1: a auditoria e o "Salvo" ficam com o registro da ação mesmo quando ele já tem uma pendência (a tela não reordena)',async()=>{
 // A meta X tem uma recusa anterior. O usuário move X para a semana 2 e a vizinha Y desce uma posição (item 19).
 const a=ambiente({metas:[{id:M,status:'ok',semana:1,posicao:0},{id:N,status:'ok',semana:2,posicao:0}]});
 await a.salvar(db=>{db.metas.find(m=>m.id===M).status='invalido';});
 await a.diario.executar();
 await a.diario.atualizar();
 const antes=a.diario.materializar(a.servidor),depois=structuredClone(antes);
 assert.deepEqual(antes.metas.map(m=>m.id),[M,N],'a meta com pendência continua no seu lugar');
 Object.assign(depois.metas.find(m=>m.id===M),{semana:2,posicao:0});Object.assign(depois.metas.find(m=>m.id===N),{posicao:1});
 depois.auditoria=[{id:'aud-mover',acao:'Meta movida de semana'},...depois.auditoria];
 assert.deepEqual(registrosDaConfirmacao(extrairIntencao(antes,depois)),[chave('metas',M)]);
 await a.diario.adicionar(antes,depois);
 let itens=await a.itens();
 assert.equal(pedidoDaAuditoria(itens,'aud-mover').original.unidade,chave('metas',M));
 await a.diario.executar();
 itens=await a.itens();
 // A vizinha grava; a linha "Meta movida de semana" não grava sem a meta movida.
 assert.equal(a.servidor.metas.find(m=>m.id===N).posicao,1);
 assert.equal(a.servidor.metas.find(m=>m.id===M).semana,1);
 assert.ok(!a.servidor.auditoria.some(l=>l.id==='aud-mover'),'o histórico não diz que a meta foi movida');
 assert.ok(pedidoDaAuditoria(itens,'aud-mover').estado.startsWith('bloqueado_'));
});

test('cada grupo atômico vira um pedido só na fila (G3/G4), e uma recusa nele não grava nada do grupo',async()=>{
 const a=ambiente({processos:[{id:M,nucleoId:'',status:'ok'}],nucleos:[{id:NUC,remessaId:null}]});
 await a.salvar(db=>{db.processos[0].nucleoId=NUC;db.processos[0].status='invalido';db.nucleos[0].remessaId=REM;});
 let itens=await a.itens();
 assert.equal(itens.length,1);
 assert.equal(itens[0].original.divisao,undefined,'gravação que não se divide fica exatamente como antes');
 await a.diario.executar();
 itens=await a.itens();
 assert.equal(itens[0].estado,'bloqueado_validacao');
 assert.equal(a.servidor.nucleos[0].remessaId,null,'o núcleo não grava sem a ficha');
});

test('rascunho antigo: a parte nunca enviada vira um pedido por cadastro, com identificador calculado e sem duplicar',async()=>{
 const baseline={metas:metas(),notificacoes:[],auditoria:[]};
 const db={...structuredClone(baseline),metas:[{id:M,titulo:'Ana 2',status:'ok'},{id:N,titulo:'Bia 2',status:'ok'}]};
 const texto=JSON.stringify({pending:true,baseline,db});
 const a=ambiente({metas:metas()});
 await a.diario.migrar(texto);
 let itens=await a.itens();
 assert.equal(itens.length,2);
 const ids=itens.map(i=>i.id).sort();
 // Abre de novo (o rascunho é importado a cada abertura): nada novo.
 await a.abrirDiario(a.fila).migrar(texto);
 itens=await a.itens();
 assert.deepEqual(itens.map(i=>i.id).sort(),ids);
 // Aparelho que já tinha importado o rascunho como um item só (código anterior): continua um item só.
 const h=await checksumIntencao(texto),idAntigo=`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
 assert.ok(!ids.includes(idAntigo));
 const b=ambiente({metas:metas()});
 await b.diario.adicionar(baseline,db,{},{id:idAntigo,edicoes:extrairIntencao(baseline,db)});
 await b.diario.migrar(texto);
 await b.abrirDiario(b.fila).migrar(texto);
 itens=await b.itens();
 assert.deepEqual(itens.map(i=>[i.id,i.original.intencao.edicoes.length]),[[idAntigo,2]]);
});

test('fila fictícia do agente 1: abre sem mudança e nenhum item antigo é dividido nem encerrado pela regra do aviso',async()=>{
 const f=await carregarFilaFicticia();
 for(const conta of CONTAS){
  const itens=await f.fila.listar(conta);
  assert.ok(itens.every(i=>i.original.divisao===undefined));
  assert.ok(itens.every(i=>avisoSemOrigemGravada(i,itens,f.relogio.agora)===null));
 }
 const itens=await f.fila.listar(CONTA);
 for(const rotulo of ['recusa-varios','dep-b','dep-c','dep-d']){
  const i=itens.find(x=>x.id===f.id(rotulo));
  assert.ok(i&&!terminal(i),rotulo);
  assert.equal(i.original.intencao.edicoes.filter(x=>x.colecao!=='auditoria').length>=1,true);
 }
 assert.equal(new Set(itens.find(x=>x.id===f.id('recusa-varios')).original.recursos).size,2,'item de vários registros continua inteiro');
});
