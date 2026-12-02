// PEND-20: usuários. Decisão D5 (02/12/2026): o setor do usuário é editado no
// Integração e o perfil (profiles.setor) passa a ficar igual ao que o Integração
// grava. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {projetar,prepararEdicao,copy} from '../src/dados-compartilhados.js';
import {alteracoesConfirmadas} from '../src/confirmacao-mutacoes.js';
import {setorDoPerfilERP,SETOR_POR_TIPO_PERFIL,rotuloPerfilDoSetor} from '../src/permissoes.js';
import {registrarEntrada} from '../src/usuarios-perfil.js';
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

test('entrada no sistema: usuário ligado ao perfil muda só a presença e não gera gravação',()=>{
 const b=base({tipo:'Topografia',setor:'Topografia'}),visto=projetar(b,local()),antes=visto.db,depois=copy(antes);
 const proprio=antes.usuarios.find(u=>u.id===U);
 // O que o login monta a partir do perfil (App.jsx): função e setorERP com derivações próprias.
 const login={id:U,erpRef:PESSOA,nome:'Pessoa Fictícia',email:'pessoa@example.invalid',setor:'topografia',setorERP:'Topografia',funcao:'Técnico',tipoERP:'Topografia',ativo:true,origem:'ERP',online:true,ultimaAtividade:'2026-12-02T12:00:00.000Z',agendaPessoal:[],calendarioOculto:[]};
 const q=registrarEntrada(depois.usuarios,login,'2026-12-02T12:00:00.000Z');
 assert.equal(q,depois.usuarios.find(u=>u.id===U));
 const semPresenca=({online,ultimaAtividade,...resto})=>resto;
 assert.deepEqual(semPresenca(q),semPresenca(proprio),'só online e ultimaAtividade mudam');
 assert.equal(q.online,true);
 assert.deepEqual(prepararEdicao(antes,depois,visto,antes.usuarios[0]),[],'nada a gravar');
 // A função escolhida em Configurações não é apagada pela entrada.
 const comFuncao=copy(antes);comFuncao.usuarios.find(u=>u.id===U).funcao='Coordenador';
 registrarEntrada(comFuncao.usuarios,login,'2026-12-02T12:00:00.000Z');
 assert.equal(comFuncao.usuarios.find(u=>u.id===U).funcao,'Coordenador');
});

test('entrada no sistema: usuário novo é acrescentado; cadastro local sem vínculo continua sendo ligado como antes',()=>{
 const lista=[{id:'u_local',nome:'Local',email:'local@example.invalid',setor:'comercial',funcao:'Analista',ativo:true}];
 assert.equal(registrarEntrada(lista,{id:'erp_x',erpRef:'x',nome:'Nova',email:'nova@example.invalid',setor:'juridico'},'T'),null);
 assert.deepEqual(lista[1],{id:'erp_x',erpRef:'x',nome:'Nova',email:'nova@example.invalid',setor:'juridico',online:true,ultimaAtividade:'T'});
 const q=registrarEntrada(lista,{id:'erp_y',erpRef:'y',nome:'Local',email:'LOCAL@example.invalid',setor:'projeto',tipoERP:'Projetos',funcao:'Analista'},'T',(a,b)=>a.toLowerCase()===b.toLowerCase());
 assert.equal(q,lista[0]);
 assert.deepEqual([q.erpRef,q.setor,q.tipoERP,q.online],['y','projeto','Projetos',true]);
});

test('duas linhas de complemento do mesmo usuário (id local antigo e erp_<id>): vale a erp_<id>, que é a que recebe as gravações',()=>{
 for(const ordem of ['erp primeiro','erp depois']){
  const b=base(),erp={colecao:'usuarios',registro_id:U,dados:{tema:'escuro'},referencia_tabela:'profiles',referencia_id:PESSOA};
  // Linha antiga com o registro inteiro sob um id local (como a de 16/10 em produção), começado em "f".
  const antiga={colecao:'usuarios',registro_id:'f0000000-0000-4000-8000-000000000099',dados:{id:'f0000000-0000-4000-8000-000000000099',erpRef:PESSOA,nome:'Pessoa Fictícia',tema:'claro',calendarioOculto:['x']},referencia_tabela:null,referencia_id:null};
  b.integracao_usuarios=ordem==='erp primeiro'?[erp,antiga]:[antiga,erp];
  const visto=projetar(b,local()),u=visto.db.usuarios.find(x=>x.id===U);
  assert.equal(u.tema,'escuro',ordem);
  // A preferência editada aqui vai para a linha erp_<id> e a releitura confere.
  const depois=copy(visto.db);depois.usuarios.find(x=>x.id===U).tema='alto-contraste';
  const ops=prepararEdicao(visto.db,depois,visto,visto.db.usuarios[0]);
  assert.deepEqual(ops.map(o=>[o.table,o.key.registro_id]),[['integracao_usuarios',U]],ordem);
  assert.equal(alteracoesConfirmadas(visto.db,depois,projetar(gravar(b,ops),local()).db,{},ops),true,ordem);
 }
});
