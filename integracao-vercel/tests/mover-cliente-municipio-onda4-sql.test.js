import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const DIRETOR=id(901),COMERCIAL=id(902),INATIVO=id(903);
const M1=id(1),M2=id(2),M3=id(3),R1=id(11),R2=id(12),R3=id(13),RARQ=id(14);
const A=id(21),B=id(22),C=id(23),D=id(24),E=id(25),F=id(26);
const fn='public.integracao_mover_cliente_municipio(uuid,uuid,text,text)';

async function preparar(){
 const pg=new PGlite();
 const complemento=t=>`create table public.${t}(colecao text not null,registro_id text not null,dados jsonb not null default '{}',criado_por uuid not null default auth.uid(),referencia_tabela text,referencia_id uuid,updated_at timestamptz not null default now(),primary key(colecao,registro_id));`;
 await pg.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  grant usage on schema auth to authenticated,anon;
  create schema erp_collab_private; grant usage on schema erp_collab_private to authenticated;
  create table public.profiles(id uuid primary key,nome text,tipo text,setor text,ativo bool);
  create function erp_collab_private.integracao_diretoria() returns boolean language sql stable security invoker set search_path='' as $$
   select exists(select 1 from public.profiles where id=auth.uid() and ativo and tipo in ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto'));$$;
  grant select on public.profiles to authenticated;
  create table public.fin_receb_municipios(id uuid primary key,nome text,prefixo text);
  create table public.fin_receb_remessas(id uuid primary key,municipio_id uuid,codigo text,nome text);
  create table public.fin_receb_clientes(id uuid primary key,nome text,codigo text,municipio_id uuid,remessa_id uuid,ativo bool default true);
  ${complemento('integracao_moradores')}${complemento('integracao_complementos')}${complemento('integracao_auditoria')}${complemento('integracao_remessas')}${complemento('integracao_municipios')}
  insert into profiles values('${DIRETOR}','Diretora','Diretor Técnico',null,true),('${COMERCIAL}','Vendedor','Comercial',null,true),('${INATIVO}','Antigo','Administrador',null,false);
  insert into fin_receb_municipios values('${M1}','Guaratuba','GUA'),('${M2}','Itapoá','ita'),('${M3}','Sem prefixo',null);
  insert into fin_receb_remessas values('${R1}','${M1}','GUA01','Remessa 1'),('${R2}','${M2}','ITA02','Remessa 2'),('${R3}','${M3}','X',''),('${RARQ}','${M2}','ITA03','Arquivada');
  insert into integracao_remessas(colecao,registro_id,dados,criado_por) values('remessas','${RARQ}','{"extras":{"arquivamento":{"ativo":true}}}','${DIRETOR}');
  insert into fin_receb_clientes(id,nome,codigo,municipio_id,remessa_id) values
   ('${A}','Ana','GUA01_001','${M1}','${R1}'),('${B}','Bia','ITA02_001','${M2}','${R2}'),('${C}','Caio','ITA02_007','${M2}','${R2}'),
   ('${D}','Davi','ITA02_009','${M1}','${R1}'),('${E}','Eva','GUA01_002','${M1}','${R1}'),('${F}','Fábio','GUA01_003','${M1}','${R1}');
  insert into integracao_moradores(colecao,registro_id,dados,criado_por,referencia_tabela,referencia_id) values
   ('processos','p_local_a','{"nucleoId":"n1","numeroCliente":1,"extras":{"outro":1,"mudancasMunicipio":[{"codigoAnterior":"X"}]}}','${DIRETOR}','fin_receb_clientes','${A}');
  insert into integracao_complementos(colecao,registro_id,dados,criado_por,referencia_tabela,referencia_id) values
   ('processos','${E}','{"nucleoId":"n2","extras":null}','${DIRETOR}','fin_receb_clientes','${E}');
 `);
 await pg.exec(await ler('operacoes/pente-fino-onda4/20261201140000_mover_cliente_municipio.sql'));
 await pg.exec(await ler('operacoes/pente-fino-onda4/20261201140000_mover_cliente_municipio.sql'));
 return pg;
}
const como=(pg,u)=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${u}';`);
const mover=(pg,cliente,remessa,motivo='Cadastrado no município errado',codigo=null)=>pg.query(`select public.integracao_mover_cliente_municipio($1,$2,$3,$4) r`,[cliente,remessa,motivo,codigo]).then(r=>r.rows[0].r);
const cliente=async(pg,c)=>{await pg.exec('reset role');return (await pg.query('select codigo,municipio_id,remessa_id from fin_receb_clientes where id=$1',[c])).rows[0];};

test('EDI-C9: só Diretoria ativa, com motivo, para remessa de outro município não arquivada',async()=>{
 const pg=await preparar();
 try{
  await pg.exec('reset role');
  const pode=async papel=>(await pg.query('select has_function_privilege($1,$2,\'execute\') ok',[papel,fn])).rows[0].ok;
  assert.equal(await pode('anon'),false);assert.equal(await pode('authenticated'),true);
  assert.equal((await pg.query("select has_function_privilege('authenticated','erp_collab_private.integracao_dados_mudanca_municipio(jsonb,jsonb,jsonb,numeric,text,uuid,uuid)','execute') ok")).rows[0].ok,false);
  await como(pg,COMERCIAL);await assert.rejects(mover(pg,A,R2),e=>e.code==='42501');
  await como(pg,INATIVO);await assert.rejects(mover(pg,A,R2),e=>e.code==='42501');
  await como(pg,DIRETOR);
  await assert.rejects(mover(pg,A,R2,'  curto  '),e=>e.code==='22023'&&/mínimo de 10/.test(e.message));
  await assert.rejects(mover(pg,A,R1),e=>e.code==='22023'&&/mesmo município/.test(e.message));
  await assert.rejects(mover(pg,A,RARQ),e=>e.code==='22023'&&/arquivado/.test(e.message));
  await assert.rejects(mover(pg,A,id(999)),e=>e.code==='P0002');
  await assert.rejects(mover(pg,id(998),R2),e=>e.code==='P0002');
  await assert.rejects(mover(pg,A,R2,'Cadastrado no município errado','GUA01_999'),e=>e.code==='PT409');
  assert.deepEqual(await cliente(pg,A),{codigo:'GUA01_001',municipio_id:M1,remessa_id:R1},'nada mudou nas recusas');
  await pg.exec('reset role');
  assert.equal((await pg.query('select count(*)::int n from integracao_auditoria')).rows[0].n,0);
 }finally{await pg.close();}
});

test('EDI-C9: grava município, remessa e código novo, histórico, núcleo desvinculado, revisão e auditoria',async()=>{
 const pg=await preparar();
 try{
  await como(pg,DIRETOR);
  const r=await mover(pg,A,R2,'  Cadastrado em Guaratuba por engano ','GUA01_001');
  // Maior número da remessa de destino é 007: o próximo é 008.
  assert.deepEqual([r.codigo,r.codigo_anterior,r.numero_cliente,r.municipio_id,r.municipio_anterior,r.remessa_id,r.remessa_anterior,r.registro_id,r.nucleo_anterior],
   ['ITA02_008','GUA01_001',8,M2,M1,R2,R1,'p_local_a','n1']);
  assert.deepEqual(await cliente(pg,A),{codigo:'ITA02_008',municipio_id:M2,remessa_id:R2});
  const comp=(await pg.query("select dados,updated_at from integracao_moradores where registro_id='p_local_a'")).rows[0].dados;
  assert.equal(comp.nucleoId,'');assert.equal(comp.numeroCliente,8);assert.equal(comp.extras.outro,1);
  assert.equal(comp.codigo,undefined,'não copia colunas canônicas que o complemento não tinha');
  assert.equal(comp.extras.mudancasMunicipio.length,2);
  const h=comp.extras.mudancasMunicipio[1];
  assert.deepEqual([h.por,h.porId,h.motivo,h.codigoAnterior,h.codigoNovo,h.municipioAnterior,h.municipioNovo,h.remessaAnterior,h.remessaNova,h.nucleoAnterior],
   ['Diretora',`erp_${DIRETOR}`,'Cadastrado em Guaratuba por engano','GUA01_001','ITA02_008',M1,M2,R1,R2,'n1']);
  assert.deepEqual(comp.extras.revisaoMudancaMunicipio.areas,{financeiro:null,crm:null,documental:null});
  assert.equal(comp.extras.revisaoMudancaMunicipio.pendente,true);
  const aud=(await pg.query('select registro_id,dados,referencia_id from integracao_auditoria')).rows;
  assert.equal(aud.length,1);
  assert.equal(aud[0].dados.id,aud[0].registro_id);assert.equal(aud[0].referencia_id,A);
  assert.deepEqual([aud[0].dados.acao,aud[0].dados.processoId,aud[0].dados.municipioId,aud[0].dados.remessaId,aud[0].dados.usuario],['Cliente movido para outro município','p_local_a',M2,R2,'Diretora']);
  assert.match(aud[0].dados.detalhe,/Código anterior GUA01_001, novo código ITA02_008, em Itapoá\. Motivo: Cadastrado em Guaratuba por engano/);

  // Próximo para a mesma remessa: 009 já pertence a outro cliente (outra remessa), segue para 010.
  await como(pg,DIRETOR);
  assert.equal((await mover(pg,F,R2)).codigo,'ITA02_010');
  // Complemento legado com extras nulo é atualizado; município sem prefixo usa MUN e o número 1.
  assert.equal((await mover(pg,E,R3)).codigo,'MUN01_001');
  await pg.exec('reset role');
  const legado=(await pg.query(`select dados from integracao_complementos where registro_id='${E}'`)).rows[0].dados;
  assert.equal(legado.nucleoId,'');assert.equal(legado.extras.mudancasMunicipio[0].codigoAnterior,'GUA01_002');
  // Sem complemento: cria um ligado ao cliente (F não tinha).
  const novo=(await pg.query(`select registro_id,referencia_tabela,referencia_id,criado_por,dados from integracao_moradores where referencia_id='${F}'`)).rows;
  assert.deepEqual(novo.map(x=>[x.registro_id,x.referencia_tabela,x.referencia_id,x.criado_por]),[[F,'fin_receb_clientes',F,DIRETOR]]);
  assert.equal(novo[0].dados.extras.revisaoMudancaMunicipio.codigoAnterior,'GUA01_003');
  assert.equal((await pg.query('select count(*)::int n from integracao_auditoria')).rows[0].n,3);

  // Reversão remove a função e mantém o que já foi movido.
  await pg.exec(await ler('operacoes/pente-fino-onda4/mover_cliente_municipio-reversao.sql'));
  await pg.exec(await ler('operacoes/pente-fino-onda4/mover_cliente_municipio-reversao.sql'));
  assert.equal((await pg.query("select to_regprocedure('public.integracao_mover_cliente_municipio(uuid,uuid,text,text)') f")).rows[0].f,null);
  assert.deepEqual(await cliente(pg,A),{codigo:'ITA02_008',municipio_id:M2,remessa_id:R2});
 }finally{await pg.close();}
});
