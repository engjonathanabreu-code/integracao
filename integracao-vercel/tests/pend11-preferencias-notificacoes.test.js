// PEND-11 (parte pequena): preferências de notificação da mesma conta em dois
// aparelhos. Vale a ação mais recente; `versao` e `alteradaEm` saem da disputa
// na junção feita no aparelho e na conferência da leitura. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {extrairIntencao,aplicarIntencao} from '../src/intencoes-edicao.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {alterarNotificacoes,desfazerNotificacoes,notificacaoLida,juntarPreferenciaNotificacao} from '../src/notificacoes-usuario.js';
import {fixture,blank,id} from './fixture.js';

const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const T1='2026-11-30T12:00:00.000Z',T2='2026-11-30T12:05:00.000Z',T3='2026-11-30T12:10:00.000Z';
const U='erp_'+id(1),N='notificacao-1';
// Um aviso endereçado ao usuário e, opcionalmente, o que outro aparelho da
// mesma conta já gravou nas preferências.
function base(preferencias){
 const b=fixture();
 b.integracao_notificacoes=[{colecao:'notificacoes',registro_id:N,dados:{id:N,titulo:'Aviso',data:T1,usuarios:[U],setores:[],lidaPor:[]},referencia_tabela:null,referencia_id:null}];
 if(preferencias)b.integracao_usuarios=[{colecao:'usuarios',registro_id:U,dados:{notificacoesPreferencias:preferencias},referencia_tabela:'profiles',referencia_id:id(1)}];
 return b;
}
const local=()=>({...blank(),notificacoes:[]});
// Ação deste aparelho sobre o que ele via (`vista`), como NotificacoesUsuario.jsx faz.
function agir(vista,acao,em,versao){
 const visto=projetar(vista,local()),usuario=visto.db.usuarios[0];
 const depois=alterarNotificacoes(copy(visto.db),usuario,[N],acao,em,versao).db;
 return {edicoes:extrairIntencao(visto.db,depois),antes:visto.db,depois};
}
// prepararItem da fila: leitura nova, junção e operações.
function preparar(edicoes,baseRemota){
 const remoto=projetar(baseRemota,local()),r=aplicarIntencao(remoto.db,edicoes);
 return {remoto,dados:r.dados,conflitos:r.conflitos,operacoes:r.conflitos.length?null:prepararEdicao(remoto.db,r.dados,remoto,remoto.db.usuarios[0])};
}
const preferencia=db=>db.usuarios[0].notificacoesPreferencias?.[N];

test('regra da junção: campos diferentes somam, mesmo campo vale a ação mais recente, versao e alteradaEm nunca disputam',()=>{
 const lidaA={lida:true,alteradaEm:T1,versao:'a'},lidaB={lida:true,alteradaEm:T2,versao:'b'};
 // Mesma ação nos dois aparelhos: fica o registro do servidor (nada a gravar).
 assert.deepEqual(juntarPreferenciaNotificacao(undefined,lidaB,lidaA),lidaA);
 // Ler aqui, arquivar lá: as duas valem; a marca da ação é a deste aparelho, que grava.
 const arquivadaA={arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'a'};
 assert.deepEqual(juntarPreferenciaNotificacao(undefined,lidaB,arquivadaA),{arquivada:true,arquivadaEm:T1,lida:true,alteradaEm:T2,versao:'b'});
 // Mesmo campo, valores diferentes: nesse campo, a ação mais recente (e o carimbo de arquivamento vai com `arquivada`).
 const restauradaA={lida:true,arquivada:false,alteradaEm:T3,versao:'a'},arquivadaB={lida:true,arquivada:true,arquivadaEm:T2,alteradaEm:T2,versao:'b'};
 const antes={lida:true,arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'0'};
 assert.deepEqual(juntarPreferenciaNotificacao({lida:true,alteradaEm:T1,versao:'0'},arquivadaB,restauradaA),restauradaA,'o servidor tem a ação mais recente');
 assert.deepEqual(juntarPreferenciaNotificacao(antes,{...restauradaA,alteradaEm:T3,versao:'b'},{...antes,arquivadaEm:T2,alteradaEm:T2,versao:'a'}),{...restauradaA,versao:'b'},'este aparelho tem a ação mais recente');
 // Empate ou data ilegível no servidor: vale a ação deste aparelho; data ilegível aqui: vale a do servidor.
 const x={arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'x'},y={arquivada:false,alteradaEm:T1,versao:'y'};
 assert.deepEqual(juntarPreferenciaNotificacao(undefined,x,y),x);
 assert.deepEqual(juntarPreferenciaNotificacao(undefined,x,{...y,alteradaEm:'ontem'}),x);
 assert.deepEqual(juntarPreferenciaNotificacao(undefined,{...x,alteradaEm:undefined},y),y);
 // Não altera as entradas recebidas.
 const l=structuredClone(lidaB),r=structuredClone(arquivadaA);juntarPreferenciaNotificacao(undefined,l,r);
 assert.deepEqual([l,r],[lidaB,arquivadaA]);
});

test('junção no aparelho: a mesma notificação tratada em dois aparelhos não vira conflito',()=>{
 // Os dois marcaram como lida. Antes, alteradaEm e versao diferentes paravam o pedido em revisão.
 const ler=agir(base(),'ler',T2,'versao-b');
 const iguais=preparar(ler.edicoes,base({[N]:{lida:true,alteradaEm:T1,versao:'versao-a'}}));
 assert.deepEqual(iguais.conflitos,[]);
 assert.deepEqual(preferencia(iguais.dados),{lida:true,alteradaEm:T1,versao:'versao-a'});
 assert.deepEqual(iguais.operacoes,[],'o servidor já tem o efeito: nada a gravar');
 // Lida aqui, arquivada lá: as duas ações valem e só a diferença é gravada.
 const somadas=preparar(ler.edicoes,base({[N]:{arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'versao-a'}}));
 assert.deepEqual(somadas.conflitos,[]);
 assert.deepEqual(preferencia(somadas.dados),{arquivada:true,arquivadaEm:T1,lida:true,alteradaEm:T2,versao:'versao-b'});
 assert.equal(somadas.operacoes.length,1);
 assert.deepEqual(somadas.operacoes[0].changes.dados.notificacoesPreferencias[N],preferencia(somadas.dados));
 assert.deepEqual(somadas.operacoes[0].expected.dados.notificacoesPreferencias[N],{arquivada:true,arquivadaEm:T1,alteradaEm:T1,versao:'versao-a'});
 // Arquivada aqui (T2) sobre uma lida; o outro aparelho arquivou e restaurou depois (T3): vale a mais recente.
 const lida={[N]:{lida:true,alteradaEm:T1,versao:'versao-0'}};
 const arquivar=agir(base(lida),'arquivar',T2,'versao-b');
 const restaurada={lida:true,arquivada:false,arquivadaEm:T1,alteradaEm:T3,versao:'versao-a'};
 const maisRecenteLa=preparar(arquivar.edicoes,base({[N]:restaurada}));
 assert.deepEqual(maisRecenteLa.conflitos,[]);assert.deepEqual(preferencia(maisRecenteLa.dados),restaurada);assert.deepEqual(maisRecenteLa.operacoes,[]);
 // A mais recente é a deste aparelho (arquivar depois de o outro restaurar): ela vale.
 const maisRecenteAqui=preparar(agir(base(lida),'arquivar',T3,'versao-b').edicoes,base({[N]:{...restaurada,alteradaEm:T2}}));
 assert.deepEqual(maisRecenteAqui.conflitos,[]);
 assert.deepEqual(preferencia(maisRecenteAqui.dados),{lida:true,arquivada:true,arquivadaEm:T3,alteradaEm:T3,versao:'versao-b'});
 assert.equal(maisRecenteAqui.operacoes.length,1);
 // Os dois aparelhos arquivaram: o carimbo do servidor fica e não há nada a gravar.
 const arquivadaLa={...restaurada,arquivadaEm:T2,arquivada:true,alteradaEm:T2};
 const ambosArquivaram=preparar(agir(base(lida),'arquivar',T3,'versao-b').edicoes,base({[N]:arquivadaLa}));
 assert.deepEqual([ambosArquivaram.conflitos,preferencia(ambosArquivaram.dados),ambosArquivaram.operacoes],[[],arquivadaLa,[]]);
 // Outros campos do usuário continuam com a regra de sempre.
 const visto=projetar(base(),local()),tema=copy(visto.db);tema.usuarios[0].tema='escuro';
 const outroTema=base();outroTema.integracao_usuarios=[{colecao:'usuarios',registro_id:U,dados:{tema:'alto-contraste'},referencia_tabela:'profiles',referencia_id:id(1)}];
 assert.deepEqual(preparar(extrairIntencao(visto.db,tema),outroTema).conflitos.map(c=>c.caminho),[['usuarios',U,'tema']]);
});

test('conferência da leitura: versao e alteradaEm de outro aparelho não divergem; lida e arquivada continuam conferidas',()=>{
 const {antes,depois}=agir(base(),'ler',T2,'versao-b');
 const lido=p=>projetar(base({[N]:p}),local()).db;
 assert.equal(alteracoesConfirmadas(antes,depois,lido({lida:true,alteradaEm:T2,versao:'versao-b'}),{},[]),true);
 assert.equal(alteracoesConfirmadas(antes,depois,lido({lida:true,alteradaEm:T3,versao:'versao-a'}),{},[]),true,'outro aparelho agiu depois, com o mesmo efeito');
 assert.equal(alteracoesConfirmadas(antes,depois,lido({lida:false,alteradaEm:T3,versao:'versao-a'}),{},[]),false);
 assert.equal(alteracoesConfirmadas(antes,depois,projetar(base(),local()).db,{},[]),false,'sem a preferência gravada, não confere');
 // Entrada que já existia: só os campos de negócio alterados são conferidos.
 const existente={[N]:{lida:true,alteradaEm:T1,versao:'versao-0'}},arquivar=agir(base(existente),'arquivar',T2,'versao-b');
 assert.equal(alteracoesConfirmadas(arquivar.antes,arquivar.depois,lido({lida:true,arquivada:true,arquivadaEm:T2,alteradaEm:T3,versao:'versao-a'}),{},[]),true);
 assert.equal(alteracoesConfirmadas(arquivar.antes,arquivar.depois,lido({lida:true,arquivada:false,alteradaEm:T3,versao:'versao-a'}),{},[]),false);
});

test('integracao_gravar real: na janela entre preparar e enviar o servidor ainda recusa com PT409; preparado de novo, o pedido fecha sem conflito',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role authenticated;create role anon;create role service_role;create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;
   create table profiles(id uuid primary key,ativo boolean);insert into profiles values('${id(1)}',true);grant select on profiles to authenticated;
   create table integracao_pedidos(usuario_id uuid,pedido uuid,resumo text,resultado jsonb,primary key(usuario_id,pedido));grant select,insert on integracao_pedidos to authenticated;
   create table integracao_usuarios(colecao text,registro_id text,dados jsonb,referencia_tabela text,referencia_id uuid,updated_at timestamptz,primary key(colecao,registro_id));
   grant select,insert,update,delete on integracao_usuarios to authenticated;`);
  for(const file of ['./fixtures/gravar-antes-leitura.sql',...['20260928161356_chat_leitura_sem_conflito','20260928164241_notificacoes_leitura_sem_conflito','20260929145521_moradores_mesclagem_sem_conflito','20260929162047_modulos_mesclagem_sem_conflito','20260930133924_concorrencia_global_segura','20261110144604_aliases_tipados_gravacao','20261110152928_consulta_recibo_intencao_v2','20261112173052_recibos_canonicos_operacoes'].map(n=>'../supabase/migrations/'+n+'.sql')])await db.exec(read(file));
  const lida={[N]:{lida:true,alteradaEm:T1,versao:'versao-0'}};
  await db.query('insert into integracao_usuarios values($1,$2,$3,$4,$5,$6)',['usuarios',U,JSON.stringify({notificacoesPreferencias:lida}),'profiles',id(1),T1]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(1)]);await db.exec('set role authenticated');
  const enviar=ops=>db.query('select public.integracao_gravar($1,$2) r',[JSON.stringify(ops),crypto.randomUUID()]);
  // Este aparelho prepara o arquivamento; antes de o pedido sair, outro aparelho da conta arquiva a mesma notificação.
  const {edicoes}=agir(base(lida),'arquivar',T2,'versao-b'),{operacoes}=preparar(edicoes,base(lida));
  assert.equal(operacoes.length,1);
  const outro={lida:true,arquivada:true,arquivadaEm:T3,alteradaEm:T3,versao:'versao-a'};
  await db.query("update integracao_usuarios set dados=jsonb_set(dados,'{notificacoesPreferencias}',$1::jsonb)",[JSON.stringify({[N]:outro})]);
  await assert.rejects(enviar(operacoes),e=>e.code==='PT409','a junção do servidor não conhece a regra da ação mais recente');
  assert.deepEqual((await db.query('select dados from integracao_usuarios')).rows[0].dados.notificacoesPreferencias[N],outro,'nada foi gravado pelo pedido recusado');
  // Preparado de novo com leitura nova (pela revisão ou pela junção automática
  // depois da recusa), o mesmo pedido não tem conflito nem nada a gravar: o
  // servidor ficou com a ação mais recente.
  const denovo=preparar(edicoes,base({[N]:outro}));
  assert.deepEqual(denovo.conflitos,[]);assert.deepEqual(denovo.operacoes,[]);
  // Sem a mudança do outro aparelho, o mesmo pedido grava normalmente.
  await db.query("update integracao_usuarios set dados=jsonb_set(dados,'{notificacoesPreferencias}',$1::jsonb)",[JSON.stringify(lida)]);
  await enviar(operacoes);
  assert.equal((await db.query('select dados from integracao_usuarios')).rows[0].dados.notificacoesPreferencias[N].versao,'versao-b');
 }finally{await db.close();}
});

test('dois aparelhos arquivam a mesma notificação: a leitura feita no outro aparelho não se perde',()=>{
 // Servidor: o aparelho B leu e arquivou (T2). O aparelho A, sem ter visto nada disso, arquiva em T3.
 const servidor={[N]:{lida:true,arquivada:true,arquivadaEm:T2,alteradaEm:T2,versao:'b'}};
 const p=preparar(agir(base(),'arquivar',T3,'a').edicoes,base(servidor));
 assert.deepEqual(p.conflitos,[]);
 assert.deepEqual(preferencia(p.dados),servidor[N],'fica o que o servidor tem, com a leitura');
 assert.deepEqual(p.operacoes,[],'nada a gravar');
 assert.equal(notificacaoLida(p.dados,{id:N,lidaPor:[]},p.dados.usuarios[0]),true);
 // Campos que só o outro lado mudou somam mesmo quando outro campo está em disputa.
 assert.deepEqual(juntarPreferenciaNotificacao({arquivada:false},{arquivada:true,arquivadaEm:T3,alteradaEm:T3,versao:'a'},{lida:true,arquivada:false,obs:'x',alteradaEm:T2,versao:'b'}),
  {lida:true,arquivada:true,arquivadaEm:T3,obs:'x',alteradaEm:T3,versao:'a'});
});

test('"Desfazer" é a ação mais recente: vale contra o arquivamento que o outro aparelho fez antes dele',()=>{
 // Aparelho A: lida em T1, arquiva em T2 (pedido confirmado) e clica em "Desfazer" depois de T3.
 const lida={[N]:{lida:true,alteradaEm:T1,versao:'0'}};
 const visto=projetar(base(lida),local()),usuario=visto.db.usuarios[0];
 const {db:arquivado,undo}=alterarNotificacoes(copy(visto.db),usuario,[N],'arquivar',T2,'a');
 const T4='2026-11-30T12:15:00.000Z',desfeito=desfazerNotificacoes(copy(arquivado),usuario,undo,T4,'desfazer');
 assert.deepEqual(desfeito.usuarios[0].notificacoesPreferencias[N],{lida:true,alteradaEm:T4,versao:'desfazer'},'o desfazer leva instante e versão novos');
 // Enquanto isso o aparelho B (que não via o arquivamento de A) arquivou em T3.
 const servidor={[N]:{lida:true,arquivada:true,arquivadaEm:T3,alteradaEm:T3,versao:'b'}};
 const p=preparar(extrairIntencao(arquivado,desfeito),base(servidor));
 assert.deepEqual(p.conflitos,[]);
 assert.notEqual(preferencia(p.dados).arquivada,true,'o desfazer não some');
 assert.equal(preferencia(p.dados).lida,true);
 assert.equal(p.operacoes.length,1,'o desfazer é gravado');
});
