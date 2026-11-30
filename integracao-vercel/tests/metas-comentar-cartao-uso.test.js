import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {declaracoes} from './helpers/fonte-src.mjs';

// USO-M12: comentário e checklist somam 45% das ações em metas. O cartão ganha
// "Comentar", que abre a meta já na caixa de comentário.
const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const cartao=fonte.slice(fonte.indexOf('function CartaoMeta('),fonte.indexOf('function PaginaMetas('));
const detalhe=declaracoes('ModalDetalheMeta.jsx','ModalDetalheMeta');
const pagina=fonte.slice(fonte.indexOf('function PaginaMetas('),fonte.indexOf('function AbaMetasNucleo('));

function montarCartao({colabora}){
  const vazio=()=>null;
  const deps={React:{createElement:(type,props,...children)=>({type,props:{...props,children}}),Fragment:'fragment'},useState:v=>[v,()=>{}],
    podeSolicitarConclusao:()=>false,podeAprovarConclusao:()=>false,vePendenteAprovacao:()=>false,respMeta:()=>false,podeColaborarMeta:()=>colabora,
    normalizarEscolhaIcone:()=>'',sugerirIcone:()=>'',seloStatusMeta:()=>({chave:'andamento',cor:'#000',fundo:'#fff',rotulo:'Em andamento'}),textoAtraso:()=>'',diaCivilEvento:()=>'2026-11-30',
    AlertTriangle:vazio,AlertCircle:vazio,MoreHorizontal:vazio,Check:vazio,X:vazio,Reply:vazio,IconeEscolhido:vazio,ListTodo:vazio,MessageSquare:vazio,Paperclip:vazio,
    corSetor:()=>'#123',rotuloAssociacao:()=>'',dataBR:String};
  const compilado=transformSync(cartao,{loader:'jsx',jsx:'transform'}).code;
  return new Function('deps',`const {${Object.keys(deps)}}=deps;${compilado};return CartaoMeta;`)(deps);
}
const achar=(no,teste)=>{if(!no||typeof no!=='object')return null;if(teste(no))return no;for(const filho of [].concat(no.props?.children??[]).flat(Infinity)){const r=achar(filho,teste);if(r)return r;}return null;};
const botaoComentar=no=>achar(no,x=>x.props?.className==='meta-card-comentar');

test('cartão mostra Comentar a quem pode comentar e abre a meta na caixa de comentário',()=>{
  const CartaoMeta=montarCartao({colabora:true});const aberturas=[];
  const meta={id:'m1',titulo:'Meta fictícia',status:'Em andamento',comentarios:[{id:'c1'},{id:'c2'}],checklist:[],arquivos:[],responsaveis:[]};
  const botao=botaoComentar(CartaoMeta({db:{usuarios:[],setoresMeta:[]},m:meta,usuario:{id:'u1'},onAbrir:(m,o)=>aberturas.push([m.id,o]),compacto:true}));
  assert.ok(botao,'o atalho aparece também no cartão compacto');
  assert.equal(botao.props['aria-label'],'Comentar na meta Meta fictícia');
  assert.deepEqual(botao.props.children.slice(1),['Comentar',' (2)']);
  botao.props.onClick();
  assert.deepEqual(aberturas,[['m1',{comentar:true}]]);
});

test('quem não pode comentar não vê o atalho',()=>{
  const CartaoMeta=montarCartao({colabora:false});
  const meta={id:'m2',titulo:'Meta de outra equipe',status:'Em andamento',comentarios:[],checklist:[],arquivos:[],responsaveis:[]};
  assert.equal(botaoComentar(CartaoMeta({db:{usuarios:[],setoresMeta:[]},m:meta,usuario:{id:'u9'},onAbrir:()=>{}})),null);
});

test('meta aberta pelo Comentar leva o cursor à caixa de comentário; abrir pelo cartão não',()=>{
  assert.match(detalhe,/focarComentario = false \}\) \{/);
  assert.match(detalhe,/if \(!focarComentario\) return; const el = campoComentario\.current; el\?\.scrollIntoView\?\.\(\{ block: "center" \}\); el\?\.focus\?\.\(\);/);
  assert.match(detalhe,/<input ref=\{campoComentario\} className="inp" value=\{comentario\}/);
  assert.match(pagina,/const abrir = \(m, opcoes\) => \{ setFocoComentario\(!!opcoes\?\.comentar\); setDetalhe\(m\.id\); \};/);
  assert.match(pagina,/focarComentario=\{focoComentario\}/);
  assert.match(pagina,/onFechar=\{\(\) => \{ setDetalhe\(null\); setFocoComentario\(false\); \}\}/);
});
