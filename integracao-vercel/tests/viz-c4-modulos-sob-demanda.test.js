import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {parseHTML} from 'linkedom';
import {MODULOS_APP} from './helpers/fonte-src.mjs';

const {window}=parseHTML('<!doctype html><html><body></body></html>');
Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
Object.defineProperty(globalThis,'navigator',{value:{userAgent:'Node isolated test'},configurable:true});
const React=await import('react');
const {act}=React;
const {createRoot}=await import('react-dom/client');
const {Simulate}=await import('react-dom/test-utils');

// Carrega o módulo real (JSX) sem empacotador: transforma com esbuild e aponta "react" para o pacote instalado.
const fonteModulo=readFileSync(new URL('../src/modulo-sob-demanda.jsx',import.meta.url),'utf8');
const codigo=transformSync(fonteModulo,{loader:'jsx',jsx:'automatic',format:'esm'}).code
 .replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`)
 .replace(/from "react"/g,`from ${JSON.stringify(import.meta.resolve('react'))}`);
const {carregadorModulo,sobDemanda,falhaDeCarregamento,MENSAGEM_FALHA_MODULO}=await import('data:text/javascript,'+encodeURIComponent(codigo));

const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const estaticas=texto=>[...texto.matchAll(/^\s*import\s+(?:[^'"();]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)].map(m=>m[1]);

test('VIZ-C4: CRM, Financeiro e Agentes IA saem do pacote principal; Metas e Clientes ficam',()=>{
 const imports=estaticas(app);
 for(const tela of ['./CRM.jsx','./Financeiro.jsx','./AgentesIA.jsx'])assert.ok(!imports.includes(tela),`${tela} não pode ser importado direto em App.jsx`);
 assert.match(app,/carregadorModulo\(\(\) => import\('\.\/Financeiro\.jsx'\)\)/);
 assert.match(app,/carregadorModulo\(\(\) => import\('\.\/CRM\.jsx'\)\)/);
 assert.match(app,/carregadorModulo\(\(\) => import\('\.\/AgentesIA\.jsx'\)\)/);
 // Os estilos continuam no pacote principal: classes como crm-nav e crm-erro são usadas em outras telas.
 for(const css of ['./marketing.css','./financeiro.css','./funil-institucional.css','./crm-dashboard.css','./crm-hoje-funil.css','./crm.css','./agentes.css'])assert.ok(imports.includes(css),`${css} segue importado em App.jsx`);
 // Metas e Clientes seguem no pacote principal (funcionam sem internet como antes): importados direto
 // pelo App.jsx ou pelos módulos que saíram dele (COD-C8), que entram por importação direta também.
 const modulos=MODULOS_APP.filter(f=>f!=='App.jsx'),importsDe=Object.fromEntries(modulos.map(f=>[f,estaticas(readFileSync(new URL(`../src/${f}`,import.meta.url),'utf8'))]));
 for(const f of modulos)assert.ok([imports,...Object.values(importsDe)].some(l=>l.includes(`./${f}`)),`${f} entra por importação direta`);
 const principal=[...imports,...Object.values(importsDe).flat()];
 for(const tela of ['./PlanejamentoMetas.jsx','./MetasAgrupadas.jsx','./BuscaClientes.jsx','./ArquivoCadastros.jsx'])assert.ok(principal.includes(tela),`${tela} continua no pacote principal`);
 // Nenhum outro arquivo do pacote principal puxa essas telas de volta.
 const outros=['MetasVendas.jsx','Marketing.jsx','Andamentos.jsx','GestaoSemanal.jsx','SugestoesMetas.jsx',...MODULOS_APP.filter(f=>f!=='App.jsx')];
 for(const f of outros){const t=readFileSync(new URL(`../src/${f}`,import.meta.url),'utf8');for(const alvo of estaticas(t))assert.ok(!/\/(CRM|Financeiro|AgentesIA)\.jsx$/.test(alvo),`${f} importa ${alvo}`);}
});

test('VIZ-C4: um download por arquivo, repetido só depois de falhar',async()=>{
 let chamadas=0;const modulo={default:'tela',Outra:'parte'};
 const carregar=carregadorModulo(async()=>{chamadas++;return modulo;});
 const [a,b]=await Promise.all([carregar(),carregar()]);
 assert.equal(a,modulo);assert.equal(b,modulo);assert.equal(chamadas,1);
 await carregar();assert.equal(chamadas,1,'depois de baixado, não baixa de novo');

 let tentativas=0;
 const instavel=carregadorModulo(async()=>{tentativas++;if(tentativas===1)throw new TypeError('Failed to fetch dynamically imported module');return modulo;});
 const erro=await instavel().catch(e=>e);
 assert.ok(falhaDeCarregamento(erro),'a falha de rede fica marcada como falha de carregamento');
 assert.equal(erro.message,'Failed to fetch dynamically imported module');
 assert.equal(await instavel(),modulo,'tentar de novo baixa outra vez');
 assert.equal(tentativas,2);

 const texto=await carregadorModulo(()=>Promise.reject('sem rede'))().catch(e=>e);
 assert.ok(texto instanceof Error);assert.ok(falhaDeCarregamento(texto));
 assert.equal(falhaDeCarregamento(new Error('erro da tela')),false);
});

async function montar(elemento){
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 await act(async()=>root.render(elemento));
 return {el,root,botao:nome=>[...el.querySelectorAll('button')].find(b=>b.textContent===nome),fechar:async()=>{await act(async()=>root.unmount());el.remove();}};
}

test('VIZ-C4: mostra Carregando enquanto baixa e depois a tela, com as props repassadas',async()=>{
 let liberar;const pronto=new Promise(r=>{liberar=r;});
 const carregar=carregadorModulo(()=>pronto);
 const Tela=sobDemanda(carregar,'default',{rotulo:'o CRM'});
 const Parte=sobDemanda(carregar,'Parte',{rotulo:'os atendimentos',pagina:false});
 const h=React.createElement;
 const c=await montar(h('div',null,h(Tela,{nome:'Ana'}),h(Parte,{id:7})));
 const status=[...c.el.querySelectorAll('[role="status"]')].map(s=>s.textContent);
 assert.deepEqual(status,['Carregando o CRM…','Carregando os atendimentos…']);
 assert.equal(c.el.querySelectorAll('.contem').length,1,'só a tela inteira usa a margem de página');
 await act(async()=>{liberar({default:({nome})=>h('h1',null,`CRM de ${nome}`),Parte:({id})=>h('p',null,`Atendimento ${id}`)});await pronto;});
 assert.equal(c.el.querySelector('h1').textContent,'CRM de Ana');
 assert.equal(c.el.querySelector('p').textContent,'Atendimento 7');
 assert.equal(c.el.querySelector('[role="status"]'),null);
 await c.fechar();
});

test('VIZ-C4: sem internet avisa e Tentar de novo baixa outra vez; erro de dentro da tela não é engolido',async()=>{
 const h=React.createElement;
 const erroConsole=console.error;console.error=()=>{};
 try{
  let falhas=2,pedidos=0;
  const carregar=carregadorModulo(async()=>{pedidos++;if(falhas-->0)throw new TypeError('Failed to fetch dynamically imported module');return {default:()=>h('h1',null,'Financeiro aberto')};});
  const Tela=sobDemanda(carregar,'default',{rotulo:'o Financeiro'});
  const c=await montar(h(Tela));
  await act(async()=>{await new Promise(r=>setTimeout(r,0));});
  assert.equal(c.el.querySelector('[role="alert"]').firstChild.textContent,MENSAGEM_FALHA_MODULO);
  assert.ok(c.botao('Tentar de novo'));
  assert.equal(c.botao('Recarregar a página'),undefined,'na primeira falha só oferece tentar de novo');
  await act(async()=>{Simulate.click(c.botao('Tentar de novo'));await new Promise(r=>setTimeout(r,0));});
  assert.ok(c.el.querySelector('[role="alert"]'),'segunda falha continua avisando');
  assert.ok(c.botao('Recarregar a página'),'depois de tentar de novo, oferece recarregar (útil quando saiu versão nova)');
  await act(async()=>{Simulate.click(c.botao('Tentar de novo'));await new Promise(r=>setTimeout(r,0));});
  assert.equal(c.el.querySelector('h1').textContent,'Financeiro aberto');
  assert.equal(pedidos,3);
  await c.fechar();

  // Erro dentro da tela já baixada sobe para a proteção geral (Protecao em App.jsx).
  class Protecao extends React.Component{constructor(p){super(p);this.state={erro:null};}static getDerivedStateFromError(erro){return {erro};}render(){return this.state.erro?h('p',{id:'protecao'},this.state.erro.message):this.props.children;}}
  const Quebrada=sobDemanda(carregadorModulo(async()=>({default:()=>{throw new Error('falha na tela');}})));
  const d=await montar(h(Protecao,null,h(Quebrada)));
  await act(async()=>{await new Promise(r=>setTimeout(r,0));});
  assert.equal(d.el.querySelector('#protecao')?.textContent,'falha na tela');
  assert.equal(d.el.querySelector('[role="alert"]'),null);
  await d.fechar();
 }finally{console.error=erroConsole;}
});
