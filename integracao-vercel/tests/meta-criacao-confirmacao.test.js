import test from 'node:test';
import {semanaAoSalvar} from '../src/metas-semana.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO,camposAlterados,resumoEdicaoMeta,devolutivaAoSalvar} from '../src/confirmacao-criacao-meta.js';
import {errosVisiveisMeta} from '../src/interface-regras.js';
import {diaCivilEvento} from '../src/calendario-ocorrencias.js';
import {confirmacaoDesmarcarDevolutiva,devolutivaRestaurada,aplicarDevolutivaEditada,descreverMudancasMeta,erroPrazoSemanaMeta,statusMetaBloqueadoNaEdicao,opcoesResponsaveisMeta} from '../src/metas-edicao.js';
import {checklistModeloMeta} from '../src/metas-checklist-modelo.js';
import {comAutoriaChecklist} from '../src/metas-checklist.js';
import {resumoAntesDeSalvarMeta} from '../src/metas-resumo-salvar.js';
import {declaracoes} from './helpers/fonte-src.mjs';
const source=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const code=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const compiled=transformSync(code,{loader:'jsx',jsx:'transform'}).code;
function harness({meta=null}={}){
 const states=[],refs=[];let si=0,ri=0,seq=0;
 const c={db:{metas:meta?[structuredClone(meta)]:[],usuarios:[],setoresMeta:[]},toasts:[],closed:0,requests:[],creations:0,retries:0,extras:[]};
 const wait=()=>new Promise((resolve,reject)=>c.requests.push({resolve,reject}));
 const mutar=()=>{throw Error('Produção não deve usar mutação otimista');};
 mutar.confirmado=(fn,acao,extra)=>{c.creations++;c.extras.push(extra);c.db=fn(structuredClone(c.db));return wait();};
 const empty=()=>null;
 const deps={errosVisiveisMeta,diaCivilEvento,confirmarSaidaEdicao:()=>true,criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO,camposAlterados,resumoEdicaoMeta,devolutivaAoSalvar,confirmacaoDesmarcarDevolutiva,devolutivaRestaurada,aplicarDevolutivaEditada,descreverMudancasMeta,erroPrazoSemanaMeta,comAutoriaChecklist,statusMetaBloqueadoNaEdicao,opcoesResponsaveisMeta,aprovaMetas:()=>true,EXTENSOES_ACEITAS:'.pdf,.jpg,.png',validarLoteDevolutiva:()=>'',MAX_ARQUIVO:25*1024*1024,AMBIENTE:{DEMO:false},React:{createElement:(type,props,...children)=>({type,props:{...props,children}}),Fragment:'fragment'},
 useState:initial=>{const n=si++;if(!(n in states)){states[n]=typeof initial==='function'?initial():initial;if(n===0)states[n]={...states[n],titulo:'Meta teste',responsaveis:['destinatario']};}return [states[n],v=>states[n]=typeof v==='function'?v(states[n]):v];},useRef:initial=>refs[ri++]??(refs[ri-1]={current:initial}),
 semanaISO:()=> '2026-11-16',semanaAoSalvar,prazoSugeridoMeta:()=>'2026-11-30',podeUsarAgentes:()=>false,uid:()=>String(++seq),dataBR:String,rotuloAssociacao:()=>'',registrarHistoricoMeta:()=>{},novaNotificacao:()=>{},
 Modal:empty,BuscaItem:empty,catalogoDevolutivas:()=>[],ORIGENS_DEVOLUTIVA:[],Plus:empty,Trash2:empty,Copy:empty,checklistModeloMeta,resumoAntesDeSalvarMeta,SeletorIcone:empty,sugerirIcone:()=>'',META_STATUS:[],ASSOC_TIPOS:[],setoresUnicos:()=>[]};
 const Component=new Function('deps',`const {${Object.keys(deps)}}=deps;${compiled};return ModalMetaERP;`)(deps);
 c.render=()=>{si=0;ri=0;return Component({db:c.db,meta,usuario:{id:'autor',nome:'Teste'},mutar,setToast:x=>c.toasts.push(x),onFechar:()=>c.closed++});};
 c.save=()=>c.render().props.rodape.props.children[1].props.onClick();
 c.estados=states;
 c.reject=()=>{const e=Error('Sem confirmação');e.retentarConfirmacao=()=>{c.retries++;return wait();};c.requests.shift().reject(e);};
 return c;
}
test('formulário real não anuncia sucesso nem fecha antes da confirmação; clique duplo cria uma vez',async()=>{
 const c=harness(),p=c.save();await c.save();await Promise.resolve();assert.equal(c.creations,1);assert.deepEqual(c.toasts,[]);assert.equal(c.closed,0);c.requests.shift().resolve();await p;assert.equal(c.closed,1);assert.match(c.toasts[0],/Gravação confirmada/);assert.equal(c.db.metas.length,1);
});
test('falha mantém formulário e retoma mesma intenção sem recriar meta',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();c.reject();await p;assert.equal(c.closed,0);assert.deepEqual(c.toasts,[]);const view=c.render();assert.equal(view.props.rodape.props.children[1].props.children[0],'Confirmar mesmo pedido');const again=c.save();await Promise.resolve();assert.equal(c.retries,1);assert.equal(c.creations,1);c.requests.shift().resolve();await again;assert.equal(c.db.metas.length,1);assert.equal(c.closed,1);
});
test('erro sem retomada não reaplica criação e continua visível',async()=>{
 let n=0;const error=Error('Sessão indisponível'),attempt=criarConfirmacaoMeta(()=>{n++;throw error;});await assert.rejects(attempt.executar(),/Sessão/);assert.equal(attempt.podeRetentar(),false);await assert.rejects(attempt.executar(),/Sessão/);assert.equal(n,1);
});
test('confirmação concorrente compartilha tentativa; confirmação concluída nunca reenvia',async()=>{
 let n=0,resolve;const attempt=criarConfirmacaoMeta(()=>{n++;return new Promise(r=>resolve=r);});const a=attempt.executar(),b=attempt.executar();assert.equal(a,b);await Promise.resolve();resolve();await a;await attempt.executar();assert.equal(n,1);
});
test('falha comprovadamente pré-envio permite reconectar e enviar uma única criação',async()=>{
 let calls=0,online=false,writes=0;const attempt=criarConfirmacaoMeta(()=>{calls++;if(!online)throw Object.assign(Error('Offline'),{code:'SEM_CONEXAO'});writes++;});await assert.rejects(attempt.executar(),/Offline/);assert.equal(attempt.naoEnviada(),true);assert.equal(attempt.podeRetentar(),true);online=true;await attempt.executar();assert.equal(calls,2);assert.equal(writes,1);
});
test('erro após envio com mesmo código usa somente callback de confirmação',async()=>{
 let creates=0,retries=0;const attempt=criarConfirmacaoMeta(()=>{creates++;throw Object.assign(Error('Offline depois'),{code:'SEM_CONEXAO',retentarConfirmacao:()=>{retries++;}});});await assert.rejects(attempt.executar());assert.equal(attempt.naoEnviada(),false);await attempt.executar();assert.equal(creates,1);assert.equal(retries,1);
});
test('formulário não pode ser fechado enquanto criação aguarda confirmação',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();const view=c.render();view.props.onFechar();assert.equal(c.closed,0);assert.equal(view.props.rodape.props.children[0].props.disabled,true);c.requests.shift().resolve();await p;assert.equal(c.closed,1);
});

test('ponte real sem sessão pronta identifica falha pré-envio e permite tentar após conexão',async()=>{
 const start=source.indexOf('  mutar.confirmado = (fn,acao,extra={},opcoes) => {');
 const end=source.indexOf('\n  };',start)+5;
 assert.ok(start>0&&end>start);
 let ready=false,writes=0;const mutar={};
 const compartilhado={ready:()=>ready,mutateConfirmed:async()=>{writes++;}};
 new Function('mutar','AMBIENTE','compartilhado','entrada',source.slice(start,end))(mutar,{DEMO:false},compartilhado,()=>({}));
 const attempt=criarConfirmacaoMeta(()=>mutar.confirmado(()=>{},'Meta criada'));
 await assert.rejects(attempt.executar(),{code:'SESSAO_ENCERRADA'});
 assert.equal(writes,0);assert.equal(attempt.naoEnviada(),true);assert.equal(attempt.podeRetentar(),true);
 ready=true;await attempt.executar();assert.equal(writes,1);
});

test('C6: timeout em segundo plano fecha sem erro, sem "Gravação confirmada" e sem nova criação',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();
 const e=Object.assign(Error(MENSAGEM_SEGUNDO_PLANO),{code:'CONFIRMACAO_SEGUNDO_PLANO',segundoPlano:true,retentarConfirmacao:()=>{c.retries++;return new Promise(()=>{});}});
 c.requests.shift().reject(e);await p;
 assert.equal(c.closed,1);assert.deepEqual(c.toasts,[MENSAGEM_SEGUNDO_PLANO]);assert.doesNotMatch(c.toasts.join(' '),/Gravação confirmada/);
 assert.equal(c.creations,1);assert.equal(c.db.metas.length,1);
});
test('C6: idOperacao e id da meta nova são gerados ao abrir e reutilizados na nova tentativa',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();
 const id=c.extras[0]?.id,metaId=c.db.metas[0].id;assert.ok(id,'a criação leva o idOperacao do formulário');
 c.reject();await p;
 // Nova renderização do mesmo formulário mantém as mesmas identidades.
 c.render();assert.equal(c.db.metas[0].id,metaId);assert.equal(c.extras.length,1);
});
test('C6: camposAlterados compara com os valores de abertura do formulário',()=>{
 assert.deepEqual(camposAlterados({titulo:'a',status:'x',responsaveis:['u']},{titulo:'a',status:'y',responsaveis:['u']}),{status:true});
 assert.deepEqual(camposAlterados({devolutiva:null},{devolutiva:null}),{});
 assert.equal(emSegundoPlano({code:'CONFIRMACAO_TIMEOUT'}),false);
});

const acharTipo=(no,tipo)=>{if(!no||typeof no!=='object')return null;if(Array.isArray(no)){for(const x of no){const r=acharTipo(x,tipo);if(r)return r;}return null;}if(no.type===tipo)return no;return acharTipo(no.props?.children,tipo)||acharTipo(no.props?.rodape,tipo);};
test('COD-M4: falha antes do envio libera o formulário e a nova tentativa usa o que está na tela',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();
 const metaId=c.db.metas[0].id;
 c.requests.shift().reject(Object.assign(Error('Offline'),{code:'SEM_CONEXAO'}));await p;
 assert.equal(c.closed,0);
 const view=c.render();
 assert.equal(acharTipo(view,'fieldset').props.disabled,false,'campos voltam a ser editáveis');
 assert.equal(view.props.rodape.props.children[1].props.children[0],'Salvar');
 c.estados[0]={...c.estados[0],titulo:'Meta corrigida'};
 c.db={...c.db,metas:[]};
 const again=c.save();await Promise.resolve();
 assert.equal(c.creations,2);assert.equal(c.db.metas[0].titulo,'Meta corrigida');assert.equal(c.db.metas[0].id,metaId,'mesma meta, sem duplicar');
 c.requests.shift().resolve();await again;assert.equal(c.closed,1);
});
test('COD-M4: falha depois do envio continua travada no mesmo pedido',async()=>{
 const c=harness(),p=c.save();await Promise.resolve();c.reject();await p;
 const view=c.render();assert.equal(acharTipo(view,'fieldset').props.disabled,true);
});

const metaNucleo=()=>({id:'m1',titulo:'Meta teste',observacoes:'',semana_inicio:'2026-11-16',prazo:'2026-11-30',status:'Em andamento',setor:'',associacao_tipo:'nucleo',associacao_id:'n1',nucleos:['n1'],responsaveis:['destinatario'],icone:'',checklist:[],historico:[],arquivos:[],devolutiva:null});
test('COD-M8: meta que deixa de ser do núcleo some da lista de núcleos',async()=>{
 const c=harness({meta:metaNucleo()});c.render();
 c.estados[0]={...c.estados[0],associacao_tipo:'avulsa',associacao_id:''};
 const p=c.save();await Promise.resolve();c.requests.shift().resolve();await p;
 assert.equal(c.db.metas[0].associacao_tipo,'avulsa');assert.deepEqual(c.db.metas[0].nucleos,[]);
});
test('COD-M8: trocar de núcleo deixa só o núcleo novo',async()=>{
 const c=harness({meta:metaNucleo()});c.render();
 c.estados[0]={...c.estados[0],associacao_id:'n2'};
 const p=c.save();await Promise.resolve();c.requests.shift().resolve();await p;
 assert.deepEqual(c.db.metas[0].nucleos,['n2']);
});

test('COD-M9: editar o prazo da devolutiva não apaga a análise gravada por outra pessoa',async()=>{
 const aberta={...metaNucleo(),prazo:'2026-12-10',devolutiva:{origem:'Prefeitura',chegada:'2026-11-20',prazo:'2026-12-10',textoOriginal:'Ofício'}};
 const c=harness({meta:aberta});
 // Enquanto o formulário estava aberto, outra pessoa gravou a análise da IA.
 c.db.metas[0].devolutiva.analiseIA={etapa1:{resumo:'Análise da colega'},etapa2:null};
 c.render();
 c.estados[0]={...c.estados[0],prazoDev:'2026-12-15'};
 const p=c.save();await Promise.resolve();c.requests.shift().resolve();await p;
 const dev=c.db.metas[0].devolutiva;
 assert.equal(dev.prazo,'2026-12-15');assert.equal(c.db.metas[0].prazo,'2026-12-15');
 assert.deepEqual(dev.analiseIA,{etapa1:{resumo:'Análise da colega'},etapa2:null});
 assert.equal(dev.textoOriginal,'Ofício');
});
test('COD-M9: devolutivaAoSalvar aplica só os subcampos alterados',()=>{
 const inicial={origem:'Prefeitura',chegada:'2026-11-20',prazo:'2026-12-10'};
 assert.deepEqual(devolutivaAoSalvar({...inicial,analiseIA:{x:1},prazo:'2026-12-11'},inicial,{...inicial,origem:'Cartório'}),{origem:'Cartório',chegada:'2026-11-20',prazo:'2026-12-11',analiseIA:{x:1}});
 assert.equal(devolutivaAoSalvar({a:1},inicial,null),null,'desligar a devolutiva grava o bloco vazio');
 assert.deepEqual(devolutivaAoSalvar(null,null,{origem:'Prefeitura'}),{origem:'Prefeitura'});
});
