import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {opcoesResponsaveisMeta} from '../src/metas-edicao.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const usuarios=[
 {id:'u1',nome:'Ana',ativo:true,setor:'projeto'},
 {id:'u2',nome:'Bruno',ativo:false,setor:'projeto'},
 {id:'u3',nome:'Carla',ativo:true,setor:'consulta'},
 {id:'u4',nome:'Davi',ativo:false,setor:'topografia'},
 {id:'erp_u5',erpRef:'u5',nome:'Elisa',ativo:true,setor:'projeto'},
];

test('EDI-M10: quem já estava atribuído aparece com etiqueta mesmo inativo; inativo novo não aparece',()=>{
 assert.deepEqual(opcoesResponsaveisMeta(usuarios,['u2','u3','sumido']),[
  {id:'u1',nome:'Ana',etiqueta:''},
  {id:'erp_u5',nome:'Elisa',etiqueta:''},
  {id:'u2',nome:'Bruno',etiqueta:'inativo'},
  {id:'u3',nome:'Carla',etiqueta:'sem acesso a metas'},
  {id:'sumido',nome:'Usuário removido',etiqueta:'removido'},
 ]);
 assert.deepEqual(opcoesResponsaveisMeta(usuarios,[]).map(o=>o.id),['u1','erp_u5'],'Davi, inativo e não atribuído, não pode ser escolhido');
 assert.deepEqual(opcoesResponsaveisMeta(usuarios,['u1','u5']).map(o=>o.id),['u1','erp_u5'],'ativo atribuído (inclusive pela identidade do ERP) não duplica');
 assert.deepEqual(opcoesResponsaveisMeta(undefined,undefined),[]);
});

test('EDI-M10: o formulário usa as opções com os atribuídos ao abrir e mostra a etiqueta',()=>{
 assert.match(formulario,/opcoesResponsaveisMeta\(db\.usuarios, nova \? \[\] : camposIniciais\.current\.responsaveis\)\.map/);
 assert.match(formulario,/\{u\.etiqueta && <span className="ajuda"[^>]*>\(\{u\.etiqueta\}\)<\/span>\}/);
 assert.doesNotMatch(formulario,/\(db\.usuarios \|\| \[\]\)\.filter\(\(u\) => u\.ativo && u\.setor !== "consulta"\)/);
});
