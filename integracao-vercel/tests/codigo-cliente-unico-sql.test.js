import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda4/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [munA,munB]=[id(901),id(902)];
const linhasDe=saida=>saida.find(r=>r.rows.length)?.rows||[];

test('BD-C3: relatório lista os repetidos sem dados pessoais e a trava só entra com o relatório vazio',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create table public.fin_receb_municipios(id uuid primary key,nome text);
   create table public.fin_receb_remessas(id uuid primary key,nome text);
   create table public.fin_receb_clientes(id uuid primary key,municipio_id uuid not null,remessa_id uuid,codigo text,nome text not null,cpf_cnpj text,ativo bool not null default true,created_at timestamptz not null default now());
   create table public.integracao_moradores(colecao text,registro_id text,referencia_id uuid,dados jsonb not null default '{}',primary key(colecao,registro_id));
   insert into public.fin_receb_municipios values('${munA}','Município A'),('${munB}','Município B');
   insert into public.fin_receb_clientes(id,municipio_id,codigo,nome,cpf_cnpj) values
    ('${id(1)}','${munA}','A_001','Pessoa Um','11111111111'),
    ('${id(2)}','${munA}','a_001 ','Pessoa Dois','22222222222'),
    ('${id(3)}','${munB}','A_001','Pessoa Três','11111111111'),
    ('${id(4)}','${munA}',null,'Sem código','44444444444'),
    ('${id(5)}','${munA}','  ','Código vazio','55555555555'),
    ('${id(6)}','${munA}','A_002','Pessoa Seis','11111111111');
   insert into public.integracao_moradores(colecao,registro_id,referencia_id) values('processos','f2','${id(2)}');`);

  const relatorio=await ler('20261201190100_relatorio_codigos_repetidos.sql');
  assert.doesNotMatch(relatorio.replace(/--.*$/gm,''),/\b(insert|update|delete|alter|create|drop|truncate|grant|revoke)\b/i,'somente leitura');
  const linhas=linhasDe(await pg.exec(relatorio));
  assert.deepEqual(linhas.map(l=>[l.grupo,l.codigo_normalizado,l.clientes_no_grupo,l.municipio,l.cliente_id,l.codigo_gravado,l.cadastro_integracao]),[
   [1,'A_001',2,'Município A',id(1),'A_001',null],
   [1,'A_001',2,'Município A',id(2),'a_001 ','f2'],
  ],'mesmo código em outro município, código nulo/vazio e CPF repetido não entram');
  assert.doesNotMatch(Object.keys(linhas[0]).join(','),/cpf|cnpj|documento|\bnome\b/i);
  assert.doesNotMatch(JSON.stringify(linhas),/Pessoa|1111111/);

  const trava=await ler('20261201190200_codigo_cliente_unico_municipio.sql');
  await assert.rejects(pg.exec(trava),e=>e.code==='23505'&&/1 código\(s\) de cliente repetido/.test(e.message),'com repetidos a trava não entra');
  await pg.exec('rollback').catch(()=>{});
  assert.equal((await pg.query(`select count(*)::int n from pg_indexes where indexname='fin_receb_clientes_codigo_municipio_unico'`)).rows[0].n,0,'nada criado');

  // Financeiro corrige o caso; o relatório volta vazio e a trava entra (duas vezes: idempotente).
  await pg.exec(`update public.fin_receb_clientes set codigo='A_003' where id='${id(2)}'`);
  assert.deepEqual(linhasDe(await pg.exec(relatorio)),[]);
  await pg.exec(trava);await pg.exec(trava);
  await assert.rejects(pg.exec(`insert into public.fin_receb_clientes(id,municipio_id,codigo,nome) values('${id(7)}','${munA}',' a_002','Outra')`),e=>e.code==='23505','mesmo código no município, com maiúscula/espaço diferente');
  await assert.rejects(pg.exec(`update public.fin_receb_clientes set codigo='a_001' where id='${id(6)}'`),e=>e.code==='23505');
  await pg.exec(`insert into public.fin_receb_clientes(id,municipio_id,codigo,nome,cpf_cnpj) values
    ('${id(8)}','${munB}','A_002','Outro município','11111111111'),('${id(9)}','${munA}',null,'Sem código 2',null),('${id(10)}','${munA}','','Vazio 2',null),
    ('${id(11)}','${munA}','A_010','CPF repetido','11111111111')`);

  await pg.exec(await ler('codigo_cliente_unico_municipio-reversao.sql'));await pg.exec(await ler('codigo_cliente_unico_municipio-reversao.sql'));
  await pg.exec(`insert into public.fin_receb_clientes(id,municipio_id,codigo,nome) values('${id(12)}','${munA}','A_002','Depois da reversão')`);
  await pg.exec(await ler('relatorio_codigos_repetidos-reversao.sql'));
 }finally{await pg.close();}
});

test('BD-C3: relatório e trava tratam igual o cliente sem município (fora dos dois)',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create table public.fin_receb_municipios(id uuid primary key,nome text);
   create table public.fin_receb_remessas(id uuid primary key,nome text);
   create table public.fin_receb_clientes(id uuid primary key,municipio_id uuid,remessa_id uuid,codigo text,nome text not null,cpf_cnpj text,ativo bool not null default true,created_at timestamptz not null default now());
   create table public.integracao_moradores(colecao text,registro_id text,referencia_id uuid,dados jsonb not null default '{}',primary key(colecao,registro_id));
   insert into public.fin_receb_municipios values('${munA}','Município A');
   insert into public.fin_receb_clientes(id,municipio_id,codigo,nome) values
    ('${id(1)}',null,'X_001','Sem município 1'),('${id(2)}',null,'x_001 ','Sem município 2'),('${id(3)}','${munA}','X_001','Com município');`);
  assert.deepEqual(linhasDe(await pg.exec(await ler('20261201190100_relatorio_codigos_repetidos.sql'))),[],'relatório vazio');
  // Com o relatório vazio, a trava entra (antes recusava com "1 código(s) repetido(s)" sem o operador achar o caso).
  await pg.exec(await ler('20261201190200_codigo_cliente_unico_municipio.sql'));
  assert.equal((await pg.query(`select count(*)::int n from pg_indexes where indexname='fin_receb_clientes_codigo_municipio_unico'`)).rows[0].n,1);
 }finally{await pg.close();}
});
