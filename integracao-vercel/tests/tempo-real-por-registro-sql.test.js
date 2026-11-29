import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const sql=p=>readFile(new URL('../supabase/operacoes/'+p,import.meta.url),'utf8');
const A='00000000-0000-0000-0000-00000000000a',B='00000000-0000-0000-0000-00000000000b';
// Esquema mínimo com o mesmo gatilho de supabase/operacoes/tempo-real.sql.
async function preparar(){
 const pg=new PGlite();
 await pg.exec(`
  create role anon; create role authenticated;
  create schema integracao_crm_privado;
  create table public.integracao_revisoes(modulo text primary key,versao bigint not null default 0);
  create function integracao_crm_privado.sinalizar_revisao() returns trigger language plpgsql security definer set search_path='' as $$begin
   update public.integracao_revisoes set versao=versao+1 where modulo=tg_argv[0];return null;
  end $$;
  insert into public.integracao_revisoes(modulo) values('metas'),('clientes');
  create table public.metas(id uuid primary key,titulo text);
  create table public.meta_setores(id uuid primary key,nome text);
  create table public.meta_checklist(id uuid primary key,meta_id uuid,titulo text);
  create table public.meta_responsaveis(meta_id uuid,usuario_id uuid);
  create table public.meta_comentarios(id uuid primary key,meta_id uuid);
  create table public.meta_historico(id uuid primary key,meta_id uuid);
  create table public.meta_arquivos(id uuid primary key,meta_id uuid);
  create table public.integracao_metas(colecao text,registro_id text,referencia_tabela text,referencia_id uuid,dados jsonb,primary key(colecao,registro_id));
 `);
 for(const t of ['metas','meta_setores','meta_checklist','meta_responsaveis','meta_comentarios','meta_historico','meta_arquivos','integracao_metas'])
  await pg.exec(`create trigger integracao_revisao after insert or update or delete on public.${t} for each statement execute function integracao_crm_privado.sinalizar_revisao('metas')`);
 await pg.exec(`insert into public.metas values('${A}','A'),('${B}','B')`);
 return pg;
}
const revisao=async(pg,m='metas')=>(await pg.query('select * from public.integracao_revisoes where modulo=$1',[m])).rows[0];

test('SYNC-M6: aviso de Metas diz quais metas mudaram e acumula na transação',async()=>{
 const pg=await preparar();
 try{
  await pg.exec(await sql('pente-fino-onda2/20261129130000_tempo_real_por_registro.sql'));
  const v0=(await revisao(pg)).versao;
  await pg.exec(`update public.metas set titulo='A2' where id='${A}'`);
  let r=await revisao(pg);assert.deepEqual(r.registros,[A]);assert.equal(Number(r.versao),Number(v0)+1);
  // Uma gravação com filhos de duas metas (como integracao_gravar) avisa as duas.
  await pg.exec(`begin;insert into public.meta_checklist values(gen_random_uuid(),'${B}','item');update public.metas set titulo='A3' where id='${A}';
   insert into public.integracao_metas values('metas','${A}','metas','${A}','{}');commit;`);
  assert.deepEqual((await revisao(pg)).registros,[A,B].sort());
  // Tabela sem identificação na mesma transação: o módulo inteiro, em qualquer ordem.
  await pg.exec(`begin;update public.metas set titulo='A4' where id='${A}';insert into public.meta_setores values(gen_random_uuid(),'Setor');update public.metas set titulo='B2' where id='${B}';commit;`);
  assert.equal((await revisao(pg)).registros,null);
  // A transação seguinte não herda o estado da anterior.
  await pg.exec(`delete from public.meta_checklist where meta_id='${B}'`);
  assert.deepEqual((await revisao(pg)).registros,[B]);
  // Complemento sem meta canônica (ideia de planejamento) e meta_id nulo: desconhecidos.
  await pg.exec(`insert into public.integracao_metas values('metas','ideia',null,null,'{}')`);
  assert.equal((await revisao(pg)).registros,null);
  await pg.exec(`insert into public.meta_historico values(gen_random_uuid(),null)`);
  assert.equal((await revisao(pg)).registros,null);
  // Mais de 50 metas numa transação: o módulo inteiro.
  await pg.exec(`insert into public.metas select gen_random_uuid(),'x' from generate_series(1,51)`);
  assert.equal((await revisao(pg)).registros,null);
  await pg.exec(`update public.meta_comentarios set meta_id=meta_id where false`);
  assert.deepEqual((await revisao(pg)).registros,[]);
  // Reversão: volta ao aviso por módulo, sem a coluna.
  await pg.exec(await sql('pente-fino-onda2/tempo-real-por-registro-reversao.sql'));
  const antes=Number((await revisao(pg)).versao);
  await pg.exec(`update public.metas set titulo='A5' where id='${A}'`);
  r=await revisao(pg);assert.equal(Number(r.versao),antes+1);assert.equal('registros' in r,false);
  const gatilhos=(await pg.query(`select tgname from pg_trigger where tgrelid='public.metas'::regclass and not tgisinternal`)).rows.map(x=>x.tgname);
  assert.deepEqual(gatilhos,['integracao_revisao']);
 }finally{await pg.close();}
});
