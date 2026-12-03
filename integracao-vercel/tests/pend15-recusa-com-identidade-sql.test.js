// PEND-15 (banco): recusa com identidade. SQL preparado, não aplicado:
// supabase/migrations/20261202193249_recusa_com_identidade.sql.
// As definições de partida são as vigentes em produção em 02/12/2026 (pg_get_functiondef),
// que a reversão repete. Tabelas, políticas e funções auxiliares abaixo são reduzidas ao
// que cada recusa precisa. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// O SQL aplicado fica em supabase/migrations; a reversão continua em operacoes.
const ler=p=>readFile(new URL((/^\d{14}_/.test(p)?'../supabase/migrations/':'../supabase/operacoes/pendencias-20261130/')+p,import.meta.url),'utf8');
const IDA='20261202193249_recusa_com_identidade.sql',VOLTA='recusa_com_identidade-reversao.sql';
const U=n=>'15000000-0000-4000-8000-'+String(n).padStart(12,'0');
// md5 do corpo (prosrc) vigente em produção em 02/12/2026, conferido no catálogo.
const VIGENTE={
 'integracao_gravar(jsonb,uuid)':'70af3fe108d7b10197b7d8234535feac',
 'integracao_consultar_pedido(jsonb,uuid)':'86612b0026b19bf5941cfb6a50643a1d',
 'integracao_crm_privado.sincronizar_status()':'b488dd8fbd6842785db817fec99cd246',
 'integracao_validar_evento()':'46d656122d97eedfad6dd990caa0437c',
 'integracao_validar_leitura()':'a82f9d3e06a46f84700493d493c333a5',
 'erp_collab_private.integracao_arquivamento_diretoria()':'955a8b8ce947a07a5b296efd5bf7ae93',
 'integracao_clientes_valores_contrato_restritos()':'27a7cb5b2268aff300f8368de8c00bf4',
 'integracao_proteger_confirmacao_nui()':'2045c3eede19182221897aacb99c5236',
 'erp_collab_action(text,jsonb)':'0c725bbb3d2bec52fd26989f4db8e61b',
 'proteger_atualizacao_entregavel()':'5a685fbdccf712e207453ae182c2c3dd',
 'proteger_atualizacao_etapa_plano()':'b9a30e81210aa901b26687c8132734fc',
 'integracao_metas_privado.proteger_identidades()':'1167d8755fc4728e16100f99cb09a21f',
};
// Instala as definições vigentes sem a guarda (banco vazio: as funções ainda não existem).
const vigente=async db=>db.exec((await ler(VOLTA)).replace(/DO \$guarda\$[\s\S]*?END \$guarda\$;/,''));
const hashes=async db=>Object.fromEntries((await db.query(`select p.oid::regprocedure::text f,md5(p.prosrc) h from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','integracao_crm_privado','erp_collab_private','integracao_metas_privado')
 and p.oid::regprocedure::text = any($1)`,[Object.keys(VIGENTE)])).rows.map(r=>[r.f,r.h]));
const comum=`create role authenticated; create role anon; create role service_role;
 create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create schema integracao_crm_privado; create schema erp_collab_private; create schema integracao_metas_privado; create schema integracao_atribuicoes_privado;
 grant usage on schema auth,integracao_crm_privado,erp_collab_private,integracao_metas_privado,integracao_atribuicoes_privado to authenticated;
 create table public.profiles(id uuid primary key,ativo boolean not null,tipo text,setor text);
 grant select,update on public.profiles to authenticated;
 insert into public.profiles values('${U(1)}',true,'Topografia',null),('${U(2)}',true,'Comercial',null),('${U(3)}',false,'Comercial',null);
 create table public.integracao_pedidos(usuario_id uuid,pedido uuid,resumo text,resultado jsonb,primary key(usuario_id,pedido));
 grant select,insert on public.integracao_pedidos to authenticated;
 alter table public.integracao_pedidos enable row level security;
 create policy proprio on public.integracao_pedidos to authenticated using(usuario_id=auth.uid()) with check(usuario_id=auth.uid());`;
const ator=(db,n)=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${n?U(n):''}',false);${n?' set role authenticated;':''}`);
// A recusa como o aplicativo a recebe: código, texto e DETAIL (JSON ou nada).
async function recusa(db,sql,params){
 try{await (params?db.query(sql,params):db.exec(sql));}catch(e){return {code:e.code,message:e.message,detail:e.detail?JSON.parse(e.detail):null};}
 assert.fail('esperava recusa: '+sql);
}
const conferirHashes=async(db,esperado)=>{await db.exec('reset role');assert.deepEqual(await hashes(db),esperado);};

// Funções auxiliares de produção usadas por integracao_gravar (definições de 02/12/2026).
const AUXILIARES=`CREATE OR REPLACE FUNCTION public.integracao_mesclar_json_seguro(base jsonb, local jsonb, remoto jsonb)
 RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $function$
DECLARE campo text; valor jsonb; resultado jsonb := '{}'; identificador jsonb; b jsonb; l jsonb; r jsonb;
BEGIN
 IF local IS NOT DISTINCT FROM base THEN RETURN remoto; END IF;
 IF remoto IS NOT DISTINCT FROM base OR local IS NOT DISTINCT FROM remoto THEN RETURN local; END IF;
 IF (jsonb_typeof(base)='object' OR base IS NULL)
    AND jsonb_typeof(local)='object' AND jsonb_typeof(remoto)='object' THEN
  FOR campo IN SELECT jsonb_object_keys(coalesce(base,'{}')) UNION SELECT jsonb_object_keys(local) UNION SELECT jsonb_object_keys(remoto) LOOP
   valor := public.integracao_mesclar_json_seguro(base->campo,local->campo,remoto->campo);
   IF valor IS NOT NULL THEN resultado := resultado || jsonb_build_object(campo,valor); END IF;
  END LOOP;
  RETURN resultado;
 END IF;
 RAISE EXCEPTION 'O mesmo campo recebeu alterações diferentes.' USING ERRCODE='PT409';
END $function$;
CREATE OR REPLACE FUNCTION public.integracao_remap_identidades(valor jsonb, aliases jsonb, campo text DEFAULT ''::text)
 RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$select valor$$;`;

async function bancoGravar(){
 const db=new PGlite();
 await db.exec(comum);
 await db.exec(`${AUXILIARES}
  create table public.metas(id uuid primary key,titulo text,created_by uuid);
  grant select,insert,update,delete on public.metas to authenticated;
  alter table public.metas enable row level security;
  create policy ler on public.metas for select to authenticated using(true);
  create policy criar on public.metas for insert to authenticated with check(true);
  create policy editar on public.metas for update to authenticated using(created_by=auth.uid()) with check(true);
  create policy excluir on public.metas for delete to authenticated using(created_by=auth.uid());
  -- Exclusão negada pela RLS (não há política de DELETE) depois do FOR UPDATE.
  create table public.meta_setores(id uuid primary key,nome text);
  grant select,update,delete on public.meta_setores to authenticated;
  alter table public.meta_setores enable row level security;
  create policy ler on public.meta_setores for select to authenticated using(true);
  create policy editar on public.meta_setores for update to authenticated using(true) with check(true);
  -- UPDATE que não afeta linha (gatilho BEFORE que devolve NULL).
  create table public.meta_historico(id uuid primary key,texto text,dados jsonb);
  grant select,insert,update on public.meta_historico to authenticated;
  create function public.ignorar() returns trigger language plpgsql as $$begin return null;end$$;
  create trigger ignorar before update on public.meta_historico for each row execute function public.ignorar();
  insert into public.metas values('${U(10)}','base','${U(1)}'),('${U(11)}','alheia','${U(2)}');
  insert into public.meta_setores values('${U(20)}','setor');
  insert into public.meta_historico values('${U(30)}','x','{"a":1}');`);
 await vigente(db);
 return db;
}
const gravar=(db,ops,pedido=crypto.randomUUID())=>recusa(db,'select public.integracao_gravar($1::jsonb,$2) r',[JSON.stringify(ops),pedido]);
const PEDIDO_USADO=U(500);
const m=(id,extra)=>({table:'metas',key:{id:U(id)},...extra});
// [nome, ator, operações, pedido, antes {code, message}, depois {code, regra, campo, tabela}]
const CASOS_GRAVAR=[
 ['perfil inativo',3,[],undefined,{code:'P0001',message:'Sessão inválida'},{code:'42501',regra:'sessao_invalida'}],
 ['lote que não é lista',1,{},undefined,{code:'P0001',message:'Lote inválido'},{code:'22023',regra:'lote_invalido'}],
 ['pedido já utilizado',1,[m(10,{changes:{titulo:'outra'},expected:{titulo:'base'}})],PEDIDO_USADO,{code:'P0001',message:'Pedido já utilizado para outra alteração'},{code:'PEDUS',regra:'pedido_ja_utilizado'}],
 ['tabela fora da lista',1,[{table:'segredos',key:{id:U(10)},changes:{a:1}}],undefined,{code:'P0001',message:'Tabela não permitida'},{code:'22023',regra:'tabela_nao_permitida',tabela:'segredos'}],
 ['sem identificador',1,[{table:'metas',key:{},changes:{titulo:'a'}}],undefined,{code:'P0001',message:'Identificador obrigatório'},{code:'22023',regra:'identificador_obrigatorio',tabela:'metas'}],
 ['chave que não é a primária',1,[{table:'metas',key:{titulo:'base'},changes:{titulo:'a'}}],undefined,{code:'P0001',message:'Informe exatamente a chave primária do registro'},{code:'22023',regra:'chave_primaria_invalida',tabela:'metas'}],
 ['registro inexistente',1,[m(99,{changes:{titulo:'a'}})],undefined,{code:'P0001',message:'Registro indisponível ou sem permissão: metas'},{code:'P0001',regra:'registro_indisponivel',tabela:'metas',message:'Registro indisponível ou sem permissão: metas'}],
 ['UPDATE negado pela RLS',1,[m(11,{changes:{titulo:'a'}})],undefined,{code:'P0001',message:'Registro indisponível ou sem permissão: metas'},{code:'42501',regra:'sem_permissao_registro',tabela:'metas',message:'Esta conta não tem permissão para alterar o registro em metas.'}],
 ['inclusão repetida sobre linha sem permissão',1,[m(11,{insert:true,changes:{titulo:'z'}})],undefined,{code:'P0001',message:'Registro indisponível ou sem permissão: metas'},{code:'42501',regra:'sem_permissao_registro',tabela:'metas',message:'Esta conta não tem permissão para alterar o registro em metas.'}],
 ['alterações diferentes no mesmo campo',1,[m(10,{changes:{titulo:'novo'},expected:{titulo:'velho'}})],undefined,{code:'PT409',message:'Alterações diferentes em metas. Revise o campo titulo para continuar.',detail:{tabela:'metas',chave:{id:U(10)},campo:'titulo'}},{code:'PT409',regra:'alteracoes_diferentes',tabela:'metas',campo:'titulo'}],
 ['exclusão de registro que mudou',1,[m(10,{remove:true,expected:{titulo:'velho'}})],undefined,{code:'PT409',message:'O registro mudou antes da exclusão ou alteração em metas.'},{code:'PT409',regra:'registro_mudou',tabela:'metas',campo:'titulo'}],
 ['item já criado com outro valor',1,[m(10,{insert:true,changes:{titulo:'diferente'}})],undefined,{code:'PT409',message:'O item já foi criado com outro valor em metas. Revise o campo titulo.'},{code:'PT409',regra:'item_ja_criado',tabela:'metas',campo:'titulo'}],
 ['exclusão de perfil',1,[{table:'profiles',key:{id:U(2)},remove:true}],undefined,{code:'P0001',message:'Exclusão não permitida nesta tabela'},{code:'22023',regra:'exclusao_nao_permitida',tabela:'profiles'}],
 ['exclusão negada pela RLS',1,[{table:'meta_setores',key:{id:U(20)},remove:true}],undefined,{code:'P0001',message:'Exclusão não autorizada'},{code:'42501',regra:'exclusao_nao_autorizada',tabela:'meta_setores'}],
 ['ação desconhecida',1,[{action:'apagar_tudo',payload:{}}],undefined,{code:'P0001',message:'Ação não permitida'},{code:'22023',regra:'acao_nao_permitida'}],
 ['alteração sem campos',1,[m(10,{})],undefined,{code:'P0001',message:'Alteração inválida'},{code:'22023',regra:'alteracao_invalida',tabela:'metas'}],
 ['troca de autoria',1,[m(10,{changes:{created_by:U(2)}})],undefined,{code:'P0001',message:'Identidade do registro não pode ser alterada'},{code:'22023',regra:'identidade_imutavel',tabela:'metas',campo:'created_by'}],
 ['UPDATE que não afeta linha',1,[{table:'meta_historico',key:{id:U(30)},changes:{texto:'y'}}],undefined,{code:'P0001',message:'Gravação não autorizada ou registro ambíguo'},{code:'42501',regra:'gravacao_nao_autorizada',tabela:'meta_historico'}],
 ['inclusão repetida que não afeta linha',1,[{table:'meta_historico',key:{id:U(30)},insert:true,changes:{dados:{b:2}}}],undefined,{code:'P0001',message:'Gravação não autorizada'},{code:'42501',regra:'gravacao_nao_autorizada',tabela:'meta_historico'}],
];

test('integracao_gravar: antes, P0001 sem DETAIL; depois, código próprio e chave estável em cada recusa',async()=>{
 const db=await bancoGravar();
 try{
  await conferirHashes(db,VIGENTE);
  // O pedido usado nos dois momentos: gravado uma vez com outra alteração.
  await ator(db,1);
  await db.query('select public.integracao_gravar($1::jsonb,$2)',[JSON.stringify([m(10,{changes:{titulo:'base'}})]),PEDIDO_USADO]);
  for(const [nome,n,ops,pedido,antes] of CASOS_GRAVAR){
   await ator(db,n);
   const r=await gravar(db,ops,pedido);
   assert.equal(r.code,antes.code,nome);assert.equal(r.message,antes.message,nome);
   assert.deepEqual(r.detail,antes.detail??null,nome);
  }
  await ator(db,0);await db.exec(await ler(IDA));await db.exec(await ler(IDA)); // idempotente
  for(const [nome,n,ops,pedido,antes,depois] of CASOS_GRAVAR){
   await ator(db,n);
   const r=await gravar(db,ops,pedido);
   assert.equal(r.code,depois.code,nome);
   assert.equal(r.message,depois.message??antes.message,nome+': o texto não muda');
   assert.equal(r.detail?.regra,depois.regra,nome);
   assert.ok(Object.hasOwn(r.detail,'campo'),nome+': campo sempre presente');
   assert.equal(r.detail.campo,depois.campo??null,nome);
   if(depois.tabela)assert.equal(r.detail.tabela,depois.tabela,nome);
  }
  // O PT409 de campo continua levando tabela, chave e campo.
  await ator(db,1);
  assert.deepEqual((await gravar(db,CASOS_GRAVAR[9][2])).detail,{regra:'alteracoes_diferentes',tabela:'metas',chave:{id:U(10)},campo:'titulo'});
  // O que era aceito continua aceito, com o mesmo recibo, e nada recusado foi gravado.
  const p=crypto.randomUUID(),ops=[m(10,{changes:{titulo:'aceita'},expected:{titulo:'base'}})];
  const recibo=(await db.query('select public.integracao_gravar($1::jsonb,$2) r',[JSON.stringify(ops),p])).rows[0].r;
  assert.equal(recibo.resultados[0].canonico.titulo,'aceita');
  assert.deepEqual((await db.query('select public.integracao_gravar($1::jsonb,$2) r',[JSON.stringify(ops),p])).rows[0].r,recibo);
  await ator(db,0);
  assert.deepEqual((await db.query('select id,titulo,created_by from public.metas order by id')).rows,[{id:U(10),titulo:'aceita',created_by:U(1)},{id:U(11),titulo:'alheia',created_by:U(2)}]);
  assert.deepEqual((await db.query('select * from public.meta_historico')).rows,[{id:U(30),texto:'x',dados:{a:1}}]);
  assert.equal((await db.query('select count(*)::int n from public.meta_setores')).rows[0].n,1);
 }finally{await db.close();}
});

test('integracao_consultar_pedido: mesmos códigos (42501, 22023, PT409) com chave estável',async()=>{
 const db=await bancoGravar();
 try{
  await ator(db,1);
  await db.query('select public.integracao_gravar($1::jsonb,$2)',[JSON.stringify([m(10,{changes:{titulo:'base'}})]),PEDIDO_USADO]);
  const consultar=(ops,pedido)=>recusa(db,'select public.integracao_consultar_pedido($1::jsonb,$2) r',[JSON.stringify(ops),pedido]);
  const casos=[[3,[],U(501),'42501','Sessão inválida','sessao_invalida'],[1,{},U(501),'22023','Pedido inválido','pedido_invalido'],
   [1,[m(10,{changes:{titulo:'outra'}})],PEDIDO_USADO,'PT409','Pedido já utilizado para outra alteração','pedido_ja_utilizado']];
  for(const [n,ops,pedido,code,message] of casos){await ator(db,n);assert.deepEqual(await consultar(ops,pedido),{code,message,detail:null});}
  await ator(db,0);await db.exec(await ler(IDA));
  for(const [n,ops,pedido,code,message,regra] of casos){await ator(db,n);assert.deepEqual(await consultar(ops,pedido),{code,message,detail:{regra,campo:null}});}
  await ator(db,1);
  assert.equal((await db.query('select public.integracao_consultar_pedido($1::jsonb,$2) r',[JSON.stringify([]),U(502)])).rows[0].r,null);
 }finally{await db.close();}
});

async function bancoGatilhos(){
 const db=new PGlite();
 await db.exec(comum);
 await db.exec(`-- Auxiliares reduzidas: a decisão de cada uma vem de uma configuração do teste.
  create function erp_collab_private.integracao_gestor_calendario() returns boolean language sql stable as $$select false$$;
  create function erp_collab_private.integracao_diretoria() returns boolean language sql stable as $$select false$$;
  create function erp_collab_private.entity_visible(text,uuid) returns boolean language sql stable as $$select false$$;
  create function erp_collab_private.mutate(text,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
  create function public.can_manage_core() returns boolean language sql stable as $$select false$$;
  create function public.is_stage_assignee(uuid) returns boolean language sql stable as $$select coalesce(current_setting('teste.responsavel',true)='1',false)$$;
  create function integracao_crm_privado.etapa_do_status(text) returns text language sql immutable as $$select nullif(btrim($1),'')$$;
  create function integracao_crm_privado.card_permitido(uuid) returns boolean language sql stable as $$select false$$;
  create function integracao_crm_privado.permite(text) returns boolean language sql stable as $$select true$$;
  create function integracao_atribuicoes_privado.permitido(text,text) returns boolean language sql stable as $$select coalesce(current_setting('teste.editar',true)='1',false)$$;
  create function integracao_atribuicoes_privado.permitido(text,text,boolean) returns boolean language sql stable as $$select false$$;
  create function integracao_metas_privado.gerencia() returns boolean language sql stable as $$select false$$;
  create function integracao_metas_privado.visivel(uuid,boolean) returns boolean language sql stable as $$select false$$;
  create table public.integracao_moradores(colecao text,registro_id uuid,referencia_tabela text,referencia_id uuid,dados jsonb,primary key(colecao,registro_id));
  create table public.integracao_crm_cards(id uuid primary key,cliente_id uuid,status text,arquivado_em timestamptz);
  create table public.erp_eventos(id uuid primary key,cor text,participantes uuid[],agenda_id uuid,publico boolean);
  create table public.integracao_notificacoes(colecao text,registro_id uuid,dados jsonb,primary key(colecao,registro_id));
  create table public.integracao_complementos(colecao text,registro_id uuid,dados jsonb,primary key(colecao,registro_id));
  create table public.integracao_nucleos(colecao text,registro_id uuid,dados jsonb,primary key(colecao,registro_id));
  create table public.fin_receb_clientes(id uuid primary key,nome text,valor_global numeric,dia_vencimento integer);
  create table public.entregaveis(id uuid primary key,etapa_id uuid,titulo text,concluido boolean,concluido_por uuid,concluido_em timestamptz,updated_at timestamptz);
  create table public.etapas_plano(id uuid primary key,titulo text,status text,observacoes text,updated_at timestamptz);
  create table public.metas(id uuid primary key,titulo text,status text,created_by uuid,updated_at timestamptz,ordem_coluna integer);
  create table public.meta_responsaveis(meta_id uuid,usuario_id uuid,primary key(meta_id,usuario_id));
  create table public.meta_checklist(id uuid primary key,meta_id uuid,created_by uuid,concluido_por uuid);
  create table public.meta_comentarios(id uuid primary key,meta_id uuid,autor_id uuid,texto text);
  create table public.meta_arquivos(id uuid primary key,meta_id uuid,enviado_por uuid,caminho_storage text);
  grant select,update on all tables in schema public to authenticated;`);
 await vigente(db);
 await db.exec(`create trigger integracao_cadastro_status after update of dados on public.integracao_moradores for each row execute function integracao_crm_privado.sincronizar_status();
  create trigger validar before update on public.erp_eventos for each row execute function public.integracao_validar_evento();
  create trigger validar before update on public.integracao_notificacoes for each row execute function public.integracao_validar_leitura();
  create trigger arquivar before update on public.integracao_complementos for each row execute function erp_collab_private.integracao_arquivamento_diretoria();
  create trigger nui before update on public.integracao_nucleos for each row execute function public.integracao_proteger_confirmacao_nui();
  create trigger valores before update on public.fin_receb_clientes for each row execute function public.integracao_clientes_valores_contrato_restritos();
  create trigger proteger before update on public.entregaveis for each row execute function public.proteger_atualizacao_entregavel();
  create trigger proteger before update on public.etapas_plano for each row execute function public.proteger_atualizacao_etapa_plano();
  ${['metas','meta_responsaveis','meta_checklist','meta_comentarios','meta_arquivos'].map(t=>`create trigger proteger before update on public.${t} for each row execute function integracao_metas_privado.proteger_identidades();`).join('\n  ')}
  insert into public.integracao_moradores values('processos','${U(40)}','fin_receb_clientes','${U(41)}','{"requerente":{"statusCRM":"Negociação"}}'),
   ('processos','${U(42)}','fin_receb_clientes','${U(43)}','{"requerente":{"statusCRM":"Negociação"}}');
  insert into public.integracao_crm_cards values('${U(44)}','${U(41)}','Negociação',null),('${U(45)}','${U(43)}','Negociação',now());
  insert into public.erp_eventos values('${U(50)}','#000000','{}','${U(51)}',true);
  insert into public.integracao_notificacoes values('notificacoes','${U(52)}','{"titulo":"a","lidaPor":[]}');
  insert into public.integracao_complementos values('processos','${U(53)}','{}');
  insert into public.integracao_nucleos values('nucleos','${U(54)}','{}');
  insert into public.fin_receb_clientes values('${U(55)}','Cliente fictício',1000,10);
  insert into public.etapas_plano values('${U(56)}','Etapa','Pendente',null,null);
  insert into public.entregaveis values('${U(57)}','${U(56)}','Entregável',false,null,null,null);
  insert into public.metas values('${U(58)}','Meta','Em andamento','${U(2)}',null,0);
  insert into public.meta_responsaveis values('${U(58)}','${U(2)}');
  insert into public.meta_checklist values('${U(59)}','${U(58)}','${U(2)}',null);
  insert into public.meta_comentarios values('${U(60)}','${U(58)}','${U(2)}','a');
  insert into public.meta_arquivos values('${U(61)}','${U(58)}','${U(2)}','a/b');`);
 return db;
}
// [regra, campo, código, texto, comando]. Cada comando roda como o perfil 1 (Topografia).
const CASOS_GATILHOS=[
 ['status_crm_sem_permissao','requerente.statusCRM','P0001','Status comercial exige permissão no CRM e para editar este cadastro',
  `update public.integracao_moradores set dados='{"requerente":{"statusCRM":"Contrato"}}' where registro_id='${U(40)}'`],
 ['ficha_comercial_indisponivel','requerente.statusCRM','P0001','Ficha comercial indisponível para sincronizar o status',
  `select set_config('teste.editar','1',true); update public.integracao_moradores set dados='{"requerente":{"statusCRM":"Contrato"}}' where registro_id='${U(42)}'`],
 ['evento_cor_administracao','cor','P0001','Somente a administração pode alterar cores',`update public.erp_eventos set cor='#ffffff'`],
 ['evento_participante_invalido','participantes','P0001','Participante inválido',`update public.erp_eventos set participantes=array['${U(3)}'::uuid]`],
 ['evento_reserva_publica','publico','P0001','Reservas de ativos devem ser públicas para a equipe',`update public.erp_eventos set publico=false`],
 ['leitura_somente_propria','lidaPor','P0001','Somente a própria confirmação de leitura pode ser alterada',`update public.integracao_notificacoes set dados='{"titulo":"b","lidaPor":[]}'`],
 ['arquivamento_so_diretoria','extras.arquivamento','42501','Somente a Diretoria pode arquivar ou restaurar cadastros.',`update public.integracao_complementos set dados='{"extras":{"arquivamento":{"ativo":true}}}'`],
 ['confirmacao_matricula_restrita','leiturasMatriculas','42501','Somente Projetos ou administradores confirmam sugestões de matrícula',`update public.integracao_nucleos set dados='{"leiturasMatriculas":[]}'`],
 ['valores_contrato_restritos','dia_vencimento','42501','Somente Diretoria, Comercial e Financeiro podem alterar os valores do contrato do cliente.',`update public.fin_receb_clientes set dia_vencimento=12`],
 ['registro_associado_sem_acesso','entidade_id','P0001','Você não tem acesso ao registro associado',`select public.erp_collab_action('evento','{"entidade_tipo":"processo","entidade_id":"${U(62)}"}')`],
 ['entregavel_sem_acesso',null,'P0001','Usuário não possui acesso a este entregável',`update public.entregaveis set concluido=true`],
 ['entregavel_campos_restritos','concluido','P0001','Usuário comum pode apenas marcar ou desmarcar o entregável',`select set_config('teste.responsavel','1',true); update public.entregaveis set titulo='outro'`],
 ['etapa_sem_acesso',null,'P0001','Usuário não possui acesso a esta etapa',`update public.etapas_plano set status='Concluída'`],
 ['etapa_campos_restritos','status','P0001','Usuário comum pode alterar apenas status e observações',`select set_config('teste.responsavel','1',true); update public.etapas_plano set titulo='outra'`],
 ['meta_identidade_imutavel','id','42501','Identidade e autoria da meta são imutáveis',`update public.metas set created_by='${U(1)}'`],
 ['meta_aprovacao_nao_autorizada','status','42501','Aprovação de meta não autorizada',`update public.metas set status='Concluído'`],
 ['meta_edicao_restrita',null,'42501','Somente a gestão ou o autor pode editar os dados da meta',`update public.metas set titulo='outra'`],
 ['meta_transicao_nao_autorizada','status','42501','Transição de meta não autorizada',`update public.metas set status='Cancelado'`],
 ['meta_responsaveis_por_atribuicao','responsaveis','42501','Use a operação de atribuição',`update public.meta_responsaveis set usuario_id='${U(1)}'`],
 ['checklist_identidade_invalida','concluido_por','42501','Identidade ou autoria do checklist inválida',`update public.meta_checklist set concluido_por='${U(2)}'`],
 ['comentario_identidade_imutavel','autor_id','42501','Identidade e autoria do comentário são imutáveis',`update public.meta_comentarios set autor_id='${U(1)}'`],
 ['arquivo_identidade_imutavel','caminho_storage','42501','Identidade e vínculo do arquivo são imutáveis',`update public.meta_arquivos set caminho_storage='c/d'`],
];
// Cada comando numa transação própria, para que a configuração do teste não vaze.
const rodar=(db,sql)=>recusa(db,`begin; ${sql}; commit;`).finally(()=>db.exec('rollback').catch(()=>{}));

test('gatilhos e funções do Integração: mesma recusa, agora com DETAIL {regra, campo}',async()=>{
 const db=await bancoGatilhos();
 try{
  for(const [regra,,code,message,sql] of CASOS_GATILHOS){
   await ator(db,1);
   assert.deepEqual(await rodar(db,sql),{code,message,detail:null},regra);
  }
  await ator(db,0);await db.exec(await ler(IDA));
  const vistas=new Set();
  for(const [regra,campo,code,message,sql] of CASOS_GATILHOS){
   await ator(db,1);
   assert.deepEqual(await rodar(db,sql),{code,message,detail:{regra,campo}},regra);
   vistas.add(regra);
  }
  assert.equal(vistas.size,CASOS_GATILHOS.length,'uma chave por recusa');
  // O que era aceito continua aceito: o espelho muda o cartão de quem pode e a leitura própria passa.
  await ator(db,1);
  await db.exec(`update public.integracao_notificacoes set dados='{"titulo":"a","lidaPor":["erp_${U(1)}"]}'`);
  await db.exec(`update public.erp_eventos set participantes=array['${U(2)}'::uuid]`);
  await db.exec(`select set_config('teste.responsavel','1',false); update public.entregaveis set concluido=true; update public.etapas_plano set status='Concluída'`);
  await ator(db,0);
  assert.equal((await db.query('select concluido_por from public.entregaveis')).rows[0].concluido_por,U(1));
  assert.equal((await db.query('select status from public.etapas_plano')).rows[0].status,'Concluída');
 }finally{await db.close();}
});

test('guarda: aplica sobre a definição de 02/12/2026, é idempotente, reverte e recusa função alterada',async()=>{
 const db=await bancoGatilhos();
 try{
  await conferirHashes(db,VIGENTE);
  await db.exec(await ler(IDA));
  const novos=await hashes(db);
  for(const f of Object.keys(VIGENTE))assert.notEqual(novos[f],VIGENTE[f],f);
  await db.exec(await ler(IDA));await conferirHashes(db,novos);
  await db.exec(await ler(VOLTA));await conferirHashes(db,VIGENTE);
  await db.exec(await ler(VOLTA));await conferirHashes(db,VIGENTE);
  // Outra frente mudou uma das funções: nada é aplicado.
  await db.exec(`create or replace function public.integracao_validar_leitura() returns trigger language plpgsql set search_path to '' as $$begin return new;end$$`);
  const antes=await hashes(db);
  await assert.rejects(db.exec(await ler(IDA)),/PEND-15: public\.integracao_validar_leitura\(\) mudou desde 02\/12\/2026/);
  await db.exec('rollback');
  await conferirHashes(db,antes);
  await assert.rejects(db.exec(await ler(VOLTA)),/mudou desde 02\/12\/2026/);
  await db.exec('rollback');
  await conferirHashes(db,antes);
 }finally{await db.close();}
});
