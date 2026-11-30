import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const ler=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda3/'+p,import.meta.url),'utf8');
const TABELAS=['integracao_municipios','integracao_remessas','integracao_nucleos','integracao_moradores','integracao_complementos'];
const arq=(ativo,por='Ana')=>JSON.stringify({extras:{arquivamento:{ativo,arquivadoPor:por}},nome:'x'});

test('EDI-C11: só a Diretoria arquiva ou restaura no banco; o resto da gravação não muda',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema erp_collab_private;
   create function auth.uid() returns uuid language sql stable as
    'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
   grant usage on schema auth, erp_collab_private to authenticated, service_role;
   create table public.profiles(id uuid primary key,tipo text,ativo bool);
   grant select on public.profiles to authenticated;
   -- Mesmo corpo de supabase/migrations/20260925120000_agentes_diretoria.sql.
   create function erp_collab_private.integracao_diretoria() returns boolean
   language sql stable security invoker set search_path='' as $f$
    select exists(select 1 from public.profiles where id=auth.uid() and ativo
     and tipo in ('Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto'));
   $f$;
   grant execute on function erp_collab_private.integracao_diretoria() to authenticated;
   insert into profiles values
    ('00000000-0000-0000-0000-000000000001','Diretor Técnico',true),
    ('00000000-0000-0000-0000-000000000002','Comercial',true),
    ('00000000-0000-0000-0000-000000000003','Administrador',false);
  `);
  for(const t of TABELAS)await pg.exec(`create table public.${t}(colecao text not null,registro_id text not null,dados jsonb not null default '{}',primary key(colecao,registro_id));
   grant select,insert,update,delete on public.${t} to authenticated, service_role;`);
  await pg.exec(`insert into integracao_moradores values('processos','p1','{"nome":"x"}'),('processos','p2',${`'${arq(true)}'`});
   insert into integracao_remessas values('remessas','r1','{}'); insert into integracao_complementos values('processos','p9','{}'),('metas','m1','{}');`);
  await pg.exec(await ler('../../migrations/20261130090312_arquivamento_so_diretoria.sql'));
  await pg.exec(await ler('../../migrations/20261130090312_arquivamento_so_diretoria.sql'));// idempotente
  const como=async n=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000${n}';`);
  const negado=p=>assert.rejects(p,e=>e.code==='42501'&&/Diretoria/.test(e.message));

  await como(2);// Comercial
  await pg.query(`update integracao_moradores set dados=jsonb_set(dados,'{nome}','"editado"') where registro_id='p1'`);
  await pg.query(`update integracao_moradores set dados=jsonb_set(dados,'{nome}','"editado"') where registro_id='p2'`);// arquivado, sem mexer no arquivamento
  await negado(pg.query(`update integracao_moradores set dados=$1 where registro_id='p1'`,[arq(true)]));
  await negado(pg.query(`update integracao_moradores set dados=jsonb_set(dados,'{extras,arquivamento,ativo}','false') where registro_id='p2'`));
  await negado(pg.query(`update integracao_moradores set dados=jsonb_set(dados,'{extras,arquivamento,arquivadoPor}','"Outro"') where registro_id='p2'`));
  await negado(pg.query(`update integracao_moradores set dados='{}' where registro_id='p2'`));// apagar o arquivamento restaura
  await negado(pg.query(`insert into integracao_municipios values('municipios','mu1',$1)`,[arq(true)]));
  await negado(pg.query(`update integracao_remessas set dados=$1 where registro_id='r1'`,[arq(true)]));
  await negado(pg.query(`update integracao_complementos set dados=$1 where registro_id='p9'`,[arq(true)]));
  await pg.query(`update integracao_complementos set dados=$1 where registro_id='m1'`,[arq(true)]);// outras coleções não entram
  await pg.query(`insert into integracao_nucleos values('nucleos','n1',$1)`,[arq(false)]);// inserir sem arquivar
  await como(3);// Diretoria inativa
  await negado(pg.query(`update integracao_remessas set dados=$1 where registro_id='r1'`,[arq(true)]));

  await como(1);// Diretoria
  await pg.query(`update integracao_moradores set dados=$1 where registro_id='p1'`,[arq(true,'Diretor')]);
  await pg.query(`update integracao_moradores set dados=jsonb_set(dados,'{extras,arquivamento,ativo}','false') where registro_id='p2'`);
  await pg.query(`insert into integracao_municipios values('municipios','mu1',$1)`,[arq(true)]);

  await pg.exec(`reset role; set role service_role; set request.jwt.claim.sub = '';`);// manutenção sem sessão
  await pg.query(`update integracao_remessas set dados=$1 where registro_id='r1'`,[arq(true)]);
  await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '';`);// sem sessão, como authenticated
  await negado(pg.query(`update integracao_remessas set dados='{}' where registro_id='r1'`));

  await pg.exec('reset role');
  await pg.exec(await ler('arquivamento_so_diretoria-reversao.sql'));
  assert.equal((await pg.query(`select count(*)::int n from pg_trigger where tgname='arquivamento_so_diretoria'`)).rows[0].n,0);
  await como(2);
  await pg.query(`update integracao_moradores set dados='{}' where registro_id='p1'`);
 }finally{await pg.close();}
});
