// SYNC-M3: o anexo da meta anda sozinho na fila; comentários e checklist da
// mesma meta não esperam por ele. Dados fictícios; nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {intencaoSoDeAnexoMeta,recursosAnexosMetas,recursosComAnexosMetas,recursoAnexoMeta,anexoMetaPendente} from '../src/anexos-metas-fila.js';
import {extrairIntencao,recursosIntencao} from '../src/intencoes-edicao.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {CONTA,novaFila} from './apoio-sync-fila.js';

const meta=(extra={})=>({id:'m1',titulo:'Meta fictícia',status:'Em andamento',checklist:[{id:'c1',titulo:'Item',concluido:false}],comentarios:[],historico:[{id:'h0',acao:'Criada',descricao:'',autor:'Pessoa',data:'2026-11-01T10:00:00.000Z'}],arquivos:[{id:'ar0',nome:'antigo.pdf',chave:'erp-storage|documentos|x/antigo.pdf'}],...extra});
const anexo={id:'ar1',nome:'novo.pdf',tipo:'application/pdf',tamanho:10,chave:'integracao-meta-arq-v1-k1',por:'Pessoa',data:'2026-11-30T10:00:00.000Z'};
const hist=(id,acao)=>({id,acao,descricao:'',autor:'Pessoa',autorId:'u1',data:'2026-11-30T10:00:00.000Z'});
const aud=id=>({id,acao:'Meta',usuarioId:'u1',usuario:'Pessoa',data:'2026-11-30T10:00:00.000Z'});
const db=(m,auditoria=[])=>({metas:[m],auditoria});
const comAnexo=m=>({...m,arquivos:[...m.arquivos,anexo],historico:[hist('h-ar1','Arquivo enviado'),...m.historico]});

test('só o acréscimo de anexo pendente (com o histórico) separa a intenção',()=>{
 const m=meta();
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao(db(m),db(comAnexo(m),[aud('a1')]))),true);
 // Dado da meta junto com o anexo: continua na ordem da meta.
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao(db(m),db({...comAnexo(m),titulo:'Outro'}))),false);
 // Anexo já gravado no servidor não é pendente.
 assert.equal(anexoMetaPendente(m.arquivos[0]),false);
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao(db({...m,arquivos:[]}),db(m))),false);
 // Criação da meta com anexo não é separada.
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao({metas:[]},db(comAnexo(m)))),false);
 // Outra coleção na mesma intenção.
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao({...db(m),notificacoes:[]},{...db(comAnexo(m)),notificacoes:[{id:'n1',titulo:'x'}]})),false);
 // Histórico alterado (não só acrescentado).
 assert.equal(intencaoSoDeAnexoMeta(extrairIntencao(db(m),db({...comAnexo(m),historico:[hist('h-ar1','Arquivo enviado')]}))),false);
});

test('remoção ou citação do anexo pendente recebe o recurso do anexo; comentário não',()=>{
 const m=comAnexo(meta()),r=recursoAnexoMeta('m1','ar1');
 assert.deepEqual(recursosAnexosMetas(extrairIntencao(db(meta()),db(m))),[r]);
 assert.deepEqual(recursosAnexosMetas(extrairIntencao(db(m),db({...m,arquivos:m.arquivos.filter(a=>a.id!=='ar1')}))),[r]);
 assert.deepEqual(recursosAnexosMetas(extrairIntencao(db(m),db({...m,devolutiva:{analiseIA:{etapa1:{arquivosAnalisados:[{id:'ar1',nome:'novo.pdf',chave:anexo.chave}]}}}}))),[r]);
 assert.deepEqual(recursosAnexosMetas(extrairIntencao(db(m),db({...m,comentarios:[{id:'co1',texto:'Oi'}],historico:[hist('h1','Comentário'),...m.historico]}))),[]);
 const ed=extrairIntencao(db(meta()),db(m));
 assert.deepEqual(recursosComAnexosMetas(ed,recursosIntencao(ed)),{recursos:[r],apos:[JSON.stringify(['metas','m1'])]});
});

function diarioReal(){
 const f=novaFila();
 const diario=criarDiarioCompartilhado({conta:CONTA,fila:f.fila,ativo:()=>true,carregar:async()=>({db:{}}),preparar:async()=>({operacoes:[]}),enviar:async()=>({}),consultarRecibo:async()=>null,confirmar:async()=>{},atualizou:()=>{}});
 return {...f,diario};
}
const reservar=fila=>fila.reservar(CONTA,{dono:'teste'});
const encerrar=async(f,id,estado='confirmado')=>{f.editar(id,i=>{i.estado=estado;delete i.leaseAte;delete i.reserva;delete i.dono;});};

test('comentários e checklist seguem com o anexo preso; a remoção do anexo espera por ele',async()=>{
 const f=diarioReal();
 try{
  const m0=meta();
  const m1={...m0,comentarios:[{id:'co1',texto:'Primeiro'}],historico:[hist('h1','Comentário'),...m0.historico]};
  const m2=comAnexo(m1);
  const m3={...m2,checklist:[{...m2.checklist[0],concluido:true}],historico:[hist('h3','Checklist concluído'),...m2.historico]};
  const m4={...m3,arquivos:m3.arquivos.filter(a=>a.id!=='ar1'),historico:[hist('h4','Arquivo removido'),...m3.historico]};
  const m5={...m4,comentarios:[...m4.comentarios,{id:'co2',texto:'Depois da remoção'}],historico:[hist('h5','Comentário'),...m4.historico]};
  const c1=await f.diario.adicionar(db(m0),db(m1,[aud('a1')]));
  const a=await f.diario.adicionar(db(m1),db(m2,[aud('a2')]));
  const c2=await f.diario.adicionar(db(m2),db(m3,[aud('a3')]));
  const r=await f.diario.adicionar(db(m3),db(m4,[aud('a4')]));
  const c3=await f.diario.adicionar(db(m4),db(m5,[aud('a5')]));
  const unidadeMeta=JSON.stringify(['metas','m1']),recurso=recursoAnexoMeta('m1','ar1');
  assert.equal(a.original.unidade,recurso);
  assert.deepEqual(a.original.recursos,[recurso]);
  assert.deepEqual(a.original.apos,[unidadeMeta]);
  assert.ok(a.dependencias.includes(c1.id),'o anexo continua depois das gravações anteriores da meta');
  assert.equal(c2.original.unidade,unidadeMeta);
  assert.ok(!c2.dependencias.includes(a.id),'o checklist não depende do anexo');
  assert.ok(r.original.recursos.includes(recurso)&&r.dependencias.includes(a.id),'a remoção do anexo espera por ele');
  assert.ok(!c3.dependencias.includes(a.id));

  // Ordem: primeiro o comentário anterior ao anexo.
  assert.equal((await reservar(f.fila)).id,c1.id);
  await encerrar(f,c1.id);
  // O anexo falha e fica para depois: o checklist segue mesmo assim.
  assert.equal((await reservar(f.fila)).id,a.id);
  f.editar(a.id,i=>{i.estado='falha_transitoria';i.proximaTentativa=f.relogio.agora+300000;delete i.leaseAte;delete i.reserva;delete i.dono;});
  assert.equal((await reservar(f.fila)).id,c2.id);
  await encerrar(f,c2.id);
  // Remoção (e o que vem depois dela na meta) continua esperando o anexo.
  assert.equal(await reservar(f.fila),null);
  // Anexo em revisão também não segura o checklist, só o que depende dele.
  f.editar(a.id,i=>{i.estado='bloqueado_validacao';i.proximaTentativa=Number.MAX_SAFE_INTEGER;});
  assert.equal(await reservar(f.fila),null);
  await encerrar(f,a.id);
  assert.equal((await reservar(f.fila)).id,r.id);
 }finally{f.diario.fechar();}
});

test('sem pendência anterior na meta, o anexo não ganha dependência e nada espera por ele',async()=>{
 const f=diarioReal();
 try{
  const m0=meta(),m1=comAnexo(m0),m2={...m1,comentarios:[{id:'co1',texto:'Oi'}],historico:[hist('h2','Comentário'),...m1.historico]};
  const a=await f.diario.adicionar(db(m0),db(m1,[aud('a1')]));
  const c=await f.diario.adicionar(db(m1),db(m2,[aud('a2')]));
  assert.deepEqual(a.dependencias,[]);
  assert.deepEqual(c.dependencias,[]);
  const primeiro=await reservar(f.fila);
  assert.equal(primeiro.id,a.id);
  // Com o anexo reservado (enviando), o comentário já pode ser reservado.
  assert.equal((await reservar(f.fila)).id,c.id);
 }finally{f.diario.fechar();}
});
