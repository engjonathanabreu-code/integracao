import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {variantesDocumento,tipoDocumento,outrosComDocumento,registrosLocais,consultarDocumentoNoServidor,confirmacaoDocumentoRepetido,descreverCadastros} from '../src/documento-repetido.js';
import {conferirNovoMorador} from '../src/novo-morador.js';
import {declaracoes,lerSrc} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
const fonteNovo=lerSrc('ModalMorador.jsx');
const novo=fonteNovo.slice(fonteNovo.indexOf('function ModalMorador('),fonteNovo.indexOf('function ModalMorador(')+40000);
const CPF='529.982.247-25',CPF2='111.444.777-35';

test('EDI-C6/COD-C4: documento comparado pelos dígitos, com ou sem máscara',()=>{
 assert.deepEqual(variantesDocumento('52998224725'),['52998224725','529.982.247-25']);
 assert.deepEqual(variantesDocumento('11.222.333/0001-81'),['11222333000181','11.222.333/0001-81']);
 assert.deepEqual(variantesDocumento('123'),[]);
 assert.equal(tipoDocumento('11222333000181'),'CNPJ');assert.equal(tipoDocumento(CPF),'CPF');
});

test('EDI-C6/COD-C4: outros cadastros com o mesmo documento, sem o próprio e sem repetir o mesmo cliente',()=>{
 const registros=[
  {id:'p1',financeiroRef:'c1',codigo:'CAM_001',nome:'Maria',remessaId:'r1',documento:CPF},
  {id:'c1',financeiroRef:'c1',codigo:'CAM_001',nome:'Maria',remessaId:'r1',documento:'52998224725'},
  {id:'p2',financeiroRef:'c2',codigo:'ITA_010',nome:'Maria S.',remessaId:'r9',documento:'52998224725'},
  {id:'c2',financeiroRef:'c2',codigo:'ITA_010',nome:'Maria S.',remessaId:'r9',documento:CPF},
  {id:'p3',codigo:'BAL_002',nome:'Outra',remessaId:'r5',documento:CPF2},
 ];
 assert.deepEqual(outrosComDocumento(registros,{id:'p1',financeiroRef:'c1'},CPF).map(o=>o.codigo),['ITA_010'],'o próprio cliente (pela ficha ou pelo Financeiro) não conta');
 assert.deepEqual(outrosComDocumento(registros,{id:'novo'},'52998224725').map(o=>o.codigo),['CAM_001','ITA_010']);
 assert.deepEqual(outrosComDocumento(registros,{id:'novo'},'123'),[]);
 const locais=registrosLocais([{id:'x',codigo:'A',requerente:{nome:'Z',cpf:CPF}},{id:'y',_resumo:true,requerente:{cpf:''}},{id:'z',codigo:'PJ',requerente:{nome:'Empresa',tipoPessoa:'juridica',cpf:'',cnpj:'11.222.333/0001-81'}}]);
 assert.deepEqual(locais.map(l=>[l.id,l.documento]),[['x',CPF],['z','11.222.333/0001-81']],'resumos não trazem documento');
});

test('EDI-C6/COD-C4: a consulta ao servidor filtra só o documento digitado nas duas fontes',async()=>{
 const chamadas=[];
 const lerTabela=async(tabela,campos,filtro)=>{chamadas.push({tabela,campos,filtro});
  return tabela==='fin_receb_clientes'?[{id:'c7',nome:'João',codigo:'NAV_007',municipio_id:'m2',remessa_id:'r2',cpf_cnpj:'52998224725'}]:[{registro_id:'p8',referencia_id:null,nome:'João',codigo:'PEN_001',municipioId:'m3',remessaId:'r3',documento:CPF}];};
 const r=await consultarDocumentoNoServidor(CPF,lerTabela);
 assert.deepEqual(r.map(x=>[x.id,x.codigo,x.municipioId]),[['c7','NAV_007','m2'],['p8','PEN_001','m3']]);
 const lista=encodeURIComponent('("52998224725","529.982.247-25")');
 assert.equal(chamadas[0].filtro,`&cpf_cnpj=in.${lista}`);
 assert.equal(chamadas[1].filtro,`&colecao=eq.processos&dados->requerente->>cpf=in.${lista}`);
 assert.ok(!chamadas.some(c=>/cpf_cnpj/.test(c.campos)&&c.tabela!=='fin_receb_clientes'));
 assert.deepEqual(await consultarDocumentoNoServidor('123',()=>{throw new Error('não deveria consultar');}),[]);
 await consultarDocumentoNoServidor('11.222.333/0001-81',async(t,c,f)=>{if(t==='integracao_moradores')assert.match(f,/dados->requerente->>cnpj=in\./);return [];});
});

test('EDI-C6: a ficha pede confirmação ao salvar documento já usado em outro cadastro',()=>{
 const onde=o=>({r2:'Navegantes 02'})[o.remessaId]||'';
 const c=confirmacaoDocumentoRepetido([{codigo:'NAV_007',nome:'João',remessaId:'r2'}],CPF,onde);
 assert.deepEqual(c,{titulo:'CPF já usado em outro cadastro',texto:'Este CPF também está em NAV_007 João (Navegantes 02). Pode ser a mesma pessoa com outro lote; se for erro de digitação, volte e corrija.',rotuloBotao:'Salvar mesmo assim'});
 assert.equal(confirmacaoDocumentoRepetido([],CPF),null);
 assert.equal(descreverCadastros([1,2,3,4,5].map(i=>({codigo:`C${i}`,nome:'N'}))),'C1 N; C2 N; C3 N e mais 2');
 assert.match(ficha,/if \(documentoNovo && documentoNovo !== documentoDe\(baseFormulario\.current\) && documentoConfirmado\.current !== documentoNovo\) \{/,'só o documento digitado nesta edição é conferido');
 assert.match(ficha,/setModal\(\{ tipo: "confirmar", \.\.\.confirmacaoDocumentoRepetido\(outros, documentoNovo, \(o\) => ondeCadastro\(db, o\)\), onConfirmar: \(\) => \{ setModal\(null\); documentoConfirmado\.current = documentoNovo; salvar\(\); \} \}\); return; \}/);
 assert.match(fonte,/async function procurarDocumentoRepetido\(db, atual, documento\) \{[\s\S]{0,900}catch \{ return outrosComDocumento\(locais, atual, documento\); \}/,'sem servidor fica a conferência local, sem travar');
});

test('COD-C4: Novo morador confere o CPF em outras remessas e municípios antes de criar',()=>{
 const entrada={remessaId:'r1',prefixoMunicipio:'CAM',codigoGerado:'CAM_003',nome:'José da Silva',cpf:CPF};
 const conferir=extra=>conferirNovoMorador({...entrada,...extra},[],[]).erros;
 assert.deepEqual(conferir({}),[]);
 assert.deepEqual(conferir({conferindoDocumento:true}),['Aguarde a conferência do CPF nos outros cadastros']);
 assert.deepEqual(conferir({documentoRepetido:1}),['Confirme o cadastro com CPF já usado em outro cadastro']);
 assert.deepEqual(conferir({documentoRepetido:1,confirmaDocumentoRepetido:true}),[]);
 const mesmaRemessa=conferirNovoMorador({...entrada,documentoRepetido:1},[{remessaId:'r1',codigo:'CAM_001',requerente:{nome:'X',cpf:CPF}}],[]);
 assert.deepEqual(mesmaRemessa.erros,['Confirme o cadastro com CPF repetido'],'na mesma remessa vale o aviso que já existia');
 assert.match(novo,/procurarDocumentoRepetido\(db, \{ id: idMorador\.current \}, d\)/);
 // Fase 3 (nova unidade): o cadastro de origem da cópia não conta como CPF repetido.
 assert.match(novo,/const outrosDoc = docAtual\.outros\.filter\(\(o\) => !ehOrigemDaNovaUnidade\(o, origem\)\);/);
 assert.match(novo,/documentoRepetido: outrosDoc\.length, confirmaDocumentoRepetido: confirmaDocRepetido, conferindoDocumento: docAtual\.conferindo/);
 assert.match(novo,/Este CPF já está em \{descreverCadastros\(docFora, \(o\) => ondeCadastro\(db, o\)\)\}/);
});

test('EDI-C6: relatório de documentos repetidos (somente leitura) agrupa pelos dígitos e esconde o documento',async()=>{
 const relatorio=await readFile(new URL('../supabase/operacoes/pente-fino-onda2/20261129140000_relatorio-documentos-repetidos.sql',import.meta.url),'utf8');
 const reversao=await readFile(new URL('../supabase/operacoes/pente-fino-onda2/relatorio-documentos-repetidos-reversao.sql',import.meta.url),'utf8');
 const semComentarios=t=>t.replace(/--[^\n]*/g,'');
 assert.doesNotMatch(semComentarios(relatorio),/\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b/i,'o relatório não altera nada');
 assert.doesNotMatch(semComentarios(reversao),/\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b/i);
 const pg=new PGlite();
 try{
  await pg.exec(`
   create table public.fin_receb_municipios(id uuid primary key,nome text);
   create table public.fin_receb_remessas(id uuid primary key,nome text);
   create table public.fin_receb_clientes(id uuid primary key,codigo text,nome text,municipio_id uuid,remessa_id uuid,cpf_cnpj text,ativo bool default true);
   create table public.integracao_moradores(colecao text,registro_id text,referencia_id uuid,dados jsonb);
   insert into public.fin_receb_municipios values('00000000-0000-0000-0000-0000000000a1','Camboriú'),('00000000-0000-0000-0000-0000000000a2','Navegantes');
   insert into public.fin_receb_remessas values('00000000-0000-0000-0000-0000000000b1','Remessa 1'),('00000000-0000-0000-0000-0000000000b2','Remessa 2');
   insert into public.fin_receb_clientes(id,codigo,nome,municipio_id,remessa_id,cpf_cnpj) values
    ('00000000-0000-0000-0000-000000000001','CAM_001','Maria','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','529.982.247-25'),
    ('00000000-0000-0000-0000-000000000002','NAV_007','Maria S.','00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000b2','52998224725'),
    ('00000000-0000-0000-0000-000000000003','CAM_002','Sozinho','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','111.444.777-35'),
    ('00000000-0000-0000-0000-000000000004','CAM_003','Sem documento','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',null),
    ('00000000-0000-0000-0000-000000000005','CAM_004','Sem documento 2','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','');
   insert into public.integracao_moradores values
    ('processos','p-local',null,'{"codigo":"CAM_009","municipioId":"00000000-0000-0000-0000-0000000000a1","remessaId":"00000000-0000-0000-0000-0000000000b1","requerente":{"nome":"Maria ficha","cpf":"529.982.247-25"}}'),
    ('processos','p-vinculada','00000000-0000-0000-0000-000000000003','{"requerente":{"nome":"Sozinho","cpf":"111.444.777-35"}}'),
    ('processos','p-pj',null,'{"codigo":"PJ_1","requerente":{"nome":"Empresa","tipoPessoa":"juridica","cpf":"","cnpj":"11.222.333/0001-81"}}'),
    ('processos','p-pj2',null,'{"codigo":"PJ_2","requerente":{"nome":"Empresa filial","tipoPessoa":"juridica","cnpj":"11222333000181"}}');
  `);
  const {rows}=await pg.query(relatorio);
  assert.deepEqual(rows.map(r=>[Number(r.grupo),Number(r.cadastros),Number(r.municipios),r.tipo,r.final_documento,r.codigo,r.municipio]),[
   [1,3,2,'CPF','…4725','CAM_001','Camboriú'],
   [1,3,2,'CPF','…4725','CAM_009','Camboriú'],
   [1,3,2,'CPF','…4725','NAV_007','Navegantes'],
   [2,2,0,'CNPJ','…0181','PJ_1',null],
   [2,2,0,'CNPJ','…0181','PJ_2',null],
  ],'ficha já ligada ao Financeiro não conta duas vezes; vazio e nulo ficam fora');
  assert.ok(!JSON.stringify(rows).includes('52998224725')&&!JSON.stringify(rows).includes('529.982'),'o documento completo não aparece');
  const r=await pg.query(reversao);assert.equal(r.rows.length,1);
 }finally{await pg.close();}
});
