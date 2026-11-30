import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda2/'+p,import.meta.url),'utf8');
const metasOS=['metas','meta_setores','meta_responsaveis','meta_checklist','meta_comentarios','meta_historico','meta_arquivos','meta_projetos','ordens_servico','ordem_servico_comentarios'];
const financeiro=['fin_receb_clientes','fin_receb_importacoes','fin_receb_municipios','fin_receb_parcelas','fin_receb_remessas'];
const acl=(pg,tabelas)=>pg.query(`select relname, relacl::text acl from pg_class where relname = any($1) order by 1`,[tabelas]).then(r=>Object.fromEntries(r.rows.map(x=>[x.relname,x.acl.slice(1,-1).split(',').sort().join(',')])));
const anon=a=>(/(?:^|,)anon=([a-zA-Z]*)\//.exec(a)||[])[1]||'';

test('BD-M5 e BD-C7: anon perde as permissões de tabela; authenticated e a reversão ficam como em produção',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec('create role anon; create role authenticated; create role service_role;');
  for(const t of [...metasOS,...financeiro])await pg.exec(`create table public.${t}(id int primary key);
   grant select,insert,update,delete,truncate,references,trigger,maintain on public.${t} to anon,authenticated,service_role;`);
  await pg.exec('revoke select on public.fin_receb_clientes from anon');// 20261117143100
  const antes=await acl(pg,[...metasOS,...financeiro]);
  assert.equal(anon(antes.metas),'arwdDxtm');assert.equal(anon(antes.fin_receb_clientes),'awdDxtm');

  await pg.exec(await ler('../../migrations/20261130011322_metas_os_sem_anon.sql'));
  await pg.exec(await ler('../../migrations/20261130011322_metas_os_sem_anon.sql'));
  let agora=await acl(pg,[...metasOS,...financeiro]);
  for(const t of metasOS){assert.equal(anon(agora[t]),'',t);assert.match(agora[t],/authenticated=arwdDxtm\//);}
  for(const t of financeiro)assert.equal(agora[t],antes[t],'BD-M5 não mexe no Financeiro');
  await pg.exec('set role anon');
  await assert.rejects(pg.query('select * from metas'),e=>e.code==='42501');
  await assert.rejects(pg.query('insert into ordens_servico values(1)'),e=>e.code==='42501');
  await pg.exec('reset role');

  await pg.exec(await ler('../../migrations/20261130011326_financeiro_clientes_sem_anon.sql'));
  agora=await acl(pg,[...metasOS,...financeiro]);
  for(const t of financeiro){assert.equal(anon(agora[t]),'',t);assert.match(agora[t],/authenticated=arwdDxtm\//);}
  await pg.exec('set role anon');
  await assert.rejects(pg.query('insert into fin_receb_clientes values(1)'),e=>e.code==='42501');
  await assert.rejects(pg.query('select * from fin_receb_municipios'),e=>e.code==='42501');
  await pg.exec('reset role');

  await pg.exec(await ler('financeiro_clientes_sem_anon-reversao.sql'));
  await pg.exec(await ler('metas_os_sem_anon-reversao.sql'));
  assert.deepEqual(await acl(pg,[...metasOS,...financeiro]),antes);
 }finally{await pg.close();}
});
