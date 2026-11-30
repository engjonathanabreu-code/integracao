import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda3/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base=`create role anon; create role authenticated; create schema integracao_crm_privado;`;
const podeExecutar=(pg,papel,funcao)=>pg.query('select has_function_privilege($1,$2,\'execute\') ok',[papel,funcao]).then(r=>r.rows[0].ok);

test('BD-M8: aplicar o arquivo não apaga nada; a função respeita prazo, piso, lote e metas em andamento',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`${base}
   create table public.integracao_auditoria(colecao text,registro_id text,updated_at timestamptz not null default now(),primary key(colecao,registro_id));
   create table public.metas(id uuid primary key,status text);
   create table public.meta_historico(id uuid primary key,meta_id uuid,created_at timestamptz not null default now());
   insert into integracao_auditoria values('auditoria','velha1',now()-interval '400 days'),('auditoria','velha2',now()-interval '380 days'),('auditoria','nova',now()-interval '10 days');
   insert into metas values('${id(1)}','Concluído'),('${id(2)}','Em andamento');
   insert into meta_historico values('${id(11)}','${id(1)}',now()-interval '800 days'),('${id(12)}','${id(2)}',now()-interval '800 days'),('${id(13)}',null,now()-interval '800 days'),('${id(14)}','${id(1)}',now()-interval '5 days');`);
  const conta=async()=>[(await pg.query('select count(*)::int n from integracao_auditoria')).rows[0].n,(await pg.query('select count(*)::int n from meta_historico')).rows[0].n];
  await pg.exec(await ler('20261130190000_prazo_guarda_historico.sql'));
  await pg.exec(await ler('20261130190000_prazo_guarda_historico.sql'));
  assert.deepEqual(await conta(),[3,4],'aplicar só cria a função');
  const fn='integracao_crm_privado.aplicar_prazo_guarda_historico(interval,interval,integer)';
  assert.equal(await podeExecutar(pg,'authenticated',fn),false);assert.equal(await podeExecutar(pg,'anon',fn),false);
  const chamar=(a,h,l=5000)=>pg.query('select integracao_crm_privado.aplicar_prazo_guarda_historico($1::interval,$2::interval,$3) r',[a,h,l]).then(r=>r.rows[0].r);
  await assert.rejects(chamar('90 days',null),e=>e.code==='22023','piso de 180 dias');
  await assert.rejects(chamar(null,'30 days'),e=>e.code==='22023');
  await assert.rejects(chamar('365 days',null,0),e=>e.code==='22023');
  assert.deepEqual(await chamar(null,null),{integracao_auditoria:0,meta_historico:0},'prazo nulo não mexe');
  assert.deepEqual(await chamar('365 days',null,1),{integracao_auditoria:1,meta_historico:0},'lote limita');
  assert.deepEqual((await pg.query('select registro_id from integracao_auditoria order by 1')).rows.map(r=>r.registro_id),['nova','velha2'],'apaga a mais antiga primeiro');
  assert.deepEqual(await chamar('365 days','730 days'),{integracao_auditoria:1,meta_historico:2});
  assert.deepEqual((await pg.query('select id from meta_historico order by id')).rows.map(r=>r.id),[id(12),id(14)],'meta em andamento e histórico recente ficam');
  await pg.exec(await ler('prazo_guarda_historico-reversao.sql'));
  assert.equal((await pg.query("select to_regprocedure($1) f",[fn])).rows[0].f,null);
  assert.deepEqual(await conta(),[1,2]);
 }finally{await pg.close();}
});

test('BD-C11: eventos de IA só concluídos e auditoria do CRM, com prazo, piso e lote; aplicar não apaga',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`${base}
   create table public.integracao_ia_eventos(chave text,event_key text,status text not null default 'pending',received_at timestamptz not null default now(),primary key(chave,event_key));
   create table public.integracao_crm_auditoria(id uuid primary key,created_at timestamptz not null default now());
   insert into integracao_ia_eventos values('s','e1','done',now()-interval '200 days'),('s','e2','review',now()-interval '200 days'),('s','e3','pending',now()-interval '200 days'),('s','e4','processing',now()-interval '200 days'),('s','e5','done',now()-interval '10 days'),('s','e6','done',now()-interval '150 days');
   insert into integracao_crm_auditoria values('${id(1)}',now()-interval '400 days'),('${id(2)}',now()-interval '20 days');`);
  const fn='integracao_crm_privado.aplicar_prazo_guarda_ia_crm(interval,interval,integer)';
  await pg.exec(await ler('../../migrations/20261130090347_prazo_guarda_ia_crm.sql'));
  await pg.exec(await ler('../../migrations/20261130090347_prazo_guarda_ia_crm.sql'));
  assert.equal((await pg.query('select count(*)::int n from integracao_ia_eventos')).rows[0].n,6,'aplicar só cria a função');
  assert.equal(await podeExecutar(pg,'authenticated',fn),false);assert.equal(await podeExecutar(pg,'anon',fn),false);
  const chamar=(e,a,l=5000)=>pg.query('select integracao_crm_privado.aplicar_prazo_guarda_ia_crm($1::interval,$2::interval,$3) r',[e,a,l]).then(r=>r.rows[0].r);
  await assert.rejects(chamar('30 days',null),e=>e.code==='22023','piso de 90 dias');
  await assert.rejects(chamar(null,'89 days'),e=>e.code==='22023');
  assert.deepEqual(await chamar('90 days',null,1),{integracao_ia_eventos:1,integracao_crm_auditoria:0});
  assert.deepEqual((await pg.query('select event_key from integracao_ia_eventos order by 1')).rows.map(r=>r.event_key),['e2','e3','e4','e5','e6'],'apaga o concluído mais antigo primeiro');
  assert.deepEqual(await chamar('90 days','365 days'),{integracao_ia_eventos:1,integracao_crm_auditoria:1});
  assert.deepEqual((await pg.query('select event_key from integracao_ia_eventos order by 1')).rows.map(r=>r.event_key),['e2','e3','e4','e5'],'pendente, em processamento e em conferência ficam');
  assert.deepEqual((await pg.query('select id from integracao_crm_auditoria')).rows.map(r=>r.id),[id(2)]);
  await pg.exec(await ler('prazo_guarda_ia_crm-reversao.sql'));
  assert.equal((await pg.query("select to_regprocedure($1) f",[fn])).rows[0].f,null);
 }finally{await pg.close();}
});
