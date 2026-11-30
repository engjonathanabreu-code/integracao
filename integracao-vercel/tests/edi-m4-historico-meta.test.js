import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {descreverMudancasMeta} from '../src/metas-edicao.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const nomes={u1:'Ana',u2:'Bruno',u3:'Carla'};
const nomeUsuario=id=>nomes[id]||'usuário removido';
const antes={titulo:'Levantar matrícula',status:'Em andamento',prazo:'2026-12-01',semana_inicio:'2026-11-23',setor:'Projetos',responsaveis:['u1','u2'],observacoes:'',associacao_tipo:'avulsa',associacao_id:'',devolutiva:null};

test('EDI-M4: o histórico grava de X para Y em cada campo alterado',()=>{
 const depois={...antes,titulo:'Levantar matrícula atualizada',status:'Concluído',prazo:'',semana_inicio:'2026-11-30',setor:'',responsaveis:['u1','u3'],observacoes:'Pedir ao cartório'};
 assert.deepEqual(descreverMudancasMeta(antes,depois,{nomeUsuario}),[
  'título: de "Levantar matrícula" para "Levantar matrícula atualizada"',
  'status: de Em andamento para Concluído',
  'prazo: de 01/12/2026 para sem prazo',
  'semana: de 23/11/2026 para 30/11/2026',
  'setor: de Projetos para sem setor',
  'responsáveis: de Ana, Bruno para Ana, Carla',
  'observações: de em branco para "Pedir ao cartório"',
 ]);
});

test('EDI-M4: só os campos que o formulário mudou entram, e textos longos são resumidos',()=>{
 const depois={...antes,status:'Concluído',titulo:'Outro título'};
 assert.deepEqual(descreverMudancasMeta(antes,depois,{campos:{status:true},nomeUsuario}),['status: de Em andamento para Concluído'],'campo mudado por outra pessoa não é atribuído a esta edição');
 assert.deepEqual(descreverMudancasMeta(antes,{...antes},{nomeUsuario}),[]);
 const longo='a'.repeat(200);
 const [linha]=descreverMudancasMeta(antes,{...antes,observacoes:longo},{nomeUsuario});
 assert.ok(linha.length<120,'o histórico não copia o texto inteiro');
 assert.match(linha,/…"$/);
 assert.deepEqual(descreverMudancasMeta({...antes,responsaveis:['u9']},{...antes,responsaveis:[]},{nomeUsuario}),['responsáveis: de usuário removido para ninguém']);
});

test('EDI-M4: associação e devolutiva aparecem quando mudam',()=>{
 const rotuloAssociacao=x=>x.associacao_tipo==='nucleo'?`Processo · ${x.associacao_id}`:'';
 assert.deepEqual(descreverMudancasMeta(antes,{...antes,associacao_tipo:'nucleo',associacao_id:'N1'},{nomeUsuario,rotuloAssociacao}),['associação: de avulsa para Processo · N1']);
 assert.deepEqual(descreverMudancasMeta({...antes,devolutiva:{origem:'ORI'}},{...antes,devolutiva:null},{nomeUsuario}),['deixou de ser devolutiva (dados guardados)']);
 assert.deepEqual(descreverMudancasMeta(antes,{...antes,devolutiva:{origem:'ORI'}},{nomeUsuario}),['marcada como devolutiva']);
 assert.deepEqual(descreverMudancasMeta({...antes,devolutiva:{origem:'ORI',prazo:'2026-12-01'}},{...antes,devolutiva:{origem:'ORI',prazo:'2026-12-02'}},{nomeUsuario}),[],'datas da devolutiva já aparecem no prazo da meta');
});

test('EDI-M4: a edição usa a regra no histórico da meta e no registro de auditoria',()=>{
 assert.match(formulario,/const mud = descreverMudancasMeta\(inicial, base, opcoesMudanca\);/);
 assert.match(formulario,/const antesQ = \{ \.\.\.q \};/,'o valor anterior é o da meta no momento da gravação');
 assert.match(formulario,/registrarHistoricoMeta\(d, q, "Editada", `Dados da meta atualizados: \$\{mudQ\.join\("; "\) \|\| "sem mudanças"\}\.`, usuario\);/);
 assert.doesNotMatch(formulario,/mud\.push\("título"\)/,'o registro antigo, só com o nome do campo, saiu');
});
