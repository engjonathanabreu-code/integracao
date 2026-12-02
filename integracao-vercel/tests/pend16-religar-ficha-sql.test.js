// PEND-16 (banco): religar ficha e cliente do Financeiro, só Diretoria, com motivo e auditoria
// (supabase/migrations/20261202193414_religar_ficha_financeiro.sql, aplicado em 02/12/2026).
// As tabelas repetem as colunas vigentes em 02/12/2026 (information_schema); a função
// erp_collab_private.integracao_diretoria repete pg_get_functiondef de produção. Dados fictícios.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// O SQL aplicado fica em supabase/migrations; a reversão continua em operacoes.
const ler=p=>readFile(new URL((/^\d{14}_/.test(p)?'../supabase/migrations/':'../supabase/operacoes/pendencias-20261130/')+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const DIRETOR=id(901),COMERCIAL=id(902),INATIVO=id(903);
const M1=id(1),R1=id(11),NUCLEO=id(31);
// Clientes: A e B sem ficha; C com ficha íntegra; D com duas fichas (duplicada); E com ficha pelo mesmo id.
const A=id(21),B=id(22),C=id(23),D=id(24),E=id(25),SUMIU=id(29);
const DETALHE=e=>{try{return JSON.parse(e.detail);}catch{return null;}};

async function preparar(){
 const pg=new PGlite();
 const complemento=t=>`create table public.${t}(colecao text not null,registro_id text not null,dados jsonb not null default '{}',criado_por uuid not null default auth.uid(),referencia_tabela text,referencia_id uuid,updated_at timestamptz not null default now(),primary key(colecao,registro_id));`;
 await pg.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  grant usage on schema auth to authenticated,anon;
  create schema erp_collab_private; grant usage on schema erp_collab_private to authenticated;
  create table public.profiles(id uuid primary key,nome text,tipo text,ativo bool);
  create function erp_collab_private.integracao_diretoria() returns boolean language sql stable set search_path='' as $$
   SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND ativo
    AND tipo IN ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto'));$$;
  grant select on public.profiles to authenticated;
  create table public.fin_receb_clientes(id uuid primary key,nome text,codigo text,municipio_id uuid,remessa_id uuid,ativo bool default true);
  ${complemento('integracao_moradores')}${complemento('integracao_complementos')}${complemento('integracao_auditoria')}
  alter table public.integracao_moradores enable row level security;
  alter table public.integracao_auditoria enable row level security;
  insert into profiles values('${DIRETOR}','Diretora','Diretor Técnico',true),('${COMERCIAL}','Vendedor','Comercial',true),('${INATIVO}','Antigo','Administrador',false);
  insert into fin_receb_clientes(id,nome,codigo,municipio_id,remessa_id) values
   ('${A}','Cliente A','GUA01_001','${M1}','${R1}'),('${B}','Cliente B','GUA01_002','${M1}','${R1}'),
   ('${C}','Cliente C','GUA01_003','${M1}','${R1}'),('${D}','Cliente D','GUA01_004','${M1}','${R1}'),('${E}','Cliente E','GUA01_005','${M1}','${R1}');
  insert into integracao_moradores(colecao,registro_id,dados,criado_por,referencia_tabela,referencia_id) values
   ('processos','f_nucleo','{"codigo":"gua01_001","remessaId":"${R1}","municipioId":"${M1}","requerente":{"nome":"Ficha 1"}}','${COMERCIAL}','processos_kanban','${NUCLEO}'),
   ('processos','f_nula','{"codigo":"GUA01_009","remessaId":"${R1}","requerente":{"nome":"Ficha 2"}}','${COMERCIAL}',null,null),
   ('processos','f_sumiu','{"codigo":"GUA01_008"}','${COMERCIAL}','fin_receb_clientes','${SUMIU}'),
   ('processos','f_ok','{"codigo":"GUA01_003"}','${COMERCIAL}','fin_receb_clientes','${C}'),
   ('processos','f_dup1','{}','${COMERCIAL}','fin_receb_clientes','${D}'),
   ('processos','f_dup2','{}','${COMERCIAL}','fin_receb_clientes','${D}'),
   ('processos','${E}','{}','${COMERCIAL}',null,null);
 `);
 const sql=await ler('20261202193414_religar_ficha_financeiro.sql');
 await pg.exec(sql);await pg.exec(sql); // idempotente
 return pg;
}
const como=(pg,u)=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${u}';`);
const religar=(pg,ficha,cliente,motivo='Ficha criada sem o cliente do Financeiro')=>pg.query('select public.integracao_religar_ficha($1,$2,$3) r',[ficha,cliente,motivo]).then(r=>r.rows[0].r);
const listar=pg=>pg.query('select * from public.integracao_fichas_sem_vinculo()').then(r=>r.rows);
const ficha=async(pg,f)=>{await pg.exec('reset role');return (await pg.query("select referencia_tabela,referencia_id,dados from integracao_moradores where colecao='processos' and registro_id=$1",[f])).rows[0];};
const auditoria=async pg=>{await pg.exec('reset role');return (await pg.query('select * from integracao_auditoria order by updated_at')).rows;};

test('PEND-16: só a Diretoria ativa lista e religa; anon não executa',async()=>{
 const pg=await preparar();
 try{
  await pg.exec('reset role');
  for(const fn of ['public.integracao_fichas_sem_vinculo()','public.integracao_religar_ficha(text,uuid,text)']){
   const pode=async papel=>(await pg.query("select has_function_privilege($1,$2,'execute') ok",[papel,fn])).rows[0].ok;
   assert.equal(await pode('anon'),false,fn);assert.equal(await pode('authenticated'),true,fn);
  }
  for(const quem of [COMERCIAL,INATIVO]){
   await como(pg,quem);
   await assert.rejects(listar(pg),e=>e.code==='42501'&&DETALHE(e)?.regra==='religar_ficha_diretoria');
   await assert.rejects(religar(pg,'f_nucleo',A),e=>e.code==='42501'&&DETALHE(e)?.regra==='religar_ficha_diretoria');
  }
  assert.equal((await ficha(pg,'f_nucleo')).referencia_tabela,'processos_kanban');
  assert.equal((await auditoria(pg)).length,0);
 }finally{await pg.close();}
});

test('PEND-16: a lista traz as fichas sem vínculo, o motivo e a sugestão única por código e remessa',async()=>{
 const pg=await preparar();
 try{
  await como(pg,DIRETOR);
  const lista=await listar(pg);
  const por=Object.fromEntries(lista.map(l=>[l.registro_id,l]));
  assert.deepEqual(Object.keys(por).sort(),['f_dup1','f_dup2','f_nucleo','f_nula','f_sumiu',E].sort());
  assert.equal(por.f_nucleo.motivo,'sem_referencia');assert.equal(por.f_nula.motivo,'sem_referencia');
  assert.equal(por.f_sumiu.motivo,'cliente_inexistente');assert.equal(por.f_dup1.motivo,'referencia_duplicada');
  assert.equal(por.f_nucleo.sugestao_cliente,A,'mesmo código (sem diferença de caixa) na mesma remessa, cliente sem ficha');
  assert.equal(por.f_nula.sugestao_cliente,null,'nenhum cliente com esse código');
  assert.equal(por.f_nucleo.nome,'Ficha 1');assert.equal(por.f_nucleo.codigo,'gua01_001');
  assert.equal(por.f_ok,undefined,'ficha íntegra não aparece');
 }finally{await pg.close();}
});

test('PEND-16: motivo obrigatório; recusa cliente inexistente, cliente com outra ficha e ficha já ligada',async()=>{
 const pg=await preparar();
 try{
  await como(pg,DIRETOR);
  await assert.rejects(religar(pg,'f_nucleo',A,'  curto  '),e=>e.code==='22023'&&DETALHE(e)?.campo==='motivo'&&/mínimo de 10/.test(e.message));
  await assert.rejects(religar(pg,'f_nucleo',null),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_parametros');
  await assert.rejects(religar(pg,'nao_existe',A),e=>e.code==='P0002'&&DETALHE(e)?.regra==='religar_ficha_inexistente');
  await assert.rejects(religar(pg,'f_nucleo',SUMIU),e=>e.code==='P0002'&&DETALHE(e)?.regra==='religar_ficha_cliente_inexistente'&&DETALHE(e)?.campo==='cliente');
  await assert.rejects(religar(pg,'f_nucleo',C),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_cliente_com_ficha');
  await assert.rejects(religar(pg,'f_nucleo',D),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_cliente_com_ficha');
  await assert.rejects(religar(pg,'f_nucleo',E),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_cliente_com_ficha','ficha com o id do cliente');
  await assert.rejects(religar(pg,'f_ok',A),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_ja_vinculada');
  await pg.exec('reset role');
  await pg.query("insert into integracao_complementos(colecao,registro_id,criado_por,referencia_tabela,referencia_id) values('processos','legado','"+COMERCIAL+"','fin_receb_clientes','"+B+"')");
  await como(pg,DIRETOR);
  await assert.rejects(religar(pg,'f_nucleo',B),e=>e.code==='22023'&&DETALHE(e)?.regra==='religar_ficha_cliente_com_ficha','ficha antiga em integracao_complementos');
  assert.equal((await ficha(pg,'f_nucleo')).referencia_tabela,'processos_kanban');
  assert.equal((await auditoria(pg)).length,0,'recusa não deixa histórico');
 }finally{await pg.close();}
});

test('PEND-16: religa a ficha, não toca nos dados e deixa a linha no histórico',async()=>{
 const pg=await preparar();
 try{
  const antes=await ficha(pg,'f_nucleo');
  await como(pg,DIRETOR);
  const r=await religar(pg,'f_nucleo',A,'  Ficha do núcleo sem cliente do Financeiro  ');
  assert.equal(r.registro_id,'f_nucleo');assert.equal(r.cliente_id,A);
  assert.equal(r.referencia_tabela_anterior,'processos_kanban');assert.equal(r.referencia_id_anterior,NUCLEO);
  const depois=await ficha(pg,'f_nucleo');
  assert.equal(depois.referencia_tabela,'fin_receb_clientes');assert.equal(depois.referencia_id,A);
  assert.deepEqual(depois.dados,antes.dados,'dados da ficha intactos');
  const [linha]=await auditoria(pg);
  assert.equal(linha.registro_id,r.auditoria_id);assert.equal(linha.criado_por,DIRETOR);
  assert.equal(linha.referencia_tabela,'fin_receb_clientes');assert.equal(linha.referencia_id,A);
  assert.equal(linha.dados.acao,'Ficha religada ao Financeiro');assert.equal(linha.dados.processoId,'f_nucleo');
  assert.equal(linha.dados.usuarioId,'erp_'+DIRETOR);assert.equal(linha.dados.motivo,'Ficha do núcleo sem cliente do Financeiro');
  assert.deepEqual(linha.dados.referenciaAnterior,{tabela:'processos_kanban',id:NUCLEO});
  assert.match(linha.dados.detalhe,/GUA01_001.*Motivo: Ficha do núcleo/);
  // A ficha sai da lista; o cliente A agora tem ficha e não pode ser usado de novo.
  assert.equal((await listar(pg)).some(l=>l.registro_id==='f_nucleo'),false);
  await assert.rejects(religar(pg,'f_nula',A),e=>DETALHE(e)?.regra==='religar_ficha_cliente_com_ficha');
  await assert.rejects(religar(pg,'f_nucleo',B),e=>DETALHE(e)?.regra==='religar_ficha_ja_vinculada');
  // Duplicada: uma das duas vai para outro cliente; a outra fica íntegra.
  await religar(pg,'f_dup2',B);
  const lista=(await listar(pg)).map(l=>l.registro_id);
  assert.equal(lista.includes('f_dup1'),false);assert.equal(lista.includes('f_dup2'),false);
  // Ficha com o mesmo id do cliente e sem referência: pode ser ligada a ele.
  await religar(pg,E,E);
  assert.equal((await ficha(pg,E)).referencia_id,E);
  assert.equal((await auditoria(pg)).length,3);
 }finally{await pg.close();}
});

test('PEND-16: a reversão remove as duas funções e é idempotente',async()=>{
 const pg=await preparar();
 try{
  const rev=await ler('religar_ficha_financeiro-reversao.sql');
  await pg.exec(rev);await pg.exec(rev);
  const n=(await pg.query("select count(*)::int n from pg_proc where proname in ('integracao_fichas_sem_vinculo','integracao_religar_ficha')")).rows[0].n;
  assert.equal(n,0);
 }finally{await pg.close();}
});
