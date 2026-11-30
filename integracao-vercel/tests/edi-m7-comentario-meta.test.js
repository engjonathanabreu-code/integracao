import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {autorDoComentarioMeta,historicoComentarioEditado,historicoComentarioApagado} from '../src/metas-edicao.js';
import {confirmacaoRemocaoMeta} from '../src/interface-regras.js';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {fixture,blank,id} from './fixture.js';
import {lerSrc} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const fonteDetalhe=lerSrc('ModalDetalheMeta.jsx');
const detalhe=fonteDetalhe.slice(fonteDetalhe.indexOf('function ModalDetalheMeta('),fonteDetalhe.indexOf('<section className="bloco-modal historico">'));

test('EDI-M7: só o autor (pelo id, nunca pelo nome) corrige ou apaga o comentário',()=>{
 const ana={id:'u1',nome:'Ana',ativo:true},outra={id:'u2',nome:'Ana',ativo:true};
 assert.equal(autorDoComentarioMeta({autorId:'u1',autor:'Ana'},ana),true);
 assert.equal(autorDoComentarioMeta({autorId:'u1',autor:'Ana'},outra),false,'mesmo nome, outra pessoa');
 assert.equal(autorDoComentarioMeta({autor:'Ana'},ana),false,'comentário antigo sem id do autor fica como está');
 assert.equal(autorDoComentarioMeta({autorId:'u1'},{...ana,ativo:false}),false);
 assert.equal(autorDoComentarioMeta({autorId:'abc'},{id:'erp_abc',erpRef:'abc',ativo:true}),true,'identidade do ERP com ou sem prefixo');
 assert.equal(historicoComentarioEditado('Prazo dia 3','Prazo dia 5'),'de "Prazo dia 3" para "Prazo dia 5"');
 assert.equal(historicoComentarioApagado('Texto errado'),'"Texto errado"');
 const pergunta=confirmacaoRemocaoMeta('comentario','Texto errado');
 assert.equal(pergunta.rotuloBotao,'Apagar comentário');assert.match(pergunta.texto,/"Texto errado".*histórico/);
});

test('EDI-M7: a tela mostra Editar e Apagar ao autor, pergunta antes de apagar e registra no histórico',()=>{
 assert.match(detalhe,/colabora && autorDoComentarioMeta\(c, usuario\) && comentarioEditado\?\.id !== c\.id/);
 assert.match(detalhe,/aria-label="Editar comentário"/);assert.match(detalhe,/aria-label="Apagar comentário"/);
 assert.match(detalhe,/setRemocao\(\{ \.\.\.confirmacaoRemocaoMeta\("comentario", c\.texto\), onConfirmar:[^\n]*"Comentário apagado", historicoComentarioApagado\(c\.texto\)/);
 assert.match(detalhe,/"Comentário editado", historicoComentarioEditado\(c\.texto, texto\)/);
 assert.equal((detalhe.match(/autor: usuario\.nome, autorId: usuario\.id, texto: comentario\.trim\(\)/g)||[]).length,2,'comentário novo guarda o id do autor');
});

test('EDI-M7: no ERP a correção vira update e a remoção vira delete em meta_comentarios, e a releitura confirma',()=>{
 const b=fixture();
 b.meta_comentarios=[{id:id(21),meta_id:id(7),autor_id:id(1),texto:'Texto com erro',created_at:'2026-11-20T12:00:00Z'},{id:id(22),meta_id:id(7),autor_id:id(1),texto:'Comentário a apagar',created_at:'2026-11-20T13:00:00Z'}];
 const state=projetar(b,blank()),usuario=state.db.usuarios[0];
 const [c1]=state.db.metas[0].comentarios;
 assert.equal(c1.autorId,usuario.id,'o comentário lido do ERP sabe quem é o autor');
 assert.equal(autorDoComentarioMeta(c1,usuario),true);
 const novo=copy(state.db),meta=novo.metas[0];
 meta.comentarios=meta.comentarios.filter(c=>c.id!==id(22));meta.comentarios[0].texto='Texto corrigido';
 const ops=prepararEdicao(state.db,novo,state,usuario);
 assert.deepEqual(ops.filter(o=>o.table==='meta_comentarios').map(o=>({key:o.key,remove:!!o.remove,changes:o.changes})),[
  {key:{id:id(21)},remove:false,changes:{texto:'Texto corrigido'}},
  {key:{id:id(22)},remove:true,changes:undefined},
 ].sort((a,b)=>a.remove-b.remove));
 assert.equal(ops.find(o=>o.key?.id===id(21)).expected.texto,'Texto com erro','confere a versão anterior');
 assert.equal(ops.some(o=>o.table==='integracao_complementos'),false,'nada vai para complementos');
 const remoto=copy(b);remoto.meta_comentarios=[{...b.meta_comentarios[0],texto:'Texto corrigido'}];
 assert.equal(alteracoesConfirmadas(state.db,novo,projetar(remoto,blank()).db,{},ops),true);
});

test('EDI-M7: comentário novo com o id do autor continua sendo inserido e confirmado no ERP',()=>{
 const b=fixture(),state=projetar(b,blank()),usuario=state.db.usuarios[0];
 const novo=copy(state.db);
 novo.metas[0].comentarios=[{id:id(23),autor:usuario.nome,autorId:usuario.id,texto:'Novo comentário',data:'2026-11-30T12:00:00.000Z'}];
 const ops=prepararEdicao(state.db,novo,state,usuario);
 const ins=ops.find(o=>o.table==='meta_comentarios');
 assert.equal(ins.insert,true);assert.deepEqual(ins.changes,{meta_id:id(7),autor_id:id(1),texto:'Novo comentário'});
 const remoto=copy(b);remoto.meta_comentarios=[{id:id(23),meta_id:id(7),autor_id:id(1),texto:'Novo comentário',created_at:'2026-11-30T12:00:01Z'}];
 assert.equal(alteracoesConfirmadas(state.db,novo,projetar(remoto,blank()).db,{},ops),true);
});
