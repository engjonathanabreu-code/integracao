import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prazoAntesDaSemana,erroPrazoSemanaMeta,ERRO_PRAZO_ANTES_DA_SEMANA} from '../src/metas-edicao.js';
import {CAMPO_DO_ERRO_META,errosVisiveisMeta} from '../src/interface-regras.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const formulario=declaracoes('ModalMetaERP.jsx','ModalMetaERP');

test('EDI-M6: prazo antes da segunda-feira da semana é recusado; no mesmo dia ou depois, aceito',()=>{
 assert.equal(prazoAntesDaSemana('2026-11-29','2026-11-30'),true);
 assert.equal(prazoAntesDaSemana('2026-11-30','2026-11-30'),false);
 assert.equal(prazoAntesDaSemana('2026-12-04','2026-11-30'),false);
 assert.equal(prazoAntesDaSemana('','2026-11-30'),false,'sem prazo é permitido');
 assert.equal(prazoAntesDaSemana('2026-11','2026-11-30'),false,'data incompleta não é julgada');
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-11-20',semana:'2026-11-30'}),ERRO_PRAZO_ANTES_DA_SEMANA,'meta nova');
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-12-01',semana:'2026-11-30'}),'');
});

test('EDI-M6: meta antiga já incoerente só é bloqueada se o prazo ou a semana forem mexidos',()=>{
 const inicial={prazo:'2026-11-20',semana_inicio:'2026-11-30'};
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-11-20',semana:'2026-11-30',semanaDigitada:'2026-11-30'},inicial),'','editar outro campo continua possível');
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-11-21',semana:'2026-11-30',semanaDigitada:'2026-11-30'},inicial),ERRO_PRAZO_ANTES_DA_SEMANA);
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-11-20',semana:'2026-12-07',semanaDigitada:'2026-12-09'},inicial),ERRO_PRAZO_ANTES_DA_SEMANA);
 assert.equal(erroPrazoSemanaMeta({prazo:'2026-12-02',semana:'2026-11-30'},inicial),'','corrigido, passa');
});

test('EDI-M6: o formulário valida o prazo da meta comum e mostra o erro junto do campo Prazo',()=>{
 assert.equal(CAMPO_DO_ERRO_META[ERRO_PRAZO_ANTES_DA_SEMANA],'prazo');
 assert.deepEqual(errosVisiveisMeta([ERRO_PRAZO_ANTES_DA_SEMANA],{prazo:true}),{prazo:`${ERRO_PRAZO_ANTES_DA_SEMANA}.`});
 assert.match(formulario,/if \(!f\.devolutiva && erroPrazoSemanaMeta\(\{ prazo: f\.prazo, semana: semanaAoSalvar\(f\.semana_inicio, meta\?\.semana_inicio\)/);
 assert.match(formulario,/erros\.push\("O prazo não pode ser antes do início da semana"\)/);
 assert.match(formulario,/htmlFor="mtp"[^\n]*onBlur=\{\(\) => tocar\("prazo"\)\}[^\n]*\{ev\.prazo && <div className="msg-erro" role="alert">\{ev\.prazo\}<\/div>\}/);
});
