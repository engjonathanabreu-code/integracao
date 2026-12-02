// PEND-16: ficha sem vínculo com o Financeiro avisa na tela e não deixa salvar, em vez
// de enfileirar uma edição que a preparação recusaria para sempre (SVINC).
// A regra da tela (vinculo-ficha.js) é conferida contra a da preparação (prepararEdicao),
// nos casos que o estado lido do servidor prova. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,blank,id} from './fixture.js';
import {projetar,prepararEdicao} from '../src/dados-compartilhados.js';
import {situacaoVinculoFicha,fichaSemVinculo,registrarVinculoFicha,avisoFichaSemVinculo,MENSAGEM_FICHA_SEM_VINCULO} from '../src/vinculo-ficha.js';
import {validarRegistro,validarEdicoes,REGRAS_VALIDADORES} from '../src/validadores.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';

const CLIENTE=id(4),NUCLEO=id(70);
const dados=(extra={})=>({municipioId:id(2),remessaId:id(3),codigo:'TST01_065',nucleoId:'',situacao:'Ativo',requerente:{nome:'Requerente fictício'},...extra});
const linha=(registro,referencia_tabela,referencia_id,extra={})=>({colecao:'processos',registro_id:registro,criado_por:id(1),referencia_tabela,referencia_id,dados:dados(extra)});
function cenario(moradores=[],clientes=null){
 const base=fixture();base.integracao_moradores=moradores;if(clientes)base.fin_receb_clientes=clientes;
 return projetar(base,blank());
}
// Edita um campo próprio da ficha e diz se a preparação recusa por falta de vínculo.
function preparacaoRecusa(state,registro){
 const antes=structuredClone(state.db),depois=structuredClone(antes);
 depois.processos.find(p=>p.id===registro).requerente.telefone='Telefone fictício';
 try{prepararEdicao(antes,depois,state,state.db.usuarios[0]);return false;}
 catch(e){if(e.code==='CLIENTE_SEM_VINCULO_CANONICO')return true;throw e;}
}

test('ficha sem referência ao cliente (nula ou para o núcleo): aviso e bloqueio, como a preparação',()=>{
 for(const [tabela,ref] of [[null,null],['processos_kanban',NUCLEO]]){
  const s=cenario([linha(id(65),tabela,ref)]);
  assert.equal(situacaoVinculoFicha(s,id(65)),'sem_referencia');
  assert.equal(fichaSemVinculo(s,id(65)),true);
  assert.equal(preparacaoRecusa(s,id(65)),true,'a preparação recusaria (SVINC)');
 }
});

test('ficha com vínculo íntegro, cliente sem ficha e ficha só deste aparelho: nada bloqueia',()=>{
 const ok=cenario([linha(CLIENTE,'fin_receb_clientes',CLIENTE)]);
 assert.equal(situacaoVinculoFicha(ok,CLIENTE),'confirmado');
 assert.equal(fichaSemVinculo(ok,CLIENTE),false);
 assert.equal(preparacaoRecusa(ok,CLIENTE),false);
 const semFicha=cenario();
 assert.equal(situacaoVinculoFicha(semFicha,CLIENTE),null);
 assert.equal(fichaSemVinculo(semFicha,CLIENTE),false);
 assert.equal(preparacaoRecusa(semFicha,CLIENTE),false);
 // Ficha que ainda não está no servidor (criação na fila): o estado não prova nada.
 assert.equal(fichaSemVinculo(semFicha,{id:id(66),...dados()}),false);
});

test('duas fichas para o mesmo cliente: só a que ficou sem ligação é bloqueada',()=>{
 const s=cenario([linha(CLIENTE,'fin_receb_clientes',CLIENTE),linha(id(65),'fin_receb_clientes',CLIENTE)]);
 const ligada=s.bindings.find(b=>b.collection==='processos'&&b.table==='fin_receb_clientes').id;
 const outra=ligada===CLIENTE?id(65):CLIENTE;
 assert.equal(fichaSemVinculo(s,ligada),false);assert.equal(preparacaoRecusa(s,ligada),false);
 assert.equal(situacaoVinculoFicha(s,outra),'referencia_duplicada');
 assert.equal(fichaSemVinculo(s,outra),true);assert.equal(preparacaoRecusa(s,outra),true);
});

test('cliente referenciado e não carregado neste aparelho: a tela não afirma; a fila decide',()=>{
 const s=cenario([linha(id(65),'fin_receb_clientes',id(99))]);
 assert.equal(situacaoVinculoFicha(s,id(65)),null);
 assert.equal(fichaSemVinculo(s,id(65)),false);
});

test('validador da ficha sem vínculo: só com o contexto da tela e só em ficha existente',()=>{
 const ficha={id:id(65),...dados()},semVinculo={fichaSemVinculo:()=>true},comVinculo={fichaSemVinculo:()=>false};
 const [p,...resto]=validarRegistro('processos',{...ficha,requerente:{nome:'Outro'}},ficha,semVinculo);
 assert.deepEqual(resto,[]);
 assert.equal(p.regra,'ficha_sem_vinculo');assert.equal(p.campo,'financeiroRef');assert.ok(REGRAS_VALIDADORES.has(p.regra));
 assert.equal(p.mensagem,MENSAGEM_FICHA_SEM_VINCULO);assert.match(p.mensagem,/Diretoria/);assert.match(p.mensagem,/Fichas sem vínculo/);
 assert.deepEqual(validarRegistro('processos',{...ficha,requerente:{nome:'Outro'}},ficha,comVinculo),[]);
 assert.deepEqual(validarRegistro('processos',{...ficha,requerente:{nome:'Outro'}},ficha),[],'sem contexto (preparação da fila) não confere');
 assert.deepEqual(validarRegistro('processos',ficha,null,semVinculo),[],'ficha nova não tem vínculo a perder');
 // O contexto recebe a ficha como vai ficar.
 const vistas=[];validarEdicoes([{colecao:'processos',id:ficha.id,antes:{existe:true,valor:ficha},depois:{existe:true,valor:{...ficha,codigo:'X'}}}],{fichaSemVinculo:f=>{vistas.push(f.codigo);return false;}});
 assert.deepEqual(vistas,['X']);
});

test('aviso da ficha: só com a consulta registrada pelo hook de dados',()=>{
 const s=cenario([linha(id(65),null,null)]);
 assert.equal(avisoFichaSemVinculo({id:id(65),...dados()}),false,'sem registro, sem aviso');
 registrarVinculoFicha(f=>fichaSemVinculo(s,f));
 try{
  assert.equal(avisoFichaSemVinculo(s.db.processos.find(p=>p.id===id(65))),true);
  assert.equal(avisoFichaSemVinculo(s.db.processos.find(p=>p.id===CLIENTE)),false);
  registrarVinculoFicha(()=>{throw Error('estado indisponível');});
  assert.equal(avisoFichaSemVinculo({id:id(65)}),false,'falha na consulta não vira aviso');
 }finally{registrarVinculoFicha();}
 assert.equal(avisoFichaSemVinculo({id:id(65),...dados()}),false);
});

test('diário: a edição da ficha sem vínculo não entra na fila; o que já está guardado não muda',async()=>{
 const s=cenario([linha(id(65),null,null)]);
 const ficha=s.db.processos.find(p=>p.id===id(65));
 const guardado={id:'p1',estado:'bloqueado_validacao',erro:{codigo:'CLIENTE_SEM_VINCULO_CANONICO'},original:{modulo:'processos',intencao:{edicoes:[{colecao:'processos',id:ficha.id,antes:{existe:true,valor:ficha},depois:{existe:true,valor:{...ficha,codigo:'TST01_066'}}}]}}};
 const copia=structuredClone(guardado),itens=[guardado];
 const fila={itens,enfileirar:async p=>{itens.push(p);return p;},listar:async()=>itens,fechar:()=>{}};
 const d=criarDiarioCompartilhado({conta:'fixture',ativo:()=>true,atualizou:()=>{},fila});
 try{
  await d.atualizar();
  const contexto={fichaSemVinculo:f=>fichaSemVinculo(s,f)};
  const antes={processos:[ficha]},depois={processos:[{...ficha,requerente:{...ficha.requerente,telefone:'Telefone fictício'}}]};
  let erro;try{d.adicionar(antes,depois,{}, {validar:true,contexto});}catch(e){erro=e;}
  assert.equal(erro?.code,'VALIDACAO_LOCAL');assert.equal(erro.naoEnviada,true);
  assert.deepEqual(erro.problemas.map(p=>[p.id,p.campo,p.regra]),[[id(65),'financeiroRef','ficha_sem_vinculo']]);
  assert.equal(erro.message,MENSAGEM_FICHA_SEM_VINCULO);
  await d.esperar();
  assert.equal(itens.length,1,'nenhum item novo na fila');
  assert.deepEqual(itens[0],copia,'a pendência já guardada não foi alterada');
  // Outra ficha, com vínculo, segue normalmente.
  const boa=s.db.processos.find(p=>p.id===CLIENTE);
  await d.adicionar({processos:[boa]},{processos:[{...boa,requerente:{...boa.requerente,telefone:'1'}}]},{}, {validar:true,contexto});
  assert.equal(itens.length,2);
 }finally{d.fechar();}
});

test('religação vista por aparelho já aberto (semente = base anterior): aviso some, rearme acontece, sem ficha duplicada',async()=>{
 const {fichasReligadas}=await import('../src/vinculo-ficha.js');
 const D=id(40),A=id(101),B=id(102);
 const clienteD={id:D,municipio_id:id(2),remessa_id:id(3),codigo:'TST01_002',nome:'Cliente fictício D',cpf_cnpj:'',ativo:true};
 const preso=f=>({estado:'bloqueado_validacao',erro:{codigo:'CLIENTE_SEM_VINCULO_CANONICO'},original:{modulo:'processos',preparar:true,intencao:{edicoes:[{colecao:'processos',id:f}]}}});
 const releituras=(base,semente)=>{let s=projetar(base,semente);for(let k=0;k<3;k++)s=projetar(base,s.db);return s;};
 // 1) Ficha sem referência religada a um cliente que tinha a ficha automática.
 {
  const b0=fixture();b0.fin_receb_clientes.push(clienteD);b0.integracao_moradores=[linha(A,null,null)];
  const s0=projetar(b0,blank());
  assert.equal(situacaoVinculoFicha(s0,A),'sem_referencia');
  const b1=structuredClone(b0);Object.assign(b1.integracao_moradores[0],{referencia_tabela:'fin_receb_clientes',referencia_id:D});
  for(const s of [projetar(b1,s0.db),releituras(b1,s0.db)]){
   assert.equal(situacaoVinculoFicha(s,A),'confirmado');
   assert.equal(fichaSemVinculo(s,A),false);
   assert.deepEqual(fichasReligadas([preso(A)],s,0),[A]);
   assert.deepEqual(s.db.processos.filter(p=>p.id===D||p.financeiroRef===D).map(p=>p.id),[A],'só a ficha religada, sem a automática');
   assert.equal(preparacaoRecusa(s,A),false);
  }
 }
 // 2) Duas fichas para o mesmo cliente C; a que estava ligada (B) é religada a D.
 {
  const b0=fixture();b0.fin_receb_clientes.push(clienteD);b0.integracao_moradores=[linha(A,'fin_receb_clientes',CLIENTE),linha(B,'fin_receb_clientes',CLIENTE)];
  const s0=projetar(b0,blank());
  const ligada=s0.bindings.find(b=>b.collection==='processos'&&b.row.id===CLIENTE).id,solta=ligada===A?B:A;
  assert.equal(situacaoVinculoFicha(s0,solta),'referencia_duplicada');
  const b1=structuredClone(b0);b1.integracao_moradores.find(m=>m.registro_id===ligada).referencia_id=D;
  for(const s of [projetar(b1,s0.db),releituras(b1,s0.db)]){
   assert.equal(situacaoVinculoFicha(s,A),'confirmado');assert.equal(situacaoVinculoFicha(s,B),'confirmado');
   assert.deepEqual(fichasReligadas([preso(ligada)],s,0),[ligada]);
   assert.deepEqual(s.db.processos.filter(p=>[A,B,D].includes(p.id)).map(p=>p.id).sort(),[A,B].sort(),'sem ficha automática de D');
  }
 }
});
