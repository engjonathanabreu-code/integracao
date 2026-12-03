// PEND-28 (D6): bytes de arquivos de pedidos encerrados há 30 dias saem do
// diário; identidade, checksum, recibo e decisão ficam. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {novaFila,CONTA} from './apoio-sync-fila.js';
import {intencoesParaPodar} from '../src/poda-intencoes.js';
import {podarAparelho,esquecerPodas} from '../src/manutencao-aparelho.js';

const DIA=24*60*60*1000;
const foto=(fila,n,{valor='data:image/jpeg;base64,AAA'+n+'=',dependencias=[]}={})=>{
 const id='integracao-foto-v4-'+n;
 return fila.enfileirar({conta:CONTA,id:'pedido-'+n,unidade:'arquivo:'+id,recursos:['arquivo:'+id],modulo:'arquivos',operacoes:[],preparar:true,base:{},dependencias,
  intencao:{edicoes:[],arquivos:{[id]:{key:id,value:valor,version:'ver-'+n,expected:null}}}});
};
const encerrar=(f,id,em,estado='confirmado')=>f.editar(id,x=>{x.estado=estado;x.confirmadoEm=em;x.recibo={aliases:{}};x.preparado={sent:structuredClone(x.original.intencao.arquivos)};});

test('PEND-28: poda só pedidos encerrados há 30 dias que nenhum pedido vivo usa',async()=>{
 const f=novaFila({inicio:100*DIA}),{fila,relogio}=f;
 for(const n of ['a','b','c','e','g'])await foto(fila,n);
 encerrar(f,'pedido-a',relogio.agora-31*DIA);
 encerrar(f,'pedido-b',relogio.agora-10*DIA);
 encerrar(f,'pedido-c',relogio.agora-31*DIA);
 encerrar(f,'pedido-e',relogio.agora-31*DIA);
 // Pedido vivo com o mesmo arquivo de c, e pedido vivo que depende de e.
 await fila.enfileirar({conta:CONTA,id:'pedido-c-nova',unidade:'arquivo:integracao-foto-v4-c',recursos:['arquivo:integracao-foto-v4-c'],modulo:'arquivos',operacoes:[],preparar:true,base:{},
  intencao:{edicoes:[],arquivos:{'integracao-foto-v4-c':{key:'integracao-foto-v4-c',value:'nova',version:'ver-c-nova',expected:null}}}});
 f.editar('pedido-g',x=>{x.dependencias=['pedido-e'];});
 const antes=f.ler('pedido-a');
 assert.equal(await fila.podarBytesConfirmados(CONTA),1);
 const a=f.ler('pedido-a'),arq=a.original.intencao.arquivos['integracao-foto-v4-a'];
 assert.equal(Object.hasOwn(arq,'value'),false,'sem os bytes');
 assert.deepEqual(Object.keys(arq.podado).sort(),['em','hash','tamanho']);
 assert.equal(arq.podado.tamanho,new TextEncoder().encode('data:image/jpeg;base64,AAAa=').length);
 assert.equal(arq.key,'integracao-foto-v4-a');assert.equal(arq.version,'ver-a');
 assert.equal(a.checksum,antes.checksum,'checksum do pedido fica');
 assert.deepEqual(a.recibo,antes.recibo,'recibo fica');
 assert.equal(a.estado,'confirmado');
 assert.equal(Object.hasOwn(a.preparado.sent['integracao-foto-v4-a'],'value'),false);
 assert.equal(a.bytesPodadosEm,relogio.agora);
 for(const id of ['pedido-b','pedido-c','pedido-e','pedido-g'])assert.equal(typeof Object.values(f.ler(id).original.intencao.arquivos)[0].value,'string',id+' mantém os bytes');
 assert.equal(await fila.podarBytesConfirmados(CONTA),0,'repetir não muda nada');
 // A lista continua com todos os pedidos (apelidos e provas precisam deles).
 assert.equal((await fila.listar(CONTA)).length,6);
});

test('PEND-28: regra pura considera decisão e substituição como encerramento e ignora pedidos sem arquivo',()=>{
 const agora=100*DIA,velho=agora-40*DIA;
 const arq=(id,v='x')=>({original:{intencao:{arquivos:{[id]:{key:id,value:v,version:'1'}}}}});
 const itens=[
  {id:'1',estado:'dispensado',decisao:{em:velho},...arq('f1')},
  {id:'2',estado:'substituido',atualizadoEm:velho,...arq('f2')},
  {id:'3',estado:'confirmado',confirmadoEm:velho,original:{intencao:{arquivos:{}}}},
  {id:'4',estado:'confirmado',confirmadoEm:velho,...arq('f4',null)},
  {id:'5',estado:'bloqueado_conflito',atualizadoEm:velho,...arq('f5')},
  {id:'6',estado:'confirmado',...arq('f6')}];
 assert.deepEqual(intencoesParaPodar(itens,{agora}).map(i=>i.id),['1','2']);
});

test('PEND-28: a manutenção roda uma vez por conta e sessão e não falha a passagem',async()=>{
 esquecerPodas();
 let chamadas=0,fechou=0;
 const abrirFila=()=>({podarBytesConfirmados:async()=>{chamadas++;throw new Error('banco indisponível');},fechar:async()=>{fechou++;}});
 assert.deepEqual(await podarAparelho('conta',{abrirFila,podarArquivos:async()=>['h']}),{intencoes:0,arquivos:1});
 assert.equal(await podarAparelho('conta',{abrirFila,podarArquivos:async()=>[]}),null);
 assert.deepEqual([chamadas,fechou],[1,1]);
 esquecerPodas();
});
