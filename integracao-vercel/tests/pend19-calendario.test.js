import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RECORRENCIAS_EVENTO,REGRAS_VALIDADORES,validarRegistro} from '../src/validadores.js';
import {regraDaFalha,detalhesValidacaoLocal} from '../src/diagnostico-validacao.js';
import {listaAposTrecho} from '../scripts/contrato-app-banco.mjs';

const raiz=new URL('../',import.meta.url);
const ler=c=>readFileSync(new URL(c,raiz),'utf8');
const erro=(message,extra)=>Object.assign(new Error(message),extra);
// Dia e hora de Brasília escritos à mão (o sistema usa o dia de Brasília; nada de toISOString para o dia).
const evento=x=>({id:'e1',titulo:'Reunião',inicio:'2026-12-10T09:00:00',fim:'2026-12-10T10:00:00',status:'ativo',recorrencia:'nenhuma',recorrenciaAte:'',...x});

test('PEND-19: a tela só oferece as repetições que o banco aceita; "A cada 15 dias" saiu',()=>{
 const app=ler('src/App.jsx');
 const oferecidas=listaAposTrecho(app,'id="evr"').map(([v])=>v);
 assert.ok(!oferecidas.includes('quinzenal'));
 for(const v of oferecidas)assert.ok(RECORRENCIAS_EVENTO.includes(v),v);
 // A mesma lista do CHECK de produção (catálogo) e de erp_collab_private.mutate.
 const mutate=ler('tests/fixtures/chat-mutate-producao.sql');
 assert.match(mutate,new RegExp(`repeat_rule not in \\(${RECORRENCIAS_EVENTO.map(v=>`'${v}'`).join(',')}\\)`));
});

test('PEND-19: repetição que o banco recusa é barrada na tela, na criação e quando muda',()=>{
 const [p]=validarRegistro('eventos',evento({recorrencia:'quinzenal',recorrenciaAte:'2027-01-10'}));
 assert.deepEqual([p.campo,p.regra],['recorrencia','erp_eventos_recorrencia_check']);
 assert.ok(REGRAS_VALIDADORES.has(p.regra));
 assert.match(p.mensagem,/^Repetir: .*Escolha Não repete, Toda semana ou Todo mês\.$/);
 for(const r of RECORRENCIAS_EVENTO)assert.deepEqual(validarRegistro('eventos',evento({recorrencia:r})),[],r);
 // Registro existente: só quando a repetição muda nesta gravação (valor antigo nunca impede outra alteração).
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'quinzenal',titulo:'Outro'}),evento({recorrencia:'quinzenal'})),[]);
 assert.equal(validarRegistro('eventos',evento({recorrencia:'quinzenal'}),evento({recorrencia:'semanal'})).length,1);
 // Rascunho cancelado não é criado no servidor.
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'quinzenal',status:'cancelado'})),[]);
});

test('PEND-19: a recusa do servidor para a repetição (texto de hoje, CHECK ou chave) tem a mesma regra e o mesmo campo',()=>{
 for(const e of [erro('Recorrência inválida',{code:'P0001',status:400}),
  erro('new row for relation "erp_eventos" violates check constraint "erp_eventos_recorrencia_check"',{code:'23514',status:400}),
  erro('x',{code:'P0001',details:JSON.stringify({regra:'erp_eventos_recorrencia_check',campo:'recorrencia'})})]){
  const r=regraDaFalha(e);
  assert.deepEqual([r?.regra,r?.campo],['erp_eventos_recorrencia_check','recorrencia'],e.message);
 }
 // Na lista de pendências, a recusa aponta a criação do evento.
 const item={estado:'bloqueado_validacao',erro:{regra:'erp_eventos_recorrencia_check',codigo:'P0001'},payload:[{action:'evento',tempId:'0b0e6c2a-1111-4222-8333-944455556666',payload:{recorrencia:'quinzenal'}}]};
 assert.deepEqual(detalhesValidacaoLocal(item),{regra:'erp_eventos_recorrencia_check',campo:'recorrencia',tabela:'erp_eventos',referencias:['0b0e6c2a']});
});
