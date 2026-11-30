import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import JSZip from 'jszip';
import {htmlRelatorioDevolutiva,nomeArquivoDevolutiva,temRelatorioDevolutiva} from '../src/devolutiva-relatorio.js';
import {gerarPdf} from '../src/documento-pdf.js';
import {gerarDocx} from '../src/documento-docx.js';

const parse=html=>parseHTML('<html><body>'+html+'</body></html>').document;
const dataHoraBR=iso=>`[${iso}]`;
const meta={id:'m1',titulo:'Devolutiva <Cartório> & Prefeitura',status:'Em andamento',responsaveis:['u1'],devolutiva:{origem:'ORI',chegada:'2026-11-03',prazo:'2026-12-01',analiseIA:{
 etapa1:{resumo:'Cartório pede ajustes no memorial.',itens:[{id:'i1',categoria:'memoriais',descricao:'Corrigir a área do lote 3.',statusEsperado:'Área igual à planta'},{id:'i2',categoria:'pessoas',descricao:'Incluir CPF do cônjuge.'}],naoIdentificado:['Carimbo ilegível na página 2'],conferencia:{em:'2026-11-04T10:00:00Z',por:'Ana'}},
 etapa2:{resumo:'Falta o CPF.',itens:[{refItemId:'i1',status:'corrigido'},{refItemId:'i2',status:'nao_corrigido',observacao:'CPF ausente'}],pendencias:[{descricao:'CPF do cônjuge',refItemId:'i2',oQueFazer:'Pedir ao morador.'}],geradoEm:'2026-11-10T12:00:00Z',por:'Bruno'}}}};

test('DOC-M1: relatório da devolutiva traz dados, etapas e escapa o texto vindo da IA',()=>{
 const html=htmlRelatorioDevolutiva(meta,{contexto:'Processo · Núcleo Centro',categorias:{memoriais:'Memoriais descritivos',pessoas:'Dados de pessoas'},responsaveis:['Carla'],geradoEm:'2026-11-30T09:00:00Z',geradoPor:'Diego',dataHoraBR});
 assert.match(html,/<h1>Relatório da devolutiva<\/h1>/);
 assert.match(html,/Devolutiva &lt;Cartório&gt; &amp; Prefeitura/);
 assert.doesNotMatch(html,/<Cartório>/);
 for(const t of ['Processo · Núcleo Centro','Recebida em:</b> 03/11/2026','Prazo para responder:</b> 01/12/2026','Responsáveis:</b> Carla','Memoriais descritivos:</b> Corrigir a área do lote 3. Esperado: Área igual à planta','Exigências conferidas pela equipe (Ana) em [2026-11-04T10:00:00Z].','Carimbo ilegível na página 2','Ainda falta resolver 1 ponto(s).','CPF do cônjuge (item: Incluir CPF do cônjuge.) Como resolver: Pedir ao morador.','<b>Corrigido:</b> Corrigir a área do lote 3.','<b>Não corrigido:</b> Incluir CPF do cônjuge. — CPF ausente','Conferido em [2026-11-10T12:00:00Z] por Bruno.','Relatório gerado pelo Integração em [2026-11-30T09:00:00Z] por Diego.'])
  assert.ok(html.includes(t),t);
});

test('DOC-M1: sem etapa 2 avisa que a conferência não foi feita; sem análise não oferece o botão',()=>{
 const so1={...meta,devolutiva:{...meta.devolutiva,analiseIA:{etapa1:{resumo:'R',itens:[]}}}};
 const html=htmlRelatorioDevolutiva(so1,{dataHoraBR});
 assert.match(html,/ainda não conferidas pela equipe/);
 assert.match(html,/Nenhuma exigência listada/);
 assert.match(html,/etapa 2\) ainda não foi feita/);
 assert.equal(temRelatorioDevolutiva(so1),true);
 assert.equal(temRelatorioDevolutiva({devolutiva:{}}),false);
 assert.equal(temRelatorioDevolutiva(null),false);
 assert.equal(nomeArquivoDevolutiva(meta),'relatorio-devolutiva-devolutiva-cartorio-prefeitura');
 assert.equal(nomeArquivoDevolutiva({titulo:'***'}),'relatorio-devolutiva-sem-titulo');
});

test('DOC-M1: o relatório sai pelos geradores existentes de PDF e Word',async()=>{
 const html=htmlRelatorioDevolutiva(meta,{categorias:{},dataHoraBR});
 const pdf=await gerarPdf(html,'Relatório da devolutiva',{ativo:false},{parse});
 assert.equal(pdf.type,'application/pdf');assert.ok(pdf.size>1000);
 const docx=await gerarDocx(html,'Relatório da devolutiva',{ativo:false},{parse});
 const xml=await (await JSZip.loadAsync(await docx.arrayBuffer())).file('word/document.xml').async('string');
 assert.match(xml,/Relatório da devolutiva/);
 assert.match(xml,/Corrigir a área do lote 3\./);
});

test('DOC-M1: tela do relatório oferece PDF e Word com as permissões de exportar',()=>{
 const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 const ini=app.indexOf('function ModalRelatorioDevolutiva(');
 const modal=app.slice(ini,app.indexOf('\n}\n',ini));
 assert.match(modal,/await exigirAcao\("metas", "exportar"\); await exigirAcao\("documentos", "exportar"\);/);
 assert.match(modal,/documentoPdf\.baixarPdf\(html/);
 assert.match(modal,/documentoDocx\.baixarDocx\(html/);
 assert.match(modal,/Baixar devolutiva em PDF/);
 assert.match(modal,/Baixar devolutiva em Word/);
 assert.match(modal,/carregarTimbradoDocumento\(db, nucleoDaMeta\(db, meta\)\?\.municipioId\)/);
 assert.equal((app.match(/<ModalRelatorioDevolutiva db=\{db\} usuario=\{usuario\} meta=/g)||[]).length,2);
});
