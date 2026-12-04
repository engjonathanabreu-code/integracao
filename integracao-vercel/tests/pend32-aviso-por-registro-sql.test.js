// PEND-32: aplicado em 04/12/2026 (supabase/migrations/20261204122305_...). As
// tabelas folha avisam 'tabela:chave'; tabela pai e auditoria como descrito.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {CHAVE_AVISO} from '../src/avisos-registros.js';
import {GRUPOS_TEMPO_REAL} from '../src/sincronizacao-regras.js';
const sql=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8');
const P='00000000-0000-0000-0000-0000000000a1',A1='00000000-0000-0000-0000-0000000000b1',A2='00000000-0000-0000-0000-0000000000b2',E='00000000-0000-0000-0000-0000000000e1';

test('PEND-32: lista de tabelas do SQL é a mesma do navegador (CHAVE_AVISO)',async()=>{
 const texto=await sql('migrations/20261204122305_pend32_aviso_por_registro.sql');
 const pares=[...texto.matchAll(/\('([a-z_]+)','([a-z]+)','([a-z_]+)'\)/g)].map(m=>[m[1],m[2],m[3]]);
 assert.deepEqual(Object.fromEntries(pares.map(([t,,c])=>[t,c])),{...CHAVE_AVISO});
 for(const [t,m] of pares)assert.ok(GRUPOS_TEMPO_REAL[m].includes(t),`${t} em ${m}`);
 const reversao=await sql('operacoes/fase-final/pend32-aviso-por-registro-reversao.sql');
 for(const [t,m] of pares)assert.ok(reversao.includes(`('${t}','${m}')`),`reversão de ${t}`);
 assert.ok(reversao.includes(`('integracao_auditoria','auxiliar')`));
});

async function preparar(){
 const pg=new PGlite();
 await pg.exec(`
  create role anon; create role authenticated;
  create schema integracao_crm_privado;
  create table public.integracao_revisoes(modulo text primary key,versao bigint not null default 0);
  create function integracao_crm_privado.sinalizar_revisao() returns trigger language plpgsql security definer set search_path='' as $$begin
   update public.integracao_revisoes set versao=versao+1 where modulo=tg_argv[0];return null;
  end $$;
  insert into public.integracao_revisoes(modulo) values('metas'),('clientes'),('processos'),('auxiliar'),('calendario');
  create table public.metas(id uuid primary key,titulo text);
  create table public.processos_kanban(id uuid primary key,titulo text);
  create table public.processos_kanban_andamentos(id uuid primary key,processo_id uuid,texto text);
  create table public.integracao_nucleos(colecao text,registro_id text,dados jsonb,primary key(colecao,registro_id));
  create table public.integracao_auditoria(registro_id text primary key,dados jsonb);
  create table public.integracao_notificacoes(registro_id text primary key,dados jsonb);
  create table public.erp_evento_respostas(evento_id uuid,usuario_id uuid,resposta text,primary key(evento_id,usuario_id));
 `);
 for(const [t,m] of [['metas','metas'],['processos_kanban','processos'],['processos_kanban_andamentos','processos'],['integracao_nucleos','processos'],['integracao_auditoria','auxiliar'],['integracao_notificacoes','auxiliar'],['erp_evento_respostas','calendario']])
  await pg.exec(`create trigger integracao_revisao after insert or update or delete on public.${t} for each statement execute function integracao_crm_privado.sinalizar_revisao('${m}')`);
 await pg.exec(`insert into public.processos_kanban values('${P}','Processo');insert into public.processos_kanban_andamentos values('${A1}','${P}','Um')`);
 // Estado de produção: a onda 2 (Metas/Clientes por registro) já aplicada.
 await pg.exec(await sql('migrations/20261130011141_tempo_real_por_registro.sql'));
 return pg;
}
const revisao=async(pg,m)=>(await pg.query('select versao,registros from public.integracao_revisoes where modulo=$1',[m])).rows[0];

test('PEND-32: folha avisa tabela:chave; pai e transação mista avisam o módulo; auditoria não avisa',async()=>{
 const pg=await preparar();
 try{
  await pg.exec(await sql('migrations/20261204122305_pend32_aviso_por_registro.sql'));
  await pg.exec(`update public.processos_kanban_andamentos set texto='Um revisado' where id='${A1}'`);
  assert.deepEqual((await revisao(pg,'processos')).registros,['processos_kanban_andamentos:'+A1]);
  // Criação, remoção e núcleo (registro_id) na mesma transação somam os ids.
  await pg.exec(`begin;insert into public.processos_kanban_andamentos values('${A2}','${P}','Dois');delete from public.processos_kanban_andamentos where id='${A1}';insert into public.integracao_nucleos values('nucleos','n1','{}');commit;`);
  assert.deepEqual((await revisao(pg,'processos')).registros,['integracao_nucleos:n1','processos_kanban_andamentos:'+A1,'processos_kanban_andamentos:'+A2].sort());
  // Tabela pai na transação: o módulo inteiro.
  await pg.exec(`begin;update public.processos_kanban_andamentos set texto='Dois revisado' where id='${A2}';update public.processos_kanban set titulo='Processo 2' where id='${P}';commit;`);
  assert.equal((await revisao(pg,'processos')).registros,null);
  // Resposta de evento: chave evento_id (o navegador relê as respostas do evento).
  await pg.exec(`insert into public.erp_evento_respostas values('${E}',gen_random_uuid(),'sim')`);
  assert.deepEqual((await revisao(pg,'calendario')).registros,['erp_evento_respostas:'+E]);
  // Auditoria não muda a versão do auxiliar; notificação avisa com o id.
  const v=Number((await revisao(pg,'auxiliar')).versao);
  await pg.exec(`insert into public.integracao_auditoria values('aud-1','{}')`);
  assert.equal(Number((await revisao(pg,'auxiliar')).versao),v);
  await pg.exec(`insert into public.integracao_notificacoes values('not-1','{}')`);
  const aux=await revisao(pg,'auxiliar');assert.equal(Number(aux.versao),v+1);assert.deepEqual(aux.registros,['integracao_notificacoes:not-1']);
  // Mais de 50 linhas: o módulo inteiro.
  await pg.exec(`insert into public.processos_kanban_andamentos select gen_random_uuid(),'${P}','x' from generate_series(1,51)`);
  assert.equal((await revisao(pg,'processos')).registros,null);
  // Metas continua como antes.
  await pg.exec(`insert into public.metas values(gen_random_uuid(),'M')`);
  assert.equal((await revisao(pg,'metas')).registros.length,1);
  // Aplicar de novo não duplica gatilhos.
  await pg.exec(await sql('migrations/20261204122305_pend32_aviso_por_registro.sql'));
  const gat=t=>pg.query(`select tgname from pg_trigger where tgrelid=$1::regclass and not tgisinternal order by 1`,['public.'+t]).then(r=>r.rows.map(x=>x.tgname));
  assert.deepEqual(await gat('processos_kanban_andamentos'),['integracao_revisao_atualizar','integracao_revisao_excluir','integracao_revisao_inserir']);
  assert.deepEqual(await gat('integracao_auditoria'),[]);
  // Reversão: gatilho único, aviso do módulo inteiro, auditoria volta a avisar.
  await pg.exec(await sql('operacoes/fase-final/pend32-aviso-por-registro-reversao.sql'));
  assert.deepEqual(await gat('processos_kanban_andamentos'),['integracao_revisao']);
  assert.deepEqual(await gat('integracao_auditoria'),['integracao_revisao']);
  await pg.exec(`update public.processos_kanban_andamentos set texto='y' where id='${A2}'`);
  assert.equal((await revisao(pg,'processos')).registros,null);
  const v2=Number((await revisao(pg,'auxiliar')).versao);
  await pg.exec(`insert into public.integracao_auditoria values('aud-2','{}')`);
  assert.equal(Number((await revisao(pg,'auxiliar')).versao),v2+1);
 }finally{await pg.close();}
});
