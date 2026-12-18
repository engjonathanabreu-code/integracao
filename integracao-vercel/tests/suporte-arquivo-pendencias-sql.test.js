// Arquivo de pendências pelo suporte remoto (pedido do dono, 07/12/2026): só o
// operador do suporte pede e lê; o aparelho só envia com pedido aberto e a prova
// da instalação; o conteúdo é apagado 15 dias depois do envio.
// SQL real em PGlite, sobre a migration do suporte; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const prova=(inst,n=2)=>createHash('sha256').update('fixture:'+n+':'+inst).digest('hex');
const vinculo=(inst,n=2)=>({instalacao_id:inst,prova_instalacao:prova(inst,n)});
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const fixture=`create role authenticated;create role anon;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
 create table profiles(id uuid primary key,nome text,ativo boolean,tipo text);
 create table integracao_pedidos(usuario_id uuid,pedido uuid,resultado jsonb,primary key(usuario_id,pedido));
 create table integracao_sincronizacao_dispositivos(usuario_id uuid,instalacao_id uuid,versao text,ultimo_contato timestamptz,resumo jsonb);
 insert into profiles values('${id(1)}','Operador de teste',true,'Administrador'),('${id(2)}','Conta A',true,'Topografia'),('${id(3)}','Outro administrador',true,'Administrador'),('${id(4)}','Conta B',true,'Comercial');`;
const ARQUIVO={protocolo:1,exportadoPor:'Conta A',exportadoEm:'2026-12-07T15:00:00.000Z',versaoApp:'teste',pendencias:[{id:id(700),modulo:'processos',estado:'bloqueado_conflito'}]};

test('arquivo de pendências do suporte: quem pede, quem envia, quem lê e por quanto tempo',async t=>{
 const db=new PGlite();let conta=1,sessao=id(101);
 const login=async(n,sid=id(100+n))=>{conta=n;sessao=sid;await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id(n),JSON.stringify({sub:id(n),session_id:sid})]);await db.exec('set role authenticated');};
 const admin=async(sql,params=[])=>{await db.exec('reset role');try{return await db.query(sql,params);}finally{await login(conta,sessao);}};
 const suporte=async(acao,args={})=>(await db.query('select public.integracao_suporte_operar($1,$2::jsonb) r',[acao,JSON.stringify(args)])).rows[0].r;
 const rpc=async(acao,args={})=>(await db.query('select public.integracao_suporte_pendencias($1,$2::jsonb) r',[acao,JSON.stringify(args)])).rows[0].r;
 // O aparelho se registra pelo suporte de sempre (`contatar`), como no aplicativo.
 const usar=async(inst,n=2)=>{await login(n);await suporte('contatar',{...vinculo(inst,n),diagnostico_instalacao_id:id(10000+Number(inst.slice(-12))),versao:'teste-sync-v1',protocolo:1});};
 const pedir=async(inst,n=2)=>{await usar(inst,n);await login(1);const args={id:crypto.randomUUID(),usuario_id:id(n),instalacao_id:inst};return {args,linha:await rpc('solicitar',args)};};
 const enviar=(p,n=2,extra={})=>rpc('enviar',{id:p.args.id,...vinculo(p.args.instalacao_id,n),conteudo:ARQUIVO,pendencias:1,versao:'teste-1',...extra});
 const linha=async p=>(await admin('select * from integracao_suporte_privado.arquivos_pendencias where id=$1',[p.args.id])).rows[0];
 try{
  await db.exec(fixture);
  await db.query('insert into auth.sessions(id,user_id) select ($1::uuid[])[row_number() over(order by id)],id from profiles',[[id(101),id(102),id(103),id(104)]]);
  await db.exec(read('../supabase/migrations/20261112202826_suporte_remoto_exclusivo.sql'));
  await db.exec(read('../supabase/migrations/20261207160000_suporte_arquivo_pendencias.sql'));
  await login(1);

  await t.test('sem operador ou desativado: ninguém pede; o aparelho recebe "desabilitado"',async()=>{
   await assert.rejects(rpc('listar'),{code:'42501'});
   await admin('update integracao_suporte_privado.config set operador=$1',[id(1)]);
   assert.deepEqual((await rpc('listar')).arquivos,[]);
   await assert.rejects(rpc('solicitar',{id:crypto.randomUUID(),usuario_id:id(2),instalacao_id:id(20)}),{code:'42501'});
   await login(2);assert.deepEqual(await rpc('receber',vinculo(id(20))),{pedido:null,habilitado:false});
   await admin('update integracao_suporte_privado.config set habilitado=true');
  });

  await t.test('nada é concedido diretamente: tabela, função privada e papéis sem sessão',async()=>{
   for(const n of [1,2,3]){await login(n);await assert.rejects(db.query('select * from integracao_suporte_privado.arquivos_pendencias'),{code:'42501'});
    await assert.rejects(db.query("select integracao_suporte_privado.arquivo_visivel(null)"),{code:'42501'});}
   for(const role of ['anon','service_role']){await db.exec('reset role;set role '+role);await assert.rejects(rpc('listar'),{code:'42501'});}
   await login(1,id(999));await assert.rejects(rpc('listar'),{code:'42501'},'sessão que não existe');await login(1);
   const p=(await admin("select prosecdef,proconfig from pg_proc where oid='public.integracao_suporte_pendencias(text,jsonb)'::regprocedure")).rows[0];
   assert.equal(p.prosecdef,false);assert.deepEqual(p.proconfig,['search_path=""']);
   const q=(await admin("select prosecdef,proconfig from pg_proc where oid='integracao_suporte_privado.arquivo_pendencias(text,jsonb)'::regprocedure")).rows[0];
   assert.equal(q.prosecdef,true);assert.deepEqual(q.proconfig,['search_path=""']);
   assert.equal((await admin("select relrowsecurity v from pg_class where oid='integracao_suporte_privado.arquivos_pendencias'::regclass")).rows[0].v,true);
  });

  await t.test('só o operador pede, lista, baixa, cancela e apaga',async()=>{
   await usar(id(20));
   for(const n of [2,3,4]){await login(n);
    await assert.rejects(rpc('listar'),{code:'42501'});
    await assert.rejects(rpc('solicitar',{id:crypto.randomUUID(),usuario_id:id(2),instalacao_id:id(20)}),{code:'42501'});
    for(const acao of ['baixar','cancelar','apagar'])await assert.rejects(rpc(acao,{id:id(1)}),{code:'42501'},acao);}
   await login(1);
   await assert.rejects(rpc('solicitar',{id:crypto.randomUUID(),usuario_id:id(2),instalacao_id:id(99)}),{code:'22023'},'instalação que não se registrou');
   await assert.rejects(rpc('solicitar',{id:'x',usuario_id:id(2),instalacao_id:id(20)}),{code:'22023'});
   await assert.rejects(rpc('solicitar',{id:crypto.randomUUID(),usuario_id:id(2),instalacao_id:id(20),extra:1}),{code:'22023'});
   await assert.rejects(rpc('outra'),{code:'22023'});
  });

  await t.test('pedido, envio pelo aparelho certo e leitura só pelo operador',async()=>{
   const p=await pedir(id(21));
   assert.equal(p.linha.estado,'pedido');assert.equal('conteudo' in p.linha,false);assert.equal('operador_sessao' in p.linha,false);
   // Mesmo identificador: devolve o mesmo pedido; outro pedido para o mesmo aparelho espera.
   assert.equal((await rpc('solicitar',p.args)).id,p.args.id);
   await assert.rejects(rpc('solicitar',{...p.args,id:crypto.randomUUID()}),{code:'55000'});
   await assert.rejects(rpc('solicitar',{...p.args,usuario_id:id(4)}),{code:'22023'},'identificador reutilizado para outro alvo');
   await assert.rejects(rpc('baixar',{id:p.args.id}),{code:'22023'},'ainda não enviado');
   // Outra conta, outra instalação e prova errada não recebem nem enviam.
   await usar(id(22),4);await login(4);
   assert.equal((await rpc('receber',vinculo(id(22),4))).pedido,null);
   await assert.rejects(rpc('enviar',{id:p.args.id,...vinculo(id(22),4),conteudo:ARQUIVO,pendencias:1,versao:'t'}),{code:'42501'});
   await login(2);
   await assert.rejects(rpc('receber',{instalacao_id:id(21),prova_instalacao:prova(id(21),9)}),{code:'42501'},'prova errada');
   await assert.rejects(rpc('receber',{instalacao_id:id(21),prova_instalacao:'x'}),{code:'22023'});
   const recebido=await rpc('receber',vinculo(id(21)));
   assert.equal(recebido.habilitado,true);assert.equal(recebido.pedido.id,p.args.id);assert.equal(recebido.pedido.limite_bytes,4194304);
   // Conteúdo fora do formato ou acima do teto é recusado e o pedido continua aberto.
   await assert.rejects(enviar(p,2,{conteudo:[1]}),{code:'22023'});
   await assert.rejects(enviar(p,2,{conteudo:'texto'}),{code:'22023'});
   await assert.rejects(enviar(p,2,{pendencias:-1}),{code:'22023'});
   await assert.rejects(enviar(p,2,{versao:'com espaço'}),{code:'22023'});
   await assert.rejects(enviar(p,2,{conteudo:{x:'a'.repeat(4194304)}}),{code:'22023'},'acima de 4 MiB');
   assert.equal((await linha(p)).estado,'pedido');
   assert.deepEqual(await enviar(p),{aceito:true,estado:'enviado'});
   // Segundo envio não troca o arquivo; o aparelho não consegue ler o que enviou.
   assert.deepEqual(await enviar(p,2,{conteudo:{outro:true}}),{aceito:false,estado:'enviado'});
   assert.equal((await rpc('receber',vinculo(id(21)))).pedido,null);
   await assert.rejects(rpc('baixar',{id:p.args.id}),{code:'42501'});
   await login(3);await assert.rejects(rpc('baixar',{id:p.args.id}),{code:'42501'},'outro administrador não lê');
   await login(1);
   const item=(await rpc('listar')).arquivos.find(a=>a.id===p.args.id);
   assert.equal(item.estado,'enviado');assert.equal(item.nome,'Conta A');assert.equal(item.pendencias,1);assert.equal(item.versao,'teste-1');assert.equal('conteudo' in item,false);assert.equal(item.baixados,0);
   assert.ok(item.tamanho>0);assert.equal(Math.round((Date.parse(item.apagar_em)-Date.parse(item.enviado_em))/86400000),15,'guarda de 15 dias');
   const baixado=await rpc('baixar',{id:p.args.id});
   assert.deepEqual(baixado.conteudo,ARQUIVO);assert.equal(baixado.nome,'Conta A');assert.equal(baixado.baixados,1);
   assert.equal((await rpc('baixar',{id:p.args.id})).baixados,2);
   const gravada=await linha(p);assert.ok(gravada.baixado_em);assert.equal(gravada.baixados,2);
  });

  await t.test('recusa do aparelho, cancelamento e apagar pelo operador',async()=>{
   const grande=await pedir(id(23));await login(2);
   await assert.rejects(rpc('recusar',{id:grande.args.id,...vinculo(id(23)),motivo:'OUTRO'}),{code:'22023'});
   assert.deepEqual(await rpc('recusar',{id:grande.args.id,...vinculo(id(23)),motivo:'ARQUIVO_GRANDE'}),{aceito:true,estado:'recusado'});
   assert.deepEqual(await enviar(grande),{aceito:false,estado:'recusado'});
   const cancelado=await pedir(id(24));
   assert.equal((await rpc('cancelar',{id:cancelado.args.id})).estado,'cancelado');
   await login(2);assert.deepEqual(await enviar(cancelado),{aceito:false,estado:'cancelado'});
   const apagado=await pedir(id(25));await login(2);await enviar(apagado);await login(1);
   const r=await rpc('apagar',{id:apagado.args.id});
   assert.equal(r.estado,'apagado');assert.equal(r.motivo,'APAGADO_PELO_OPERADOR');
   assert.equal((await linha(apagado)).conteudo,null);
   await assert.rejects(rpc('baixar',{id:apagado.args.id}),{code:'22023'});
  });

  await t.test('prazos: pedido vence em minutos; conteúdo some em 15 dias; a linha sai com a retenção do suporte',async()=>{
   const vencido=await pedir(id(26));
   await admin("update integracao_suporte_privado.arquivos_pendencias set expira_em=clock_timestamp()-interval '1 second' where id=$1",[vencido.args.id]);
   await login(2);assert.equal((await rpc('receber',vinculo(id(26)))).pedido,null);
   const v=await linha(vencido);assert.equal(v.estado,'vencido');assert.equal(v.motivo,'EXPIRADO');
   assert.deepEqual(await enviar(vencido),{aceito:false,estado:'vencido'});
   const guardado=await pedir(id(27));await login(2);await enviar(guardado);
   await admin("update integracao_suporte_privado.arquivos_pendencias set apagar_em=clock_timestamp()-interval '1 second' where id=$1",[guardado.args.id]);
   await login(1);await assert.rejects(rpc('baixar',{id:guardado.args.id}),{code:'22023'},'prazo de guarda vencido');
   // A recusa desfaz a limpeza da própria chamada; a próxima consulta a grava.
   const item=(await rpc('listar')).arquivos.find(a=>a.id===guardado.args.id);
   assert.equal(item.estado,'apagado');assert.equal(item.motivo,'PRAZO_DE_GUARDA');
   assert.equal((await linha(guardado)).conteudo,null);
   await admin("update integracao_suporte_privado.arquivos_pendencias set criado_em=clock_timestamp()-interval '91 days' where id=$1",[guardado.args.id]);
   assert.equal((await rpc('listar')).arquivos.some(a=>a.id===guardado.args.id),false);
  });

  await t.test('operador revogado ou suporte desativado: pedido aberto não é entregue; o que já chegou continua só do operador atual',async()=>{
   const aberto=await pedir(id(28)),pronto=await pedir(id(29));await login(2);await enviar(pronto);
   await admin('update integracao_suporte_privado.config set operador=$1',[id(3)]);
   await login(2);assert.equal((await rpc('receber',vinculo(id(28)))).pedido,null);
   const a=await linha(aberto);assert.equal(a.estado,'vencido');assert.equal(a.motivo,'OPERADOR_REVOGADO');
   await login(1);await assert.rejects(rpc('baixar',{id:pronto.args.id}),{code:'42501'},'ex-operador não lê mais');
   await admin('update integracao_suporte_privado.config set operador=$1,habilitado=false',[id(1)]);
   await login(1);assert.deepEqual((await rpc('baixar',{id:pronto.args.id})).conteudo,ARQUIVO,'histórico continua legível pelo operador com o suporte desativado');
   await assert.rejects(rpc('solicitar',{id:crypto.randomUUID(),usuario_id:id(2),instalacao_id:id(29)}),{code:'42501'});
   await login(2);assert.deepEqual(await rpc('receber',vinculo(id(29))),{pedido:null,habilitado:false});
   await assert.rejects(rpc('enviar',{id:pronto.args.id,...vinculo(id(29)),conteudo:ARQUIVO,pendencias:1,versao:'t'}),{code:'42501'});
  });

  await t.test('reversão apaga só o canal do arquivo',async()=>{
   await db.exec('reset role');await db.exec(read('../supabase/operacoes/suporte-arquivo-pendencias-reversao.sql'));
   assert.equal((await db.query("select to_regclass('integracao_suporte_privado.arquivos_pendencias') r")).rows[0].r,null);
   assert.equal((await db.query("select count(*)::int n from pg_proc where proname in ('integracao_suporte_pendencias','arquivo_pendencias','arquivo_visivel')")).rows[0].n,0);
   await admin('update integracao_suporte_privado.config set habilitado=true');
   await login(1);assert.equal((await suporte('capacidade')).operador,true);
  });
 }finally{await db.close();}
});
