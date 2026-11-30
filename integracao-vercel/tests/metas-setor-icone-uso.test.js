import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {semanaAoSalvar} from '../src/metas-semana.js';
import {criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO,camposAlterados,resumoEdicaoMeta,devolutivaAoSalvar} from '../src/confirmacao-criacao-meta.js';
import {errosVisiveisMeta,CAMPO_DO_ERRO_META} from '../src/interface-regras.js';
import {diaCivilEvento} from '../src/calendario-ocorrencias.js';
import {confirmacaoDesmarcarDevolutiva,devolutivaRestaurada,aplicarDevolutivaEditada,descreverMudancasMeta,erroPrazoSemanaMeta,statusMetaBloqueadoNaEdicao,opcoesResponsaveisMeta} from '../src/metas-edicao.js';
import {comAutoriaChecklist} from '../src/metas-checklist.js';
import {checklistModeloMeta} from '../src/metas-checklist-modelo.js';
import {resumoAntesDeSalvarMeta} from '../src/metas-resumo-salvar.js';
import {setoresUnicos} from '../src/metas-organizacao.js';
import {errosConversaoPlano} from '../src/planejamento-metas.js';
import {declaracoes} from './helpers/fonte-src.mjs';

// USO-M10: 16 metas estavam sem setor e nenhuma das 180 escolheu ícone.
// O formulário rola até o primeiro erro depois de tentar salvar.
globalThis.document??={querySelector:()=>null};
const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const trecho=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const compilado=transformSync(trecho,{loader:'jsx',jsx:'transform'}).code;

function formulario({setoresMeta,setor=''}){
  const estados=[],refs=[];let si=0,ri=0,seq=0;
  const c={db:{metas:[],usuarios:[],setoresMeta},criacoes:0,pedidos:[]};
  const mutar=()=>{throw Error('Produção não deve usar mutação otimista');};
  mutar.confirmado=(fn)=>{c.criacoes++;c.db=fn(structuredClone(c.db));return new Promise(r=>c.pedidos.push(r));};
  const vazio=()=>null;
  const deps={errosVisiveisMeta,diaCivilEvento,confirmarSaidaEdicao:()=>true,criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO,camposAlterados,resumoEdicaoMeta,devolutivaAoSalvar,confirmacaoDesmarcarDevolutiva,devolutivaRestaurada,aplicarDevolutivaEditada,descreverMudancasMeta,erroPrazoSemanaMeta,comAutoriaChecklist,statusMetaBloqueadoNaEdicao,opcoesResponsaveisMeta,aprovaMetas:()=>true,AMBIENTE:{DEMO:false},React:{createElement:(type,props,...children)=>({type,props:{...props,children}}),Fragment:'fragment'},
    useState:inicial=>{const n=si++;if(!(n in estados)){estados[n]=typeof inicial==='function'?inicial():inicial;if(n===0)estados[n]={...estados[n],titulo:'Meta fictícia de setor',responsaveis:['destinatario'],setor};}return [estados[n],v=>estados[n]=typeof v==='function'?v(estados[n]):v];},
    useRef:inicial=>refs[ri++]??(refs[ri-1]={current:inicial}),
    semanaISO:()=>'2026-11-30',semanaAoSalvar,prazoSugeridoMeta:()=>'2026-12-14',podeUsarAgentes:()=>false,uid:()=>String(++seq),dataBR:String,rotuloAssociacao:()=>'',registrarHistoricoMeta:()=>{},novaNotificacao:()=>{},
    Modal:vazio,BuscaItem:vazio,catalogoDevolutivas:()=>[],ORIGENS_DEVOLUTIVA:[],Plus:vazio,Trash2:vazio,Copy:vazio,checklistModeloMeta,resumoAntesDeSalvarMeta,SeletorIcone:vazio,sugerirIcone:()=>'',META_STATUS:[],ASSOC_TIPOS:[],setoresUnicos};
  const Componente=new Function('deps',`const {${Object.keys(deps)}}=deps;${compilado};return ModalMetaERP;`)(deps);
  c.render=()=>{si=0;ri=0;return Componente({db:c.db,meta:null,usuario:{id:'autor',nome:'Teste'},mutar,setToast:()=>{},onFechar:()=>{}});};
  c.salvar=()=>c.render().props.rodape.props.children[1].props.onClick();
  return c;
}

test('erro de setor aparece junto do campo Setor',()=>{
  assert.equal(CAMPO_DO_ERRO_META['Selecione o setor da meta'],'setor');
  assert.deepEqual(errosVisiveisMeta(['Selecione o setor da meta'],{},true),{setor:'Selecione o setor da meta.'});
  assert.deepEqual(errosVisiveisMeta(['Selecione o setor da meta'],{},false),{});
});

test('nova meta sem setor não é gravada quando há setores cadastrados',async()=>{
  const c=formulario({setoresMeta:[{id:'s1',nome:'Topografia',ativo:true}]});
  await c.salvar();
  assert.equal(c.criacoes,0,'nada é enviado sem setor');
  const pronto=formulario({setoresMeta:[{id:'s1',nome:'Topografia',ativo:true}],setor:'Topografia'});
  const envio=pronto.salvar();await Promise.resolve();
  assert.equal(pronto.criacoes,1);assert.equal(pronto.db.metas[0].setor,'Topografia');
  pronto.pedidos.shift()();await envio;
});

test('sem setor cadastrado (ou só inativos) a meta continua podendo ficar sem setor',async()=>{
  for(const setoresMeta of [[],[{id:'s9',nome:'Antigo',ativo:false}]]){
    const c=formulario({setoresMeta});const envio=c.salvar();await Promise.resolve();
    assert.equal(c.criacoes,1);c.pedidos.shift()();await envio;
  }
});

test('plano só vira meta com setor quando há setores cadastrados',()=>{
  const setores=[{id:'s1',nome:'Topografia'}];
  assert.deepEqual(errosConversaoPlano({responsaveis:['u1'],setor:''},setores),['Escolha o setor antes de converter em meta.']);
  assert.deepEqual(errosConversaoPlano({responsaveis:['u1'],setor:'Topografia'},setores),[]);
  assert.deepEqual(errosConversaoPlano({responsaveis:['u1'],setor:''},[]),[]);
});

test('escolha de ícone fica recolhida no formulário de meta e abre se a meta já tem ícone',()=>{
  assert.match(trecho,/<details style=\{\{ marginTop: 14 \}\} open=\{camposIniciais\.current\.icone \? true : undefined\}><summary[^>]*>Ícone do card \(opcional\)<\/summary><SeletorIcone/);
});
