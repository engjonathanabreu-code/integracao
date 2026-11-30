import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resumoAntesDeSalvarMeta} from '../src/metas-resumo-salvar.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const form=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const nomes={u1:'Ana',u2:'Bruno',u3:'Carla'},nome=id=>nomes[id]||id;
const base={titulo:'Levantamento',prazo:'2026-11-13',semana_inicio:'2026-11-09',status:'Em andamento',setor:'Topografia',responsaveis:['u1','u2'],checklistItens:[{titulo:'GPS'}],devolutiva:false};

test('USO-M7: na edição, o resumo lista só o que muda, com o valor antes e depois',()=>{
 assert.deepEqual(resumoAntesDeSalvarMeta(base,structuredClone(base),nome),[],'sem mudança, sem resumo');
 const depois={...base,prazo:'2026-11-20',setor:'',responsaveis:['u2','u3'],checklistItens:[{titulo:'GPS'},{titulo:'Fotos'},{titulo:' '}]};
 assert.deepEqual(resumoAntesDeSalvarMeta(base,depois,nome),['Prazo: 13/11/2026 → 20/11/2026','Setor: Topografia → sem setor','Responsáveis: entra Carla; sai Ana','Checklist: 2 itens (antes 1)']);
 assert.deepEqual(resumoAntesDeSalvarMeta(base,{...base,responsaveis:['u1','u2','u3'],prazo:''},nome),['Prazo: 13/11/2026 → sem prazo','Responsáveis: entra Carla']);
 assert.deepEqual(resumoAntesDeSalvarMeta({...base,devolutiva:true,prazoDev:'2026-12-01'},{...base,devolutiva:true,prazoDev:'2026-12-05'},nome),['Prazo: 01/12/2026 → 05/12/2026'],'devolutiva usa o prazo final');
});

test('USO-M7: na meta nova, o resumo diz para quem, semana, prazo e checklist',()=>{
 assert.deepEqual(resumoAntesDeSalvarMeta(null,{...base,responsaveis:[]},nome),[],'sem responsável ainda não há resumo');
 assert.deepEqual(resumoAntesDeSalvarMeta(null,base,nome),['Para Ana e Bruno, semana de 09/11/2026, prazo 13/11/2026, 1 item no checklist.']);
 assert.deepEqual(resumoAntesDeSalvarMeta(null,{...base,prazo:'',checklistItens:[]},nome),['Para Ana e Bruno, semana de 09/11/2026, sem prazo.']);
});

test('USO-M7: o resumo aparece no formulário, comparando com o que estava quando ele abriu',()=>{
 assert.match(form,/resumoAntesDeSalvarMeta\(nova \? null : camposIniciais\.current, \{ \.\.\.f, semana_inicio: semanaAoSalvar\(f\.semana_inicio, meta\?\.semana_inicio\) \}, /);
 assert.match(form,/\{nova \? "Ao salvar, a meta será criada" : "Ao salvar, muda"\}/);
});

test('USO-M7: o resumo mostra a semana que será gravada (a segunda-feira), não a data digitada',async()=>{
 const {default:vm}=await import('node:vm');
 const {semanaAoSalvar}=await import('../src/metas-semana.js');
 const m=form.match(/resumoAntesDeSalvarMeta\(nova \? null : camposIniciais\.current, (.+?), \(id\) =>/);
 assert.ok(m,'chamada do resumo encontrada');
 const depoisDe=(f,meta)=>vm.runInNewContext(`(${m[1]})`,{f,meta,semanaAoSalvar});
 const salva={...base,semana_inicio:'2026-11-30'};
 // Edição: a quarta 02/12 é gravada como a segunda 30/11, então a semana não muda.
 assert.deepEqual(resumoAntesDeSalvarMeta(salva,depoisDe({...salva,semana_inicio:'2026-12-02'},salva),nome),[]);
 assert.deepEqual(resumoAntesDeSalvarMeta(salva,depoisDe({...salva,semana_inicio:'2026-12-09'},salva),nome),['Semana: 30/11/2026 → 07/12/2026']);
 // Meta nova com a quarta 02/12: o resumo diz a semana de 30/11, como será gravada.
 assert.deepEqual(resumoAntesDeSalvarMeta(null,depoisDe({...base,semana_inicio:'2026-12-02'},null),nome),['Para Ana e Bruno, semana de 30/11/2026, prazo 13/11/2026, 1 item no checklist.']);
});
