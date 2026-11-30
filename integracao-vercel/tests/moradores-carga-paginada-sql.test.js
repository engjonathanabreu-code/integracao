import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda2/'+p,import.meta.url),'utf8');
const id=(n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const municipioA=id(900001),municipioB=id(900002);

async function preparar(){
 const pg=new PGlite();
 await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  grant usage on schema auth to authenticated;
  create table public.profiles(id uuid primary key,ativo bool);
  create table public.fin_receb_clientes(id uuid primary key,municipio_id uuid,remessa_id uuid,codigo text,nome text,cpf_cnpj text,ativo bool,valor_global numeric);
  create table public.integracao_moradores(colecao text,registro_id text,referencia_id uuid,referencia_tabela text,dados jsonb,primary key(colecao,registro_id));
  create table public.integracao_revisoes(modulo text primary key,versao bigint);
  create function public.integracao_pendencias_insumos(jsonb) returns jsonb language sql immutable as 'select $1';
  grant select on public.profiles,public.fin_receb_clientes,public.integracao_moradores,public.integracao_revisoes to authenticated;
  alter table public.fin_receb_clientes enable row level security;
  create policy ler on public.fin_receb_clientes for select to authenticated using (codigo not like 'OCULTO%');
  insert into public.profiles values('${id(1)}',true),('${id(2)}',false);
  insert into public.integracao_revisoes values('clientes',1);
  -- 1.203 clientes (1.103 no município A, 3 ocultos pela RLS) e 1.010 complementos (1.008 no A sob a RLS).
  insert into public.fin_receb_clientes select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,
   case when g<=1103 then '${municipioA}'::uuid else '${municipioB}'::uuid end,null,
   case when g in (7,600,1150) then 'OCULTO'||g else 'C'||g end,'Cliente '||g,lpad(g::text,11,'0'),true,g from generate_series(1,1203) g;
  insert into public.integracao_moradores select 'processos','m'||lpad(g::text,5,'0'),('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'fin_receb_clientes',
   jsonb_build_object('n',g) from generate_series(1,1000) g;
  insert into public.integracao_moradores select 'processos','s'||g,null,null,jsonb_build_object('municipioId','${municipioA}') from generate_series(1,10) g;`);
 // Estado de produção: as duas funções de hoje, com as permissões de hoje.
 await pg.exec(await ler('moradores_carga_paginada-reversao.sql'));
 return pg;
}
const como=async(pg,n)=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(n)}';`);
const chamar=async(pg,sql,args=[])=>(await pg.query(sql,args)).rows[0].r;
async function cargaAntiga(pg,municipio,resumo){
 const c=await chamar(pg,'select integracao_moradores_carga($1,$2,0) r',[municipio,resumo]);
 for(let i=500;i<c.total;i+=500)c.complementos.push(...(await chamar(pg,'select integracao_moradores_carga($1,$2,$3) r',[municipio,resumo,i])).complementos);
 return {clientes:c.clientes,complementos:c.complementos};
}
async function cargaPaginada(pg,municipio,resumo){
 const c=await chamar(pg,'select integracao_moradores_carga($1,$2,0,true) r',[municipio,resumo]),tamanhos=[c.clientes.length];
 for(let i=500;i<Math.max(c.total,c.total_clientes);i+=500){const p=await chamar(pg,'select integracao_moradores_carga($1,$2,$3,true) r',[municipio,resumo,i]);tamanhos.push(p.clientes.length);c.clientes.push(...p.clientes);c.complementos.push(...p.complementos);}
 return {clientes:c.clientes,complementos:c.complementos,total:c.total,total_clientes:c.total_clientes,tamanhos};
}

test('BD-C2: carga de clientes em páginas de 500 traz exatamente o mesmo conjunto; sem o parâmetro nada muda',async()=>{
 const pg=await preparar();
 try{
  await como(pg,1);
  const antes={A:await cargaAntiga(pg,municipioA,false),geral:await cargaAntiga(pg,null,true)};
  assert.equal(antes.A.clientes.length,1101);assert.equal(antes.geral.clientes.length,1200);assert.equal(antes.A.complementos.length,1008);
  const paginaAntiga=await chamar(pg,'select integracao_moradores_pagina_v2(0) r');
  assert.equal(paginaAntiga.clientes.length,1200,'hoje: todos os clientes numa chamada só');

  await pg.exec('reset role');
  await pg.exec(await ler('../../migrations/20261130010650_moradores_carga_paginada.sql'));
  await pg.exec(await ler('../../migrations/20261130010650_moradores_carga_paginada.sql'));// idempotente
  await como(pg,1);
  assert.deepEqual(await cargaAntiga(pg,municipioA,false),antes.A,'chamada antiga (3 parâmetros) idêntica');
  assert.deepEqual(await cargaAntiga(pg,null,true),antes.geral);
  assert.deepEqual(await chamar(pg,'select integracao_moradores_pagina_v2(0) r'),paginaAntiga,'resumo sem o parâmetro idêntico');

  const A=await cargaPaginada(pg,municipioA,false);
  assert.deepEqual({clientes:A.clientes,complementos:A.complementos},antes.A);
  assert.equal(A.total_clientes,1101);assert.equal(A.total,1008);assert.deepEqual(A.tamanhos,[500,500,101]);
  const geral=await cargaPaginada(pg,null,true);
  assert.deepEqual({clientes:geral.clientes,complementos:geral.complementos},antes.geral);
  assert.deepEqual(geral.tamanhos,[500,500,200]);
  const p0=await chamar(pg,'select integracao_moradores_pagina_v2(0,null,true) r');
  assert.equal(p0.clientes.length,500);assert.equal(p0.total_clientes,1200);assert.equal(p0.revisao,paginaAntiga.revisao);
  const p2=await chamar(pg,'select integracao_moradores_pagina_v2(1000,$1,true) r',[p0.revisao]);
  assert.equal(p2.clientes.length,200);assert.equal(p2.complementos.length,10);
  await assert.rejects(pg.query("select integracao_moradores_pagina_v2(500,'antiga',true)"),/mudou/);
  // Mesma segurança: perfil inativo e anônimo continuam barrados.
  await como(pg,2);await assert.rejects(pg.query('select integracao_moradores_carga(null,true,0,true)'),/Perfil ativo/);
  await pg.exec("reset role; set role anon");await assert.rejects(pg.query('select integracao_moradores_carga(null,true,0,true)'),e=>e.code==='42501');
  await pg.exec('reset role');
  const acl=(await pg.query(`select proname,proacl::text a from pg_proc where proname in ('integracao_moradores_carga','integracao_moradores_pagina_v2') order by 1`)).rows;
  assert.equal(acl.length,2,'uma versão de cada, sem sobrecarga ambígua');
  for(const {a} of acl){assert.match(a,/authenticated=X/);assert.match(a,/service_role=X/);assert.doesNotMatch(a,/anon=|,=X/);}

  await pg.exec(await ler('moradores_carga_paginada-reversao.sql'));
  await como(pg,1);
  assert.deepEqual(await cargaAntiga(pg,municipioA,false),antes.A);
  assert.deepEqual(await chamar(pg,'select integracao_moradores_pagina_v2(0) r'),paginaAntiga);
  await assert.rejects(pg.query('select integracao_moradores_carga(null,true,0,true)'));
 }finally{await pg.close();}
});

test('BD-C2: exclusão e inclusão entre páginas mudam revisao_clientes, mesmo com o total igual',async()=>{
 const pg=await preparar();
 try{
  // Como em produção (tempo-real.sql): mudanças nos clientes sobem a versão do módulo.
  await pg.exec(`create function public.sinalizar() returns trigger language plpgsql as $$begin update public.integracao_revisoes set versao=versao+1 where modulo='clientes';return null;end $$;
   create trigger integracao_revisao after insert or update or delete on public.fin_receb_clientes for each statement execute function public.sinalizar();`);
  await pg.exec(await ler('../../migrations/20261130010650_moradores_carga_paginada.sql'));
  await como(pg,1);
  const p0=await chamar(pg,'select integracao_moradores_carga($1,false,0,true) r',[municipioA]);
  assert.equal(p0.total_clientes,1101);assert.equal(typeof p0.revisao_clientes,'string');
  const estavel=await chamar(pg,'select integracao_moradores_carga($1,false,500,true) r',[municipioA]);
  assert.equal(estavel.revisao_clientes,p0.revisao_clientes,'sem mudança a revisão é a mesma em todas as páginas');
  await pg.exec('reset role');
  await pg.exec(`delete from public.fin_receb_clientes where id='${id(10)}';
   insert into public.fin_receb_clientes values('${id(5000)}','${municipioA}',null,'C5000','Cliente novo','00000005000',true,1);`);
  await como(pg,1);
  const p1=await chamar(pg,'select integracao_moradores_carga($1,false,500,true) r',[municipioA]);
  const t0=await chamar(pg,'select integracao_moradores_carga($1,false,0,true) r',[municipioA]);
  assert.equal(t0.total_clientes,1101,'o total não denuncia a mudança');
  assert.notEqual(p1.revisao_clientes,p0.revisao_clientes,'a revisão denuncia');
 }finally{await pg.close();}
});
