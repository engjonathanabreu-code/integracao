import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {alterarFunil,funilVazio} from '../src/funil-institucional.js';
const base=readFileSync(new URL('../supabase/migrations/20261015234214_recuperar_sincronizacao_e_nuvem_comercial.sql',import.meta.url),'utf8').split('DO $patch$')[0];
const nova=readFileSync(new URL('../supabase/operacoes/funil-institucional-20261204/funil-cards-comercial-e-arquivo.sql',import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ctx={autor:'Pessoa fictícia',data:'2026-12-04T12:00:00Z'};
test('servidor aceita do Comercial exatamente o que a tela grava: cards, detalhes, arquivar e restaurar',async()=>{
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
 await db.exec(base);await db.exec(nova);
 // Fluxo legado como o de produção: municípios com municipioId e nenhum card.
 let valor={versao:1,cidades:[{id:'c0',nome:'Cidade 0',uf:'SC',etapa:'prospeccao',municipioId:'m0'},{id:'c1',nome:'Cidade 1',uf:'SC',etapa:'nuvens',municipioId:null}],nucleos:[],historico:[{id:'h0'}]};
 await db.query('insert into integracao_configuracoes values($1,$2,$3,$4,$5,null)',['config','funilInstitucional',{id:'funilInstitucional',valor},id(1),'integracao_config']);
 const login=async n=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);await db.exec('set role authenticated');};
 const gravar=v=>db.query("update integracao_configuracoes set dados=$1 where registro_id='funilInstitucional' returning dados",[{id:'funilInstitucional',valor:v}]);
 const passo=async acao=>{const v=alterarFunil(valor,{...acao,eventoId:crypto.randomUUID()},ctx);assert.equal((await gravar(v)).rows.length,1,JSON.stringify(acao));valor=v;};
 await login(2);
 await passo({tipo:'nucleo',nucleoId:'n0',cidadeId:'c0',nome:'Card Reserva',carteira:'reserva',descricao:'Contato com a prefeitura'});
 await passo({tipo:'nucleo',nucleoId:'n1',cidadeId:'c0',nome:'Card Venda',carteira:'venda'});
 await passo({tipo:'nucleo',nucleoId:'n0',carteira:'preparacao'});
 await passo({tipo:'nucleo',nucleoId:'n0',descricao:'Reunião marcada'});
 await passo({tipo:'nucleo',nucleoId:'n0',descricao:''});
 await passo({tipo:'arquivo',id:'c1',nome:'Cidade 1',arquivar:true});
 await passo({tipo:'arquivo',id:'c1',nome:'Cidade 1',arquivar:false});
 await passo({tipo:'cidade',id:'c2',nome:'Cidade 2',uf:'PR',etapa:'nuvens'});
 await passo({tipo:'arquivo',id:'c2',nome:'Cidade 2',arquivar:true});
 const salvo=(await db.query("select dados from integracao_configuracoes where registro_id='funilInstitucional'")).rows[0].dados.valor;
 assert.deepEqual(salvo,valor);assert.equal(salvo.cidades.find(c=>c.id==='c0').municipioId,'m0');
 // O que a tela nunca faz e o servidor recusa.
 const tentar=async(mexer,erro)=>{const v=structuredClone(valor);mexer(v);await assert.rejects(()=>gravar(v),erro);};
 await tentar(v=>{v.nucleos.pop();},/cards existentes/);
 await tentar(v=>{v.nucleos[0].nome='Outro';},/dados do card/);
 await tentar(v=>{v.nucleos[0].cidadeId='c1';},/dados do card/);
 await tentar(v=>{v.nucleos[0].carteira='nuvens';},/Etapa do card/);
 await tentar(v=>{v.nucleos[0].descricao='x'.repeat(2001);},/2000/);
 await tentar(v=>{v.nucleos.push({nucleoId:'n9',cidadeId:'c1',nome:'Card',carteira:'reserva'});},/passado pela Prospecção/);
 await tentar(v=>{v.nucleos.push({nucleoId:'n9',cidadeId:'c0',nome:'Card',carteira:'reserva',municipioId:'m0'});},/sem vínculos/);
 await tentar(v=>{v.cidades.find(c=>c.id==='c0').arquivado={em:ctx.data,por:'X Y'};},/Nuvens ou em Prospecção/);
 await tentar(v=>{v.cidades.find(c=>c.id==='c2').arquivado={em:ctx.data,por:'Outra pessoa'};},/registro do arquivamento/);
 await tentar(v=>{v.cidades.find(c=>c.id==='c2').etapa='prospeccao';},/Restaure/);
 await tentar(v=>{v.cidades.find(c=>c.id==='c1').arquivado={em:ctx.data,por:'X Y',extra:1};},/Arquivamento inválido/);
 await tentar(v=>{v.cidades.push({id:'c9',nome:'Nova',uf:'SC',etapa:'nuvens',arquivado:{em:ctx.data,por:'X Y'}});},/sem vínculos externos/);
 await tentar(v=>{v.cidades=v.cidades.filter(c=>c.id!=='c2');},/municípios existentes/);
 await tentar(v=>{v.historico=[];},/histórico/);
 await tentar(v=>{v.versao=2;},/preservando/);
 // Arquivado não conta no limite da Prospecção: 4 ativos + 1 arquivado passa; 5 ativos não.
 for(const i of [3,4,5])await passo({tipo:'cidade',id:`p${i}`,nome:`Pros ${i}`,uf:'SC',etapa:'prospeccao'});
 await passo({tipo:'cidade',id:'c1',nome:'Cidade 1',uf:'SC',etapa:'prospeccao'});
 await passo({tipo:'arquivo',id:'c1',nome:'Cidade 1',arquivar:true});
 await passo({tipo:'cidade',id:'p6',nome:'Pros 6',uf:'SC',etapa:'prospeccao'});
 await tentar(v=>{delete v.cidades.find(c=>c.id==='c1').arquivado;},/quatro municípios/);
 // Outros perfis seguem sem escrita; a Diretoria segue livre.
 await login(3);assert.equal((await gravar(funilVazio())).rows.length,0);
 await login(1);assert.equal((await gravar({...valor,nucleos:[]})).rows.length,1);
 }finally{await db.close();}
});
