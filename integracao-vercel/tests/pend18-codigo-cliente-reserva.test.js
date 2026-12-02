// PEND-18 (aplicativo): número do cliente reservado no servidor e renumeração
// automática, uma vez, do cadastro novo recusado por código repetido.
// Fila real (IndexedDB em memória) + diário real sobre um servidor fictício que
// recusa código repetido como o gatilho proteger_codigo (23505, HTTP 409).
// Somente dados fictícios.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {terminal,classificarFalha} from '../src/estado-sincronizacao.js';
import {regraDaFalha} from '../src/diagnostico-validacao.js';
import {formatoDoCodigo,reservarCodigoCliente,renumeracoesPendentes,aplicarRenumeracao,fichaAindaRecusada,textoRenumeracao,chamadaReservaCodigo,RPC_RESERVA_CODIGO_CLIENTE} from '../src/codigo-cliente-reserva.js';
import {novaFila,CONTA,uuid,erroCom} from './apoio-sync-fila.js';

const ita=n=>`ITA01_${String(n).padStart(3,'0')}`;
const R=uuid(900);
const vivos=itens=>itens.filter(i=>!terminal(i));
const diariosAbertos=[];
after(()=>{for(const d of diariosAbertos)d.fechar();});
const REPETIDO=()=>erroCom('Este código já pertence a outro morador. Revise o código informado.',{status:409,code:'23505'});

test('formato do código lido do montador do aplicativo',()=>{
 assert.deepEqual(formatoDoCodigo(ita),{prefixo:'ITA01_',largura:3});
 assert.deepEqual(formatoDoCodigo(n=>`ABC0_${String(n).padStart(4,'0')}`),{prefixo:'ABC0_',largura:4});
 // Prefixo terminado em zero e sem sublinhado continua certo.
 assert.deepEqual(formatoDoCodigo(n=>`AB0${String(n).padStart(3,'0')}`),{prefixo:'AB0',largura:3});
 assert.equal(formatoDoCodigo(n=>`X${n}Y`),null,'montador fora do molde: sem reserva');
 assert.equal(formatoDoCodigo(()=>{throw new Error('sem remessa');}),null);
});

test('reserva: pede ao servidor com o formato do aplicativo; sem resposta válida, segue o número do aparelho',async()=>{
 const pedidos=[];
 const servidor=resposta=>async corpo=>{pedidos.push(corpo);return typeof resposta==='function'?resposta(corpo):resposta;};
 const base={pedido:uuid(1),remessaId:R,montarCodigo:ita,minimo:7};
 assert.deepEqual(await reservarCodigoCliente(base,servidor({pedido:uuid(1),remessa_id:R,numero:9,codigo:'ITA01_009'})),{numero:9,codigo:'ITA01_009'});
 assert.deepEqual(pedidos[0],{p_pedido:uuid(1),p_remessa:R,p_prefixo:'ITA01_',p_largura:3,p_minimo:7});
 // Número grande, exato, como texto.
 assert.deepEqual(await reservarCodigoCliente({...base,montarCodigo:n=>`ITA01_${n}`},servidor({remessa_id:R,numero:'9007199254740993',codigo:'ITA01_9007199254740993'})),{numero:'9007199254740993',codigo:'ITA01_9007199254740993'});
 // Casos em que fica o número do aparelho (null).
 const semRede=async()=>{throw new TypeError('Failed to fetch');};
 const funcaoAusente=async()=>{throw erroCom('Could not find the function public.integracao_cliente_reservar_numero',{status:404,code:'PGRST202'});};
 const recusa=async()=>{throw erroCom('Remessa não encontrada ou inativa',{status:400,code:'22023'});};
 const nunca=()=>new Promise(()=>{});
 for(const [nome,chamar,extra] of [['sem internet',semRede],['SQL não aplicado',funcaoAusente],['recusa',recusa],['sem resposta no tempo',nunca,{tempoLimite:5}],
  ['código diferente do que o aplicativo monta',servidor({remessa_id:R,numero:9,codigo:'OUTRO_009'})],['outra remessa',servidor({remessa_id:uuid(9),numero:9,codigo:'ITA01_009'})],
  ['número inválido',servidor({remessa_id:R,numero:0,codigo:'ITA01_000'})],['resposta vazia',servidor(null)]])
  assert.equal(await reservarCodigoCliente(base,chamar,extra),null,nome);
 assert.equal(await reservarCodigoCliente({...base,remessaId:''},servidor({})),null,'sem remessa não chama');
 assert.equal(await reservarCodigoCliente({...base,minimo:'abc'},servidor(c=>({remessa_id:R,numero:1,codigo:'ITA01_001',_:c}))).then(()=>pedidos.at(-1).p_minimo),null,'mínimo inválido não vai');
 // A chamada usa a rota da função preparada.
 let rota,corpo;await chamadaReservaCodigo(async(r,o)=>{rota=r;corpo=JSON.parse(o.body);return {};})({p_pedido:'x'});
 assert.deepEqual([rota,corpo],[RPC_RESERVA_CODIGO_CLIENTE,{p_pedido:'x'}]);
});

test('recusa por código repetido ganha regra e campo (gatilho e índice por município)',()=>{
 assert.deepEqual(regraDaFalha(REPETIDO()),{codigo:'23505',regra:'codigo_cliente_repetido',campo:'codigo',orientacao:regraDaFalha(REPETIDO()).orientacao});
 assert.match(regraDaFalha(REPETIDO()).orientacao,/troque o código/);
 const indice=erroCom('duplicate key value violates unique constraint "fin_receb_clientes_codigo_municipio_unico"',{status:409,code:'23505'});
 assert.equal(regraDaFalha(indice)?.regra,'codigo_cliente_repetido');
 assert.equal(regraDaFalha(erroCom('x',{code:'23505',constraint:'fin_receb_clientes_codigo_municipio_unico'}))?.regra,'codigo_cliente_repetido');
 // Outras 23505 continuam sem regra (sem causa comum comprovada).
 assert.equal(regraDaFalha(erroCom('duplicate key value violates unique constraint "fin_receb_remessas_codigo_key"',{status:409,code:'23505'})),null);
 assert.deepEqual([classificarFalha(REPETIDO()).categoria,classificarFalha(REPETIDO()).regra],['validacao','codigo_cliente_repetido']);
});

// Servidor fictício de clientes: código único em toda a base (como proteger_codigo).
function ambiente(){
 const f=novaFila(),servidor={processos:[{id:uuid(50),codigo:'ITA01_003',remessaId:R,municipioId:'m',requerente:{nome:'Outro aparelho'}}],auditoria:[]};
 const chamadas={envios:[],consultas:[],cargas:new Map()},ganchos={recibos:new Map(),recusar:null};
 const atual=id=>servidor.processos.find(r=>r.id===id);
 const norm=c=>String(c??'').trim().toUpperCase();
 const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,atualizou:()=>{},concluirArquivos:async()=>{},
  carregar:async()=>({db:structuredClone(servidor),bindings:[],base:{}}),
  preparar:async(state,depois)=>({sent:{},identicos:{},operacoes:[
   ...(depois.processos||[]).flatMap(r=>{const antes=(state.db.processos||[]).find(x=>x.id===r.id);
    return !antes?[{table:'processos',key:{id:r.id},insert:true,changes:r}]:JSON.stringify(antes)!==JSON.stringify(r)?[{table:'processos',key:{id:r.id},expected:antes,changes:r}]:[];}),
   ...(depois.auditoria||[]).filter(a=>!(state.db.auditoria||[]).some(x=>x.id===a.id)).map(a=>({table:'auditoria',key:{id:a.id},insert:true,changes:a}))]}),
  enviar:async(payload,pedido)=>{
   chamadas.envios.push(pedido);chamadas.cargas.set(pedido,structuredClone(payload));
   for(const op of payload.filter(op=>op.table==='processos'))
    if(ganchos.recusar?.(op)||servidor.processos.some(r=>r.id!==op.key.id&&norm(r.codigo)===norm(op.changes.codigo)))throw REPETIDO();
   for(const op of payload){if(op.table==='auditoria')servidor.auditoria.push(op.changes);else if(op.insert)servidor.processos.push(structuredClone(op.changes));else Object.assign(atual(op.key.id),structuredClone(op.changes));}
   const recibo={aliases:{}};ganchos.recibos.set(pedido,recibo);return recibo;
  },
  consultarRecibo:async item=>{chamadas.consultas.push(item.pedido);return ganchos.recibos.get(item.pedido)??null;},
  confirmar:async()=>{}});
 diariosAbertos.push(diario);
 let n=0;
 // Como o mutar da tela: base materializada, uma linha de auditoria por gravação.
 const salvar=async(mudar,acao='Cadastro alterado')=>{
  await diario.atualizar();
  const antes=diario.materializar(servidor),depois=structuredClone(antes);
  mudar(depois);depois.auditoria=[{id:'aud-'+(++n),acao},...depois.auditoria];
  return diario.adicionar(antes,depois,{});
 };
 const itens=()=>f.fila.listar(CONTA);
 return {...f,diario,servidor,chamadas,ganchos,atual,salvar,itens};
}

test('cadastro novo recusado por código repetido: renumerado uma vez com o número reservado, composto num pedido novo, sem descartar nada',async()=>{
 const a=ambiente(),N=uuid(60);
 // Este aparelho calculou ITA01_003 com dados antigos; outro aparelho já gravou esse código.
 const A=await a.salvar(db=>db.processos.push({id:N,codigo:'ITA01_003',numeroCliente:3,remessaId:R,municipioId:'m',requerente:{nome:'Cliente novo'}}),'Morador cadastrado');
 await a.diario.executar();
 const recusado=a.ler(A.id);
 assert.deepEqual([recusado.estado,recusado.erro.codigo,recusado.erro.regra,recusado.erro.rejeicaoConfirmada],['bloqueado_validacao','23505','codigo_cliente_repetido',true]);
 // A renumeração automática pega este cadastro (e só ele).
 const [plano,...resto]=renumeracoesPendentes(await a.itens(),a.relogio.agora);
 assert.deepEqual([plano,resto],[{itemId:A.id,fichaId:N,codigo:'ITA01_003',remessaId:R,municipioId:'m'},[]]);
 // Reserva com o próprio item como pedido (a mesma recusa, aberta de novo, recebe a mesma reserva).
 const chamadas=[];
 const reserva=await reservarCodigoCliente({pedido:plano.itemId,remessaId:plano.remessaId,montarCodigo:ita,minimo:4},async c=>{chamadas.push(c);return {remessa_id:R,numero:4,codigo:'ITA01_004'};});
 assert.deepEqual([reserva,chamadas[0].p_pedido],[{numero:4,codigo:'ITA01_004'},A.id]);
 assert.match(textoRenumeracao(plano,reserva),/O código ITA01_003 já pertencia a outro cliente no servidor\. O cadastro recebeu ITA01_004/);
 // A troca do código é uma gravação nova da ficha, como a do "Corrigir e reenviar".
 await a.diario.atualizar();
 assert.equal(fichaAindaRecusada(a.diario.materializar(a.servidor),plano),true);
 const B=await a.salvar(db=>assert.equal(aplicarRenumeracao(db,plano,reserva),true),'Código do cliente renumerado');
 // Correção guardada atrás da recusa: não renumera de novo antes da passagem.
 assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[]);
 // A pendência gravada não mudou.
 assert.deepEqual([a.ler(A.id).original,a.ler(A.id).payload,a.ler(A.id).estado],[recusado.original,recusado.payload,'bloqueado_validacao']);
 await a.diario.executar();
 const todos=await a.itens(),nova=todos.find(i=>i.original?.compoe?.includes(A.id));
 assert.deepEqual([nova.estado,nova.original.compoe],['confirmado',[A.id,B.id]]);
 assert.deepEqual(a.chamadas.cargas.get(nova.id)[0],{table:'processos',key:{id:N},insert:true,changes:{id:N,codigo:'ITA01_004',numeroCliente:4,remessaId:R,municipioId:'m',requerente:{nome:'Cliente novo'}}});
 assert.equal(a.atual(N).codigo,'ITA01_004');
 assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).substituidaPor,a.ler(A.id).original],['substituido',nova.id,recusado.original],'nada descartado: o original fica arquivado');
 assert.equal(a.chamadas.envios.filter(p=>p===A.id).length,1,'o pedido recusado nunca é reenviado');
 assert.deepEqual(vivos(todos),[]);
 assert.deepEqual(a.servidor.auditoria.map(x=>x.acao).sort(),['Código do cliente renumerado','Morador cadastrado']);
 a.diario.fechar();
});

test('uma vez só: o pedido composto recusado de novo fica para a pessoa revisar',async()=>{
 const a=ambiente(),N=uuid(61);
 const A=await a.salvar(db=>db.processos.push({id:N,codigo:'ITA01_003',numeroCliente:3,remessaId:R,municipioId:'m',requerente:{nome:'Cliente novo'}}),'Morador cadastrado');
 await a.diario.executar();
 const [plano]=renumeracoesPendentes(await a.itens(),a.relogio.agora);
 // Entre a reserva e o envio, o CRM converteu um lead no mesmo número (converter_lead não consulta as reservas).
 a.servidor.processos.push({id:uuid(51),codigo:'ITA01_004',remessaId:R});
 await a.salvar(db=>aplicarRenumeracao(db,plano,{numero:4,codigo:'ITA01_004'}),'Código do cliente renumerado');
 await a.diario.executar();
 const vivosAgora=vivos(await a.itens());
 assert.equal(vivosAgora.length,1);
 assert.deepEqual([vivosAgora[0].estado,vivosAgora[0].erro.regra,vivosAgora[0].original.compoe.length],['bloqueado_validacao','codigo_cliente_repetido',2]);
 assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[],'não renumera a segunda vez: sem laço');
 assert.equal(a.ler(A.id).estado,'substituido');
 a.diario.fechar();
});

test('criação seguida de outra gravação sem rede (a pessoa continuou preenchendo): a renumeração age, antes ou depois da composição',async()=>{
 for(const quando of ['antes da composição','depois da composição']){
  const a=ambiente(),N=uuid(63);
  const A=await a.salvar(db=>db.processos.push({id:N,codigo:'ITA01_003',numeroCliente:3,remessaId:R,municipioId:'m',requerente:{nome:'Cliente novo'}}),'Morador cadastrado');
  const B=await a.salvar(db=>{db.processos.find(p=>p.id===N).requerente.telefone='(48) 99999-0000';});
  await a.diario.executar();
  assert.deepEqual([a.ler(A.id).estado,a.ler(A.id).erro.regra,a.ler(B.id).estado],['bloqueado_validacao','codigo_cliente_repetido','pendente_local'],quando);
  if(quando==='depois da composição'){
   await a.diario.executar();
   const [composto,...resto]=vivos(await a.itens());
   assert.deepEqual([resto.length,composto.estado,composto.erro.regra,composto.original.compoe],[0,'bloqueado_validacao','codigo_cliente_repetido',[A.id,B.id]],quando);
  }
  const [plano,...outros]=renumeracoesPendentes(await a.itens(),a.relogio.agora);
  assert.deepEqual([outros,plano?.fichaId,plano?.codigo],[[],N,'ITA01_003'],quando);
  await a.diario.atualizar();
  assert.equal(fichaAindaRecusada(a.diario.materializar(a.servidor),plano),true,quando);
  await a.salvar(db=>assert.equal(aplicarRenumeracao(db,plano,{numero:4,codigo:'ITA01_004'}),true),'Código do cliente renumerado');
  assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[],`${quando}: troca de código já guardada`);
  await a.diario.executar();
  assert.deepEqual(vivos(await a.itens()),[],quando);
  assert.deepEqual([a.atual(N).codigo,a.atual(N).requerente.telefone],['ITA01_004','(48) 99999-0000'],quando);
  a.diario.fechar();
 }
});

test('fora da renumeração: edição de ficha existente, outra 23505, ficha já trocada na tela',async()=>{
 const a=ambiente(),N=uuid(62);
 a.servidor.processos.push({id:N,codigo:'ITA01_010',remessaId:R,municipioId:'m',requerente:{nome:'Existente'}});
 // Trocar o código de uma ficha existente para um já usado: a pessoa escolheu; fica em revisão com "Corrigir e reenviar".
 await a.salvar(db=>{db.processos.find(p=>p.id===N).codigo='ITA01_003';});
 await a.diario.executar();
 const [recusa]=vivos(await a.itens());
 assert.deepEqual([recusa.estado,recusa.erro.regra],['bloqueado_validacao','codigo_cliente_repetido']);
 assert.deepEqual(renumeracoesPendentes(await a.itens(),a.relogio.agora),[]);
 // Item de 23505 sem a regra (gravado por versão anterior, ou outro valor único): não é tocado.
 const semRegra={...recusa,erro:{...recusa.erro,regra:undefined}},criacao=structuredClone(recusa);
 criacao.original.intencao.edicoes[0].antes={existe:false};
 assert.equal(renumeracoesPendentes([{...criacao}],a.relogio.agora).length,1,'controle: a mesma forma, como criação, entra');
 assert.deepEqual(renumeracoesPendentes([{...criacao,erro:semRegra.erro}],a.relogio.agora),[]);
 assert.deepEqual(renumeracoesPendentes([{...criacao,original:{...criacao.original,substitui:'x'}}],a.relogio.agora),[]);
 assert.deepEqual(renumeracoesPendentes([{...criacao,recibo:{aliases:{}}}],a.relogio.agora),[]);
 // A ficha local já mudou (a pessoa trocou o código, ou mudou de remessa): não troca por cima.
 const plano={fichaId:N,codigo:'ITA01_003',remessaId:R};
 const db={processos:[{id:N,codigo:'ITA01_099',remessaId:R}]};
 assert.equal(aplicarRenumeracao(db,plano,{numero:4,codigo:'ITA01_004'}),false);
 assert.equal(db.processos[0].codigo,'ITA01_099');
 assert.equal(aplicarRenumeracao({processos:[{id:N,codigo:'ita01_003 ',remessaId:'outra'}]},plano,{numero:4,codigo:'ITA01_004'}),false);
 a.diario.fechar();
});

test('renumeração ligada na tela: uma tentativa por recusa e por abertura; sem reserva, a recusa fica para "Corrigir e reenviar"',async()=>{
 const {renumerarRecusas}=await import('../src/renumeracao-codigo-cliente.js');
 const a=ambiente(),N=uuid(63);
 await a.salvar(db=>db.processos.push({id:N,codigo:'ITA01_003',numeroCliente:3,remessaId:R,municipioId:'m',requerente:{nome:'Cliente novo'}}),'Morador cadastrado');
 await a.diario.executar();
 await a.diario.atualizar();
 const lerDb=()=>a.diario.materializar(a.servidor),tentadas=new Set(),avisos=[],gravacoes=[],pedidos=[];
 // Como o mutar do App: (fn, acao, extra), sem esperar a gravação.
 const mutar=(fn,acao)=>{gravacoes.push(a.salvar(fn,acao));};
 const montarCodigo=(_db,_r,n)=>ita(n);
 // Primeira tentativa sem resposta do servidor (SQL ainda não aplicado): nada muda e não tenta de novo nesta abertura.
 const ausente=async c=>{pedidos.push(c);throw erroCom('function not found',{status:404,code:'PGRST202'});};
 assert.deepEqual(await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,avisar:t=>avisos.push(t),montarCodigo,chamar:ausente,tentadas,agora:a.relogio.agora}),[null]);
 assert.deepEqual(await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,montarCodigo,chamar:ausente,tentadas,agora:a.relogio.agora}),[]);
 assert.deepEqual([pedidos.length,gravacoes.length,avisos.length],[1,0,0]);
 // Na abertura seguinte (tentadas novas), com a função aplicada: reserva com o mínimo do aparelho e grava a troca uma vez.
 const nova=new Set(),servidor=async c=>{pedidos.push(c);return {remessa_id:R,numero:4,codigo:'ITA01_004'};};
 const [feito]=await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,avisar:t=>avisos.push(t),montarCodigo,chamar:servidor,tentadas:nova,agora:a.relogio.agora});
 assert.deepEqual([feito.reserva,pedidos.at(-1).p_minimo,pedidos.at(-1).p_prefixo],[{numero:4,codigo:'ITA01_004'},4,'ITA01_']);
 await Promise.all(gravacoes);
 assert.equal(gravacoes.length,1);assert.match(avisos[0],/recebeu ITA01_004/);
 assert.deepEqual(await renumerarRecusas({pendencias:await a.itens(),lerDb,mutar,montarCodigo,chamar:servidor,tentadas:new Set(),agora:a.relogio.agora}),[],'correção guardada: nada a renumerar');
 await a.diario.executar();
 assert.equal(a.atual(N).codigo,'ITA01_004');
 assert.deepEqual(vivos(await a.itens()),[]);
 a.diario.fechar();
});

test('ligações na tela: Novo cliente reserva antes de gravar e o App liga a renumeração',async()=>{
 const {readFileSync}=await import('node:fs');
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8'),modal=readFileSync(new URL('../src/ModalMorador.jsx',import.meta.url),'utf8');
 assert.match(app,/useRenumeracaoCodigoCliente\(\{ ativo: !AMBIENTE\.DEMO && !!usuario && compartilhado\.ready\(\), db, pendencias: compartilhado\.pendencias, mutar, avisar: setToast, montarCodigo: codigoCliente \}\);/);
 assert.match(app,/const codigoPrevisto = info\.codigoPrevisto \|\| np\.codigo, renumerado = recodificar\(db\) \|\| codigoPrevisto !== np\.codigo;/);
 const concluir=modal.slice(modal.indexOf('  const concluir = (proximo) =>'),modal.indexOf('  const pendentesFila ='));
 assert.ok(concluir.indexOf('reservarNumero()')>0&&concluir.indexOf('reservarNumero()')<concluir.indexOf('onSalvar('),'reserva antes de gravar');
 assert.match(concluir,/codigoPrevisto, proximo: proximo === true \}/);
 assert.match(modal,/if \(AMBIENTE\.DEMO \|\| !np\?\.remessaId \|\| !temSessao\(\) \|\| navigator\.onLine === false\) return;/,'sem internet: número do aparelho');
 assert.match(concluir,/if \(concluido\.current\) return; concluido\.current = true;/,'clique repetido durante a reserva não grava duas vezes');
 assert.match(modal,/\{reservando \? "Reservando o número do cliente no servidor…" :/);
});
