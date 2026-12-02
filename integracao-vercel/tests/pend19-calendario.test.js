import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RECORRENCIAS_EVENTO,REGRAS_VALIDADORES,LIMITE_OCORRENCIAS_SERIE,validarRegistro,diasDaSerie} from '../src/validadores.js';
import {regraDaFalha,detalhesValidacaoLocal} from '../src/diagnostico-validacao.js';
import {listaAposTrecho} from '../scripts/contrato-app-banco.mjs';
import {transformSync} from 'esbuild';
import React from 'react';
import {validarRegrasEvento} from '../src/diagnostico-validacao.js';
import {participantesComCriador,reservaPrecisaConferir,consultarReservasNoServidor,conflitosReserva,conferirReserva,conflitosSerie} from '../src/calendario-evento.js';
import {permissoes} from '../src/permissoes.js';
import {fixture,blank,id} from './fixture.js';
import {projetar,copy,prepararEdicao} from '../src/dados-compartilhados.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const raiz=new URL('../',import.meta.url);
const ler=c=>readFileSync(new URL(c,raiz),'utf8');
const erro=(message,extra)=>Object.assign(new Error(message),extra);
// Dia e hora de Brasília escritos à mão (o sistema usa o dia de Brasília; nada de toISOString para o dia).
const evento=x=>({id:'e1',titulo:'Reunião',inicio:'2026-12-10T09:00:00',fim:'2026-12-10T10:00:00',status:'ativo',recorrencia:'nenhuma',recorrenciaAte:'',...x});

test('PEND-19: a tela só oferece as repetições que o banco aceita; "A cada 15 dias" saiu',()=>{
 const app=ler('src/App.jsx');
 const oferecidas=listaAposTrecho(app,'id="evr"').map(([v])=>v);
 assert.ok(!oferecidas.includes('quinzenal'));
 for(const v of oferecidas)assert.ok(RECORRENCIAS_EVENTO.includes(v),v);
 // A mesma lista do CHECK de produção (catálogo) e de erp_collab_private.mutate.
 const mutate=ler('tests/fixtures/chat-mutate-producao.sql');
 assert.match(mutate,new RegExp(`repeat_rule not in \\(${RECORRENCIAS_EVENTO.map(v=>`'${v}'`).join(',')}\\)`));
});

test('PEND-19: repetição que o banco recusa é barrada na tela, na criação e quando muda',()=>{
 const [p]=validarRegistro('eventos',evento({recorrencia:'quinzenal',recorrenciaAte:'2027-01-10'}));
 assert.deepEqual([p.campo,p.regra],['recorrencia','erp_eventos_recorrencia_check']);
 assert.ok(REGRAS_VALIDADORES.has(p.regra));
 assert.match(p.mensagem,/^Repetir: .*Escolha Não repete, Toda semana ou Todo mês\.$/);
 for(const r of RECORRENCIAS_EVENTO)assert.deepEqual(validarRegistro('eventos',evento({recorrencia:r})),[],r);
 // Registro existente: só quando a repetição muda nesta gravação (valor antigo nunca impede outra alteração).
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'quinzenal',titulo:'Outro'}),evento({recorrencia:'quinzenal'})),[]);
 assert.equal(validarRegistro('eventos',evento({recorrencia:'quinzenal'}),evento({recorrencia:'semanal'})).length,1);
 // Rascunho cancelado não é criado no servidor.
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'quinzenal',status:'cancelado'})),[]);
});

test('PEND-19: a recusa do servidor para a repetição (texto de hoje, CHECK ou chave) tem a mesma regra e o mesmo campo',()=>{
 for(const e of [erro('Recorrência inválida',{code:'P0001',status:400}),
  erro('new row for relation "erp_eventos" violates check constraint "erp_eventos_recorrencia_check"',{code:'23514',status:400}),
  erro('x',{code:'P0001',details:JSON.stringify({regra:'erp_eventos_recorrencia_check',campo:'recorrencia'})})]){
  const r=regraDaFalha(e);
  assert.deepEqual([r?.regra,r?.campo],['erp_eventos_recorrencia_check','recorrencia'],e.message);
 }
 // Na lista de pendências, a recusa aponta a criação do evento.
 const item={estado:'bloqueado_validacao',erro:{regra:'erp_eventos_recorrencia_check',codigo:'P0001'},payload:[{action:'evento',tempId:'0b0e6c2a-1111-4222-8333-944455556666',payload:{recorrencia:'quinzenal'}}]};
 assert.deepEqual(detalhesValidacaoLocal(item),{regra:'erp_eventos_recorrencia_check',campo:'recorrencia',tabela:'erp_eventos',referencias:['0b0e6c2a']});
});

// O ModalEvento real, num contexto isolado (como em recuperacao-sincronizacao.test.js), com
// estado de React simulado por ordem de chamada.
const codigoModal=transformSync(declaracoes('App.jsx','ModalEvento'),{loader:'jsx'}).code;
function abrirModal(props,extra={}){
 const estados=[],limpezas=[];let ordem=0;const toasts=[];
 const gancho=inicial=>{const k=ordem++;if(!(k in estados))estados[k]=inicial();return k;};
 const deps={React,permissoes,validarRegrasEvento,validarRegistro,participantesComCriador,rotuloNucleo:(_d,n)=>n.nome,
  useState:init=>{const k=gancho(()=>typeof init==='function'?init():init);return [estados[k],u=>{estados[k]=typeof u==='function'?u(estados[k]):u;}];},
  // useRef persiste entre renderizações; useEffect com [] roda uma vez e guarda a limpeza para desmontar.
  useRef:init=>estados[gancho(()=>({current:init}))],
  useEffect:fn=>{let nova=false;const k=gancho(()=>{nova=true;return true;});if(nova){const l=fn();if(typeof l==='function')limpezas.push(l);}},
  soData:v=>v.slice(0,10),hhmm:v=>v.slice(11,16),dataBR:v=>v,Modal:'section',Aviso:'aside',Tag:'span',AlertTriangle:'span',
  uid:p=>`${p}_novo`,novaNotificacao:()=>{},reservaPrecisaConferir,conflitosSerie,conferirReservaAoSalvar:()=>null,AVISO_RESERVA_A_CONFIRMAR:'Reserva salva neste aparelho, a confirmar',...extra};
 const Modal=new Function(...Object.keys(deps),codigoModal+';return ModalEvento;')(...Object.values(deps));
 const fechado={valor:false};
 const tela=()=>{ordem=0;return Modal({setToast:t=>toasts.push(t),onFechar:()=>{fechado.valor=true;},...props});};
 tela();
 return {tela,toasts,fechado,desmontar:()=>limpezas.splice(0).forEach(l=>l())};
}
const achar=(no,teste)=>{if(!no||typeof no!=='object')return;if(Array.isArray(no))return no.map(n=>achar(n,teste)).find(Boolean);if(teste(no))return no;return achar(no.props?.children,teste)??achar(no.props?.rodape,teste);};
const botao=(tela,rotulo)=>achar(tela,n=>n.type==='button'&&n.props.children===rotulo);
const caixaDe=(tela,nome)=>achar(tela,n=>n.type==='label'&&[].concat(n.props.children).includes(nome))?.props.children.find(c=>c?.type==='input');
function estadoCalendario(eventos=[],perfis=[]){
 const base=fixture();base.profiles.push(...perfis);base.erp_agendas=[{id:id(40),nome:'Sala',cor:'#888888'}];base.erp_eventos=eventos;
 const state=projetar(base,blank());return {state,db:copy(state.db)};
}

test('PEND-19: quem cria o evento entra nos participantes ao salvar, como o servidor grava',()=>{
 assert.deepEqual(participantesComCriador(['b'],'a'),['b','a']);
 assert.deepEqual(participantesComCriador(['a','b'],'a'),['a','b']);
 assert.deepEqual(participantesComCriador(undefined,'a'),['a']);
 const lista=['b'];participantesComCriador(lista,'a');assert.deepEqual(lista,['b'],'não altera a lista recebida');
 // Evento novo com o criador fora da lista (pedido do agente com só o convidado).
 const {state,db}=estadoCalendario([],[{id:id(70),nome:'Ana Topografia',tipo:'Topografia',ativo:true}]);
 const eu=db.usuarios[0],ana=db.usuarios.find(u=>u.nome==='Ana Topografia');
 const m=abrirModal({db,usuario:eu,inicial:null,diaPadrao:'2026-12-10',mutar:fn=>fn(db),pedidoAgente:{titulo:'Reunião',participantes:[ana.id]}});
 const minha=caixaDe(m.tela(),eu.nome);
 assert.equal(minha.props.checked,true);assert.equal(minha.props.disabled,true,'o criador não se desmarca');
 botao(m.tela(),'Criar evento').props.onClick();
 const criado=db.eventos.at(-1);
 assert.deepEqual(new Set(criado.participantes),new Set([ana.id,eu.id]));
 // A criação vai ao servidor com o criador: a lista enviada é a que mutate grava (members = participantes ∪ criador).
 const op=prepararEdicao(state.db,db,state,eu).find(o=>o.action==='evento');
 assert.deepEqual(new Set(op.payload.participantes),new Set([id(70),id(1)]));
});

test('PEND-19: o criador que edita o próprio evento continua nele; quem edita o evento de outra pessoa não muda isso',()=>{
 const bia={id:id(71),nome:'Bia Projetos',tipo:'Projetos',ativo:true};
 const ev=(n,criador,participantes)=>({id:id(n),titulo:'Evento',descricao:'',cor:'#123456',agenda_id:null,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z',status:'ativo',publico:true,participantes,created_by:criador});
 const {db}=estadoCalendario([ev(41,id(1),[id(1),id(71)]),ev(42,id(71),[id(71)])],[bia]);
 const eu=db.usuarios[0];
 // Meu evento: a caixa do criador fica marcada e travada; salvar mantém o criador.
 const meu=abrirModal({db,usuario:eu,inicial:db.eventos.find(e=>e.id===id(41)),mutar:fn=>fn(db)});
 assert.equal(caixaDe(meu.tela(),eu.nome).props.disabled,true);
 botao(meu.tela(),'Salvar').props.onClick();
 assert.ok(db.eventos.find(e=>e.id===id(41)).participantes.includes(eu.id));
 // Evento da Bia editado pela diretoria: a diretoria não entra sozinha nos participantes.
 const dela=abrirModal({db,usuario:eu,inicial:db.eventos.find(e=>e.id===id(42)),mutar:fn=>fn(db)});
 assert.equal(caixaDe(dela.tela(),eu.nome).props.disabled,false);
 botao(dela.tela(),'Salvar').props.onClick();
 assert.deepEqual(db.eventos.find(e=>e.id===id(42)).participantes,[db.usuarios.find(u=>u.nome==='Bia Projetos').id]);
});

const SALA=id(40),UM_UUID=id(90);
const reservaServidor=(n,inicio,fim,extra={})=>({id:id(n),agenda_id:SALA,inicio,fim,status:'ativo',...extra});

test('PEND-19: só a edição de reserva que muda agenda, início ou fim (ou reativa) é conferida no servidor',()=>{
 const r={id:'r',agendaId:SALA,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z',status:'ativo'};
 assert.equal(reservaPrecisaConferir(null,r),false,'criação: o servidor confere na própria criação');
 assert.equal(reservaPrecisaConferir(r,{...r,titulo:'Outro'}),false);
 // Mesmo instante escrito de outro jeito (servidor com fuso, tela sem) não é mudança.
 assert.equal(reservaPrecisaConferir(r,{...r,inicio:'2026-12-10T12:00:00.000Z'}),false);
 assert.equal(reservaPrecisaConferir(r,{...r,inicio:'2026-12-10T12:30:00Z'}),true);
 assert.equal(reservaPrecisaConferir(r,{...r,fim:'2026-12-10T14:00:00Z'}),true);
 assert.equal(reservaPrecisaConferir(r,{...r,agendaId:UM_UUID}),true);
 assert.equal(reservaPrecisaConferir({...r,status:'cancelado'},r),true,'reativar');
 assert.equal(reservaPrecisaConferir(r,{...r,status:'cancelado',inicio:'2026-12-10T15:00:00Z'}),false,'cancelar');
 assert.equal(reservaPrecisaConferir({...r,agendaId:''},{...r,agendaId:'',inicio:'2026-12-10T15:00:00Z'}),false,'sem agenda');
});

test('PEND-19: a consulta pede ao servidor só as reservas ativas da agenda que cruzam o horário',async()=>{
 const pedidos=[];
 const lerTabela=async(...a)=>{pedidos.push(a);return [reservaServidor(50,'2026-12-10T12:30:00+00:00','2026-12-10T13:30:00+00:00')];};
 const lidas=await consultarReservasNoServidor({agendaId:SALA,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z'},lerTabela);
 assert.deepEqual(lidas,[{id:id(50),agendaId:SALA,inicio:'2026-12-10T12:30:00+00:00',fim:'2026-12-10T13:30:00+00:00',status:'ativo'}]);
 assert.deepEqual(pedidos,[['erp_eventos','id,agenda_id,inicio,fim,status',`&agenda_id=eq.${SALA}&status=eq.ativo&inicio=lt.${encodeURIComponent('2026-12-10T13:00:00.000Z')}&fim=gt.${encodeURIComponent('2026-12-10T12:00:00.000Z')}`]]);
 // Agenda que não é do servidor ou horário inválido: nada a perguntar.
 assert.deepEqual(await consultarReservasNoServidor({agendaId:'ag1',inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z'},lerTabela),[]);
 assert.deepEqual(await consultarReservasNoServidor({agendaId:SALA,inicio:'x',fim:'2026-12-10T13:00:00Z'},lerTabela),[]);
 assert.equal(pedidos.length,1);
});

test('PEND-19: conflito vem do servidor, mas o que o aparelho já mudou na fila vale sobre ele',()=>{
 const minha={id:id(41),agendaId:SALA,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z',status:'ativo'};
 const outra={id:id(50),agendaId:SALA,inicio:'2026-12-10T12:30:00Z',fim:'2026-12-10T13:30:00Z',status:'ativo'};
 const [p]=conflitosReserva(minha,[outra]);
 assert.deepEqual([p.regra,p.campo,p.conflitos],['integracao_reserva_sem_sobreposicao','inicio',[id(50)]]);
 // Encostada ([fim) aberto), a própria reserva e a de outra agenda não contam.
 assert.deepEqual(conflitosReserva(minha,[{...outra,inicio:'2026-12-10T13:00:00Z'},{...minha},{...outra,agendaId:UM_UUID}]),[]);
 // Cancelada ou movida neste aparelho (ainda na fila, que a envia antes): não conta.
 assert.deepEqual(conflitosReserva(minha,[outra],[{...outra,status:'cancelado'}]),[]);
 assert.deepEqual(conflitosReserva(minha,[outra],[{...outra,inicio:'2026-12-10T15:00:00Z',fim:'2026-12-10T16:00:00Z'}]),[]);
});

test('PEND-19: livre, ocupada ou "a confirmar" (sem resposta, erro ou demora)',async()=>{
 const minha={id:id(41),agendaId:SALA,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z',status:'ativo'};
 assert.deepEqual(await conferirReserva(minha,{lerTabela:async()=>[]}),{situacao:'livre',problemas:[]});
 const ocupada=await conferirReserva(minha,{lerTabela:async()=>[reservaServidor(50,'2026-12-10T12:30:00Z','2026-12-10T13:30:00Z')]});
 assert.equal(ocupada.situacao,'ocupada');assert.deepEqual(ocupada.problemas[0].conflitos,[id(50)]);
 assert.deepEqual(await conferirReserva(minha,{lerTabela:async()=>{throw Object.assign(new Error('Sessão expirada'),{code:'SESSAO_EXPIRADA'});}}),{situacao:'a_confirmar',problemas:[]});
 assert.deepEqual(await conferirReserva(minha,{lerTabela:()=>new Promise(()=>{}),tempoLimite:20}),{situacao:'a_confirmar',problemas:[]});
});

test('PEND-19: no formulário, reserva ocupada no servidor vira aviso na tela e nada entra na fila; livre ou sem rede, grava',async()=>{
 // Minha reserva na Sala às 12h UTC; outra pessoa reservou a Sala às 15h UTC e este aparelho ainda não sabe.
 // Horas escritas como a tela as monta (dia e hora locais, sem fuso); o servidor guarda o instante.
 const instante=local=>new Date(local).toISOString();
 const {db}=estadoCalendario([{id:id(41),titulo:'Minha reserva',descricao:'',cor:'#123456',agenda_id:SALA,inicio:'2026-12-10T09:00:00',fim:'2026-12-10T10:00:00',status:'ativo',publico:true,participantes:[id(1)],created_by:id(1)}]);
 const servidor=[reservaServidor(41,instante('2026-12-10T09:00:00'),instante('2026-12-10T10:00:00')),reservaServidor(50,instante('2026-12-10T12:00:00'),instante('2026-12-10T13:00:00'))];
 const sobrepoe=(e,r)=>Date.parse(r.inicio)<Date.parse(e.fim)&&Date.parse(e.inicio)<Date.parse(r.fim);
 const lerTabela=async(_t,_c,filtro)=>servidor.filter(r=>filtro.includes(r.agenda_id));
 let gravacoes=0,online=true;
 const mutar=fn=>{gravacoes++;fn(db);};
 const conferirReservaAoSalvar=(base,evento)=>online?conferirReserva(evento,{lerTabela,locais:base.eventos}):null;
 const eu=db.usuarios[0],inicial=db.eventos[0];
 const m=abrirModal({db,usuario:eu,inicial,mutar},{conferirReservaAoSalvar});
 const campo=idCampo=>achar(m.tela(),n=>n.props?.id===idCampo);
 // Para o horário da outra reserva: a tela local não vê conflito, o botão está livre.
 campo('evi').props.onChange({target:{value:'12:00'}});campo('evf').props.onChange({target:{value:'13:00'}});
 assert.equal(botao(m.tela(),'Salvar').props.disabled,false);
 botao(m.tela(),'Salvar').props.onClick();
 const conferindo=achar(m.tela(),n=>n.type==='button'&&n.props.children==='Conferindo horário…');
 assert.equal(conferindo.props.disabled,true);
 await new Promise(r=>setTimeout(r,0));
 assert.equal(gravacoes,0,'nada entra na fila');assert.equal(m.fechado.valor,false);
 const aviso=achar(m.tela(),n=>n.props?.className==='msg-erro');
 assert.match([].concat(aviso.props.children).join(''),/Sala já está reservada neste horário por outro evento \(conferido agora no servidor\)\. Escolha outro horário ou outra agenda\./);
 assert.equal(botao(m.tela(),'Salvar').props.disabled,true);
 assert.equal(db.eventos[0].inicio,'2026-12-10T09:00:00','a reserva do aparelho não mudou');
 // Muda o horário: o aviso some; horário livre no servidor grava.
 campo('evi').props.onChange({target:{value:'14:00'}});campo('evf').props.onChange({target:{value:'15:00'}});
 assert.equal(achar(m.tela(),n=>n.props?.className==='msg-erro'),undefined);
 botao(m.tela(),'Salvar').props.onClick();await new Promise(r=>setTimeout(r,0));
 assert.equal(gravacoes,1);assert.equal(m.fechado.valor,true);assert.match(m.toasts.at(-1),/aguardando confirmação/);
 assert.ok(!servidor.some(r=>r.id!==id(41)&&sobrepoe(db.eventos[0],r)));
 // Sem rede: grava na hora, "a confirmar".
 online=false;
 const sem=abrirModal({db,usuario:eu,inicial:db.eventos[0],mutar},{conferirReservaAoSalvar});
 achar(sem.tela(),n=>n.props?.id==='evi').props.onChange({target:{value:'12:00'}});achar(sem.tela(),n=>n.props?.id==='evf').props.onChange({target:{value:'13:00'}});
 botao(sem.tela(),'Salvar').props.onClick();
 assert.equal(gravacoes,2);assert.equal(sem.fechado.valor,true);assert.match(sem.toasts.at(-1),/a confirmar/);
});

test('PEND-19: reativar reserva cancelada também confere no servidor; formulário fechado antes da resposta não grava',async()=>{
 const {db}=estadoCalendario([{id:id(41),titulo:'Reserva cancelada',descricao:'',cor:'#123456',agenda_id:SALA,inicio:'2026-12-10T12:00:00Z',fim:'2026-12-10T13:00:00Z',status:'cancelado',publico:true,participantes:[id(1)],created_by:id(1)}]);
 let gravacoes=0,resposta;
 const lerTabela=()=>new Promise(r=>{resposta=r;});
 const conferirReservaAoSalvar=(base,evento)=>conferirReserva(evento,{lerTabela,locais:base.eventos});
 const m=abrirModal({db,usuario:db.usuarios[0],inicial:db.eventos[0],mutar:fn=>{gravacoes++;fn(db);}},{conferirReservaAoSalvar});
 botao(m.tela(),'Reativar').props.onClick();
 resposta([reservaServidor(50,'2026-12-10T12:30:00Z','2026-12-10T13:30:00Z')]);await new Promise(r=>setTimeout(r,0));
 assert.equal(gravacoes,0);assert.equal(db.eventos[0].status,'cancelado');
 assert.match([].concat(achar(m.tela(),n=>n.props?.className==='msg-erro').props.children).join(''),/já está reservada neste horário/);
 // Fechado antes da resposta: a resposta que chega depois não grava nada.
 const fechou=abrirModal({db,usuario:db.usuarios[0],inicial:db.eventos[0],mutar:fn=>{gravacoes++;fn(db);}},{conferirReservaAoSalvar});
 botao(fechou.tela(),'Reativar').props.onClick();fechou.desmontar();resposta([]);await new Promise(r=>setTimeout(r,0));
 assert.equal(gravacoes,0);assert.equal(db.eventos[0].status,'cancelado');
 // Sem conflito, reativa.
 const livre=abrirModal({db,usuario:db.usuarios[0],inicial:db.eventos[0],mutar:fn=>{gravacoes++;fn(db);}},{conferirReservaAoSalvar});
 botao(livre.tela(),'Reativar').props.onClick();resposta([]);await new Promise(r=>setTimeout(r,0));
 assert.equal(gravacoes,1);assert.equal(db.eventos[0].status,'ativo');
});

test('PEND-19: mudança feita durante a conferência descarta a resposta antiga: não grava o horário velho nem avisa sobre o novo',async()=>{
 const {db}=estadoCalendario([{id:id(41),titulo:'Minha reserva',descricao:'',cor:'#123456',agenda_id:SALA,inicio:'2026-12-10T09:00:00',fim:'2026-12-10T10:00:00',status:'ativo',publico:true,participantes:[id(1)],created_by:id(1)}]);
 const respostas=[];const lerTabela=()=>new Promise(r=>{respostas.push(r);});
 const conferirReservaAoSalvar=(base,evento)=>conferirReserva(evento,{lerTabela,locais:base.eventos});
 const abrir=gravados=>abrirModal({db,usuario:db.usuarios[0],inicial:db.eventos[0],mutar:fn=>{const d=copy(db);fn(d);gravados.push(d.eventos[0]);}},{conferirReservaAoSalvar});
 const espera=()=>new Promise(r=>setTimeout(r,0));
 // A: confere 11h-12h, a pessoa corrige o fim para 13:00; o servidor responde "livre" para 11h-12h.
 {
  const g=[],m=abrir(g),campo=c=>achar(m.tela(),n=>n.props?.id===c);
  campo('evi').props.onChange({target:{value:'11:00'}});campo('evf').props.onChange({target:{value:'12:00'}});
  botao(m.tela(),'Salvar').props.onClick();
  campo('evf').props.onChange({target:{value:'13:00'}});
  respostas.shift()([]);await espera();
  assert.deepEqual([g.length,m.fechado.valor],[0,false],'a resposta da conferência antiga não grava nem fecha');
  assert.equal(botao(m.tela(),'Salvar').props.disabled,false);
  // Salvar de novo confere o horário atual e grava ele.
  botao(m.tela(),'Salvar').props.onClick();respostas.shift()([]);await espera();
  assert.deepEqual([g.length,g[0]?.fim,m.fechado.valor],[1,'2026-12-10T13:00:00',true]);
 }
 // B: confere 15h-16h, a pessoa troca para 17h-18h e chega "ocupada" do pedido antigo.
 {
  const g=[],m=abrir(g),campo=c=>achar(m.tela(),n=>n.props?.id===c);
  campo('evi').props.onChange({target:{value:'15:00'}});campo('evf').props.onChange({target:{value:'16:00'}});
  botao(m.tela(),'Salvar').props.onClick();
  campo('evi').props.onChange({target:{value:'17:00'}});campo('evf').props.onChange({target:{value:'18:00'}});
  respostas.shift()([reservaServidor(50,new Date('2026-12-10T15:00:00').toISOString(),new Date('2026-12-10T16:00:00').toISOString())]);await espera();
  assert.equal(achar(m.tela(),n=>n.props?.className==='msg-erro'),undefined,'sem aviso de ocupada para o horário novo');
  assert.equal(botao(m.tela(),'Salvar').props.disabled,false);
  assert.equal(g.length,0);
 }
 // Dois cliques: só a última conferência grava.
 {
  const g=[],m=abrir(g),campo=c=>achar(m.tela(),n=>n.props?.id===c);
  campo('evi').props.onChange({target:{value:'19:00'}});campo('evf').props.onChange({target:{value:'20:00'}});
  botao(m.tela(),'Salvar').props.onClick();
  campo('evf').props.onChange({target:{value:'21:00'}});
  botao(m.tela(),'Salvar').props.onClick();
  const [antiga,ultima]=respostas.splice(0);
  ultima([]);antiga([]);await espera();
  assert.deepEqual([g.length,g[0]?.fim],[1,'2026-12-10T21:00:00']);
 }
});

test('PEND-19: os dias da série são os que mutate gera (passo a partir do primeiro dia, até a data final, no máximo 366)',()=>{
 assert.deepEqual(diasDaSerie('2026-12-10','nenhuma','2027-01-10'),['2026-12-10']);
 assert.deepEqual(diasDaSerie('2026-12-10','semanal',''),['2026-12-10']);
 assert.deepEqual(diasDaSerie('2026-12-10','semanal','2026-12-31'),['2026-12-10','2026-12-17','2026-12-24','2026-12-31']);
 // Mensal como no Postgres: soma meses ao primeiro dia e limita ao último dia do mês (31/01 -> 28/02 -> 31/03).
 assert.deepEqual(diasDaSerie('2027-01-31','mensal','2027-04-30'),['2027-01-31','2027-02-28','2027-03-31','2027-04-30']);
 assert.deepEqual(diasDaSerie('2026-12-30','diaria','2027-01-02'),['2026-12-30','2026-12-31','2027-01-01','2027-01-02']);
 assert.equal(diasDaSerie('2026-12-02','diaria','2028-12-02').length,LIMITE_OCORRENCIAS_SERIE);
 assert.deepEqual(diasDaSerie('2026-12-10','quinzenal','2027-01-10'),['2026-12-10'],'repetição que o banco não aceita');
});

test('PEND-19: reserva nova que repete é conferida em todas as ocorrências; a recusa do servidor tem a regra da sobreposição',()=>{
 const outra={id:'x',agendaId:SALA,inicio:'2026-12-17T09:30:00',fim:'2026-12-17T10:30:00',status:'ativo'};
 const serie={agendaId:SALA,inicio:'2026-12-10T09:00:00',fim:'2026-12-10T10:00:00',status:'ativo',recorrencia:'semanal',recorrenciaAte:'2027-01-07'};
 const [p,...resto]=conflitosSerie(serie,[outra]);
 assert.deepEqual([p.regra,p.campo,p.dia,p.conflitos,resto.length],['integracao_reserva_sem_sobreposicao','inicio','2026-12-17',['x'],0]);
 assert.match(p.mensagem,/^Repetir até: a reserva de 17\/12\/2026 bate com outra reserva desta agenda\. /);
 // A primeira ocorrência fica com validarRegrasEvento; sem repetição, sem agenda ou cancelada: nada a conferir.
 assert.deepEqual(conflitosSerie({...serie,inicio:'2026-12-17T09:00:00',fim:'2026-12-17T10:00:00'},[outra]),[]);
 for(const x of [{recorrencia:'nenhuma'},{agendaId:''},{status:'cancelado'},{recorrenciaAte:'2026-12-16'},{agendaId:UM_UUID}])assert.deepEqual(conflitosSerie({...serie,...x},[outra]),[],JSON.stringify(x));
 // Reserva que passa da meia-noite mantém a duração em cada ocorrência.
 assert.equal(conflitosSerie({...serie,inicio:'2026-12-09T23:00:00',fim:'2026-12-10T00:30:00'},[{...outra,inicio:'2026-12-17T00:00:00',fim:'2026-12-17T01:00:00'}]).length,1);
 const r=regraDaFalha(erro('O ativo já está reservado em uma das datas selecionadas',{code:'P0001',status:400}));
 assert.deepEqual([r.regra,r.campo],['integracao_reserva_sem_sobreposicao','inicio']);
});

test('PEND-19: no formulário, a série nova com ocorrência sobre outra reserva conhecida não deixa criar',()=>{
 const {db}=estadoCalendario([{id:id(41),titulo:'Outra',descricao:'',cor:'#123456',agenda_id:SALA,inicio:'2026-12-17T09:30:00',fim:'2026-12-17T10:30:00',status:'ativo',publico:true,participantes:[id(1)],created_by:id(1)}]);
 const m=abrirModal({db,usuario:db.usuarios[0],inicial:null,diaPadrao:'2026-12-10',horaPadrao:'09:00',mutar:()=>assert.fail('não grava')});
 const campo=idCampo=>achar(m.tela(),n=>n.props?.id===idCampo);
 campo('evt').props.onChange({target:{value:'Reunião semanal'}});campo('eva').props.onChange({target:{value:SALA}});
 assert.equal(botao(m.tela(),'Criar evento').props.disabled,false,'só a primeira ocorrência: livre');
 campo('evr').props.onChange({target:{value:'semanal'}});campo('evra').props.onChange({target:{value:'2027-01-07'}});
 assert.equal(botao(m.tela(),'Criar evento').props.disabled,true);
 assert.match([].concat(achar(m.tela(),n=>n.props?.className==='msg-erro').props.children).join(''),/a reserva de 17\/12\/2026 bate com outra reserva desta agenda/);
 campo('evra').props.onChange({target:{value:'2026-12-16'}});
 assert.equal(botao(m.tela(),'Criar evento').props.disabled,false);
});
