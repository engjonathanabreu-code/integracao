import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// COD-C6 / SYNC-C5: nenhum aviso de salvo antes da confirmação do servidor.
import {declaracoes} from './helpers/fonte-src.mjs';
const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const corte=(ini,fim)=>{const a=fonte.indexOf(ini);assert.ok(a>0,ini);return fonte.slice(a,fonte.indexOf(fim,a+ini.length));};

test('situação do morador: modal fica aberto e o aviso só vem com a gravação confirmada',()=>{
 const trecho=corte('  const salvarSituacao = (situacao, motivo) => {','  const irComCuidado = ir;');
 const chamadas=[],avisos=[];let modal='situacao';
 const ctx=vm.createContext({p:{id:'p1',codigo:'ITA01_001',situacao:'Ativo',remessaId:'r',municipioId:'m',nucleoId:''},
  envioSituacao:{executar:(...a)=>chamadas.push(a)},setModal:v=>{modal=v;},setToast:t=>avisos.push(t),mutar:()=>{throw Error('sem gravação otimista');},AMBIENTE:{DEMO:false}});
 vm.runInContext(`${trecho};this.salvar=salvarSituacao;`,ctx);
 ctx.salvar('Inativo','Mudou de cidade há meses');
 assert.equal(chamadas.length,1);assert.deepEqual(avisos,[]);assert.equal(modal,'situacao','continua aberto até confirmar');
 const [fn,acao,,mensagem,aoConfirmar]=chamadas[0];
 const d={processos:[{id:'p1',situacao:'Ativo'}]};fn(d);
 assert.equal(d.processos[0].situacao,'Inativo');assert.equal(acao,'Situação do morador: Inativo');
 assert.match(mensagem,/ITA01_001 agora está inativo\. Gravação confirmada\./);
 aoConfirmar();assert.equal(modal,null);
 assert.match(fonte,/<ModalSituacao p=\{p\} envio=\{envioSituacao\}/);
 const modalSituacao=corte('function ModalSituacao(','\n}\n');
 assert.match(modalSituacao,/disabled=\{!valido \|\| !!envio\?\.bloqueada\}/);assert.match(modalSituacao,/<EstadoConfirmacaoEdicao envio=\{envio\} \/>/);
});

test('forma de pagamento do núcleo e do morador gravam com confirmação',()=>{
 const nucleo=corte('function AbaComercialNucleo(','\n}\n'),cliente=declaracoes('AbaComercialCliente.jsx','AbaComercialCliente');
 assert.match(nucleo,/const envio = useConfirmacaoEdicao\(mutar, setToast\);/);
 assert.match(nucleo,/envio\.executar\([^]*?"Forma de venda do núcleo definida"[^]*?"Forma de venda salva\. Gravação confirmada\. Os contratos passam a sair com ela\."\)/);
 assert.match(nucleo,/<EstadoConfirmacaoEdicao envio=\{envio\} \/>/);
 assert.doesNotMatch(nucleo,/setToast\("Forma de venda salva/);
 assert.match(cliente,/const envioForma = useConfirmacaoEdicao\(mutar, setToast\);/);
 assert.match(cliente,/envioForma\.executar\([^]*?"Forma de pagamento do morador alterada"[^]*?"Forma de pagamento salva\. Gravação confirmada\. O contrato já sai com ela\."\)/);
 assert.match(cliente,/<EstadoConfirmacaoEdicao envio=\{envioForma\} \/>/);
 assert.doesNotMatch(cliente,/setToast\("Forma de pagamento salva/);
});

test('o aviso de confirmação só aparece depois que a gravação é confirmada',async()=>{
 const hook=corte('function useConfirmacaoEdicao(','\nfunction EstadoConfirmacaoEdicao(');
 const {criarConfirmacaoMeta}=await import('../src/confirmacao-criacao-meta.js');
 const refs=[],estados=[];let ri=0,si=0,confirmar;
 const avisos=[],fechou=[];
 const ctx=vm.createContext({criarConfirmacaoMeta,AMBIENTE:{DEMO:false},confirmarSaidaEdicao:()=>true,
  useRef:v=>refs[ri++]??(refs[ri-1]={current:v}),useState:v=>{const n=si++;if(!(n in estados))estados[n]=v;return [estados[n],x=>{estados[n]=x;}];}});
 vm.runInContext(`${hook};this.hook=useConfirmacaoEdicao;`,ctx);
 const mutar=()=>{throw Error('sem gravação otimista');};mutar.confirmado=()=>new Promise(r=>{confirmar=r;});
 const envio=ctx.hook(mutar,t=>avisos.push(t));
 const p=envio.executar(d=>d,'Forma de pagamento do morador alterada',{},'Forma de pagamento salva. Gravação confirmada.',()=>fechou.push(1));
 await Promise.resolve();await Promise.resolve();
 assert.deepEqual(avisos,[]);assert.deepEqual(fechou,[]);
 confirmar();await p;
 assert.deepEqual(avisos,['Forma de pagamento salva. Gravação confirmada.']);assert.deepEqual(fechou,[1]);
});

test('COD-C6: segundo Salvar com o primeiro em segundo plano avisa e não some calado',async()=>{
 const hook=corte('const AVISO_TENTATIVA_PENDENTE','\nfunction EstadoConfirmacaoEdicao(');
 const {criarConfirmacaoMeta}=await import('../src/confirmacao-criacao-meta.js');
 const refs=[],estados=[];let ri=0,si=0;
 const avisos=[],chamadas=[];
 const ctx=vm.createContext({criarConfirmacaoMeta,AMBIENTE:{DEMO:false},confirmarSaidaEdicao:()=>true,
  useRef:v=>{const n=ri++;if(!(n in refs))refs[n]={current:v};return refs[n];},useState:v=>{const n=si++;if(!(n in estados))estados[n]=v;return [estados[n],x=>{estados[n]=x;}];}});
 vm.runInContext(`${hook};this.hook=useConfirmacaoEdicao;`,ctx);
 const render=()=>{ri=0;si=0;return ctx.hook(mutar,t=>avisos.push(t));};
 const mutar=()=>{throw Error('sem gravação otimista');};
 mutar.confirmado=(fn,acao,dados)=>{chamadas.push(dados);return Promise.reject(Object.assign(Error('Enviando em segundo plano — você pode continuar; avisaremos se precisar de revisão.'),{code:'CONFIRMACAO_SEGUNDO_PLANO',segundoPlano:true,retentarConfirmacao:()=>Promise.resolve()}));};
 await render().executar(d=>d,'Forma de pagamento do morador alterada',{valorParcela:'100'},'Forma de pagamento salva.');
 const envio=render();
 assert.equal(envio.estado.fase,'pendente');assert.equal(envio.bloqueada,true,'o formulário recebe o bloqueio');
 const r=envio.executar(d=>d,'Forma de pagamento do morador alterada',{valorParcela:'150'},'Forma de pagamento salva.');
 assert.equal(r,undefined);assert.equal(chamadas.length,1);
 assert.equal(avisos.length,1,'o segundo salvamento avisa em vez de sumir calado');
 assert.match(avisos[0],/aguarda confirmação/);
 const forma=corte('function FormaDeVenda(','\n}\n');
 assert.match(forma,/disabled=\{!sujo \|\| bloqueada\}/);
 assert.match(forma,/bloqueada && sujo && <p/);
 const nucleo=corte('function AbaComercialNucleo(','\n}\n'),cliente=declaracoes('AbaComercialCliente.jsx','AbaComercialCliente');
 assert.match(nucleo,/<FormaDeVenda[^>]*bloqueada=\{envio\.bloqueada\}/);
 assert.match(cliente,/<FormaDeVenda[^>]*bloqueada=\{envioForma\.bloqueada\}/);
});
