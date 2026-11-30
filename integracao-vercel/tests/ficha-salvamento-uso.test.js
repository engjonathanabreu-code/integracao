import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {secoesAlteradas,textoBarraCadastro,textoCadastroSalvo} from '../src/ficha-salvamento.js';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');

test('USO-C2: a barra diz em quais seções estão as alterações e que um único Salvar grava todas',()=>{
 assert.deepEqual(secoesAlteradas(['requerente.nome','codigo','social.modalidade','requerente.cpf','nucleoId','imovel.area']),['Requerente','Social e modalidade','Imóvel']);
 assert.deepEqual(secoesAlteradas(['ocupantes.0.pessoa.nome','extras.cp_familia','desconhecido']),['Ocupantes','Campos adicionais','Outros dados']);
 assert.equal(textoBarraCadastro(['social.modalidade']),'1 alteração não salva em Social e modalidade. Um único Salvar grava todas as seções.');
 assert.equal(textoBarraCadastro(['requerente.nome','endereco.cep','social.rendaFamiliar']),'3 alterações não salvas em Requerente, Endereço de residência e Social e modalidade. Um único Salvar grava todas as seções.');
 assert.equal(textoBarraCadastro([]),'0 alterações não salvas no cadastro');
 assert.match(ficha,/: textoBarraCadastro\(alterados\)\}<\/span>/,'a barra usa o texto por seção');
});

test('USO-C2: depois de salvar, a confirmação fica visível na ficha até a próxima alteração',()=>{
 assert.equal(textoCadastroSalvo({data:'2026-11-29T17:32:00.000Z'}),'Todas as seções salvas às 14:32. Gravação confirmada.');
 assert.equal(textoCadastroSalvo({data:'2026-11-29T17:32:00.000Z',automatico:true}),'Salvo automaticamente às 14:32. Gravação confirmada.');
 assert.equal(textoCadastroSalvo(null),'');
 const sucesso=ficha.slice(ficha.indexOf('await tentativaCadastro.current.executar();'),ficha.indexOf('} catch (e) {',ficha.indexOf('await tentativaCadastro.current.executar();')));
 assert.match(sucesso,/setSalvoEm\(/,'só a gravação confirmada registra o horário');
 assert.match(ficha,/aba === "cadastro" && !sujo && !tentativaCadastro\.current && salvoEm && <div className="tag tag-ok" role="status"/,'a confirmação some quando há nova alteração ou pedido pendente');
});

import vm from 'node:vm';
import {conciliarEdicoes} from '../src/concorrencia.js';
import {criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO} from '../src/confirmacao-criacao-meta.js';
import {avisoErrosCadastro} from '../src/interface-regras.js';
import {podeSalvarSozinho,rascunhoAposSalvar,ESPERA_SALVAMENTO_AUTOMATICO_MS} from '../src/ficha-salvamento.js';
import {errosDigitacaoFicha} from '../src/ficha-validacao.js';
import {alteracoesFicha,caminhoPlano,ROTULO_CODIGO_HISTORICO} from '../src/ficha-historico.js';
import {resumoSugestoesIA,contagemSugestoesIA} from '../src/documentos-ia-registro.js';
import {declaracoes} from './helpers/fonte-src.mjs';

test('USO-C1: salvamento automático só parte com alteração, sem pedido aberto e sem repetir rascunho recusado',()=>{
 const ok={ligado:true,sujo:true,pendente:false,enviando:false,recusado:'',assinatura:'{"a":1}'};
 assert.equal(podeSalvarSozinho(ok),true);
 for(const mud of [{ligado:false},{sujo:false},{pendente:true},{enviando:true},{recusado:'{"a":1}'}])assert.equal(podeSalvarSozinho({...ok,...mud}),false,JSON.stringify(mud));
 assert.equal(podeSalvarSozinho({...ok,recusado:'{"a":0}'}),true,'depois de corrigir, volta a salvar');
 assert.ok(ESPERA_SALVAMENTO_AUTOMATICO_MS>=3000,'espera uma pausa real na digitação');
});

test('USO-C1: o que foi digitado durante a confirmação continua no rascunho, sobre o que foi salvo',()=>{
 const enviado={requerente:{nome:'Ana',profissao:''},social:{modalidade:''}};
 const salvo={requerente:{nome:'Ana',profissao:''},social:{modalidade:'REURB-S'}};// outra pessoa mudou a modalidade
 assert.equal(rascunhoAposSalvar(enviado,structuredClone(enviado),salvo),salvo,'sem digitação nova, o rascunho é o salvo');
 const atual={requerente:{nome:'Ana',profissao:'Pedreiro'},social:{modalidade:''}};
 assert.deepEqual(rascunhoAposSalvar(enviado,atual,salvo),{requerente:{nome:'Ana',profissao:'Pedreiro'},social:{modalidade:'REURB-S'}});
 assert.equal(rascunhoAposSalvar(null,atual,salvo),salvo);
 assert.equal(rascunhoAposSalvar(enviado,atual,null),atual);
});

const inicioSalvar=ficha.indexOf('  const confirmarCadastro = async () => {');
const trechoSalvar=ficha.slice(inicioSalvar,ficha.indexOf('  const aplicarIA =',inicioSalvar));
function cenario(cpf){
 const p={id:'a',codigo:'ITA01_212',municipioId:'m',remessaId:'r',nucleoId:'',requerente:{nome:'Ana',cpf:'',statusCRM:''},conjuge:{},corequerentes:[],ocupantes:[],endereco:{},enderecoImovel:{},extras:{}};
 const SECOES=['requerente','conjuge','corequerentes','ocupantes','endereco','enderecoImovel','remessaId','nucleoId','extras'];
 const extrair=x=>Object.fromEntries(SECOES.map(k=>[k,structuredClone(x[k])]));
 const rascunho={...extrair(p),codigo:p.codigo,requerente:{...p.requerente,cpf}};
 const db={processos:[p]};let gravacoes=0;const toasts=[],estados={salvo:null,espera:'',rascunho:null};
 const mutar=()=>{throw Error('gravação sem confirmação');};
 mutar.confirmado=fn=>{gravacoes++;fn(db);return Promise.resolve();};
 const ctx=vm.createContext({
  fichaAtual:{current:p},baseFormulario:{current:{...extrair(p),codigo:p.codigo}},extrair,conciliarEdicoes,rascunhoAposSalvar,
  tentativaCadastro:{current:null},enviandoCadastro:{current:false},salvandoAuto:{current:false},rascunhoEnviado:{current:null},rascunhoAtual:{current:rascunho},recusaAuto:{current:''},
  setConfirmandoCadastro:()=>{},setErroCadastro:()=>{},setFaltandoCadastro:()=>{},avisoErrosCadastro,setIaPaths:()=>{},
  setSalvoEm:v=>{estados.salvo=v;},setEsperaAuto:v=>{estados.espera=v;},setRascunho:f=>{estados.rascunho=typeof f==='function'?f(rascunho):f;},
  recusarAuto:m=>{ctx.recusaAuto.current=JSON.stringify(rascunho);estados.espera=m;},
  criarConfirmacaoMeta,emSegundoPlano,MENSAGEM_SEGUNDO_PLANO,AMBIENTE:{DEMO:false},mutar,p,rascunho,db,perm:{cadastro:true},cancelado:false,
  erroCodigoMorador:()=>'',resolverCodigoMorador:()=>null,exigeDocumentoCRM:()=>false,ehPJ:()=>false,cpfDispensado:()=>false,cpfValido:c=>c==='529.982.247-25',cnpjValido:()=>true,
  so:s=>String(s||'').replace(/\D/g,''),remessaDe:()=>({id:'r',municipioId:'m'}),nucleoDe:()=>null,nomeRemessa:()=>'',
  alterados:['requerente.cpf'],defs:[],CONFRONTANTES:[],iaPaths:[],rotuloCaminho:k=>k,SECOES,atualizarQualificacao:q=>q.qualificacao,usuario:{nome:'Teste'},
  setToast:t=>toasts.push(t),aba:'cadastro',observacaoPendente:false,setAba:()=>{},irAoPrimeiroErro:()=>{},setTimeout:()=>{},
  // Integração onda 2: conferências e histórico da ficha (EDI-C5 a C8) e sugestões da IA (IA-C4).
  errosDigitacaoFicha,alteracoesFicha,caminhoPlano,ROTULO_CODIGO_HISTORICO,planoSalvo:{},planoAtual:{},escolhasCadastro:{current:{}},setConflitosCadastro:()=>{},
  documentoConfirmado:{current:''},conferindoDocumento:{current:false},procurarDocumentoRepetido:async()=>[],conferindoCodigo:{current:false},procurarCodigoRepetido:()=>null,mensagemCodigoRepetido:()=>'',confirmacaoDocumentoRepetido:()=>null,ondeCadastro:()=>'',setModal:()=>{},
  iaSugestoes:{current:{}},resumoSugestoesIA,contagemSugestoesIA,getPath:(o,k)=>k.split('.').reduce((a,x)=>a?.[x],o),
 });
 return {ctx,estados,toasts,gravacoes:()=>gravacoes,p,rodar:arg=>vm.runInContext(`(()=>{${trechoSalvar}return salvar(${arg});})()`,ctx)};
}
test('USO-C1: salvamento automático com dado inválido não grava, não mostra erro de campo e espera a correção',async()=>{
 const c=cenario('111.111.111-11');
 await c.rodar('{automatico:true}');
 assert.equal(c.gravacoes(),0);
 assert.match(c.estados.espera,/Corrija antes de salvar: CPF do requerente/);
 assert.ok(c.ctx.recusaAuto.current,'o mesmo rascunho não é tentado de novo');
 assert.deepEqual(c.toasts,[]);
});
test('USO-C1: salvamento automático válido usa a mesma gravação confirmada, sem aviso solto, e registra o horário',async()=>{
 const c=cenario('529.982.247-25');
 await c.rodar('{automatico:true}');
 assert.equal(c.gravacoes(),1);
 assert.equal(c.p.requerente.cpf,'529.982.247-25');
 assert.equal(c.estados.salvo.automatico,true);
 assert.deepEqual(c.toasts,[],'o salvamento automático não abre um aviso a cada pausa');
 assert.equal(c.ctx.tentativaCadastro.current,null);
 const m=cenario('529.982.247-25');
 await m.rodar('');
 assert.equal(m.gravacoes(),1);assert.equal(m.estados.salvo.automatico,false);assert.match(m.toasts[0],/Gravação confirmada/);
});
test('USO-C1: só o cliente recém-cadastrado abre em continuar preenchendo, e a ficha segue editável durante o envio automático',()=>{
 const salvarMorador=fonte.slice(fonte.indexOf('  const salvarMorador = (municipio) =>'),fonte.indexOf('  const adicionarUnidade'));
 assert.match(salvarMorador,/ir\(\{ pag: "processo", id: np\.id, continuar: true \}\)/);
 assert.match(fonte,/<PaginaProcesso [^\n]*continuarPreenchendo=\{!!rota\.continuar\}/);
 assert.match(ficha,/useState\(!!continuarPreenchendo\)/);
 assert.match(ficha,/<fieldset disabled=\{confirmandoCadastro \? !salvandoAuto\.current : !!tentativaCadastro\.current\}/);
 assert.match(ficha,/Salvar só quando eu pedir/);
 assert.match(ficha,/salvarAutoRef\.current = \(\) => \{\n    if \(!podeSalvarSozinho\(/);
 assert.match(ficha,/if \(alterados\.some\(\(k\) => iaPaths\.includes\(k\)\)\) return recusarAuto\(/,'sugestão da IA não é gravada sem revisão');
});
