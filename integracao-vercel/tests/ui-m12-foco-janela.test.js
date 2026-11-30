import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import React from 'react';
import {SELETOR_FOCAVEL,focoInicialJanela,destinoTabJanela} from '../src/foco-janela.js';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const el=(tagName,extra={})=>({tagName,dataset:{},...extra});

test('UI-M12: a janela começa no primeiro campo, não no X de fechar',()=>{
 const fechar=el('BUTTON',{dataset:{fecharJanela:''}}),aba=el('BUTTON'),campo=el('INPUT'),voltar=el('BUTTON'),excluir=el('BUTTON');
 assert.equal(focoInicialJanela([fechar,aba,campo,voltar]),campo,'campo vem antes de botões do corpo');
 assert.equal(focoInicialJanela([fechar,voltar,excluir]),voltar,'sem campo: primeiro botão depois do X (Voltar no ModalConfirmar)');
 assert.equal(focoInicialJanela([fechar]),fechar,'só o X: fica nele');
 assert.equal(focoInicialJanela([]),null);
 assert.equal(focoInicialJanela([fechar,campo],{toque:true}),null,'no celular a janela recebe o foco, sem abrir o teclado');
 for(const parte of ['button:not([disabled])','input:not([disabled]):not([type="hidden"])','select:not([disabled])','textarea:not([disabled])','a[href]'])assert.ok(SELETOR_FOCAVEL.includes(parte),parte);
});

test('UI-M12: Tab e Shift+Tab dão a volta dentro da janela e trazem de volta o foco que escapou',()=>{
 const [a,b,c]=[el('BUTTON'),el('INPUT'),el('BUTTON')],fora=el('BUTTON');
 assert.equal(destinoTabJanela([a,b,c],c,false),a,'Tab no último volta ao primeiro');
 assert.equal(destinoTabJanela([a,b,c],a,true),c,'Shift+Tab no primeiro vai ao último');
 assert.equal(destinoTabJanela([a,b,c],b,false),null,'no meio segue a ordem normal');
 assert.equal(destinoTabJanela([a,b,c],fora,false),a,'foco fora da janela volta para ela');
 assert.equal(destinoTabJanela([a,b,c],fora,true),c);
 assert.equal(destinoTabJanela([],a,false),null);
});

test('UI-M12: summary (e outro foco dentro da janela fora da lista) não manda o Tab de volta ao topo',async()=>{
 const {parseHTML}=await import('linkedom');
 const {document}=parseHTML('<body><button id="fora">Fora</button><div id="janela" tabindex="-1"><button id="x">X</button><input id="titulo"><details open><summary id="icone">Ícone</summary><button id="auto">Auto</button></details><input type="checkbox" id="resp"><button id="salvar">Salvar</button></div></body>');
 const janela=document.getElementById('janela'),$=id=>document.getElementById(id);
 const itens=[...janela.querySelectorAll(SELETOR_FOCAVEL)];
 assert.ok(itens.includes($('icone')),'o summary entra na lista de focáveis');
 assert.equal(destinoTabJanela(itens,$('icone'),false,janela),null,'Tab no summary segue para o próximo campo');
 assert.equal(destinoTabJanela(itens,$('icone'),true,janela),null,'Shift+Tab no summary segue para o anterior');
 const semSummary=itens.filter(el=>el!==$('icone'));
 assert.equal(destinoTabJanela(semSummary,$('icone'),false,janela),null,'foco dentro da janela, fora da lista, com item depois: ordem normal');
 assert.equal(destinoTabJanela(semSummary,$('icone'),true,janela),null,'com item antes: ordem normal');
 assert.equal(destinoTabJanela(itens,janela,false,janela),null,'foco no próprio contêiner: Tab vai ao primeiro pela ordem normal');
 assert.equal(destinoTabJanela(itens,janela,true,janela),$('salvar'),'Shift+Tab no contêiner dá a volta ao último');
 assert.equal(destinoTabJanela(itens,$('fora'),false,janela),$('x'),'foco fora da janela volta para ela');
 assert.equal(destinoTabJanela(itens,$('fora'),true,janela),$('salvar'));
 for(const parte of ['details > summary:first-of-type','[contenteditable]:not([contenteditable="false"])'])assert.ok(SELETOR_FOCAVEL.includes(parte),parte);
});

test('UI-M12: Modal real foca o campo, prende o Tab e devolve o foco ao fechar',async()=>{
 const {parseHTML}=await import('linkedom');
 const {window}=parseHTML('<html><body><button id="origem">Abrir</button><div id="root"></div></body></html>');
 const anterior={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
 let focado=window.document.getElementById('origem');
 window.HTMLElement.prototype.focus=function(){focado=this;};
 Object.defineProperty(window.document,'activeElement',{configurable:true,get:()=>focado});
 Object.assign(globalThis,{window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true});
 try{
  const {createRoot}=await import('react-dom/client');
  const {act}=React;
  const js=transformSync(fonte.slice(fonte.indexOf('function Modal({'),fonte.indexOf('function ModalMotivo(')),{loader:'jsx',jsx:'transform'}).code;
  const Modal=new Function('React','useRef','useEffect','X','SELETOR_FOCAVEL','focoInicialJanela','destinoTabJanela',`${js};return Modal;`)(React,React.useRef,React.useEffect,()=>null,SELETOR_FOCAVEL,focoInicialJanela,destinoTabJanela);
  const h=React.createElement;let fechou=0;
  const root=createRoot(window.document.getElementById('root'));
  await act(async()=>root.render(h(Modal,{titulo:'Meta',onFechar:()=>{fechou++;},rodape:h('button',{id:'salvar'},'Salvar')},h('input',{id:'titulo'}),h('details',{open:true},h('summary',{id:'icone'},'Ícone do card (opcional)')),h('input',{type:'checkbox',id:'resp'}))));
  assert.equal(focado.id,'titulo','foco no primeiro campo, não no X');
  const tecla=(alvo,key,shiftKey=false)=>{const e=new window.Event('keydown',{bubbles:true,cancelable:true});Object.assign(e,{key,shiftKey});alvo.dispatchEvent(e);return e;};
  const icone=window.document.getElementById('icone');focado=icone;
  await act(async()=>{assert.equal(tecla(icone,'Tab').defaultPrevented,false,'Tab no summary segue a ordem do navegador (Responsáveis, Salvar)');});
  assert.equal(focado.id,'icone','não volta ao X');
  await act(async()=>{assert.equal(tecla(icone,'Tab',true).defaultPrevented,false,'Shift+Tab no summary também');});
  const salvar=window.document.getElementById('salvar');focado=salvar;
  await act(async()=>{assert.ok(tecla(salvar,'Tab').defaultPrevented,'Tab no último não sai da janela');});
  assert.equal(focado.getAttribute('aria-label'),'Fechar','volta ao primeiro (X)');
  await act(async()=>{assert.ok(tecla(focado,'Tab',true).defaultPrevented);});
  assert.equal(focado.id,'salvar','Shift+Tab no primeiro vai ao último');
  await act(async()=>{tecla(salvar,'Escape');});
  assert.equal(fechou,1,'Esc fecha');
  await act(async()=>root.unmount());
  assert.equal(focado.id,'origem','ao fechar, o foco volta ao botão que abriu');
 }finally{Object.assign(globalThis,anterior);}
});

test('UI-M12: Planejamento futuro usa a mesma regra de Tab das janelas',()=>{
 const tela=readFileSync(new URL('../src/PlanejamentoMetas.jsx',import.meta.url),'utf8');
 assert.match(tela,/import \{SELETOR_FOCAVEL,destinoTabJanela\} from '\.\/foco-janela\.js';/);
 assert.match(tela,/const tecladoModal=[^\n]*destinoTabJanela\(\[\.\.\.e\.currentTarget\.querySelectorAll\(SELETOR_FOCAVEL\)\],document\.activeElement,e\.shiftKey,e\.currentTarget\)/);
 const modal=fonte.slice(fonte.indexOf('function Modal({'),fonte.indexOf('function ModalMotivo('));
 assert.match(modal,/destinoTabJanela\(focaveis\(\), document\.activeElement, e\.shiftKey, ref\.current\)/,'o Modal passa o contêiner: foco dentro dele não é fuga');
 assert.match(modal,/aria-label="Fechar" data-fechar-janela/,'o X é marcado para não receber o foco inicial');
});
