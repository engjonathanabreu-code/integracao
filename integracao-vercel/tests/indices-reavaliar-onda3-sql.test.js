import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda3/'+p,import.meta.url),'utf8');
// A consulta termina com commit; o resultado útil é o do select.
const avaliar=async(pg,arquivo)=>{const r=await pg.exec(await ler(arquivo));return r.find(x=>x.fields?.some(f=>f.name==='avaliacao')).rows;};

test('BD-M9: consulta de reavaliação dos índices de Metas só lê, protege chaves e pede espera nas primeiras 2 semanas',async()=>{
 const sql=await ler('20261130190200_indices_metas_reavaliar.sql');
 assert.match(sql,/set transaction read only/);assert.match(sql,/2026-12-09/);
 assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(drop|delete|update|insert|alter|create)\b/i,'nada além de leitura');
 const pg=new PGlite();
 try{
  await pg.exec(`create table public.metas(id int primary key,created_by int,semana text);
   create table public.meta_historico(id int primary key,meta_id int references metas,created_at timestamptz);
   create index metas_created_by_idx on metas(created_by);
   create index meta_historico_meta_id_idx on meta_historico(meta_id);
   create table public.outra(id int primary key);`);
  const linhas=await avaliar(pg,'20261130190200_indices_metas_reavaliar.sql');
  const por=Object.fromEntries(linhas.map(l=>[l.indice,l.avaliacao]));
  assert.deepEqual(Object.keys(por).sort(),['meta_historico_meta_id_idx','meta_historico_pkey','metas_created_by_idx','metas_pkey']);
  assert.equal(por.metas_pkey,'manter: garante chave ou unicidade');
  assert.equal(por.meta_historico_meta_id_idx,'manter: apoia chave estrangeira');
  assert.equal(por.metas_created_by_idx,'aguardar: estatísticas com menos de 14 dias');
  assert.ok(linhas.every(l=>l.definicao.startsWith('CREATE ')),'traz a definição para recriar');
  assert.equal((await pg.query('select count(*)::int n from pg_indexes where schemaname=\'public\'')).rows[0].n,5,'nenhum índice removido');
 }finally{await pg.close();}
});

test('BD-C10: consulta de reavaliação dos índices de integracao_moradores só lê a tabela de cadastros',async()=>{
 const sql=await ler('20261130190300_indices_moradores_reavaliar.sql');
 assert.match(sql,/set transaction read only/);assert.match(sql,/2026-12-09/);
 assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(drop|delete|update|insert|alter|create)\b/i,'nada além de leitura');
 const pg=new PGlite();
 try{
  await pg.exec(`create table public.usuarios(id int primary key);
   create table public.integracao_moradores(colecao text,registro_id text,criado_por int references usuarios,referencia_id int,updated_at timestamptz,primary key(colecao,registro_id));
   create index integracao_moradores_autor_idx on integracao_moradores(criado_por);
   create index integracao_moradores_referencia_idx on integracao_moradores(referencia_id);
   create index integracao_moradores_atualizado_idx on integracao_moradores(updated_at);`);
  const linhas=await avaliar(pg,'20261130190300_indices_moradores_reavaliar.sql');
  assert.ok(linhas.every(l=>l.tabela==='integracao_moradores'));
  const por=Object.fromEntries(linhas.map(l=>[l.indice,l.avaliacao]));
  assert.equal(por.integracao_moradores_pkey,'manter: garante chave ou unicidade');
  assert.equal(por.integracao_moradores_autor_idx,'manter: apoia chave estrangeira');
  for(const i of ['integracao_moradores_referencia_idx','integracao_moradores_atualizado_idx'])assert.equal(por[i],'aguardar: estatísticas com menos de 14 dias');
 }finally{await pg.close();}
});

// Os contadores de idx_scan são zerados por banco (pg_stat_reset grava pg_stat_database.stats_reset);
// pg_stat_bgwriter.stats_reset não muda com isso. O PGlite não registra resets, então as duas visões
// são simuladas em public, à frente de pg_catalog no search_path.
for(const [arquivo,tabelas] of [
 ['20261130190200_indices_metas_reavaliar.sql','create table public.metas(id int primary key,semana text);create index metas_semana_idx on metas(semana);'],
 ['20261130190300_indices_moradores_reavaliar.sql','create table public.integracao_moradores(colecao text,registro_id text,updated_at timestamptz,primary key(colecao,registro_id));create index integracao_moradores_atualizado_idx on integracao_moradores(updated_at);'],
])test(`BD-M9/BD-C10: ${arquivo} conta os 14 dias desde o reset das estatísticas do banco, não do bgwriter`,async()=>{
 const sql=await ler(arquivo);
 assert.doesNotMatch(sql.replace(/--.*$/gm,''),/pg_stat_bgwriter/);
 const pg=new PGlite();
 try{
  await pg.exec(tabelas);
  const cenario=async(bgwriter,banco)=>{
   await pg.exec(`create or replace view public.pg_stat_bgwriter as select (${bgwriter})::timestamptz as stats_reset;
    create or replace view public.pg_stat_database as select current_database()::name as datname,(${banco})::timestamptz as stats_reset;
    set search_path=public,pg_catalog;`);
   const linhas=await avaliar(pg,arquivo);
   await pg.exec('reset search_path');
   return linhas.find(l=>/_(semana|atualizado)_idx$/.test(l.indice));
  };
  const zerado=await cenario(`'2020-01-01'`,`now() - interval '5 minutes'`);
  assert.equal(zerado.avaliacao,'aguardar: estatísticas com menos de 14 dias','pg_stat_reset() há minutos: aguardar, mesmo com o bgwriter antigo');
  const antigo=await cenario(`now() - interval '1 minute'`,`now() - interval '30 days'`);
  assert.equal(antigo.avaliacao,'candidato a remover (conferir ERP antes)','só o bgwriter foi zerado: os 30 dias de contagem valem');
  const semReset=await cenario('null','null');
  assert.equal(semReset.avaliacao,'aguardar: estatísticas com menos de 14 dias','sem reset registrado vale o início do servidor');
 }finally{await pg.close();}
});
