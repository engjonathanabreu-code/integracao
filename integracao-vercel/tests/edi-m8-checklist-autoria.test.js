import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mesclarChecklistEditado,comAutoriaChecklist} from '../src/metas-checklist.js';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {fixture,blank,id} from './fixture.js';
import {declaracoes,lerSrc} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const fonteDetalhe=lerSrc('ModalDetalheMeta.jsx');
const detalhe=fonteDetalhe.slice(fonteDetalhe.indexOf('function ModalDetalheMeta('),fonteDetalhe.indexOf('<section className="bloco-modal historico">'));
const autoria={por:'Ana',em:'2026-11-30T12:00:00.000Z'};

test('EDI-M8: marcar no formulário grava quem e quando; desmarcar limpa; colega que já marcou é mantido',()=>{
 const atual=[{id:'a',titulo:'A',concluido:false},{id:'b',titulo:'B',concluido:true,concluido_por:'Bruno',concluido_em:'2026-11-01T10:00:00.000Z'},{id:'c',titulo:'C',concluido:true,concluido_por:'Carla',concluido_em:'2026-11-02T10:00:00.000Z'}];
 const inicial=[{id:'a',titulo:'A',concluido:false},{id:'b',titulo:'B',concluido:true},{id:'c',titulo:'C',concluido:false}];
 const final=[{id:'a',titulo:'A',concluido:true},{id:'b',titulo:'B',concluido:false},{id:'c',titulo:'C',concluido:true},{titulo:'Novo feito',concluido:true}];
 const r=mesclarChecklistEditado(atual,inicial,final,()=>'n',autoria);
 assert.deepEqual(r.checklist,[
  {id:'a',titulo:'A',concluido:true,concluido_por:'Ana',concluido_em:autoria.em},
  {id:'b',titulo:'B',concluido:false,concluido_por:'',concluido_em:''},
  {id:'c',titulo:'C',concluido:true,concluido_por:'Carla',concluido_em:'2026-11-02T10:00:00.000Z'},
  {id:'n',titulo:'Novo feito',concluido:true,concluido_por:'Ana',concluido_em:autoria.em},
 ]);
 assert.deepEqual(r.alternados.map(x=>[x.id,x.concluido]),[['a',true],['b',false]],'o histórico recebe só o que esta edição mudou');
 assert.deepEqual(mesclarChecklistEditado(atual,inicial,final,()=>'n').checklist[0],{id:'a',titulo:'A',concluido:true},'sem autoria, comportamento anterior');
 assert.deepEqual(comAutoriaChecklist({id:'x',concluido:false},null),{id:'x',concluido:false});
});

test('EDI-M8: os dois caminhos (detalhe e Editar meta) gravam autor e data; o formulário registra no histórico',()=>{
 assert.match(detalhe,/x\.concluido_por = x\.concluido \? usuario\.nome : ""; x\.concluido_em = x\.concluido \? new Date\(\)\.toISOString\(\) : "";/);
 assert.match(formulario,/mesclarChecklistEditado\(antesChecklist, fi\.checklistItens, itens, \(\) => uid\("c"\), \{ por: usuario\.nome, em: new Date\(\)\.toISOString\(\) \}\)/);
 assert.match(formulario,/checklistMesclado\.alternados\.forEach\(\(c\) => registrarHistoricoMeta\(d, q, c\.concluido \? "Checklist concluído" : "Checklist reaberto", c\.titulo, usuario\)\)/);
 assert.match(formulario,/return c\.concluido \? comAutoriaChecklist\(c, \{ por: usuario\.nome, em: new Date\(\)\.toISOString\(\) \}\) : c;/,'meta nova com item já feito');
});

test('EDI-M8: no ERP, marcar pelo formulário gera a mesma gravação do detalhe e a releitura confirma',()=>{
 const b=fixture();
 b.meta_checklist=[{id:id(20),meta_id:id(7),titulo:'Item',concluido:false,concluido_por:null,concluido_em:null,created_by:id(1)}];
 const state=projetar(b,blank()),usuario=state.db.usuarios[0],novo=copy(state.db),q=novo.metas[0];
 const em='2026-11-30T12:00:00.000Z';
 q.checklist=mesclarChecklistEditado(q.checklist,[{id:id(20),titulo:'Item',concluido:false}],[{id:id(20),titulo:'Item',concluido:true}],undefined,{por:usuario.nome,em}).checklist;
 const ops=prepararEdicao(state.db,novo,state,usuario);
 const linha=ops.find(o=>o.table==='meta_checklist');
 assert.deepEqual(linha.changes,{concluido:true,concluido_em:em});
 const remoto=copy(b);remoto.meta_checklist=[{...b.meta_checklist[0],concluido:true,concluido_por:id(1),concluido_em:'2026-11-30T12:00:00+00:00'}];
 const comp=ops.find(o=>o.key?.colecao==='checklist');
 if(comp)remoto.integracao_metas.push({...comp.key,...comp.changes});
 assert.equal(alteracoesConfirmadas(state.db,novo,projetar(remoto,blank()).db,{},ops),true);
});
