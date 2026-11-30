import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checklistModeloMeta,LIMITE_ITENS_MODELO} from '../src/metas-checklist-modelo.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const form=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const meta=(id,mud={})=>({id,titulo:'Meta '+id,setor:'Topografia',associacao_tipo:'nucleo',semana_inicio:'2026-11-02',checklist:[{id:'c'+id,titulo:'Item de '+id,concluido:true}],...mud});

test('USO-M6: o modelo é o checklist da meta mais recente de mesmo título; sem ela, do mesmo setor e associação',()=>{
 const metas=[
  meta('a',{titulo:'Levantamento semanal',semana_inicio:'2026-10-05',checklist:[{titulo:'Conferir GPS'},{titulo:' Conferir GPS '},{titulo:'Enviar fotos'},{titulo:''}]}),
  meta('b',{titulo:'Levantamento  SEMANAL',semana_inicio:'2026-10-19',checklist:[{titulo:'Conferir GPS'},{titulo:'Subir arquivo'}]}),
  meta('c',{titulo:'Outra',semana_inicio:'2026-11-16'}),
  meta('d',{titulo:'Sem itens',semana_inicio:'2026-11-23',checklist:[]}),
 ];
 assert.deepEqual(checklistModeloMeta(metas,{titulo:'levantamento semanal',setor:'Projetos'}),{metaId:'b',titulo:'Levantamento  SEMANAL',motivo:'mesmo título',itens:['Conferir GPS','Subir arquivo']});
 assert.deepEqual(checklistModeloMeta(metas,{titulo:'Nova',setor:'Topografia',associacao_tipo:'nucleo'}),{metaId:'c',titulo:'Outra',motivo:'mesmo setor',itens:['Item de c']});
 assert.equal(checklistModeloMeta(metas,{titulo:'Nova',setor:'Topografia',associacao_tipo:'plano'}),null,'associação diferente não serve de modelo');
 assert.equal(checklistModeloMeta(metas,{titulo:'Nova',setor:''}),null,'sem título igual nem setor, nada é sugerido');
 assert.equal(checklistModeloMeta(metas,{titulo:'Levantamento semanal',excluirId:'b'}).metaId,'a','a própria meta em edição não é modelo dela mesma');
 assert.deepEqual(checklistModeloMeta(metas,{titulo:'Levantamento semanal',excluirId:'b'}).itens,['Conferir GPS','Enviar fotos'],'itens repetidos ou vazios saem');
});

test('USO-M6: devolutiva só usa devolutiva como modelo, e o modelo tem limite de itens',()=>{
 const metas=[meta('a',{devolutiva:{origem:'Prefeitura'},checklist:Array.from({length:30},(_,i)=>({titulo:'Exigência '+i}))}),meta('b')];
 assert.equal(checklistModeloMeta(metas,{setor:'Topografia',associacao_tipo:'nucleo'}).metaId,'b');
 const dev=checklistModeloMeta(metas,{setor:'Topografia',associacao_tipo:'nucleo',devolutiva:true});
 assert.equal(dev.metaId,'a');assert.equal(dev.itens.length,LIMITE_ITENS_MODELO);
});

test('USO-M6: o formulário só oferece o modelo com checklist vazio, e os itens entram desmarcados com id novo',()=>{
 assert.match(form,/const modeloChecklist = f\.checklistItens\.some\(\(x\) => x\.titulo\.trim\(\)\) \? null : checklistModeloMeta\(db\.metas, \{ titulo: f\.titulo, setor: f\.setor, associacao_tipo: f\.associacao_tipo, devolutiva: f\.devolutiva, excluirId: meta\?\.id \}\);/);
 assert.match(form,/checklistItens: modeloChecklist\.itens\.map\(\(titulo\) => \(\{ id: uid\("c"\), titulo, concluido: false \}\)\)/);
 assert.match(form,/\{modeloChecklist && <button className="btn btn-sm"[^>]*onClick=\{usarModeloChecklist\}/,'só com o toque');
});
