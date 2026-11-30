import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const municipioA=id(900001),municipioB=id(900002);

// Mesmo cenário de moradores-carga-paginada-sql.test.js, com a função de produção (30/11).
async function preparar(){
 const pg=new PGlite();
 await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  grant usage on schema auth to authenticated;
  create table public.profiles(id uuid primary key,ativo bool);
  create table public.fin_receb_clientes(id uuid primary key,municipio_id uuid,remessa_id uuid,codigo text,nome text,cpf_cnpj text,ativo bool,valor_global numeric);
  create index fin_receb_clientes_municipio_idx on public.fin_receb_clientes(municipio_id);
  create table public.integracao_moradores(colecao text,registro_id text,referencia_id uuid,referencia_tabela text,dados jsonb,primary key(colecao,registro_id));
  create index integracao_financeiro_cliente_idx on public.integracao_moradores(referencia_id,registro_id) where colecao='processos';
  create table public.integracao_revisoes(modulo text primary key,versao bigint);
  create function public.integracao_pendencias_insumos(jsonb) returns jsonb language sql immutable as 'select $1 - ''segredo''';
  grant select on public.profiles,public.fin_receb_clientes,public.integracao_moradores,public.integracao_revisoes to authenticated;
  alter table public.fin_receb_clientes enable row level security;
  create policy ler on public.fin_receb_clientes for select to authenticated using (codigo not like 'OCULTO%');
  alter table public.integracao_moradores enable row level security;
  create policy ler on public.integracao_moradores for select to authenticated using (registro_id not like 'x%');
  insert into public.profiles values('${id(1)}',true),('${id(2)}',false);
  insert into public.integracao_revisoes values('clientes',7);
  insert into public.fin_receb_clientes select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,
   case when g<=1103 then '${municipioA}'::uuid else '${municipioB}'::uuid end,null,
   case when g in (7,600,1150) then 'OCULTO'||g else 'C'||g end,'Cliente '||g,lpad(g::text,11,'0'),true,g from generate_series(1,1203) g;
  insert into public.integracao_moradores select 'processos','m'||lpad(g::text,5,'0'),('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'fin_receb_clientes',
   jsonb_build_object('n',g,'segredo','s') from generate_series(1,1150) g;
  -- fichas sem cliente: do município A (pelo municipioId), de B, e uma escondida pela RLS
  insert into public.integracao_moradores select 'processos','s'||g,null,null,jsonb_build_object('municipioId','${municipioA}') from generate_series(1,10) g;
  insert into public.integracao_moradores values('processos','sB',null,null,jsonb_build_object('municipioId','${municipioB}')),('processos','x1',null,null,jsonb_build_object('municipioId','${municipioA}')),
   ('outra','o1','${id(5)}','fin_receb_clientes','{}'),('processos','k1','${id(5)}','processos_kanban','{"n":"kanban"}');`);
 await pg.exec(await ler('migrations/20261130010650_moradores_carga_paginada.sql'));
 return pg;
}
const como=async(pg,n)=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(n)}';`);
const chamar=async(pg,args)=>(await pg.query('select integracao_moradores_carga($1,$2,$3,$4) r',args)).rows[0].r;
const casos=[];
for(const municipio of [municipioA,municipioB,null,municipioA.toUpperCase(),'abc','',id(999999)])for(const resumo of [false,true])for(const paginado of [false,true])for(const inicio of [0,500,1000,1500])
 if(municipio!==null||resumo)casos.push([municipio,resumo,inicio,paginado]);
async function fotografar(pg){const r=[];for(const c of casos)r.push(await chamar(pg,c));return r;}

test('USO-C5: carga do município pelos índices devolve exatamente o mesmo, com as mesmas permissões',async()=>{
 const pg=await preparar();
 try{
  await como(pg,1);
  const antes=await fotografar(pg);
  const A0=antes[casos.findIndex(c=>c[0]===municipioA&&!c[1]&&c[2]===0&&c[3])];
  assert.equal(A0.total,1112,'fichas dos 1.101 clientes visíveis de A, a ficha k1 (aponta para cliente de A) e as 10 sem cliente; a x1 fica fora pela RLS');
  assert.equal(A0.total_clientes,1101);
  await pg.exec('reset role');
  const acl=async()=>(await pg.query(`select oid::regprocedure::text s,proacl::text a from pg_proc where proname='integracao_moradores_carga'`)).rows;
  const aclAntes=await acl();
  const nova=await ler('operacoes/pente-fino-onda4/20261201190400_moradores_carga_indices.sql');
  await pg.exec(nova);await pg.exec(nova);
  assert.deepEqual(await acl(),aclAntes,'mesma assinatura e permissões (sem anon)');
  await como(pg,1);
  const depois=await fotografar(pg);
  for(let i=0;i<casos.length;i++)assert.deepEqual(depois[i],antes[i],`mesma resposta para ${JSON.stringify(casos[i])}`);
  await pg.exec('reset role');
  await como(pg,2);await assert.rejects(chamar(pg,[municipioA,false,0,true]),/Perfil ativo/);
  await pg.exec('reset role; set role anon');await assert.rejects(chamar(pg,[municipioA,false,0,true]),e=>e.code==='42501');
  await pg.exec('reset role');
  await pg.exec(await ler('operacoes/pente-fino-onda4/moradores_carga_indices-reversao.sql'));
  assert.deepEqual(await acl(),aclAntes);
  const {h}=(await pg.query(`select md5(prosrc) h from pg_proc where proname='integracao_moradores_carga'`)).rows[0];
  assert.equal(h,'338400ec9de0b5b83930c7cb5b192e54','a reversão recria o texto de produção');
  await como(pg,1);
  assert.deepEqual(await fotografar(pg),antes);
 }finally{await pg.close();}
});
