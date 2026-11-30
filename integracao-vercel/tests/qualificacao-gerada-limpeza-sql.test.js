import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {qualificacaoParaGravar} from '../src/qualificacoes-nucleo.js';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda4/'+p,import.meta.url),'utf8');

test('BD-C5: limpeza tira só o texto gerado gravado, igual ao que o app passa a gravar',async()=>{
 const pg=new PGlite();
 try{
  const gerada={textos:{simples:'S gerado.',completa:'C gerado.',crf:'CRF do Integrado.'},origem:{simples:'gerada',completa:'gerada',crf:'migrada'},faltas:{simples:['RG'],completa:['RG']},atualizadoEm:'t',por:'p',desatualizada:false};
  const mista={textos:{simples:'S gerado.',completa:'C editado à mão.'},origem:{simples:'gerada',completa:'editada'},faltas:{simples:[],completa:[]},desatualizada:true};
  const migrada={textos:{completa:'C do Integrado.',basica:'Básica.'},origem:{completa:'migrada',basica:'migrada'}};
  const fichas={g:{codigo:'A',qualificacao:gerada,requerente:{nome:'X'}},m:{codigo:'B',qualificacao:mista},i:{codigo:'C',qualificacao:migrada},s:{codigo:'D'},n:{codigo:'E',qualificacao:null}};
  await pg.exec(`create table public.integracao_moradores(colecao text,registro_id text,dados jsonb not null,primary key(colecao,registro_id));`);
  for(const [k,v] of Object.entries(fichas))await pg.query('insert into public.integracao_moradores values($1,$2,$3)',['processos',k,JSON.stringify(v)]);
  await pg.query('insert into public.integracao_moradores values($1,$2,$3)',['outra','g',JSON.stringify(fichas.g)]);
  const sql=await ler('20261201190300_qualificacao_gerada_limpeza.sql');
  await pg.exec(sql);
  const ler1=async(c,r)=>(await pg.query('select dados from public.integracao_moradores where colecao=$1 and registro_id=$2',[c,r])).rows[0].dados;
  const g=await ler1('processos','g');
  assert.deepEqual(g.qualificacao,{textos:{crf:'CRF do Integrado.'},origem:{simples:'gerada',completa:'gerada',crf:'migrada'},faltas:{},atualizadoEm:'t',por:'p',desatualizada:false});
  assert.deepEqual({...g,qualificacao:undefined},{...fichas.g,qualificacao:undefined},'o resto da ficha não muda');
  // Mesmo resultado que o app grava (a não ser a data e o autor do salvamento).
  const app=qualificacaoParaGravar(gerada,{por:'p',agora:'t'});
  assert.deepEqual(g.qualificacao.textos,app.textos);assert.deepEqual(g.qualificacao.faltas,app.faltas);assert.deepEqual(g.qualificacao.origem,app.origem);
  assert.deepEqual((await ler1('processos','m')).qualificacao,{textos:{completa:'C editado à mão.'},origem:{simples:'gerada',completa:'editada'},faltas:{completa:[]},desatualizada:true});
  assert.deepEqual((await ler1('processos','i')).qualificacao,migrada,'migrados ficam');
  assert.deepEqual(await ler1('processos','s'),fichas.s);assert.deepEqual(await ler1('processos','n'),fichas.n);
  assert.deepEqual(await ler1('outra','g'),fichas.g,'outras coleções não mudam');
  const depois=(await pg.query('select registro_id,dados from public.integracao_moradores order by 1,2')).rows;
  await pg.exec(sql);
  assert.deepEqual((await pg.query('select registro_id,dados from public.integracao_moradores order by 1,2')).rows,depois,'idempotente');
  await pg.exec(await ler('qualificacao_gerada_limpeza-reversao.sql'));
  assert.deepEqual((await pg.query('select registro_id,dados from public.integracao_moradores order by 1,2')).rows,depois,'a reversão não altera nada');
 }finally{await pg.close();}
});
