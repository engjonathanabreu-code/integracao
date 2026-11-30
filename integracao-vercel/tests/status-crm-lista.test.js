// PEND-01: uma lista só de status do CRM (os cinco que o cartão aceita) e o mapeamento dos status antigos (decisão D3).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ETAPAS_CRM,STATUS_CRM,statusAtualCRM} from '../src/crm-regras.js';
import {ETAPAS_EXIBICAO} from '../src/crm-hoje.js';
import {exigeDocumentoCRM} from '../src/crm-edicao.js';

const ACEITOS=['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'];
const ANTIGOS=['Novo','Contato feito','Proposta enviada','Cliente Ativo'];
const fonte=nome=>readFileSync(new URL(`../src/${nome}`,import.meta.url),'utf8');

test('a lista única é exatamente a CHECK do cartão e é a mesma do funil', () => {
 assert.deepEqual(STATUS_CRM,ACEITOS);
 assert.deepEqual(STATUS_CRM,[...ETAPAS_CRM,'Perdido']);
 assert.equal(ETAPAS_EXIBICAO,STATUS_CRM,'o funil usa a mesma lista, não uma cópia');
 const sql=readFileSync(new URL('../supabase/migrations/20260919161336_crm_importacao_funil.sql',import.meta.url),'utf8');
 const check=[...sql.match(/integracao_crm_cards_status_check check\(status in \(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual([...STATUS_CRM].sort(),[...check].sort());
});

test('statusAtualCRM aplica a decisão D3 e tolera caixa e acento', () => {
 const casos=[['Novo','Cliente novo'],['Contato feito','Cliente novo'],['Proposta enviada','Negociação'],['Cliente Ativo','Cliente ativo'],
  ['  NOVO ','Cliente novo'],['negociacao','Negociação'],['CLIENTE   ATIVO','Cliente ativo'],['perdido','Perdido'],['Contrato','Contrato']];
 for(const [entrada,saida] of casos)assert.equal(statusAtualCRM(entrada),saida,entrada);
 for(const v of ['',null,undefined,'Legado','constructor','toString'])assert.equal(statusAtualCRM(v),'',String(v));
 for(const v of [...ACEITOS,...ANTIGOS])assert.ok(ACEITOS.includes(statusAtualCRM(v)),v);
});

test('a exigência de documento continua igual para os status antigos já gravados', () => {
 for(const s of ['Cliente novo','Negociação','Perdido','Novo','Contato feito','Proposta enviada'])assert.equal(exigeDocumentoCRM(s),false,s);
 for(const s of ['Contrato','Cliente ativo','Cliente Ativo','','Legado',null])assert.equal(exigeDocumentoCRM(s),true,String(s));
 assert.doesNotMatch(fonte('crm-edicao.js'),/Contato feito|Proposta enviada/,'crm-edicao.js não guarda cópia dos status antigos');
});

test('a negociação e as etiquetas usam a lista única', () => {
 assert.match(fonte('NegociacaoCRM.jsx'),/\{STATUS_CRM\.map\(s=><option key=\{s\}>/);
 const app=fonte('App.jsx'),tags=app.match(/const TAG_CRM = \{([^}]*)\};/)[1];
 const chaves=[...tags.matchAll(/(?:"([^"]+)"|(\w+)):/g)].map(m=>m[1]||m[2]);
 assert.ok(chaves.length>0);for(const k of chaves)assert.ok(ACEITOS.includes(k),`TAG_CRM.${k}`);
 // Um status antigo já gravado continua com a cor do status atual equivalente.
 for(const arquivo of ['App.jsx','PaginaProcesso.jsx'])assert.match(fonte(arquivo),/TAG_CRM\[statusAtualCRM\(p\.requerente\.statusCRM\)\]/,arquivo);
 assert.doesNotMatch(app,/["'](Contato feito|Proposta enviada|Cliente Ativo)["']/,'nem os dados de demonstração usam status antigo');
});
