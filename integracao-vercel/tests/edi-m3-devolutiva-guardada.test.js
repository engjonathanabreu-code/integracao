import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {confirmacaoDesmarcarDevolutiva,devolutivaRestaurada,aplicarDevolutivaEditada} from '../src/metas-edicao.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');
const usuario={id:'u1',nome:'Ana'};
const devolutiva={origem:'Prefeitura',chegada:'2026-11-01',prazo:'2026-11-20',registroId:'mt1',analiseIA:{etapa1:{resumo:'Três exigências',itens:[{id:'iv1',texto:'Corrigir memorial'}]},etapa2:null}};

test('EDI-M3: desmarcar uma devolutiva gravada pede confirmação; meta nova ou sem devolutiva não pergunta',()=>{
 const pergunta=confirmacaoDesmarcarDevolutiva({id:'mt1',devolutiva});
 assert.equal(pergunta.titulo,'Desmarcar a devolutiva?');
 assert.match(pergunta.texto,/análise da IA/);
 assert.match(pergunta.texto,/Nada é apagado/);
 assert.equal(pergunta.rotuloBotao,'Desmarcar devolutiva');
 assert.doesNotMatch(confirmacaoDesmarcarDevolutiva({devolutiva:{origem:'ORI'}}).texto,/análise da IA/,'sem análise, o texto não promete o que não existe');
 assert.equal(confirmacaoDesmarcarDevolutiva(undefined),null);
 assert.equal(confirmacaoDesmarcarDevolutiva({devolutiva:null}),null);
});

test('EDI-M3: ao salvar desmarcada, a devolutiva vai para a guarda com quem e quando; marcar de novo restaura',()=>{
 const meta={id:'mt1',devolutiva:structuredClone(devolutiva)};
 assert.equal(aplicarDevolutivaEditada(meta,null,usuario,'2026-11-29T10:00:00.000Z'),'guardada');
 assert.equal(meta.devolutiva,null,'a meta deixa de ser devolutiva');
 assert.deepEqual(meta.devolutivaGuardada,{...devolutiva,guardadaEm:'2026-11-29T10:00:00.000Z',guardadaPor:'Ana',guardadaPorId:'u1'});
 const restaurada=devolutivaRestaurada(meta);
 assert.deepEqual(restaurada,devolutiva,'os campos de controle não voltam para a devolutiva');
 assert.equal(aplicarDevolutivaEditada(meta,{...restaurada,prazo:'2026-11-25'},usuario,'2026-11-30T10:00:00.000Z'),'restaurada');
 assert.equal(meta.devolutiva.analiseIA.etapa1.resumo,'Três exigências','a análise da IA volta inteira');
 assert.equal(meta.devolutivaGuardada,null);
 assert.equal(aplicarDevolutivaEditada(meta,{...meta.devolutiva,prazo:'2026-11-26'},usuario,'x'),'','editar só as datas não mexe na guarda');
 const avulsa={id:'mt2',devolutiva:null};
 assert.equal(aplicarDevolutivaEditada(avulsa,null,usuario,'x'),'');assert.equal(avulsa.devolutivaGuardada,undefined);
 assert.equal(devolutivaRestaurada({devolutiva}),devolutiva,'devolutiva atual tem prioridade sobre a guarda');
 assert.equal(devolutivaRestaurada(undefined),null);
});

test('EDI-M3: o formulário usa a confirmação existente e grava pela regra que guarda os dados',()=>{
 assert.match(formulario,/if \(!e\.target\.checked\) \{ const pergunta = !nova && confirmacaoDesmarcarDevolutiva\(meta\); if \(pergunta\) \{ setConfirmarDesmarcarDev\(pergunta\); return; \} \}/);
 assert.match(formulario,/<ModalConfirmar \{\.\.\.confirmarDesmarcarDev\} onFechar=\{\(\) => setConfirmarDesmarcarDev\(null\)\} onConfirmar=\{\(\) => \{ setConfirmarDesmarcarDev\(null\); set\("devolutiva", false\); \}\} \/>/);
 assert.match(formulario,/for \(const k of Object\.keys\(alterado\)\) if \(k !== "devolutiva"\) q\[k\] = base\[k\];/);
 // Integração onda 2: a devolutiva editada passa antes por devolutivaAoSalvar (COD-M9), que devolve null ao desmarcar.
 assert.match(formulario,/if \(alterado\.devolutiva\) aplicarDevolutivaEditada\(q, devolutivaAoSalvar\(q\.devolutiva, inicial\.devolutiva, base\.devolutiva\), usuario, new Date\(\)\.toISOString\(\)\);/);
 assert.match(formulario,/devolutiva: f\.devolutiva \? \{ \.\.\.devolutivaRestaurada\(meta\),/,'marcar de novo parte da devolutiva guardada');
});
