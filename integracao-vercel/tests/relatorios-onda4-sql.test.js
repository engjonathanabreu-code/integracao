import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda4/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [munA,munB,remA]=[id(901),id(902),id(911)];

async function preparar(){
 const pg=new PGlite();
 await pg.exec(`
  create table public.fin_receb_municipios(id uuid primary key,nome text);
  create table public.fin_receb_remessas(id uuid primary key,nome text);
  create table public.fin_receb_clientes(id uuid primary key,municipio_id uuid not null,remessa_id uuid,codigo text,nome text,cpf_cnpj text,ativo bool not null default true,created_at timestamptz not null default now());
  create table public.integracao_moradores(colecao text,registro_id text,referencia_tabela text,referencia_id uuid,dados jsonb not null,updated_at timestamptz not null default now(),primary key(colecao,registro_id));
  insert into public.fin_receb_municipios values('${munA}','Município A'),('${munB}','Município B');
  insert into public.fin_receb_remessas values('${remA}','Remessa A1');
  insert into public.fin_receb_clientes(id,municipio_id,remessa_id,codigo,nome,cpf_cnpj) values
   ('${id(1)}','${munA}','${remA}','A_001','Pessoa Um','11111111111'),
   ('${id(2)}','${munA}','${remA}','A_002','Pessoa Dois','22222222222'),
   ('${id(3)}','${munB}',null,'B_001','Pessoa Três','33333333333');
  insert into public.integracao_moradores(colecao,registro_id,referencia_tabela,referencia_id,dados) values
   ('processos','f1','fin_receb_clientes','${id(1)}','{"codigo":"A_001","municipioId":"${munA}"}'),
   ('processos','f-orfa','fin_receb_clientes','${id(99)}','{"codigo":"a_002","municipioId":"${munA}","remessaId":"${remA}","requerente":{"cpf":"99999999999","nome":"Pessoa Órfã"}}'),
   ('processos','f-kanban','processos_kanban','${id(98)}','{"codigo":"K_1"}'),
   ('processos','f-sem-ref',null,null,'{"codigo":"B_001","municipioId":"${munB}"}');`);
 return pg;
}

test('BD-C4: relatório lista cadastro sem cliente e cliente sem cadastro, só com id/código/município',async()=>{
 const pg=await preparar();
 try{
  const sql=await ler('20261201190000_relatorio_cadastros_desencontrados.sql');
  assert.doesNotMatch(sql.replace(/--.*$/gm,''),/\b(insert|update|delete|alter|create|drop|truncate|grant|revoke)\b/i,'somente leitura');
  const saida=await pg.exec(sql);
  const linhas=saida.find(r=>r.rows.length)?.rows||[];
  assert.deepEqual(linhas.map(l=>[l.situacao,l.cadastro_id,l.cliente_id,l.codigo,l.municipio,l.possivel_correspondente]),[
   ['cadastro sem cliente','f-orfa',id(99),'a_002','Município A',id(2)],
   ['cliente sem cadastro',null,id(2),'A_002','Município A','f-orfa'],// pista: a ficha órfã tem o mesmo código
   ['cliente sem cadastro',null,id(3),'B_001','Município B','f-sem-ref'],
  ]);
  assert.equal(linhas[0].remessa,'Remessa A1');
  const colunas=Object.keys(linhas[0]).join(',');
  assert.doesNotMatch(colunas,/cpf|cnpj|documento|nome\b/i,'sem CPF/CNPJ e sem nome de pessoa');
  assert.doesNotMatch(JSON.stringify(linhas),/9999999|2222222|Pessoa/);
  // Nada foi alterado.
  assert.equal((await pg.query('select count(*)::int n from public.integracao_moradores')).rows[0].n,4);
  assert.equal((await pg.query('select count(*)::int n from public.fin_receb_clientes')).rows[0].n,3);
  await pg.exec(await ler('relatorio_cadastros_desencontrados-reversao.sql'));
 }finally{await pg.close();}
});
