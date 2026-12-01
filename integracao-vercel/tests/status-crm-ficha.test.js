// PEND-01: a ficha só oferece os cinco status que o cartão do CRM aceita (CHECK integracao_crm_cards_status_check).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {STATUS_CRM,statusDaFicha,erroStatusFicha,acessoCRM,MOTIVO_STATUS_SEM_CRM} from '../src/crm-regras.js';
import {errosDigitacaoFicha} from '../src/ficha-validacao.js';

const ACEITOS=['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'];
// As nove opções que a ficha oferecia até 30/11/2026: as quatro antigas derrubavam a gravação quando havia cartão.
const ANTIGOS=['Novo','Contato feito','Proposta enviada','Cliente Ativo'];
const fonte=nome=>readFileSync(new URL(`../src/${nome}`,import.meta.url),'utf8');
const selecionaveis=o=>o.opcoes.filter(x=>!x.dis).map(x=>x.v);

test('nenhuma opção selecionável da ficha fica fora das cinco aceitas pelo cartão', () => {
 assert.deepEqual(STATUS_CRM,ACEITOS);
 for(const atual of [...ACEITOS,...ANTIGOS,'',null,undefined,'Legado','cliente novo',' Contrato','constructor'])
  for(const salvo of ['',atual,'Cliente novo']){
   const o=statusDaFicha({atual,salvo});
   assert.deepEqual(selecionaveis(o),ACEITOS,`atual=${atual} salvo=${salvo}`);
   for(const x of o.opcoes)assert.ok(ACEITOS.includes(x.v)||x.dis===true,`${x.v} fora da lista precisa estar desabilitada`);
  }
});

test('valor antigo já gravado aparece como rótulo, não selecionável, com o status atual equivalente', () => {
 for(const [antigo,atual] of [['Novo','Cliente novo'],['Contato feito','Cliente novo'],['Proposta enviada','Negociação'],['Cliente Ativo','Cliente ativo']]){
  const o=statusDaFicha({atual:antigo,salvo:antigo});
  const rotulos=o.opcoes.filter(x=>x.dis);
  assert.deepEqual(rotulos,[{v:antigo,t:`${antigo} (status antigo)`,dis:true}]);
  assert.equal(o.ajuda,`Status antigo. Hoje equivale a "${atual}".`);
 }
 const livre=statusDaFicha({atual:'Legado',salvo:'Legado'});
 assert.deepEqual(livre.opcoes.filter(x=>x.dis).map(x=>x.v),['Legado']);
 assert.match(livre.ajuda,/fora da lista do CRM/);
 for(const s of ACEITOS){const o=statusDaFicha({atual:s,salvo:s});assert.equal(o.opcoes.length,5);assert.equal(o.ajuda,'');}
 // Trocado no formulário, o rótulo antigo some: só restam os cinco.
 assert.equal(statusDaFicha({atual:'Negociação',salvo:'Proposta enviada'}).opcoes.length,5);
});

test('"Não definido" deixa de ser oferecido quando a ficha já tem status gravado', () => {
 assert.equal(statusDaFicha({atual:'',salvo:''}).semVazio,false);
 assert.equal(statusDaFicha({atual:'Contrato',salvo:''}).semVazio,false,'sem status gravado ainda dá para desistir da escolha');
 assert.equal(statusDaFicha({atual:'Contrato',salvo:null}).semVazio,false);
 for(const salvo of [...ACEITOS,...ANTIGOS])assert.equal(statusDaFicha({atual:salvo,salvo}).semVazio,true,salvo);
});

test('sem acesso ao CRM o campo fica bloqueado e mostra o motivo', () => {
 const o=statusDaFicha({atual:'Cliente novo',salvo:'Cliente novo',crm:false});
 assert.equal(o.bloqueado,true);assert.equal(o.ajuda,MOTIVO_STATUS_SEM_CRM);assert.match(o.ajuda,/acesso ao CRM/);
 assert.deepEqual(selecionaveis(statusDaFicha({atual:'Novo',salvo:'Novo',crm:false})),ACEITOS);
 assert.equal(statusDaFicha({atual:'Cliente novo',salvo:'Cliente novo'}).bloqueado,false,'sem informar o acesso, o campo segue como antes');
 // Mesmo critério do banco (integracao_crm_privado.permite('crm')): Administrador, diretores e Comercial, ativos.
 for(const tipo of ['Administrador','Diretor Técnico','Diretor de Projetos','Comercial'])assert.equal(acessoCRM({tipoERP:tipo,ativo:true}).comercial,true,tipo);
 for(const tipo of ['Topografia','Projetos','Pós-protocolo','Jurídico','Financeiro','Atendimentos',''])assert.equal(acessoCRM({tipoERP:tipo,ativo:true}).comercial,false,tipo);
 assert.equal(acessoCRM({tipoERP:'Comercial',ativo:false}).comercial,false);
 assert.match(fonte('PaginaProcesso.jsx'),/<AbaCadastro [^\n]*podeStatusCRM=\{acessoCRM\(usuario\)\.comercial\}/);
 const cadastro=fonte('AbaCadastro.jsx');
 assert.match(cadastro,/const crm = \{ pode: podeStatusCRM, salvo: p\.requerente\?\.statusCRM \};/);
 assert.match(cadastro,/statusDaFicha\(\{[^\n]*crm: crm\?\.pode !== false \}\);\n\s+return <Campo [^\n]*dis=\{dis \|\| s\.bloqueado\} ajuda=\{\(dis \? "" : s\.ajuda\) \|\| ajuda\}/);
});

test('o Salvar recusa status fora dos cinco digitado nesta edição e mantém o que já estava gravado', () => {
 assert.equal(erroStatusFicha('Cliente Ativo','Cliente Ativo'),'','valor antigo intocado não impede salvar outra alteração');
 for(const s of ACEITOS)assert.equal(erroStatusFicha(s,'Proposta enviada'),'',s);
 for(const s of [...ANTIGOS,'Legado','contrato',' Contrato'])assert.match(erroStatusFicha(s,'Cliente novo'),/lista do CRM/,s);
 assert.match(erroStatusFicha('','Cliente novo'),/Não definido/);
 assert.equal(erroStatusFicha('','Cliente novo',false),'','outro requerente não tem cartão: pode voltar a vazio');
 assert.equal(erroStatusFicha('',undefined),'');assert.equal(erroStatusFicha(null,''),'');
 const salvo={requerente:{statusCRM:'Cliente novo'},conjuge:{},corequerentes:[{id:'c1',pessoa:{nome:'Bia',statusCRM:'Contato feito'}}],ocupantes:[]};
 const r=structuredClone(salvo);
 assert.deepEqual(errosDigitacaoFicha(r,salvo,'2026-11-30'),[],'nada mudou: o valor antigo do outro requerente não bloqueia');
 r.requerente.statusCRM='Proposta enviada';r.corequerentes[0].pessoa.statusCRM='Novo';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,'2026-11-30'),['Status do cliente do requerente, que precisa ser um da lista do CRM','Status do cliente de Bia, que precisa ser um da lista do CRM']);
 r.requerente.statusCRM='';r.corequerentes[0].pessoa.statusCRM='';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,'2026-11-30'),['Status do cliente do requerente, que não pode voltar para "Não definido"']);
 r.requerente.statusCRM='Contrato';r.corequerentes[0].pessoa.statusCRM='Perdido';
 assert.deepEqual(errosDigitacaoFicha(r,salvo,'2026-11-30'),[]);
});

test('a ficha usa a lista única; nenhum status antigo é oferecido no código', () => {
 const cadastro=fonte('AbaCadastro.jsx');
 assert.doesNotMatch(cadastro,/const STATUS_CRM\b|ETAPAS_CRM/,'a ficha não monta lista própria');
 assert.equal(cadastro.match(/rot="Status do cliente"/g).length,1,'um único campo de status, dentro de CampoStatusCRM');
 assert.equal(cadastro.match(/papel === "requerente" && <CampoStatusCRM form=\{form\} path=\{P\("statusCRM"\)\} dis=\{dis\} crm=\{crm\}/g).length,2,'pessoa física e jurídica');
 assert.match(cadastro,/function CampoStatusCRM\([^\n]+\n\s+const s = statusDaFicha\(\{ atual: getPath\(form\.rascunho, path\), salvo: path === "requerente\.statusCRM" \? crm\?\.salvo : ""[^\n]*\}\);\n\s+return <Campo [^\n]*opcoes=\{s\.opcoes\}[^\n]*semVazio=\{s\.semVazio\}/);
 assert.match(cadastro,/<option value="" disabled=\{semVazio\}>/);assert.match(cadastro,/<option key=\{o\.v\} value=\{o\.v\} disabled=\{o\.dis\}>/);
 assert.match(cadastro,/const crm = \{[^\n]*salvo: p\.requerente\?\.statusCRM \};/);
 // Os textos antigos só existem, em minúsculas, no mapeamento de crm-regras.js (para ler o que já está gravado).
 // "Novo" fica fora desta busca por ser palavra comum em rótulos de botão.
 const antigos=/["'`](Contato feito|Proposta enviada|Cliente Ativo)["'`]/;
 const dir=new URL('../src/',import.meta.url);
 const comAntigos=readdirSync(dir).filter(n=>/\.(js|jsx)$/.test(n)&&antigos.test(readFileSync(new URL(n,dir),'utf8').replace(/\/\/.*$/gm,'')));
 assert.deepEqual(comAntigos,[]);
});
