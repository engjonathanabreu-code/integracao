import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const id=(n)=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const pasta='supabase/operacoes/pente-fino-onda2/';

// Perfis: um de cada caminho de leitura dos planos (gerência, responsável, atribuição, financeiro, comercial, sem acesso).
const perfis=[
 [1,'Administrador',null,true],[2,'Diretor Técnico',null,true],[3,'Diretor de Projetos',null,true],
 [4,'Projetos',null,true],[5,'Projetos',null,false],[6,'Topografia',null,true],[7,'Topografia',null,true],
 [8,'Comercial',null,true],[9,'Administrativo','Financeiro',true],[10,'Consulta',null,true],[11,'Topografia',null,true],
];
async function preparar(){
 const pg=new PGlite();
 await pg.exec(await ler('tests/fixtures/planos-rls-producao-20261129.sql'));
 for(const [n,tipo,setor,ativo] of perfis)await pg.query('insert into profiles(id,tipo,setor,ativo) values($1,$2,$3,$4)',[id(n),tipo,setor,ativo]);
 // Contratos de atribuição: 6 lê e cria, 7 só lê, 11 tem contrato vencido (revisão do perfil diferente).
 await pg.exec(`
  insert into integracao_atribuicoes_privado.contratos
   select p.id, md5(row(p.id,p.tipo,p.setor,p.ativo,p.updated_at)::text), '{"planos":{"ler":true,"criar":true}}' from profiles p where p.id='${id(6)}';
  insert into integracao_atribuicoes_privado.contratos
   select p.id, md5(row(p.id,p.tipo,p.setor,p.ativo,p.updated_at)::text), '{"planos":{"ler":true,"criar":false}}' from profiles p where p.id='${id(7)}';
  insert into integracao_atribuicoes_privado.contratos values('${id(11)}','revisao-antiga','{"planos":{"ler":true,"criar":true}}');
  insert into planos_trabalho values('${id(101)}','A','${id(10)}'),('${id(102)}','B','${id(6)}'),('${id(103)}','C','${id(7)}'),('${id(104)}','D',null),('${id(105)}','E','${id(11)}');
  insert into etapas_plano values('${id(201)}','${id(101)}','A1'),('${id(202)}','${id(101)}','A2'),('${id(203)}','${id(102)}','B1'),('${id(204)}','${id(103)}','C1'),('${id(205)}','${id(104)}','D1'),('${id(206)}','${id(105)}','E1');
  insert into etapa_responsaveis values('${id(201)}','${id(4)}'),('${id(201)}','${id(5)}'),('${id(205)}','${id(6)}'),('${id(204)}','${id(10)}');
  insert into entregaveis values('${id(301)}','${id(201)}','a1'),('${id(302)}','${id(202)}','a2'),('${id(303)}','${id(203)}','b1'),('${id(304)}','${id(204)}','c1'),('${id(305)}','${id(205)}','d1'),('${id(306)}','${id(206)}','e1');
 `);
 return pg;
}
async function visibilidade(pg){
 const r={};
 for(const [n] of perfis){
  await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(n)}';`);
  r[n]={
   planos:(await pg.query('select id from planos_trabalho order by id')).rows.map(x=>x.id),
   etapas:(await pg.query('select id from etapas_plano order by id')).rows.map(x=>x.id),
   responsaveis:(await pg.query('select etapa_id||\'/\'||usuario_id k from etapa_responsaveis order by 1')).rows.map(x=>x.k),
   entregaveis:(await pg.query('select id from entregaveis order by id')).rows.map(x=>x.id),
  };
 }
 await pg.exec('reset role');
 return r;
}
const politicas=pg=>pg.query(`select tablename,policyname,qual,with_check from pg_policies where tablename in ('planos_trabalho','etapas_plano','etapa_responsaveis','entregaveis') order by 1,2`).then(r=>r.rows);

test('BD-M1: leitura de planos, etapas, responsáveis e entregáveis fica igual perfil a perfil, sem funções por linha',async()=>{
 const pg=await preparar();
 try{
  const antes=await visibilidade(pg),politicasAntes=await politicas(pg);
  // Sanidade da massa: cada caminho enxerga algo diferente.
  assert.equal(antes[1].planos.length,5);assert.equal(antes[3].etapas.length,6);
  assert.deepEqual(antes[4].planos,[id(101)]);assert.deepEqual(antes[5].planos,[]);
  assert.deepEqual(antes[6].planos,[id(102),id(104)]);assert.deepEqual(antes[6].etapas,[id(203),id(205)]);
  assert.deepEqual(antes[7].planos,[id(103)]);assert.deepEqual(antes[7].etapas,[]);
  assert.deepEqual(antes[11].planos,[]);assert.equal(antes[9].entregaveis.length,6);assert.equal(antes[8].responsaveis.length,4);
  assert.deepEqual(antes[10].planos,[id(103)]);

  await pg.exec(await ler('supabase/migrations/20261130010429_planos_leitura_desempenho.sql'));
  await pg.exec(await ler('supabase/migrations/20261130010429_planos_leitura_desempenho.sql'));// idempotente
  assert.deepEqual(await visibilidade(pg),antes);
  const novas=await politicas(pg);
  for(const p of novas){
   assert.doesNotMatch(p.qual||'',/can_access_plan|escopo_plano/,`${p.tablename}.${p.policyname} ainda chama função por linha`);
   if(/admin/.test(p.policyname))assert.match(p.qual,/SELECT (is_erp_admin|can_manage_core)\(\)/,`${p.tablename}.${p.policyname}`);
  }
  // Anônimo não executa as funções novas.
  await pg.exec('set role anon');
  await assert.rejects(pg.query('select integracao_atribuicoes_privado.planos_gerencia()'));
  await pg.exec('reset role');

  await pg.exec(await ler(pasta+'planos_leitura_desempenho-reversao.sql'));
  assert.deepEqual(await visibilidade(pg),antes);
  assert.deepEqual(await politicas(pg),politicasAntes);
  assert.equal((await pg.query(`select count(*)::int n from pg_proc where proname in ('planos_gerencia','planos_responsavel','planos_criados','etapas_responsavel','etapas_criador')`)).rows[0].n,0);
 }finally{await pg.close();}
});
