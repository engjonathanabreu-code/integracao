import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {podeEditarDadosMeta,statusMetaBloqueadoNaEdicao} from '../src/metas-edicao.js';
import {lerApp,declaracoes,lerSrc} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const migracao=readFileSync(new URL('../supabase/migrations/20261117143000_escopo_metas_e_anexos.sql',import.meta.url),'utf8');
const fonteDetalhe=lerSrc('ModalDetalheMeta.jsx');
const detalhe=fonteDetalhe.slice(fonteDetalhe.indexOf('function ModalDetalheMeta('),fonteDetalhe.indexOf('<section className="bloco-modal historico">'));
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const meta={id:'m1',criadoPor:'autor',responsaveis:['resp'],setor:'Projetos'};

test('EDI-M9: edita a gerência ou o autor da meta; responsável e setor não bastam',()=>{
 assert.equal(podeEditarDadosMeta(meta,{id:'dir',setor:'diretoria',ativo:true},true),true);
 assert.equal(podeEditarDadosMeta(meta,{id:'autor',setor:'projeto',ativo:true},false),true,'autor, como no banco');
 assert.equal(podeEditarDadosMeta(meta,{id:'erp_x',erpRef:'autor',setor:'projeto',ativo:true},false),true,'identidade do ERP');
 assert.equal(podeEditarDadosMeta(meta,{id:'resp',setor:'projeto',ativo:true},false),false,'responsável colabora, não edita os dados');
 assert.equal(podeEditarDadosMeta(meta,{id:'outro',setor:'projeto',ativo:true},false),false,'mesmo setor da meta não basta (regra antiga removida)');
 assert.equal(podeEditarDadosMeta(meta,{id:'autor',setor:'consulta',ativo:true},false),false);
 assert.equal(podeEditarDadosMeta(meta,{id:'autor',setor:'projeto',ativo:false},false),false);
 assert.equal(podeEditarDadosMeta(null,{id:'dir',setor:'diretoria',ativo:true},true),false);
});

test('EDI-M9: o banco usa a mesma regra (gerência ou autor) para a meta e os responsáveis',()=>{
 assert.match(migracao,/tg_op = 'UPDATE' and not integracao_metas_privado\.visivel\(old\.id, true\)\s+and not integracao_atribuicoes_privado\.permitido\('metas', 'editar', false\)/);
 assert.match(migracao,/integracao_metas_privado\.gerencia\(\) or m\.created_by = \(select auth\.uid\(\)\) or\s+\(not p_autor/);
 assert.match(migracao,/integracao_responsaveis_criar on public\.meta_responsaveis[^;]*visivel\(meta_id, true\)/);
 assert.match(migracao,/integracao_responsaveis_excluir on public\.meta_responsaveis[^;]*visivel\(meta_id, true\)/);
});

test('EDI-M9: a tela usa só a regra única e a função antiga saiu',()=>{
 assert.doesNotMatch(lerApp(),/function podeEditarMeta\(/,'função antiga removida');
 assert.match(detalhe,/\{podeEditarDadosMeta\(m, usuario, gerencia\) && <button className="btn"[^\n]*onClick=\{editar\}>/);
 assert.match(formulario,/disabled=\{statusMetaBloqueadoNaEdicao\(x, nova \? "" : camposIniciais\.current\.status, aprovaMetas\(usuario\)\)\}/);
});

test('EDI-M9: quem edita sem aprovar não escolhe Concluído, salvo se a meta já estava concluída',()=>{
 assert.equal(statusMetaBloqueadoNaEdicao('Concluído','Em andamento',false),true);
 assert.equal(statusMetaBloqueadoNaEdicao('Concluído','Concluído',false),false);
 assert.equal(statusMetaBloqueadoNaEdicao('Concluído','Em andamento',true),false);
 assert.equal(statusMetaBloqueadoNaEdicao('Cancelado','Em andamento',false),false);
});
