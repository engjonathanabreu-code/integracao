// PEND-01 (banco): espelho tolerante do status do CRM, preparado e não aplicado em
// supabase/operacoes/pendencias-20261130/. A definição de partida é a migration
// 20261125184230, conferida com pg_get_functiondef no banco em 30/11/2026.
// permite() e card_permitido() repetem as definições vigentes. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const ler=p=>readFile(new URL('../supabase/'+p,import.meta.url),'utf8');
const U=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Perfis: 1 Comercial (não responsável pelo cartão), 2 Comercial responsável,
// 3 Topografia (edita a ficha, sem CRM), 4 Comercial sem permissão de editar clientes,
// 6 Administrador.
const [COMERCIAL,RESPONSAVEL,SEM_CRM,SEM_EDITAR,ADMIN]=[1,2,3,4,6];
const ETAPAS=['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'];
// Os nove valores que a ficha oferece hoje e a etapa que cada um vira (decisão D3).
const NOVE=[['Cliente novo','Cliente novo'],['Negociação','Negociação'],['Contrato','Contrato'],['Cliente ativo','Cliente ativo'],
 ['Novo','Cliente novo'],['Contato feito','Cliente novo'],['Proposta enviada','Negociação'],['Cliente Ativo','Cliente ativo'],['Perdido','Perdido']];
const base=`create role anon; create role authenticated;
 create schema auth; create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create schema integracao_crm_privado; create schema integracao_atribuicoes_privado;
 create table public.profiles(id uuid primary key,tipo text not null,ativo boolean not null default true,editar_clientes boolean not null default true);
 create table public.integracao_moradores(colecao text,registro_id uuid,referencia_tabela text,referencia_id uuid,
  dados jsonb not null check(jsonb_typeof(dados)='object'),primary key(colecao,registro_id));
 create table public.integracao_crm_cards(id uuid primary key,cliente_id uuid,status text not null default 'Cliente novo',
  responsavel_id uuid,comerciais_adicionais uuid[] not null default '{}',arquivado_em timestamptz,
  constraint integracao_crm_cards_status_check check(status = any (array['Cliente novo'::text,'Negociação'::text,'Contrato'::text,'Cliente ativo'::text,'Perdido'::text])));
 create function integracao_crm_privado.permite(modulo text) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.profiles p where p.id=auth.uid() and p.ativo and
  (p.tipo in ('Administrador','Diretor Técnico','Diretor de Projetos') or
  (modulo='crm' and p.tipo='Comercial') or (modulo='semanal' and p.tipo='Pós-protocolo') or
  (modulo='marketing' and p.tipo in ('Marketing','Pós-protocolo'))))$$;
 create function integracao_crm_privado.card_permitido(card uuid) returns boolean language sql stable security definer set search_path='' as $$
  select integracao_crm_privado.permite('crm') and exists(select 1 from public.integracao_crm_cards c where c.id=card and (integracao_crm_privado.permite('admin') or (c.arquivado_em is null and (c.responsavel_id=auth.uid() or auth.uid()=any(c.comerciais_adicionais)))))$$;
 create function integracao_atribuicoes_privado.permitido(recurso text,acao text) returns boolean language sql stable security definer set search_path='' as
  $$select exists(select 1 from public.profiles p where p.id=auth.uid() and p.ativo and p.editar_clientes)$$;
 alter table public.integracao_moradores enable row level security;
 alter table public.integracao_crm_cards enable row level security;
 create policy cadastro on public.integracao_moradores for all to authenticated using(true) with check(true);
 create policy crm on public.integracao_crm_cards for all to authenticated using(integracao_crm_privado.card_permitido(id));
 grant usage on schema auth,integracao_crm_privado,integracao_atribuicoes_privado to authenticated;
 grant select,update on public.integracao_moradores,public.integracao_crm_cards to authenticated;
 insert into public.profiles values('${U(1)}','Comercial',true,true),('${U(2)}','Comercial',true,true),
  ('${U(3)}','Topografia',true,true),('${U(4)}','Comercial',true,false),('${U(6)}','Administrador',true,true);`;
const gatilhos=`create trigger integracao_crm_status after update of status on public.integracao_crm_cards
  for each row execute function integracao_crm_privado.sincronizar_status();
 create trigger integracao_cadastro_status after update of dados on public.integracao_moradores
  for each row execute function integracao_crm_privado.sincronizar_status();`;

async function banco(){
 const db=new PGlite();let serie=0;
 await db.exec(base);
 await db.exec(await ler('migrations/20261125184230_crm_status_pelo_cadastro_autorizado.sql'));
 await db.exec(gatilhos);
 const ator=n=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${n?U(n):''}',false);${n?' set role authenticated;':''}`);
 // Ficha fictícia nova a cada caso (a inclusão não dispara o espelho), com ou sem cartão.
 const criar=async({cartao=null,ficha,arquivado=false}={})=>{
  const k=++serie,dados={requerente:{nome:'Ficha fictícia '+k,...(ficha===undefined?{}:{statusCRM:ficha})}};
  await ator(0);
  await db.query(`insert into public.integracao_moradores values('processos',$1,'fin_receb_clientes',$2,$3)`,[U(1000+k),U(2000+k),dados]);
  if(cartao)await db.query(`insert into public.integracao_crm_cards(id,cliente_id,status,responsavel_id,arquivado_em) values($1,$2,$3,$4,${arquivado?'now()':'null'})`,[U(3000+k),U(2000+k),cartao,U(RESPONSAVEL)]);
  return k;
 };
 const gravar=async(n,k,valor)=>{
  await ator(n);
  return (await db.query(`update public.integracao_moradores set dados=jsonb_set(dados,'{requerente,statusCRM}',$2::jsonb) where registro_id=$1 returning registro_id`,[U(1000+k),JSON.stringify(valor)])).rows.length;
 };
 const moverCartao=async(n,k,status)=>{await ator(n);return (await db.query('update public.integracao_crm_cards set status=$2 where id=$1 returning id',[U(3000+k),status])).rows.length;};
 const estado=async k=>{
  await ator(0);
  const f=(await db.query(`select dados->'requerente' as r from public.integracao_moradores where registro_id=$1`,[U(1000+k)])).rows[0].r;
  const c=(await db.query('select status from public.integracao_crm_cards where id=$1',[U(3000+k)])).rows[0];
  return {ficha:Object.hasOwn(f,'statusCRM')?f.statusCRM:undefined,cartao:c?c.status:undefined};
 };
 const definicao=async()=>{await ator(0);return (await db.query(`select pg_get_functiondef('integracao_crm_privado.sincronizar_status()'::regprocedure) as d`)).rows[0].d;};
 return {db,ator,criar,gravar,moverCartao,estado,definicao};
}
const outra=etapa=>etapa==='Perdido'?'Cliente novo':'Perdido';
const aplicar=async db=>db.exec(await ler('operacoes/pendencias-20261130/20261201020000_crm_status_espelho_tolerante.sql'));
const reverter=async db=>db.exec(await ler('operacoes/pendencias-20261130/crm_status_espelho_tolerante-reversao.sql'));

test('antes: valor fora do funil, vazio, nulo ou autor sem CRM derrubam a gravação da ficha com cartão',async()=>{
 const {db,criar,gravar,estado}=await banco();
 try{
  for(const [valor,codigo] of [['Novo','23514'],['Contato feito','23514'],['Proposta enviada','23514'],['Cliente Ativo','23514'],['','23514'],[null,'23502']]){
   const k=await criar({cartao:'Negociação',ficha:'Negociação'});
   await assert.rejects(gravar(COMERCIAL,k,valor),e=>e.code===codigo,JSON.stringify(valor));
   assert.deepEqual(await estado(k),{ficha:'Negociação',cartao:'Negociação'});
  }
  const k=await criar({cartao:'Negociação'});
  await assert.rejects(gravar(SEM_CRM,k,'Contrato'),e=>e.code==='P0001'&&/exige permissão no CRM/.test(e.message));
  assert.deepEqual(await estado(k),{ficha:undefined,cartao:'Negociação'});
  // Sem cartão o valor antigo já era gravado sem erro.
  const s=await criar();
  assert.equal(await gravar(COMERCIAL,s,'Cliente Ativo'),1);
 }finally{await db.close();}
});

test('depois: os nove valores da ficha, com e sem cartão, com e sem permissão de CRM',async()=>{
 const {db,criar,gravar,estado}=await banco();
 try{
  await aplicar(db);await aplicar(db); // idempotente
  for(const [valor,etapa] of NOVE){
   assert.ok(ETAPAS.includes(etapa));
   // Com cartão e com CRM: responsável, comercial não responsável e administrador.
   for(const n of [RESPONSAVEL,COMERCIAL,ADMIN]){
    const k=await criar({cartao:outra(etapa)});
    assert.equal(await gravar(n,k,valor),1,valor+' / perfil '+n);
    assert.deepEqual(await estado(k),{ficha:valor,cartao:etapa},valor+' / perfil '+n);
   }
   // Com cartão e sem CRM: a ficha é gravada e o cartão fica como está.
   const semCrm=await criar({cartao:outra(etapa)});
   assert.equal(await gravar(SEM_CRM,semCrm,valor),1,valor);
   assert.deepEqual(await estado(semCrm),{ficha:valor,cartao:outra(etapa)},valor);
   // Sem cartão: grava com e sem CRM, e nenhum cartão é criado.
   for(const n of [COMERCIAL,SEM_CRM]){
    const k=await criar();
    assert.equal(await gravar(n,k,valor),1,valor);
    assert.deepEqual(await estado(k),{ficha:valor,cartao:undefined},valor);
   }
  }
  assert.equal((await db.query('select count(*)::int as n from public.integracao_crm_cards where status<>all($1)',[ETAPAS])).rows[0].n,0);
 }finally{await db.close();}
});

test('depois: vazio, nulo, chave removida e valor desconhecido não são espelhados; caixa e espaços são normalizados',async()=>{
 const {db,ator,criar,gravar,estado}=await banco();
 try{
  await aplicar(db);
  for(const n of [COMERCIAL,RESPONSAVEL,SEM_CRM])for(const valor of ['',null,'   ','Em análise','ativo']){
   const k=await criar({cartao:'Negociação',ficha:'Negociação'});
   assert.equal(await gravar(n,k,valor),1,JSON.stringify(valor));
   assert.deepEqual(await estado(k),{ficha:valor,cartao:'Negociação'},JSON.stringify(valor));
  }
  const removida=await criar({cartao:'Contrato',ficha:'Contrato'});
  await ator(COMERCIAL);
  await db.query(`update public.integracao_moradores set dados=dados #- '{requerente,statusCRM}' where registro_id=$1`,[U(1000+removida)]);
  assert.deepEqual(await estado(removida),{ficha:undefined,cartao:'Contrato'});
  for(const [valor,etapa] of [[' cliente ATIVO ','Cliente ativo'],['PERDIDO','Perdido'],['novo','Cliente novo'],['Proposta Enviada','Negociação'],['CONTRATO','Contrato']]){
   const k=await criar({cartao:outra(etapa)});
   assert.equal(await gravar(COMERCIAL,k,valor),1,valor);
   assert.deepEqual(await estado(k),{ficha:valor,cartao:etapa},valor);
  }
  // Mesma etapa do cartão: nada a espelhar, nem para quem não é responsável.
  const igual=await criar({cartao:'Cliente ativo'});
  assert.equal(await gravar(SEM_EDITAR,igual,'Cliente Ativo'),1);
  assert.deepEqual(await estado(igual),{ficha:'Cliente Ativo',cartao:'Cliente ativo'});
 }finally{await db.close();}
});

test('depois: a CHECK do cartão e as demais recusas do espelho continuam valendo',async()=>{
 const {db,ator,criar,gravar,moverCartao,estado}=await banco();
 try{
  const antes=(await db.query(`select pg_get_constraintdef(oid) as d from pg_constraint where conname='integracao_crm_cards_status_check'`)).rows[0].d;
  await aplicar(db);
  assert.equal((await db.query(`select pg_get_constraintdef(oid) as d from pg_constraint where conname='integracao_crm_cards_status_check'`)).rows[0].d,antes);
  const k=await criar({cartao:'Negociação',ficha:'Negociação'});
  await assert.rejects(moverCartao(RESPONSAVEL,k,'Cliente Ativo'),e=>e.code==='23514');
  // Comercial que não pode editar clientes e não responde pelo cartão: recusa mantida.
  await assert.rejects(gravar(SEM_EDITAR,k,'Contrato'),e=>e.code==='P0001'&&/exige permissão no CRM/.test(e.message));
  // Gravação sem usuário (auth.uid() nulo) de uma etapa válida: recusa mantida.
  await assert.rejects(gravar(0,k,'Contrato'),e=>e.code==='P0001'&&/exige permissão no CRM/.test(e.message));
  assert.deepEqual(await estado(k),{ficha:'Negociação',cartao:'Negociação'});
  // Cartão arquivado: recusa mantida para quem tem CRM; quem não tem grava só a ficha.
  const arquivado=await criar({cartao:'Negociação',ficha:'Negociação',arquivado:true});
  await assert.rejects(gravar(COMERCIAL,arquivado,'Contrato'),e=>e.code==='P0001'&&/indisponível/.test(e.message));
  assert.equal(await gravar(SEM_CRM,arquivado,'Contrato'),1);
  assert.deepEqual(await estado(arquivado),{ficha:'Contrato',cartao:'Negociação'});
  // A função auxiliar não fica exposta aos papéis da API.
  await ator(COMERCIAL);
  await assert.rejects(db.query(`select integracao_crm_privado.etapa_do_status('Novo')`),e=>e.code==='42501');
  await ator(0);
 }finally{await db.close();}
});

test('depois: no sentido cartão -> ficha, o texto da ficha só muda quando a etapa é outra',async()=>{
 const {db,criar,gravar,moverCartao,estado}=await banco();
 try{
  await aplicar(db);
  // O espelho ficha -> cartão não reescreve a ficha: ela guarda o valor enviado,
  // que é o que o aparelho confere na releitura.
  const k=await criar({cartao:'Negociação',ficha:'Negociação'});
  assert.equal(await gravar(COMERCIAL,k,'Cliente Ativo'),1);
  assert.deepEqual(await estado(k),{ficha:'Cliente Ativo',cartao:'Cliente ativo'});
  assert.equal(await moverCartao(RESPONSAVEL,k,'Perdido'),1);
  assert.deepEqual(await estado(k),{ficha:'Perdido',cartao:'Perdido'});
  const antigo=await criar({cartao:'Perdido',ficha:'Contato feito'});
  assert.equal(await moverCartao(RESPONSAVEL,antigo,'Cliente novo'),1);
  assert.deepEqual(await estado(antigo),{ficha:'Contato feito',cartao:'Cliente novo'});
  assert.equal(await moverCartao(RESPONSAVEL,antigo,'Contrato'),1);
  assert.deepEqual(await estado(antigo),{ficha:'Contrato',cartao:'Contrato'});
  // Ficha sem status definido recebe a etapa do cartão, como antes.
  const semStatus=await criar({cartao:'Cliente novo'});
  assert.equal(await moverCartao(RESPONSAVEL,semStatus,'Negociação'),1);
  assert.deepEqual(await estado(semStatus),{ficha:'Negociação',cartao:'Negociação'});
 }finally{await db.close();}
});

test('reversão: devolve a definição vigente e remove a função auxiliar',async()=>{
 const {db,criar,gravar,estado,definicao}=await banco();
 try{
  const vigente=await definicao();
  await aplicar(db);
  assert.notEqual(await definicao(),vigente);
  await reverter(db);await reverter(db); // idempotente
  assert.equal(await definicao(),vigente);
  assert.equal((await db.query(`select count(*)::int as n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='integracao_crm_privado' and p.proname='etapa_do_status'`)).rows[0].n,0);
  const k=await criar({cartao:'Negociação'});
  await assert.rejects(gravar(COMERCIAL,k,'Cliente Ativo'),e=>e.code==='23514');
  await assert.rejects(gravar(SEM_CRM,k,'Contrato'),e=>e.code==='P0001');
  assert.deepEqual(await estado(k),{ficha:undefined,cartao:'Negociação'});
 }finally{await db.close();}
});
