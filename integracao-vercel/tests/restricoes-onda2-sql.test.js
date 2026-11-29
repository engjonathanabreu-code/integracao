import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {regraDaFalha,detalhesValidacaoLocal} from '../src/diagnostico-validacao.js';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda2/'+p,import.meta.url),'utf8');
const restricao=(pg,nome)=>pg.query('select convalidated v from pg_constraint where conname=$1',[nome]).then(r=>r.rows[0]?.v??null);

test('BD-M6: status de meta fora da lista é recusado daqui em diante, sem reprovar metas antigas',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`create table public.metas(id int primary key,status text not null default 'Em andamento');
   insert into metas values(1,'Em andamento'),(2,'Pendente antigo');`);
  await pg.exec(await ler('20261129180500_metas_status_permitidos.sql'));
  await pg.exec(await ler('20261129180500_metas_status_permitidos.sql'));
  assert.equal(await restricao(pg,'metas_status_check'),false,'NOT VALID: linhas antigas ficam');
  assert.deepEqual((await pg.query('select status from metas order by id')).rows.map(r=>r.status),['Em andamento','Pendente antigo']);
  for(const s of ['Em andamento','Aguardando aprovação','Concluído','Cancelado'])await pg.query('insert into metas(id,status) values((select max(id)+1 from metas),$1)',[s]);
  await pg.query('insert into metas(id) values(100)');// padrão continua aceito
  const erro=await pg.query("update metas set status='Atrasada' where id=1").then(()=>null,e=>e);
  assert.equal(erro?.code,'23514');
  const regra=regraDaFalha(Object.assign(new Error(erro.message),{code:erro.code}));
  assert.equal(regra.regra,'metas_status_check');assert.equal(regra.campo,'status');assert.match(regra.orientacao,/Aguardando aprovação/);
  await assert.rejects(pg.exec('alter table metas validate constraint metas_status_check'),e=>e.code==='23514','validar exige corrigir a meta antiga antes');
  await pg.exec(await ler('metas_status_permitidos-reversao.sql'));
  assert.equal(await restricao(pg,'metas_status_check'),null);
  await pg.query("update metas set status='Atrasada' where id=1");
 }finally{await pg.close();}
});

test('BD-C8: CPF/CNPJ com tamanho inválido é recusado daqui em diante; vazio e antigos continuam',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`create table public.fin_receb_clientes(id int primary key,cpf_cnpj text);
   insert into fin_receb_clientes values(1,'123.456.789-0'),(2,null),(3,'');`);
  await pg.exec(await ler('20261129180600_clientes_cpf_cnpj_tamanho.sql'));
  await pg.exec(await ler('20261129180600_clientes_cpf_cnpj_tamanho.sql'));
  const nome='fin_receb_clientes_cpf_cnpj_tamanho_check';
  assert.equal(await restricao(pg,nome),false);
  assert.equal((await pg.query('select cpf_cnpj from fin_receb_clientes where id=1')).rows[0].cpf_cnpj,'123.456.789-0','nenhum documento é alterado');
  let n=10;for(const v of ['123.456.789-01','12345678901','12.345.678/0001-90','12345678000190',null,'',' '])await pg.query('insert into fin_receb_clientes values($1,$2)',[n++,v]);
  await pg.query("update fin_receb_clientes set cpf_cnpj=cpf_cnpj where id=2");
  for(const v of ['1234567890','123456789012','12.345.678/0001-9']){
   const erro=await pg.query('insert into fin_receb_clientes values($1,$2)',[n++,v]).then(()=>null,e=>e);
   assert.equal(erro?.code,'23514',v);
   const regra=regraDaFalha({code:erro.code,message:erro.message});
   assert.equal(regra.regra,nome);assert.equal(regra.campo,'requerente.cpf');
  }
  // A fila local identifica a tabela da regra pelo prefixo, sem expor o valor.
  const detalhe=detalhesValidacaoLocal({estado:'bloqueado_validacao',erro:{codigo:'23514',regra:nome},payload:[{table:'fin_receb_clientes',key:{id:'00000000-0000-4000-8000-000000000001'}}]});
  assert.equal(detalhe.tabela,'fin_receb_clientes');assert.deepEqual(detalhe.referencias,['00000000']);
  await pg.exec(await ler('clientes_cpf_cnpj_tamanho-reversao.sql'));
  assert.equal(await restricao(pg,nome),null);
  await pg.query("insert into fin_receb_clientes values(99,'1')");
 }finally{await pg.close();}
});
