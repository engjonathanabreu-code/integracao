import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {alterarFunil,funilVazio} from '../src/funil-institucional.js';
const base=readFileSync(new URL('../supabase/migrations/20261015234214_recuperar_sincronizacao_e_nuvem_comercial.sql',import.meta.url),'utf8').split('DO $patch$')[0];
const anterior=readFileSync(new URL('../supabase/migrations/20261204173735_funil_cards_comercial_e_arquivo.sql',import.meta.url),'utf8');
const nova=readFileSync(new URL('../supabase/operacoes/funil-institucional-20261204/funil-cards-arquivo.sql',import.meta.url),'utf8');
const reversao=readFileSync(new URL('../supabase/operacoes/funil-institucional-20261204/funil-cards-arquivo-reversao.sql',import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ctx={autor:'Pessoa fictícia',data:'2026-12-04T12:00:00Z'};
test('servidor aceita do Comercial arquivar e restaurar cards, e recusa mudanças no card arquivado',async()=>{
 const db=new PGlite();try{
 await db.exec(`create schema auth;create schema erp_collab_private;create role authenticated;create role anon;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table profiles(id uuid primary key,tipo text,ativo boolean);
 insert into profiles values('${id(1)}','Administrador',true),('${id(2)}','Comercial',true),('${id(3)}','Projetos',true);
 create table integracao_configuracoes(colecao text,registro_id text,dados jsonb,criado_por uuid,referencia_tabela text,referencia_id uuid,primary key(colecao,registro_id));
 create table erp_eventos(id uuid primary key,created_by uuid,titulo text);
 create function erp_collab_private.integracao_gestor_calendario() returns boolean language sql as $$select false$$;
 grant usage on schema public,auth,erp_collab_private to authenticated;grant select on profiles to authenticated;grant select,insert,update,delete on integracao_configuracoes to authenticated;
 alter table integracao_configuracoes enable row level security;
 create policy ler on integracao_configuracoes for select to authenticated using(exists(select 1 from profiles where id=auth.uid() and ativo));
 create policy admin on integracao_configuracoes for all to authenticated using(exists(select 1 from profiles where id=auth.uid() and ativo and tipo='Administrador')) with check(true);`);
 await db.exec(base);await db.exec(anterior);await db.exec(nova);
 let valor={versao:1,cidades:[{id:'c0',nome:'Cidade 0',uf:'SC',etapa:'carteiras',municipioId:'m0'}],nucleos:[{nucleoId:'n0',cidadeId:'c0',nome:'Card Reserva',carteira:'reserva',descricao:'Contato'},{nucleoId:'n1',cidadeId:'c0',nome:'Card Venda',carteira:'venda'}],historico:[{id:'h0'}]};
 await db.query('insert into integracao_configuracoes values($1,$2,$3,$4,$5,null)',['config','funilInstitucional',{id:'funilInstitucional',valor},id(1),'integracao_config']);
 const login=async n=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);await db.exec('set role authenticated');};
 const gravar=v=>db.query("update integracao_configuracoes set dados=$1 where registro_id='funilInstitucional' returning dados",[{id:'funilInstitucional',valor:v}]);
 const passo=async acao=>{const v=alterarFunil(valor,{...acao,eventoId:crypto.randomUUID()},ctx);assert.equal((await gravar(v)).rows.length,1,JSON.stringify(acao));valor=v;};
 const tentar=async(mexer,erro)=>{const v=structuredClone(valor);mexer(v);await assert.rejects(()=>gravar(v),erro);};
 await login(2);
 // O que a tela grava: arquivar, restaurar, voltar a mover e detalhar; tudo do fluxo anterior continua.
 await passo({tipo:'arquivo',nucleoId:'n0',nome:'Card Reserva',arquivar:true});
 await passo({tipo:'arquivo',nucleoId:'n1',nome:'Card Venda',arquivar:true});
 await passo({tipo:'arquivo',nucleoId:'n1',nome:'Card Venda',arquivar:false});
 await passo({tipo:'nucleo',nucleoId:'n1',carteira:'preparacao'});
 await passo({tipo:'nucleo',nucleoId:'n1',descricao:'Reunião'});
 await passo({tipo:'nucleo',nucleoId:'n2',cidadeId:'c0',nome:'Card novo',carteira:'venda'});
 await passo({tipo:'cidade',id:'c1',nome:'Cidade 1',uf:'PR',etapa:'nuvens'});
 await passo({tipo:'arquivo',id:'c1',nome:'Cidade 1',arquivar:true});
 const salvo=(await db.query("select dados from integracao_configuracoes where registro_id='funilInstitucional'")).rows[0].dados.valor;
 assert.deepEqual(salvo,valor);assert.deepEqual(salvo.nucleos.find(n=>n.nucleoId==='n0').arquivado,{em:ctx.data,por:ctx.autor});
 // O que a tela nunca faz e o servidor recusa.
 const n=(v,i)=>v.nucleos.find(x=>x.nucleoId===i);
 await tentar(v=>{n(v,'n0').carteira='venda';},/Restaure o card/);
 await tentar(v=>{n(v,'n0').descricao='Outra';},/Restaure o card/);
 await tentar(v=>{n(v,'n0').arquivado={em:ctx.data,por:'Outra pessoa'};},/registro do arquivamento/);
 await tentar(v=>{delete n(v,'n0').arquivado;n(v,'n0').carteira='venda';},/Restaure o card sem alterar/);
 await tentar(v=>{n(v,'n1').arquivado={em:ctx.data,por:'X Y'};n(v,'n1').carteira='venda';},/sem alterar etapa/);
 await tentar(v=>{n(v,'n1').arquivado={em:ctx.data,por:'X Y',extra:1};},/Arquivamento inválido/);
 await tentar(v=>{n(v,'n1').arquivado={em:'ontem',por:'X Y'};},/Arquivamento inválido/);
 await tentar(v=>{n(v,'n1').arquivado=true;},/Arquivamento inválido/);
 await tentar(v=>{n(v,'n1').arquivado={em:ctx.data,por:'X Y'};n(v,'n1').nome='Outro';},/dados do card/);
 await tentar(v=>{v.nucleos.push({nucleoId:'n9',cidadeId:'c0',nome:'Card',carteira:'reserva',arquivado:{em:ctx.data,por:'X Y'}});},/sem vínculos/);
 await tentar(v=>{v.nucleos=v.nucleos.filter(x=>x.nucleoId!=='n0');},/cards existentes/);
 await tentar(v=>{v.historico=[];},/histórico/);
 // Outros perfis seguem sem escrita; a Diretoria segue livre.
 await login(3);assert.equal((await gravar(funilVazio())).rows.length,0);
 await login(1);const livre=structuredClone(valor);n(livre,'n0').carteira='venda';assert.equal((await gravar(livre)).rows.length,1);
 // A reversão volta a regra anterior: Comercial não restaura card arquivado, mas o fluxo segue gravável.
 await db.exec('reset role');await db.exec(reversao);valor=livre;await login(2);
 await tentar(v=>{delete n(v,'n0').arquivado;},/dados do card/);
 await passo({tipo:'nucleo',nucleoId:'n1',carteira:'venda'});
 }finally{await db.close();}
});
