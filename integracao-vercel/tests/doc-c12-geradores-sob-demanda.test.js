import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parseHTML} from 'linkedom';
import {documentoPdf,documentoDocx} from '../src/geradores-documento.js';

const src=new URL('../src/',import.meta.url);
const arquivos=fs.readdirSync(src,{recursive:true}).filter(f=>/\.(jsx?|mjs)$/.test(f));
// Só importações estáticas (import ... from "x" / import "x"); import("x") fica de fora.
const estaticas=texto=>[...texto.matchAll(/^\s*import\s+(?:[^'"();]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)].map(m=>m[1]);

test('DOC-C12: nenhuma tela importa os geradores de PDF e Word na abertura do sistema',()=>{
 const pesadas=new Set(['jspdf','docx','jszip']);
 const geradores=new Set(['documento-pdf.js','documento-docx.js']);
 const violacoes=[];
 for(const f of arquivos){
  const nome=path.basename(f),texto=fs.readFileSync(new URL(f,src),'utf8');
  for(const alvo of estaticas(texto)){
   if(geradores.has(path.basename(alvo)))violacoes.push(`${f} importa ${alvo}`);
   if(pesadas.has(alvo)&&!geradores.has(nome))violacoes.push(`${f} importa ${alvo}`);
  }
 }
 assert.deepEqual(violacoes,[]);
 const app=fs.readFileSync(new URL('App.jsx',src),'utf8');
 assert.match(app,/import \{ documentoPdf, documentoDocx \} from "\.\/geradores-documento\.js";/);
 const atalhos=fs.readFileSync(new URL('geradores-documento.js',src),'utf8');
 assert.match(atalhos,/import\("\.\/documento-pdf\.js"\)/);
 assert.match(atalhos,/import\("\.\/documento-docx\.js"\)/);
});

test('DOC-C12: atalhos carregam o gerador na primeira chamada e devolvem o mesmo arquivo',async()=>{
 assert.deepEqual(Object.keys(documentoPdf).sort(),['baixarPdf','gerarPdf']);
 assert.deepEqual(Object.keys(documentoDocx).sort(),['baixarDocx','gerarDocx']);
 const parse=html=>parseHTML('<html><body>'+html+'</body></html>').document;
 const pdf=await documentoPdf.gerarPdf('<p>Relatório de teste</p>','Teste',{ativo:false},{parse});
 assert.equal(pdf.type,'application/pdf');
 assert.ok(pdf.size>0);
 const docx=await documentoDocx.gerarDocx('<p>Relatório de teste</p>','Teste',{ativo:false},{parse});
 assert.ok(docx.size>0);
 const zip=new Uint8Array(await docx.arrayBuffer());
 assert.equal(String.fromCharCode(zip[0],zip[1]),'PK');
});
