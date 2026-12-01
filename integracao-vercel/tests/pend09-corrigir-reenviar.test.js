// PEND-09 (tela): "Corrigir e reenviar" na revisão de uma recusa de validação.
// Renderização estática do componente real; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {correcaoPelaTela,correcaoJaGuardada,textoDescartarRecusa} from '../src/correcao-pendencia.js';
import {lerFilaFicticia} from './apoio-fila-ficticia.js';

const MAX=Number.MAX_SAFE_INTEGER,FICHA='00000000-0000-4000-8000-000000000004',LOG='00000000-0000-4000-8000-000000000104';
const recurso=JSON.stringify(['processos',FICHA]);
// Edição de uma ficha recusada pela regra do banco, com prova e sem recibo (como registrarFalha deixa).
const recusada=(extra={})=>({id:'r',pedido:'r',estado:'bloqueado_validacao',fase:'envio',enviadoEm:1,tentativas:1,proximaTentativa:MAX,ordem:1,
 payload:[{table:'integracao_moradores'}],preparado:{antes:{},depois:{}},
 erro:{status:400,codigo:'23514',categoria:'validacao',regra:'integracao_moradores_etapa_check',rejeicaoConfirmada:true,fase:'envio'},
 original:{unidade:recurso,modulo:'processos',dependencias:[],operacoes:[],preparar:true,recursos:[recurso],
  intencao:{arquivos:{},edicoes:[{colecao:'processos',id:FICHA,antes:{existe:true,valor:{id:FICHA,etapa:1}},depois:{existe:true,valor:{id:FICHA,etapa:9}}},
   {colecao:'auditoria',id:LOG,antes:{existe:false},depois:{existe:true,valor:{id:LOG,acao:'Cadastro alterado'}}}]}},...extra});

test('a correção pela tela vale para a recusa de validação de um registro com formulário',()=>{
 assert.deepEqual(correcaoPelaTela(recusada(),10),{rota:{pag:'processo',id:FICHA},colecao:'processos',id:FICHA});
 const r=recusada();
 const negados={
  'com recibo':{recibo:{aliases:{}}},'em reserva':{leaseAte:11},'recusa não comprovada':{erro:{...r.erro,rejeicaoConfirmada:false}},
  'permissão':{erro:{...r.erro,codigo:'42501',status:403,categoria:'permissao'}},'registro indisponível':{erro:{...r.erro,categoria:'registro_indisponivel'}},
  'conflito':{estado:'bloqueado_conflito',erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}},
  'resultado desconhecido (rearmado)':{estado:'resultado_desconhecido'},
  'pausa por versão esgotada':{erro:{...r.erro,codigo:'42703',versaoEsgotada:true}},
  'ficha em retomada de vínculo':{erro:{...r.erro,codigo:'CLIENTE_SEM_VINCULO_CANONICO'}},
  'gravação de vários registros':{original:{...r.original,recursos:[recurso,JSON.stringify(['processos','outra'])]}},
  'remoção do registro':{original:{...r.original,intencao:{...r.original.intencao,edicoes:[{...r.original.intencao.edicoes[0],depois:{existe:false}},r.original.intencao.edicoes[1]]}}},
  'coleção sem formulário':{original:{...r.original,unidade:JSON.stringify(['notificacoes',FICHA]),recursos:[JSON.stringify(['notificacoes',FICHA])],modulo:'notificacoes',
   intencao:{arquivos:{},edicoes:[{...r.original.intencao.edicoes[0],colecao:'notificacoes'}]}}},
 };
 for(const [nome,extra] of Object.entries(negados))assert.equal(correcaoPelaTela(recusada(extra),10),null,nome);
 // Metas, eventos e planos abrem os próprios formulários.
 for(const [colecao,rota] of [['metas',{pag:'metas',id:FICHA}],['eventos',{pag:'calendario',id:FICHA}],['planos',{pag:'plano',id:FICHA}]]){
  const u=JSON.stringify([colecao,FICHA]);
  assert.deepEqual(correcaoPelaTela(recusada({original:{...r.original,unidade:u,recursos:[u],modulo:colecao,intencao:{arquivos:{},edicoes:[{...r.original.intencao.edicoes[0],colecao}]}}}),10)?.rota,rota,colecao);
 }
});

test('na fila fictícia: a correção pela tela aparece só onde fecharia a pendência, e a das três já está guardada',()=>{
 const f=lerFilaFicticia(),{intencoes}=f.banco,rot=n=>intencoes.find(i=>i.conta===f.rotulos[n].conta&&i.id===f.rotulos[n].id);
 const com=Object.keys(f.rotulos).filter(n=>correcaoPelaTela(rot(n),f.geradaEm)).sort();
 assert.deepEqual(com,['recusa-anexo','recusa-crm','recusa-evento']);
 // corr-anexo, corr-crm e dep-evento já esperam atrás delas: a passagem compõe, não é preciso salvar de novo.
 for(const n of com)assert.equal(correcaoJaGuardada(rot(n),intencoes.filter(i=>i.conta===rot(n).conta),f.geradaEm),true,n);
});

test('descartar o pedido composto avisa que descarta todas as gravações juntadas',()=>{
 assert.match(textoDescartarRecusa(recusada()),/^Descartar somente esta alteração recusada/);
 const composto=recusada({original:{...recusada().original,compoe:['a','b','c']}});
 assert.match(textoDescartarRecusa(composto),/junta 3 gravações deste registro.*todas serão descartadas/);
});

test('a revisão da recusa tem "Corrigir e reenviar" como ação principal; "Confirmar retomada" continua, como ação secundária',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'integracao-pend09-ui-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:"import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import P from './src/PendenciasSincronizacao.jsx';export const render=(sync,abrirRegistro)=>renderToStaticMarkup(React.createElement(P,{sync,abrirRegistro}));",resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  const {render}=createRequire(import.meta.url)(arquivo);
  const item=recusada(),previa={id:item.id,item,conflitos:[],edicoes:item.original.intencao.edicoes};
  const html=render({pendencias:[item],previaPendencia:previa},()=>{});
  assert.match(html,/<button class="btn btn-sm btn-primario"[^>]*>Corrigir e reenviar<\/button>/);
  assert.match(html,/a correção é juntada a esta alteração num pedido novo/);
  assert.match(html,/reenvia exatamente o valor recusado/);
  assert.match(html,/<button class="btn btn-sm"[^>]*>Confirmar retomada deste item<\/button>/,'continua disponível, sem destaque');
  assert.ok(html.indexOf('Corrigir e reenviar</button>')<html.indexOf('Confirmar retomada deste item'),'a correção vem primeiro');
  // Sem quem abra o formulário (outro uso do componente), a revisão fica como antes.
  assert.doesNotMatch(render({pendencias:[item],previaPendencia:previa}),/Corrigir e reenviar/);
  // Gravação de vários registros: sem correção pela tela (onda 3).
  const varios=recusada({original:{...item.original,recursos:[recurso,JSON.stringify(['processos','outra'])]}});
  assert.doesNotMatch(render({pendencias:[varios],previaPendencia:{...previa,item:varios}},()=>{}),/Corrigir e reenviar/);
  // A correção já guardada atrás da recusa: sem botão, com o aviso de que ela será juntada.
  const correcao={...recusada(),id:'c',pedido:'c',ordem:2,estado:'pendente_local',erro:undefined,payload:undefined,preparado:undefined,enviadoEm:undefined,tentativas:0,proximaTentativa:0,
   original:{...item.original,intencao:{arquivos:{},edicoes:[{colecao:'processos',id:FICHA,antes:{existe:true,valor:{id:FICHA,etapa:9}},depois:{existe:true,valor:{id:FICHA,etapa:3}}}]}}};
  const guardada=render({pendencias:[item,correcao],previaPendencia:previa},()=>{});
  assert.doesNotMatch(guardada,/>Corrigir e reenviar</);assert.match(guardada,/já está guardada neste aparelho/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
