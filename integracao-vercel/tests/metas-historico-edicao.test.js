import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {camposAlterados,resumoEdicaoMeta} from '../src/confirmacao-criacao-meta.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const dataBR=iso=>iso.split('-').reverse().join('/');
const aberto={titulo:'Meta',observacoes:'',semana_inicio:'2026-11-16',prazo:'2026-11-30',status:'Em andamento',setor:'Projetos',associacao_tipo:'avulsa',associacao_id:'',responsaveis:['a'],icone:'',devolutiva:null};

test('COD-M6: o histórico só cita o que a edição grava',()=>{
 // Outra pessoa mudou status e setor depois que o formulário abriu; esta pessoa só trocou o prazo.
 const salvo={...aberto,prazo:'2026-12-05'};
 const alterado=camposAlterados(aberto,salvo);
 assert.deepEqual(resumoEdicaoMeta(alterado,salvo,dataBR),['prazo 05/12/2026']);
});

test('COD-M6: descreve cada campo gravado com o valor gravado',()=>{
 const salvo={...aberto,titulo:'Nova',status:'Cancelado',prazo:'',semana_inicio:'2026-11-23',setor:'',responsaveis:['a','b'],observacoes:'x',associacao_tipo:'plano',associacao_id:'p1',icone:'casa',devolutiva:{prazo:'2026-12-01'}};
 assert.deepEqual(resumoEdicaoMeta(camposAlterados(aberto,salvo),salvo,dataBR,true),
  ['título','status Cancelado','prazo sem prazo','semana de 23/11/2026','setor sem setor','responsáveis','observações','associação','dados da devolutiva','ícone','checklist']);
 assert.deepEqual(resumoEdicaoMeta(camposAlterados(aberto,{...aberto}),aberto,dataBR),[]);
});

test('COD-M6: a edição da meta monta o histórico a partir dos campos gravados',()=>{
 const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 const modal=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
 // Integração onda 2: o histórico detalhado (EDI-M4, de X para Y) fica limitado aos campos
 // gravados (campos: alterado) e recebe de resumoEdicaoMeta o que ele não descreve.
 assert.match(modal,/const opcoesMudanca = \{ campos: alterado,/);
 assert.match(modal,/const extrasMud = resumoEdicaoMeta\(alterado, base, dataBR, checklistAlterado\)/);
 assert.match(modal,/mud\.push\(\.\.\.extrasMud\);/);
 assert.match(modal,/const mudQ = \[\.\.\.descreverMudancasMeta\(antesQ, base, opcoesMudanca\), \.\.\.extrasMud\];/);
 assert.doesNotMatch(modal,/f\.status !== meta\.status/);
 assert.ok(modal.indexOf('const alterado = camposAlterados(inicial, base);')<modal.indexOf('const extrasMud = resumoEdicaoMeta('));
});
