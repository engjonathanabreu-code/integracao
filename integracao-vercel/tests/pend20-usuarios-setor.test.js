// PEND-20: usuários. Decisão D5 (02/12/2026): o setor do usuário é editado no
// Integração e o perfil (profiles.setor) passa a ficar igual ao que o Integração
// grava. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {setorDoPerfilERP,SETOR_POR_TIPO_PERFIL,rotuloPerfilDoSetor} from '../src/permissoes.js';
import {fixture,blank,id} from './fixture.js';

const ADMIN=id(1),PESSOA=id(21),U='erp_'+PESSOA;
const local=()=>({...blank(),notificacoes:[]});
function base(perfil={}){
 const b=fixture();
 b.profiles.push({id:PESSOA,nome:'Pessoa Fictícia',tipo:'Comercial',setor:'Comercial',ativo:true,email:'pessoa@example.invalid',...perfil});
 return b;
}
// O servidor aplica as operações como integracao_gravar: coluna do perfil ou
// linha de complemento. A releitura é a projeção da base resultante.
function gravar(b,ops){
 const r=copy(b);
 for(const op of ops){
  if(op.table==='profiles'){const row=r.profiles.find(p=>p.id===op.key.id);Object.assign(row,op.changes);continue;}
  r[op.table]=(r[op.table]||[]).filter(x=>!(x.colecao===op.key.colecao&&x.registro_id===op.key.registro_id));
  if(!op.remove)r[op.table].push({...op.key,referencia_tabela:null,referencia_id:null,...op.changes});
 }
 return r;
}
function editar(b,mudar){
 const visto=projetar(b,local()),antes=visto.db,depois=copy(antes);
 mudar(depois.usuarios.find(u=>u.id===U));
 const ator=antes.usuarios.find(u=>u.id==='erp_'+ADMIN);
 return {antes,depois,ops:prepararEdicao(antes,depois,visto,ator)};
}

test('editar o setor grava profiles.setor e a releitura confere: nada fica em "gravado, conferindo"',()=>{
 const b=base(),{antes,depois,ops}=editar(b,u=>{u.setor='topografia';});
 assert.equal(antes.usuarios.find(u=>u.id===U).setor,'comercial');
 assert.deepEqual(ops,[{table:'profiles',key:{id:PESSOA},expected:{setor:'Comercial'},changes:{setor:'Topografia'}}],
  'só o perfil é gravado, com o rótulo que as funções do banco já reconhecem; nada vai para o complemento');
 const remoto=projetar(gravar(b,ops),local()).db;
 assert.equal(remoto.usuarios.find(u=>u.id===U).setor,'topografia');
 assert.equal(alteracoesConfirmadas(antes,depois,remoto,{},ops),true);
});

test('cada setor do Integração vira um rótulo de perfil que volta ao mesmo setor (exceto Diretoria, que vem do tipo)',()=>{
 for(const setor of ['comercial','topografia','projeto','posprotocolo','juridico','financeiro','consulta']){
  const b=base(setor==='consulta'?{}:{tipo:'Marketing',setor:'Marketing'}),{antes,depois,ops}=editar(b,u=>{u.setor=setor;});
  assert.deepEqual(ops.map(o=>[o.table,o.changes]),[['profiles',{setor:rotuloPerfilDoSetor(setor)}]],setor);
  const remoto=projetar(gravar(b,ops),local()).db;
  assert.equal(remoto.usuarios.find(u=>u.id===U).setor,setor,setor);
  assert.equal(alteracoesConfirmadas(antes,depois,remoto,{},ops),true,setor);
 }
});

test('setor do perfil: Diretoria pelo tipo; depois o rótulo gravado no perfil; sem rótulo conhecido, o tipo',()=>{
 const s=(tipo,setor)=>setorDoPerfilERP({tipo,setor},SETOR_POR_TIPO_PERFIL);
 // Tipos de Diretoria não mudam pelo rótulo.
 assert.equal(s('Administrador','Administrador'),'diretoria');
 assert.equal(s('Diretor de Projetos','Projetos'),'diretoria');
 assert.equal(s('Diretor Técnico','Comercial'),'diretoria');
 // Rótulo igual ao tipo (todos os perfis de produção em 02/12 menos um): nada muda.
 for(const [tipo,setor,esperado] of [['Comercial','Comercial','comercial'],['Comercial',null,'comercial'],['Financeiro','Financeiro','financeiro'],
  ['Jurídico','Jurídico','juridico'],['Marketing','Marketing','consulta'],['Pós-protocolo','Pós-protocolo','posprotocolo'],
  ['Projetos','Projetos','projeto'],['Topografia','Topografia','topografia']])assert.equal(s(tipo,setor),esperado,`${tipo}/${setor}`);
 // Rótulo diferente do tipo: vale o rótulo (D5).
 assert.equal(s('Topografia','Projetos'),'projeto');
 assert.equal(s('Marketing','Comercial'),'comercial');
 assert.equal(s('Comercial','pos protocolo'),'posprotocolo');
 assert.equal(s('Projetos','Financeiro'),'financeiro');
 assert.equal(s('Financeiro','Comercial'),'comercial');
 // Rótulo "Diretoria" não promove ninguém: Diretoria é só pelo tipo.
 assert.equal(s('Comercial','Diretoria'),'comercial');
 assert.equal(s('Marketing','Administrativo'),'consulta');
});
