import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RECORRENCIAS_EVENTO,REGRAS_VALIDADORES,validarRegistro} from '../src/validadores.js';
import {regraDaFalha,detalhesValidacaoLocal} from '../src/diagnostico-validacao.js';
import {listaAposTrecho} from '../scripts/contrato-app-banco.mjs';
import {transformSync} from 'esbuild';
import React from 'react';
import {validarRegrasEvento} from '../src/diagnostico-validacao.js';
import {participantesComCriador} from '../src/calendario-evento.js';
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
 const estados=[];let ordem=0;const toasts=[];
 const deps={React,permissoes,validarRegrasEvento,validarRegistro,participantesComCriador,rotuloNucleo:(_d,n)=>n.nome,
  useState:init=>{const k=ordem++;if(!(k in estados))estados[k]=typeof init==='function'?init():init;return [estados[k],u=>{estados[k]=typeof u==='function'?u(estados[k]):u;}];},
  useRef:()=>({current:false}),useEffect:()=>{},soData:v=>v.slice(0,10),hhmm:v=>v.slice(11,16),dataBR:v=>v,Modal:'section',Aviso:'aside',Tag:'span',AlertTriangle:'span',
  uid:p=>`${p}_novo`,novaNotificacao:()=>{},...extra};
 const Modal=new Function(...Object.keys(deps),codigoModal+';return ModalEvento;')(...Object.values(deps));
 const fechado={valor:false};
 const tela=()=>{ordem=0;return Modal({setToast:t=>toasts.push(t),onFechar:()=>{fechado.valor=true;},...props});};
 return {tela,toasts,fechado};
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
