// PEND-13: registro único de validadores. Um teste por regra: o valor que o banco
// aceita passa, o que ele recusa volta com {campo, regra, mensagem}.
import test from 'node:test';
import assert from 'node:assert/strict';
import {VALIDADORES,REGRAS_VALIDADORES,validarRegistro,validarEdicoes,validarLeadCRM,erroValidacaoLocal,resumoValidacao,STATUS_META} from '../src/validadores.js';

const regras=lista=>lista.map(p=>p.regra);
const formato=p=>{assert.equal(typeof p.campo,'string');assert.ok(REGRAS_VALIDADORES.has(p.regra),p.regra);assert.ok(p.mensagem.length>20&&!/^\d|^[A-Z0-9]{5}$/.test(p.mensagem),p.mensagem);};

test('registro: coleções da fila e formato de cada problema',()=>{
 assert.deepEqual(Object.keys(VALIDADORES).sort(),['eventos','metas','processos','usuarios']);
 assert.ok(Object.isFrozen(VALIDADORES)&&Object.isFrozen(VALIDADORES.processos));
 assert.deepEqual(validarRegistro('colecao_sem_regra',{status:'x'}),[]);
 assert.deepEqual(validarRegistro('metas',null),[]);
});

test('status de meta: os quatro valores passam; outro texto é recusado',()=>{
 for(const status of STATUS_META)assert.deepEqual(validarRegistro('metas',{id:'m',status}),[]);
 assert.deepEqual(validarRegistro('metas',{id:'m'}),[],'sem status, o banco usa o padrão');
 for(const status of ['Pendente','','concluído']){
  const [p,...resto]=validarRegistro('metas',{id:'m',status});
  assert.equal(resto.length,0);formato(p);
  assert.deepEqual([p.campo,p.regra],['status','metas_status_check']);
  assert.match(p.mensagem,/Status da meta.*Em andamento.*Cancelado/);
 }
 // Valor antigo já gravado e não tocado nesta gravação: não impede salvar outro campo.
 assert.deepEqual(validarRegistro('metas',{id:'m',status:'Antigo',titulo:'Novo'},{id:'m',status:'Antigo',titulo:'Velho'}),[]);
});

test('status de meta: ideia e plano do Planejamento ficam fora da regra; ao virar meta, o status é conferido',()=>{
 const ideia={id:'m',status:'Ideia',planejamento:{tipo:'ideia'}};
 const plano={id:'m',status:'Ideia',planejamento:{tipo:'plano'}};
 assert.deepEqual(validarRegistro('metas',ideia),[],'ideia nova');
 assert.deepEqual(validarRegistro('metas',plano,ideia),[],'ideia vira plano');
 assert.deepEqual(validarRegistro('metas',{...plano,titulo:'Outro'},plano),[]);
 // Meta do ERP marcada como ideia continua em public.metas: a regra vale.
 assert.deepEqual(validarRegistro('metas',{...ideia,erpId:'e1'}).map(p=>p.regra),['metas_status_check']);
 // Virar meta com status de ideia: public.metas recusaria.
 assert.deepEqual(validarRegistro('metas',{id:'m',status:'Ideia'},plano).map(p=>p.regra),['metas_status_check']);
 assert.deepEqual(validarRegistro('metas',{id:'m',status:'Em andamento'},plano),[]);
});

test('CPF/CNPJ do cliente: vazio, 11 ou 14 dígitos passam; outro tamanho é recusado',()=>{
 const ficha=(requerente)=>({id:'c',codigo:'ABC01_001',requerente});
 for(const cpf of ['','  ','123.456.789-09','12345678909','12.345.678/0001-95'])assert.deepEqual(validarRegistro('processos',ficha({cpf})),[],cpf);
 assert.deepEqual(validarRegistro('processos',ficha({tipoPessoa:'juridica',cnpj:'12.345.678/0001-95',cpf:'1'})),[],'na pessoa jurídica vale o CNPJ');
 const [p]=validarRegistro('processos',ficha({cpf:'123.456.789'}));formato(p);
 assert.deepEqual([p.campo,p.regra],['requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check']);
 assert.match(p.mensagem,/^CPF do requerente: .*11 dígitos.*Corrija/);
 // O campo CPF da aba Cadastro só aceita 11 dígitos: o CNPJ vai pelo Tipo de pessoa.
 assert.doesNotMatch(p.mensagem,/14, se for CNPJ/);
 assert.match(p.mensagem,/se for empresa, mude Tipo de pessoa para Pessoa jurídica e informe o CNPJ \(14 dígitos\)\.$/);
 const [q]=validarRegistro('processos',ficha({tipoPessoa:'juridica',cnpj:'12.345.678/0001'}));
 assert.deepEqual([q.campo,q.regra],['requerente.cnpj','fin_receb_clientes_cpf_cnpj_tamanho_check']);
 assert.match(q.mensagem,/^CNPJ do requerente: .*14 dígitos/);
 // Documento antigo inválido, não alterado: edição que não grava na linha de
 // fin_receb_clientes passa. Nome, código, situação etc. são PEND-17 (tests/pend17-documento-antigo.test.js).
 const antigo=ficha({cpf:'123',nome:'A'});
 assert.deepEqual(validarRegistro('processos',{...antigo,requerente:{...antigo.requerente,telefone:'(48) 99999-9999'}},antigo),[]);
});

test('código do cliente: formato do gatilho proteger_codigo',()=>{
 for(const codigo of ['','ABC01_001','abc01-001',' ABC01_001 ','A','9'.repeat(64)])assert.deepEqual(validarRegistro('processos',{id:'c',codigo}),[],JSON.stringify(codigo));
 for(const codigo of ['ABC 01','_ABC','-1','AÇU01_001','ABC01/001','A'.repeat(65)]){
  const [p,...resto]=validarRegistro('processos',{id:'c',codigo});
  assert.equal(resto.length,0,codigo);formato(p);
  assert.deepEqual([p.campo,p.regra],['codigo','codigo_cliente_formato']);
  assert.match(p.mensagem,/^Código do cliente: use até 64 letras/);
 }
 assert.deepEqual(validarRegistro('processos',{id:'c',codigo:'COD ANTIGO',nome:'x'},{id:'c',codigo:'COD ANTIGO'}),[],'código antigo não alterado');
});

test('status do cliente (cartão do CRM): só os cinco status; não volta para "Não definido"',()=>{
 const ficha=(statusCRM)=>({id:'c',requerente:{statusCRM}});
 for(const s of ['Cliente novo','Negociação','Contrato','Cliente ativo','Perdido'])assert.deepEqual(validarRegistro('processos',ficha(s),ficha('Cliente novo')),[],s);
 assert.deepEqual(validarRegistro('processos',ficha('')),[],'cliente novo sem status');
 for(const s of ['Cliente Ativo','Novo','Contato feito','Proposta enviada']){
  const [p]=validarRegistro('processos',ficha(s),ficha('Cliente novo'));formato(p);
  assert.deepEqual([p.campo,p.regra],['requerente.statusCRM','integracao_crm_cards_status_check']);
  assert.match(p.mensagem,/^Status do cliente: escolha um dos status do CRM \(Cliente novo, Negociação, Contrato, Cliente ativo, Perdido\)/);
 }
 const [v]=validarRegistro('processos',ficha(''),ficha('Contrato'));
 assert.match(v.mensagem,/não volta para "Não definido"/);
 assert.deepEqual(validarRegistro('processos',{id:'c',requerente:{statusCRM:'Novo',nome:'B'}},{id:'c',requerente:{statusCRM:'Novo',nome:'A'}}),[],'status antigo não alterado');
});

test('recorrência do calendário: até dois anos e no máximo 366 ocorrências, só na criação',()=>{
 const evento=(x)=>({id:'e',titulo:'Reunião',inicio:'2026-12-02T09:00:00',fim:'2026-12-02T10:00:00',status:'ativo',recorrencia:'semanal',recorrenciaAte:'',...x});
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'nenhuma'})),[]);
 assert.deepEqual(validarRegistro('eventos',evento({recorrenciaAte:'2028-12-02'})),[],'exatamente dois anos');
 assert.deepEqual(validarRegistro('eventos',evento({recorrenciaAte:'2026-12-02'})),[],'termina no próprio dia');
 assert.deepEqual(validarRegistro('eventos',evento({recorrencia:'diaria',recorrenciaAte:'2027-12-02'})),[],'366 ocorrências diárias (02/12/2026 a 02/12/2027)');
 const [longe]=validarRegistro('eventos',evento({recorrenciaAte:'2028-12-03'}));formato(longe);
 assert.deepEqual([longe.campo,longe.regra],['recorrenciaAte','evento_recorrencia_periodo']);
 assert.match(longe.mensagem,/^Repetir até: .*dois anos.*02\/12\/2028/);
 const [antes]=validarRegistro('eventos',evento({recorrenciaAte:'2026-12-01'}));
 assert.deepEqual([antes.regra],['evento_recorrencia_periodo']);assert.match(antes.mensagem,/antes do dia do evento \(02\/12\/2026\)/);
 const [muitas]=validarRegistro('eventos',evento({recorrencia:'diaria',recorrenciaAte:'2027-12-03'}));formato(muitas);
 assert.deepEqual([muitas.campo,muitas.regra],['recorrenciaAte','evento_recorrencia_limite']);
 // 29/02: dois anos depois é 28/02, como no PostgreSQL.
 assert.deepEqual(validarRegistro('eventos',evento({inicio:'2028-02-29T09:00:00',fim:'2028-02-29T10:00:00',recorrenciaAte:'2030-02-28'})),[]);
 assert.equal(regras(validarRegistro('eventos',evento({inicio:'2028-02-29T09:00:00',fim:'2028-02-29T10:00:00',recorrenciaAte:'2030-03-01'}))).length,1);
 // Horário com fuso: o dia é o de Brasília (23h30 de 01/12 em Brasília = 02:30Z de 02/12).
 assert.equal(validarRegistro('eventos',evento({inicio:'2026-12-02T02:30:00Z',fim:'2026-12-02T03:30:00Z',recorrenciaAte:'2026-12-01'})).length,0);
 // Edição de evento existente e criação cancelada não passam por essa regra do servidor.
 assert.deepEqual(validarRegistro('eventos',evento({recorrenciaAte:'2030-01-01',titulo:'B'}),evento({recorrenciaAte:'2030-01-01'})),[]);
 assert.deepEqual(validarRegistro('eventos',evento({recorrenciaAte:'2030-01-01',status:'cancelado'})),[]);
});

test('lead do CRM: nome, telefone com 10 a 15 dígitos e município',()=>{
 const ok={nome:'Maria',telefone:'(48) 99999-9999',municipio:'m1'};
 assert.deepEqual(validarLeadCRM(ok),[]);
 assert.deepEqual(validarLeadCRM({...ok,telefone:'+55 48 99999-9999'}),[]);
 assert.deepEqual(regras(validarLeadCRM({...ok,nome:' a '})),['crm_lead_nome']);
 assert.deepEqual(regras(validarLeadCRM({...ok,telefone:'9 9999-9999'})),['crm_lead_telefone'],'sem DDD: 9 dígitos');
 assert.deepEqual(regras(validarLeadCRM({...ok,telefone:'0055 48 99999 999999'})),['crm_lead_telefone'],'16 dígitos');
 assert.deepEqual(regras(validarLeadCRM({...ok,municipio:''})),['crm_lead_municipio']);
 for(const p of validarLeadCRM({}))formato(p);
 assert.match(validarLeadCRM({...ok,telefone:'123'})[0].mensagem,/DDD.*\(48\) 99999-9999/);
 // Edição do card (editar_card): telefone opcional; nome até 200; município só para lead.
 assert.deepEqual(validarLeadCRM({nome:'Maria',telefone:''},{edicao:true,municipioObrigatorio:false}),[]);
 assert.deepEqual(regras(validarLeadCRM({nome:'Maria',telefone:'9999-9999'},{edicao:true,municipioObrigatorio:false})),['crm_lead_telefone']);
 assert.deepEqual(regras(validarLeadCRM({nome:'M'.repeat(201),telefone:''},{edicao:true,municipioObrigatorio:false})),['crm_lead_nome']);
});

test('edições de uma gravação: só gravações (não remoções), com coleção e id',()=>{
 const edicoes=[
  {colecao:'metas',id:'m1',antes:{existe:true,valor:{id:'m1',status:'Em andamento'}},depois:{existe:true,valor:{id:'m1',status:'Feito'}}},
  {colecao:'metas',id:'m2',antes:{existe:true,valor:{id:'m2',status:'Feito'}},depois:{existe:false}},
  {colecao:'auditoria',antes:{existe:true,valor:[]},depois:{existe:true,valor:[{}]}},
 ];
 const problemas=validarEdicoes(edicoes);
 assert.deepEqual(problemas.map(p=>[p.colecao,p.id,p.campo,p.regra]),[['metas','m1','status','metas_status_check']]);
 const erro=erroValidacaoLocal(problemas);
 assert.equal(erro.code,'VALIDACAO_LOCAL');assert.equal(erro.naoEnviada,true);assert.equal(erro.status,422);
 assert.equal(erro.message,problemas[0].mensagem);
 assert.deepEqual(resumoValidacao([...problemas,...problemas]),[{regra:'metas_status_check',campo:'status'}],'sem valores e sem repetição');
});
