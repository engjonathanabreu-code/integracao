import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {aprovaConclusaoMetas,podeSolicitarConclusaoMeta} from '../src/recusas-metas.js';
import {registrarContrato,limparContratos} from '../src/permissoes-contrato.js';
import {destinatariosPedidoConclusao} from '../src/metas-avisos.js';

test('USO-M3: qualquer diretor ativo aprova, mesmo com contrato que negaria; fora da Diretoria só com contrato',()=>{
 limparContratos();
 try{
  const dir=(id,extra={})=>({id,erpRef:id,setor:'diretoria',ativo:true,...extra});
  assert.equal(aprovaConclusaoMetas(dir('d1')),true);
  registrarContrato('d2',{regras:{metas:{aprovar:false}}});
  assert.equal(aprovaConclusaoMetas(dir('d2')),true,'contrato não tira a aprovação de um diretor');
  registrarContrato('d3',{regras:{},revisao_compativel:false});
  assert.equal(aprovaConclusaoMetas(dir('d3')),true,'contrato desatualizado também não');
  assert.equal(aprovaConclusaoMetas(dir('d4',{ativo:false})),false,'diretor inativo não aprova');
  assert.equal(aprovaConclusaoMetas(null),false);
  assert.equal(aprovaConclusaoMetas({id:'p1',setor:'posprotocolo',ativo:true}),false,'sem contrato, fora da Diretoria não aprova (como antes)');
  registrarContrato('p2',{regras:{metas:{aprovar:true}}});
  assert.equal(aprovaConclusaoMetas({id:'p2',setor:'projeto',ativo:true}),true,'contrato pode dar a aprovação a outro setor (como antes)');
  // Quem aprova não pede conclusão, inclusive o diretor com contrato que negaria.
  assert.equal(podeSolicitarConclusaoMeta({status:'Em andamento',responsaveis:['d2']},dir('d2')),false);
  // O pedido de conclusão vai para todos os diretores ativos (USO-M5 com a nova regra).
  const usuarios=[dir('d1'),dir('d2'),dir('d3'),dir('d4',{ativo:false}),{id:'c1',setor:'comercial',ativo:true},{id:'p2',erpRef:'p2',setor:'projeto',ativo:true}];
  assert.deepEqual(destinatariosPedidoConclusao(usuarios,aprovaConclusaoMetas,'c1'),{usuarios:['d1','d2','d3','p2'],setores:[]});
 }finally{limparContratos();}
});

test('USO-M3: botão, fila, lote e pedido de conclusão usam a mesma regra',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(app,/^const aprovaMetas = aprovaConclusaoMetas;/m);
 assert.match(app,/const podeAprovarConclusao = \(m, u\) => aprovaMetas\(u\) && vePendenteAprovacao\(m\);/);
 const c=readFileSync(new URL('../src/AprovacoesPendentesMetas.jsx',import.meta.url),'utf8');
 assert.match(c,/Qualquer pessoa da Diretoria pode aprovar/);
});

const migracao=p=>readFileSync(new URL('../supabase/migrations/'+p,import.meta.url),'utf8');
const onda4=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda4/'+p,import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
// Copia do repositório as funções reais de hoje (contrato e papel), sem o resto das migrations.
const trecho=(texto,inicio,fim)=>{const a=texto.indexOf(inicio);const b=texto.indexOf(fim,a);assert.ok(a>=0&&b>a,inicio);return texto.slice(a,b+fim.length);};

test('USO-M3 (banco preparado): diretor aprova mesmo com contrato que negaria; o resto não muda; reversão volta',async()=>{
 const contrato=migracao('20261014113728_atribuicoes_contrato_especifico.sql');
 const metas=migracao('20261117143000_escopo_metas_e_anexos.sql');
 const pg=new PGlite();
 try{
  await pg.exec(`create role anon; create role authenticated;
   create schema auth;
   create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
   grant usage on schema auth to authenticated,anon;
   create table public.profiles(id uuid primary key,tipo text,setor text,ativo boolean,updated_at timestamptz default now());
   create schema integracao_atribuicoes_privado; grant usage on schema integracao_atribuicoes_privado to authenticated;
   create table integracao_atribuicoes_privado.contratos(usuario_id uuid primary key,revisao_perfil text not null,regras jsonb not null,pendencias jsonb not null default '[]',origem_sha256 text not null default '');
   ${trecho(contrato,'create function integracao_atribuicoes_privado.escolha','end $$;')}
   ${trecho(contrato,'create function integracao_atribuicoes_privado.permitido','$$;')}
   revoke execute on all functions in schema integracao_atribuicoes_privado from public; grant execute on all functions in schema integracao_atribuicoes_privado to authenticated;
   create schema integracao_metas_privado; grant usage on schema integracao_metas_privado to authenticated;
   ${trecho(metas,'create function integracao_metas_privado.papel()','$$;')}
   ${trecho(metas,'create function integracao_metas_privado.gerencia()','$$;')}
   revoke execute on all functions in schema integracao_metas_privado from public; grant execute on all functions in schema integracao_metas_privado to authenticated;
   insert into profiles(id,tipo,ativo) values('${id(1)}','Administrador',true),('${id(2)}','Diretor de Projetos',true),('${id(3)}','Diretor Técnico',false),('${id(4)}','Pós-protocolo',true),('${id(5)}','Projetos',true);
   insert into integracao_atribuicoes_privado.contratos(usuario_id,revisao_perfil,regras)
    select id,md5(row(id,tipo,setor,ativo,updated_at)::text),'{"metas":{"aprovar":false,"editar":false},"clientes":{"editar":false}}' from profiles where id in ('${id(2)}','${id(5)}');
   insert into integracao_atribuicoes_privado.contratos(usuario_id,revisao_perfil,regras) values('${id(4)}','desatualizado','{}');`);
  const como=async n=>pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(n)}';`);
  const perguntar=async(n,recurso,acao,herdado)=>{await como(n);const r=(await pg.query('select integracao_atribuicoes_privado.permitido($1,$2,$3) ok',[recurso,acao,herdado])).rows[0].ok;await pg.exec('reset role');return r;};
  const quadro=async()=>{const r=[];for(const n of [1,2,3,4,5])r.push([await perguntar(n,'metas','aprovar',n===1||n===4),await perguntar(n,'metas','editar',true),await perguntar(n,'clientes','editar',true)]);return r;};
  const antes=await quadro();
  assert.deepEqual(antes,[[true,true,true],[false,false,false],[false,true,true],[false,false,false],[false,false,false]],'hoje o contrato tira a aprovação do diretor 2');
  await pg.exec(await onda4('../../migrations/20261130132637_metas_aprovacao_diretoria.sql'));
  await pg.exec(await onda4('../../migrations/20261130132637_metas_aprovacao_diretoria.sql'));
  const depois=await quadro();
  assert.deepEqual(depois[1],[true,false,false],'diretor com contrato contrário aprova; editar e outros recursos seguem o contrato');
  assert.deepEqual(depois[0],antes[0]);assert.deepEqual(depois[2],antes[2],'perfil inativo: segue o herdado de quem chama, como antes');
  assert.deepEqual(depois[3],antes[3],'Pós-protocolo segue como antes');assert.deepEqual(depois[4],antes[4]);
  await como(3);assert.equal((await pg.query('select integracao_metas_privado.diretoria() d')).rows[0].d,false,'diretor inativo não conta');
  await como(1);assert.equal((await pg.query('select integracao_metas_privado.diretoria() d')).rows[0].d,true);
  await pg.exec('reset role');
  assert.equal((await pg.query("select has_function_privilege('anon','integracao_metas_privado.diretoria()','execute') ok")).rows[0].ok,false);
  await pg.exec(await onda4('metas_aprovacao_diretoria-reversao.sql'));
  assert.deepEqual(await quadro(),antes,'a reversão devolve a regra anterior');
  assert.equal((await pg.query("select to_regprocedure('integracao_metas_privado.diretoria()') f")).rows[0].f,null);
 }finally{await pg.close();}
});
