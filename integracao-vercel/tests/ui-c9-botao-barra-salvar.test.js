import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const guia=readFileSync(new URL('../src/ui-guide.css',import.meta.url),'utf8');
const css=fonte.slice(fonte.indexOf('const CSS'),fonte.indexOf('function Modal('));
const luz=h=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
const contraste=(a,b)=>{const x=luz(a),y=luz(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
const tokens=bloco=>Object.fromEntries([...bloco.matchAll(/--([a-z0-9-]+):(#[0-9A-Fa-f]{6})\b/g)].map(m=>[m[1],m[2]]));
const temas={
 claro:tokens(guia.match(/\.rb\[data-ui-guide\]\{([^}]*)\}/)[1]),
 escuro:tokens(guia.match(/\.rb\.escuro\[data-ui-guide\]\{([^}]*)\}/)[1]),
};

test('UI-C9: botão Salvar alterações da barra da ficha se lê (>= 4,5:1) e se destaca da barra (>= 3:1) nos dois temas',()=>{
 // A barra usa o texto do tema como fundo (fica escura no tema claro e clara no escuro).
 assert.match(css,/\.rb \.barra-salvar\{[^}]*background:var\(--text\);color:var\(--bg\)/);
 for(const [tema,t] of Object.entries(temas)){
  assert.ok(t['acao-barra']&&t['on-acao-barra'],`tema ${tema} define --acao-barra e --on-acao-barra`);
  const texto=contraste(t['on-acao-barra'],t['acao-barra']),destaque=contraste(t['acao-barra'],t.text);
  assert.ok(texto>=4.5,`tema ${tema}: texto do botão ${texto.toFixed(2)}:1`);
  assert.ok(destaque>=3,`tema ${tema}: botão contra a barra ${destaque.toFixed(2)}:1`);
 }
 // Cores novas para o botão, mas tiradas da paleta existente (o par principal do outro tema).
 assert.equal(temas.claro['acao-barra'],temas.escuro.primary);
 assert.equal(temas.claro['on-acao-barra'],temas.escuro['on-primary']);
 assert.equal(temas.escuro['acao-barra'],temas.claro.primary);
 assert.equal(temas.escuro['on-acao-barra'],temas.claro['on-primary']);
 // A regra vale só para o botão habilitado; desabilitado segue o padrão do guia.
 assert.match(guia,/\.rb\[data-ui-guide\] \.barra-salvar \.btn\.btn-primario\.btn-barra-acao:not\(:disabled\)\{background:var\(--acao-barra\);border-color:var\(--acao-barra\);color:var\(--on-acao-barra\)\}/);
 const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
 const botao=ficha.match(/<button className="btn btn-primario btn-barra-acao"[^>]*>/);
 assert.ok(botao,'o botão Salvar alterações da ficha usa a classe da barra');
 assert.doesNotMatch(botao[0],/style=/,'sem cor fixa no próprio botão (que impediria o estado desabilitado)');
});
