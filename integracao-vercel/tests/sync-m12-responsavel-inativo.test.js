import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {fixture,blank,id} from './fixture.js';
import {projetar,prepararEdicao,copy,responsaveisIndisponiveis,semResponsaveisIndisponiveis} from '../src/dados-compartilhados.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';

// SYNC-M12: a responsável deactivated after the edit no longer leaves the
// item parked for good; the review offers to send it without that assignment.
const cenario=()=>{
 const b=fixture();b.profiles.push({id:id(98),nome:'Ativa',tipo:'Analista',ativo:true},{id:id(99),nome:'Desativada',tipo:'Analista',ativo:false});
 b.meta_responsaveis.push({meta_id:id(7),usuario_id:id(98)},{meta_id:id(7),usuario_id:id(99)});
 // The local edit: a new title and two new responsáveis, one of them already inactive.
 b.meta_responsaveis=b.meta_responsaveis.filter(r=>r.usuario_id===id(1));
 const remoto=projetar(b,blank()),n=copy(remoto.db),meta=n.metas.find(m=>m.id===id(7));
 meta.titulo='Título editado';meta.responsaveis=[...meta.responsaveis,'erp_'+id(98),'erp_'+id(99)];
 return {remoto,n};
};

test('lista só a nova atribuição sem perfil ativo e a retirada libera o restante da edição',()=>{
 const {remoto,n}=cenario();
 assert.throws(()=>prepararEdicao(remoto.db,n,remoto,remoto.db.usuarios[0]),{code:'RESPONSAVEL_INDISPONIVEL'});
 const lista=responsaveisIndisponiveis(remoto.db,n,remoto);
 assert.deepEqual(lista.map(x=>[x.metaId,x.responsavel,x.nome]),[[id(7),'erp_'+id(99),'Desativada']]);
 const {dados,removidos}=semResponsaveisIndisponiveis(remoto.db,n,remoto);
 assert.equal(removidos.length,1);
 assert.deepEqual(n.metas.find(m=>m.id===id(7)).responsaveis.slice(-1),['erp_'+id(99)],'a edição original não é alterada');
 const ops=prepararEdicao(remoto.db,dados,remoto,remoto.db.usuarios[0]);
 assert.ok(ops.some(o=>o.table==='meta_responsaveis'&&o.insert&&o.key.usuario_id===id(98)));
 assert.ok(!ops.some(o=>o.table==='meta_responsaveis'&&o.key.usuario_id===id(99)));
 assert.ok(ops.some(o=>o.table==='metas'&&o.changes?.titulo==='Título editado'));
});

test('atribuição já existente de quem foi desativado não é listada nem removida',()=>{
 const b=fixture();b.profiles[0]={...b.profiles[0],ativo:false};
 const remoto=projetar(b,blank()),n=copy(remoto.db);n.metas[0].titulo='Outro título';
 assert.deepEqual(responsaveisIndisponiveis(remoto.db,n,remoto),[]);
 assert.equal(semResponsaveisIndisponiveis(remoto.db,n,remoto).dados,n);
});

function ambiente({erro={codigo:'RESPONSAVEL_INDISPONIVEL',status:422,categoria:'validacao',fase:'preparacao',rejeicaoConfirmada:true},estado='bloqueado_validacao'}={}){
 const {remoto,n}=cenario();
 const edicoes=[{colecao:'metas',id:id(7),antes:{existe:true,valor:copy(remoto.db.metas.find(m=>m.id===id(7)))},depois:{existe:true,valor:copy(n.metas.find(m=>m.id===id(7)))}}];
 const item={conta:'fixture',id:'item',estado,erro,tentativas:1,original:{modulo:'metas',intencao:{edicoes,arquivos:{}}}};
 const enfileirados=[],calls={retomadas:0,decisoes:0};let atual=remoto;
 const fila={listar:async()=>[structuredClone(item)],fechar:()=>{},enfileirar:async p=>{enfileirados.push(structuredClone(p));return p;},
  retomar:async()=>{calls.retomadas++;},aceitarRemoto:async()=>{calls.decisoes++;}};
 const diario=criarDiarioCompartilhado({conta:'fixture',fila,ativo:()=>true,carregar:async()=>atual,preparar:async()=>({operacoes:[]}),enviar:async()=>{},consultarRecibo:async()=>null,confirmar:async()=>{},atualizou:()=>{}});
 return {diario,enfileirados,calls,item,trocarRemoto:fn=>{atual=fn(atual);}};
}

test('prévia oferece enviar sem o responsável inativo e cria pedido substituto sem ele',async()=>{
 const a=ambiente();
 try{
  const p=await a.diario.previa('item');
  assert.deepEqual(p.responsaveisIndisponiveis.map(x=>x.nome),['Desativada']);
  await a.diario.resolver('item',{},{semResponsaveis:true});
  assert.equal(a.enfileirados.length,1);
  const novo=a.enfileirados[0];assert.equal(novo.substituirId,'item');
  const meta=novo.intencao.edicoes.find(e=>e.colecao==='metas').depois.valor;
  assert.equal(meta.titulo,'Título editado');
  assert.ok(meta.responsaveis.includes('erp_'+id(98)));assert.ok(!meta.responsaveis.includes('erp_'+id(99)));
  assert.equal(a.calls.retomadas,0);
 }finally{a.diario.fechar();}
});

test('outras recusas não oferecem nem aceitam o envio sem responsável',async()=>{
 const a=ambiente({erro:{codigo:'PT409',status:409,categoria:'conflito',fase:'envio',rejeicaoConfirmada:true},estado:'bloqueado_conflito'});
 try{
  const p=await a.diario.previa('item');
  assert.deepEqual(p.responsaveisIndisponiveis,[]);
  await assert.rejects(a.diario.resolver('item',{},{semResponsaveis:true}),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.enfileirados.length,0);
 }finally{a.diario.fechar();}
});

test('responsável reativado antes da confirmação pede nova prévia, sem enviar',async()=>{
 const a=ambiente();
 try{
  await a.diario.previa('item');
  a.trocarRemoto(r=>({...r,base:{...r.base,profiles:r.base.profiles.map(p=>p.id===id(99)?{...p,ativo:true}:p)}}));
  await assert.rejects(a.diario.resolver('item',{},{semResponsaveis:true}),{code:'REVISAO_NECESSARIA'});
  assert.equal(a.enfileirados.length,0);
 }finally{a.diario.fechar();}
});

test('revisão mostra o aviso e o botão com o nome do responsável',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'integracao-m12-ui-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:"import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import P,{textoSemResponsaveis} from './src/PendenciasSincronizacao.jsx';export {textoSemResponsaveis};export const render=sync=>renderToStaticMarkup(React.createElement(P,{sync}));",resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  const {render,textoSemResponsaveis}=createRequire(import.meta.url)(arquivo);
  const item={id:'i',estado:'bloqueado_validacao',erro:{codigo:'RESPONSAVEL_INDISPONIVEL',status:422,rejeicaoConfirmada:true},original:{modulo:'metas'},tentativas:1};
  const preview={id:'i',item,conflitos:[],edicoes:[],leitura:null,responsaveisIndisponiveis:[{metaId:'m',responsavel:'erp_x',nome:'Desativada'}]};
  const html=render({pendencias:[item],previaPendencia:preview});
  assert.match(html,/Enviar sem Desativada/);assert.match(html,/Desativada não tem perfil ativo no cadastro atual/);assert.match(html,/Confirmar retomada deste item/);
  assert.doesNotMatch(render({pendencias:[item],previaPendencia:{...preview,responsaveisIndisponiveis:[]}}),/Enviar sem/);
  assert.equal(textoSemResponsaveis([{nome:'A'},{nome:'B'}]).botao,'Enviar sem esses responsáveis');
 }finally{await rm(dir,{recursive:true,force:true});}
});
