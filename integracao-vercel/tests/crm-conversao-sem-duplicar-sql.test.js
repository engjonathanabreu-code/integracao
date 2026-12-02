// CRM (02/12/2026): conversão de lead sem cadastro duplicado.
// Aplica supabase/operacoes/crm-duplicados-20261202/20261202120000_crm_conversao_sem_duplicar.sql
// sobre o recorte vigente da produção (tests/fixtures/crm-conversao-vigente.sql). Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const ler=p=>readFile(new URL(p,import.meta.url),'utf8');
const PASTA='../supabase/operacoes/crm-duplicados-20261202/';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [ADMIN,ANA,BIA,TOPO]=[1,2,3,6].map(id);
const M=id(10),M2=id(11),R=id(20),R_VAZIA=id(21),R_TRES=id(22);
const C1=id(31),C2=id(32),C3=id(33),C4=id(34),C5=id(35);
const CE1=id(41),CE3=id(43);
const ANTES={status:'Cliente novo',valor_total:null,forma_negociacao:null,parcelas:null,desconto_percentual:null,entrada_percentual:null};
const CONTRATO={...ANTES,status:'Contrato',valor_total:1000,forma_negociacao:'parcelado',parcelas:10};
const ATIVO={...ANTES,status:'Cliente ativo',valor_total:2400,forma_negociacao:'avista',desconto_percentual:0};

async function preparar(){
 const db=new PGlite();
 await db.exec(await ler('./fixtures/crm-conversao-vigente.sql'));
 await db.exec(`insert into profiles(id,nome,tipo) values('${ADMIN}','Admin','Administrador'),('${ANA}','Ana','Comercial'),('${BIA}','Bia','Comercial'),('${TOPO}','Topo','Topografia');
 insert into fin_receb_municipios values('${M}','Ilhota','SC'),('${M2}','Rodeio','SC');
 insert into fin_receb_remessas(id,municipio_id,codigo,nome) values('${R}','${M}','ILH04','Quarta'),('${R_VAZIA}','${M}','ILH05','Quinta'),('${R_TRES}','${M}','TAI01','Antiga');
 insert into fin_receb_clientes(id,municipio_id,remessa_id,codigo,nome,cpf_cnpj) values
  ('${C1}','${M}','${R}','ILH04_0082','Alex Pereira','529.982.247-25'),
  ('${C2}','${M}','${R}','ILH04_0097','Maria José da Silva',null),
  ('${C3}','${M}','${R}','ILH04_0050','João Souza',null),
  ('${C4}','${M}','${R}','ILH04_0051','Pedro Ramos',null),
  ('${C5}','${M}','${R}','ILH04_0052','Lia Costa',null),
  ('${id(36)}','${M}','${R_TRES}','TAI01_001','Antigo',null),
  ('${id(37)}','${M2}',null,'ROD01_0001','Maria José da Silva',null);
 insert into integracao_moradores(colecao,registro_id,referencia_tabela,referencia_id,criado_por,dados) values
  ('processos','p_local_c1','fin_receb_clientes','${C1}','${BIA}','{"requerente":{"telefone":"(47) 99999-1111","statusCRM":"Cliente ativo"}}'),
  ('processos','${C2}','fin_receb_clientes','${C2}','${BIA}','{"requerente":{"telefone":"47 98888-2222"}}'),
  ('processos','${C5}','fin_receb_clientes','${C5}','${BIA}','{"requerente":{"telefone":" ","nome":"Lia"}}');
 -- Cartão do cliente C1 (Bia, Cliente ativo, com histórico) e do C3 (telefone só no cartão).
 insert into integracao_crm_cards(id,cliente_id,responsavel_id,comerciais_adicionais) values('${CE1}','${C1}','${BIA}','{${ADMIN}}'),('${CE3}','${C3}','${BIA}','{}');
 update integracao_crm_cards set lead_telefone='47 97777-3333',status='Contrato' where id='${CE3}';
 update integracao_crm_cards set status='Cliente ativo',valor_total=1500,forma_negociacao='avista',desconto_percentual=0 where id='${CE1}';
 insert into integracao_crm_atendimentos(card_id,data,relato,autor_id) values('${CE1}',now(),'Visita feita','${BIA}');
 insert into integracao_crm_tarefas(card_id,titulo,prazo,responsavel_id) values('${CE1}','Levar contrato','2026-12-10','${BIA}');
 insert into integracao_crm_conversas(card_id,instalacao,conta_id,conversa_id,contato_id,identidade_confirmada) values('${CE1}','i',1,1,1,true);
 insert into integracao_crm_followups(card_id,criado_por,status) values('${CE1}','${BIA}','pendente');
 insert into integracao_crm_followups(card_id,criado_por,status,resumo,concluido_por,concluido_em) values('${CE1}','${BIA}','feito','Retorno feito','${BIA}',now());`);
 await aplicar(db);
 return db;
}
const aplicar=async db=>db.exec(await ler(PASTA+'20261202120000_crm_conversao_sem_duplicar.sql'));
async function lead(db,n,{nome,telefone=null,cpf=null,municipio=M,resp=ANA}){
 await db.query(`insert into integracao_crm_cards(id,lead_nome,lead_telefone,lead_cpf,lead_municipio_id,responsavel_id) values($1,$2,$3,$4,$5,$6)`,[id(n),nome,telefone,cpf,municipio,resp]);
 return id(n);
}
async function como(db,quem,sql,args=[]){
 await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${quem}',false)`);
 try{return (await db.query(sql,args)).rows;}finally{await db.exec(`reset role;select set_config('request.jwt.claim.sub','',false)`);}
}
const candidatos=(db,quem,card,municipio=M)=>como(db,quem,'select * from integracao_crm_candidatos_conversao($1,$2)',[card,municipio]);
const converter=(db,quem,rpc,card,dados=CONTRATO,anterior=ANTES,remessa=R)=>como(db,quem,`select ${rpc}($1,$2,$3,$4,$5) id`,[card,M,remessa,JSON.stringify(dados),JSON.stringify(anterior)]).then(r=>r[0].id);
const existente=(db,quem,card,cliente,dados=CONTRATO,anterior=ANTES)=>como(db,quem,'select integracao_crm_converter_lead_existente($1,$2,$3,$4) id',[card,cliente,JSON.stringify(dados),JSON.stringify(anterior)]).then(r=>r[0].id);
const total=async(db,t,w='true')=>Number((await db.query(`select count(*)::int n from ${t} where ${w}`)).rows[0].n);
async function recusa(promessa){
 try{await promessa;}catch(e){return e;}
 assert.fail('deveria recusar');
}

test('candidatos por CPF, código no nome, telefone (ficha e cartão) e nome, do mais forte ao mais fraco',async()=>{
 const db=await preparar();try{
  const porCpf=await lead(db,101,{nome:'Fulano',cpf:'529.982.247-25'});
  const porCodigo=await lead(db,102,{nome:'ILH_04_0082 Alex'});
  const porTelefone=await lead(db,103,{nome:'Contato novo',telefone:'(47) 8888-2222'});
  const porNome=await lead(db,104,{nome:'ILH - MARIA JOSE  DA SILVA (irmã)'});
  const porCartao=await lead(db,105,{nome:'Outro',telefone:'+55 47 97777-3333'});
  const nenhum=await lead(db,106,{nome:'Ana Silva',telefone:'1111'});
  const varios=await lead(db,107,{nome:'Maria José da Silva',cpf:'529.982.247-25'});
  const um=async card=>(await candidatos(db,ANA,card)).map(c=>[c.codigo,c.motivo]);
  assert.deepEqual(await um(porCpf),[['ILH04_0082','mesmo CPF/CNPJ']]);
  assert.deepEqual(await um(porCodigo),[['ILH04_0082','código citado no nome do lead']]);
  assert.deepEqual(await um(porTelefone),[['ILH04_0097','mesmo telefone']]);
  assert.deepEqual(await um(porNome),[['ILH04_0097','mesmo nome']],'prefixo de cidade e parênteses saem; cliente homônimo de outro município não entra');
  assert.deepEqual(await um(porCartao),[['ILH04_0050','mesmo telefone']]);
  assert.deepEqual(await um(nenhum),[]);
  assert.deepEqual(await um(varios),[['ILH04_0082','mesmo CPF/CNPJ'],['ILH04_0097','mesmo nome']]);
  const c=(await candidatos(db,ANA,porCodigo))[0];assert.equal(c.cliente_id,C1);assert.equal(c.nome,'Alex Pereira');assert.equal(c.comercial,'Bia');assert.equal(c.status_crm,'Cliente ativo');
  assert.equal((await db.query(`select integracao_crm_privado.codigo_citado('ILH04_0082 Alex','ILH04_008') x`)).rows[0].x,false);
  assert.equal((await db.query(`select integracao_crm_privado.codigo_citado('ilh04 0082','ILH04_0082') x`)).rows[0].x,false);
  assert.equal((await db.query(`select integracao_crm_privado.nome_do_lead('Ana Silva') x`)).rows[0].x,'Ana Silva');
  assert.equal((await db.query(`select integracao_crm_privado.nome_do_lead('ITP01_0149 - Ana') x`)).rows[0].x,'Ana');
  // Permissão: só quem pode o cartão consulta.
  await assert.rejects(()=>candidatos(db,BIA,porCpf),/Sem permissão/);
  await assert.rejects(()=>candidatos(db,TOPO,porCpf),/Sem permissão/);
  assert.equal((await candidatos(db,ADMIN,porCpf)).length,1);
 }finally{await db.close();}
});

test('RPC antiga e converter_lead recusam duplicado com a chave estável; _novo cria com a largura da remessa',async()=>{
 const db=await preparar();try{
  const card=await lead(db,110,{nome:'ILH04_0082 Alex',telefone:'47 99999-1111'});
  const clientes=await total(db,'fin_receb_clientes');
  const e=await recusa(converter(db,ANA,'integracao_crm_converter_lead',card));
  assert.equal(e.message,'Este cliente já parece estar cadastrado em Ilhota: ILH04_0082 · Alex Pereira. Ligue a venda ao cadastro existente ou confirme que é outro cliente.');
  const detalhe=JSON.parse(e.detail);assert.equal(detalhe.regra,'cliente_ja_cadastrado');
  assert.deepEqual(detalhe.candidatos.map(c=>[c.id,c.codigo]),[[C1,'ILH04_0082']]);assert.match(detalhe.candidatos[0].motivo,/código citado/);
  assert.equal(await total(db,'fin_receb_clientes'),clientes,'nada foi gravado');
  assert.equal((await db.query(`select cliente_id,status from integracao_crm_cards where id='${card}'`)).rows[0].status,'Cliente novo');
  // A confirmação não vaza para outro cartão: set_config manual de outro id não libera.
  await db.exec(`select set_config('integracao.conversao_nova','${id(999)}',false)`);
  await recusa(converter(db,ANA,'integracao_crm_converter_lead',card));
  await db.exec(`select set_config('integracao.conversao_nova','',false)`);
  const novo=await converter(db,ANA,'integracao_crm_converter_lead_novo',card);
  const f=(await db.query(`select * from fin_receb_clientes where id='${novo}'`)).rows[0];
  assert.equal(f.codigo,'ILH04_0098','sufixo com 4 dígitos, como os códigos da remessa');assert.equal(f.nome,'ILH04_0082 Alex');
  assert.equal(await total(db,'fin_receb_clientes'),clientes+1);
  assert.equal((await db.query(`select cliente_id from integracao_crm_cards where id='${card}'`)).rows[0].cliente_id,novo);
  const a=(await db.query(`select * from integracao_crm_auditoria where acao='CONFIRMAR_OUTRO_CLIENTE'`)).rows;
  assert.equal(a.length,1);assert.equal(a[0].registro_id,card);assert.equal(a[0].autor_id,ANA);assert.equal(a[0].anterior.candidatos[0].id,C1);
  // Repetição idempotente pela RPC antiga (o cartão já está convertido) e pela nova.
  assert.equal(await converter(db,ANA,'integracao_crm_converter_lead',card),novo);
  assert.equal(await converter(db,ANA,'integracao_crm_converter_lead_novo',card),novo);
  assert.equal(await total(db,'fin_receb_clientes'),clientes+1);
  // Sem candidato, a RPC antiga segue convertendo como antes.
  const limpo=await lead(db,111,{nome:'Pessoa Nova',telefone:'47 91234-5678'});
  const outro=await converter(db,ANA,'integracao_crm_converter_lead',limpo);
  assert.equal((await db.query(`select codigo from fin_receb_clientes where id='${outro}'`)).rows[0].codigo,'ILH04_0099');
  assert.equal(await total(db,'integracao_crm_auditoria',`acao='CONFIRMAR_OUTRO_CLIENTE'`),1);
  // Permissão negada para quem não pode o cartão, mesmo pela RPC de confirmação.
  const deAna=await lead(db,112,{nome:'Mais Um'});
  await assert.rejects(()=>converter(db,BIA,'integracao_crm_converter_lead_novo',deAna),/Sem permissão/);
 }finally{await db.close();}
});

test('largura do código: remessa vazia usa 4 dígitos; remessa com 3 dígitos continua com 3',async()=>{
 const db=await preparar();try{
  const a=await lead(db,120,{nome:'Primeira Pessoa'}),b=await lead(db,121,{nome:'Segunda Pessoa'});
  const ca=await converter(db,ANA,'integracao_crm_converter_lead_novo',a,CONTRATO,ANTES,R_VAZIA);
  const cb=await converter(db,ANA,'integracao_crm_converter_lead_novo',b,CONTRATO,ANTES,R_TRES);
  assert.equal((await db.query(`select codigo from fin_receb_clientes where id='${ca}'`)).rows[0].codigo,'ILH05_0001');
  assert.equal((await db.query(`select codigo from fin_receb_clientes where id='${cb}'`)).rows[0].codigo,'TAI01_002');
 }finally{await db.close();}
});

test('ligar ao cadastro existente sem cartão anterior: nenhum cliente novo, ficha criada ou telefone preenchido',async()=>{
 const db=await preparar();try{
  const clientes=await total(db,'fin_receb_clientes'),ativacoes=await total(db,'integracao_crm_ativacoes');
  // C2 tem ficha com telefone: liga e preserva o telefone da ficha.
  const l2=await lead(db,130,{nome:'Maria José da Silva',telefone:'47 90000-0000'});
  assert.equal(await existente(db,ANA,l2,C2),C2);
  const card=(await db.query(`select * from integracao_crm_cards where id='${l2}'`)).rows[0];
  assert.equal(card.cliente_id,C2);assert.equal(card.status,'Contrato');assert.equal(card.parcelas,10);assert.equal(card.lead_municipio_id,M);
  const ficha2=(await db.query(`select dados from integracao_moradores where referencia_id='${C2}'`)).rows;
  assert.equal(ficha2.length,1);assert.equal(ficha2[0].dados.requerente.telefone,'47 98888-2222');assert.equal(ficha2[0].dados.requerente.statusCRM,'Contrato');
  // C4 não tem ficha: ela é criada como na conversão, com o telefone do lead.
  const l4=await lead(db,131,{nome:'Pedro',telefone:'47 95555-0000'});
  assert.equal(await existente(db,ANA,l4,C4,ATIVO),C4);
  const ficha4=(await db.query(`select * from integracao_moradores where referencia_id='${C4}'`)).rows[0];
  assert.equal(ficha4.registro_id,C4);assert.equal(ficha4.referencia_tabela,'fin_receb_clientes');assert.equal(ficha4.criado_por,ANA);
  assert.equal(ficha4.dados.municipioId,M);assert.equal(ficha4.dados.remessaId,R);assert.equal(ficha4.dados.requerente.telefone,'47 95555-0000');assert.equal(ficha4.dados.requerente.statusCRM,'Cliente ativo');
  const at4=(await db.query(`select * from integracao_crm_ativacoes where card_id='${l4}'`)).rows[0];
  assert.equal(at4.cliente_id,C4);assert.equal(at4.nome,'Pedro Ramos');assert.equal(at4.responsavel_id,ANA);assert.equal(at4.desfeito_em,null);assert.equal(Number(at4.valor),2400);
  // C5 tem ficha com telefone em branco: recebe o do lead, sem perder o resto.
  const l5=await lead(db,132,{nome:'Lia',telefone:'47 94444-0000'});
  await existente(db,ANA,l5,C5);
  const ficha5=(await db.query(`select dados from integracao_moradores where referencia_id='${C5}'`)).rows[0].dados;
  assert.equal(ficha5.requerente.telefone,'47 94444-0000');assert.equal(ficha5.requerente.nome,'Lia');
  assert.equal(await total(db,'fin_receb_clientes'),clientes);assert.equal(await total(db,'integracao_crm_ativacoes'),ativacoes+1);
  assert.equal(await total(db,'integracao_crm_auditoria',`acao='LIGAR_CLIENTE_EXISTENTE'`),3);
 }finally{await db.close();}
});

test('cartão anterior Cliente ativo de outro comercial: venda passa ao lead, ativação anterior desfeita, adicional preservado',async()=>{
 const db=await preparar();try{
  const clientes=await total(db,'fin_receb_clientes');
  const l=await lead(db,140,{nome:'ILH04_0082 Alex',telefone:'47 99999-1111'});
  await db.exec(`insert into integracao_crm_followups(card_id,criado_por,status) values('${l}','${ANA}','pendente')`);
  assert.equal((await db.query(`select desfeito_em from integracao_crm_ativacoes where card_id='${CE1}'`)).rows[0].desfeito_em,null);
  // Bia (responsável anterior) não pode ligar o lead da Ana.
  await assert.rejects(()=>existente(db,BIA,l,C1,ATIVO),/Sem permissão/);
  await assert.rejects(()=>existente(db,TOPO,l,C1,ATIVO),/Sem permissão/);
  assert.equal(await existente(db,ANA,l,C1,ATIVO),C1);
  const card=(await db.query(`select * from integracao_crm_cards where id='${l}'`)).rows[0];
  assert.equal(card.cliente_id,C1);assert.equal(card.status,'Cliente ativo');assert.equal(card.responsavel_id,ANA);
  assert.deepEqual([...card.comerciais_adicionais].sort(),[ADMIN,BIA].sort());
  const anterior=(await db.query(`select * from integracao_crm_cards where id='${CE1}'`)).rows[0];
  assert.equal(anterior.cliente_id,null);assert.equal(anterior.origem,'vinculado');assert.equal(anterior.lead_nome,'Alex Pereira','CHECK do cartão: nome preenchido');
  assert.equal(anterior.responsavel_id,null);assert.deepEqual(anterior.comerciais_adicionais,[]);
  const atAnterior=(await db.query(`select * from integracao_crm_ativacoes where card_id='${CE1}'`)).rows[0];
  assert.notEqual(atAnterior.desfeito_em,null);assert.equal(atAnterior.responsavel_id,BIA);
  const at=(await db.query(`select * from integracao_crm_ativacoes where card_id='${l}'`)).rows[0];
  assert.equal(at.cliente_id,C1);assert.equal(at.responsavel_id,ANA);assert.equal(at.desfeito_em,null);assert.equal(at.nome,'Alex Pereira');assert.equal(at.cidade,'Ilhota / SC');
  assert.ok(at.comerciais_adicionais.includes(BIA));assert.equal(at.etapa_anterior,'Cliente novo');
  assert.equal(await total(db,'integracao_crm_ativacoes',`cliente_id='${C1}' and desfeito_em is null`),1,'a venda conta uma vez');
  for(const t of ['integracao_crm_atendimentos','integracao_crm_tarefas','integracao_crm_conversas'])assert.equal(await total(db,t,`card_id='${CE1}'`),0,t);
  assert.equal(await total(db,'integracao_crm_atendimentos',`card_id='${l}'`),1);assert.equal(await total(db,'integracao_crm_tarefas',`card_id='${l}'`),1);
  assert.deepEqual((await db.query(`select status from integracao_crm_followups where card_id='${l}' order by status`)).rows.map(r=>r.status),['feito','pendente','unificado']);
  assert.equal(await total(db,'fin_receb_clientes'),clientes);
  assert.equal((await db.query(`select dados->'requerente'->>'statusCRM' s from integracao_moradores where referencia_id='${C1}'`)).rows[0].s,'Cliente ativo');
  // Bia continua vendo o cliente, agora como adicional; o cartão antigo some para ela.
  assert.equal((await como(db,BIA,`select id from integracao_crm_cards where id='${l}'`)).length,1);
  assert.equal((await como(db,BIA,`select id from integracao_crm_cards where id='${CE1}'`)).length,0);
  const h=(await db.query(`select * from integracao_crm_auditoria where acao='LIGAR_CLIENTE_EXISTENTE'`)).rows[0];
  assert.equal(h.registro_id,l);assert.equal(h.autor_id,ANA);assert.equal(h.anterior.cartao_anterior,CE1);assert.equal(h.anterior.responsavel_anterior,BIA);assert.equal(h.anterior.ativacao_desfeita,true);
  assert.ok(await total(db,'integracao_crm_auditoria',`tabela='integracao_crm_cards' and registro_id='${CE1}' and acao='UPDATE' and atual->>'origem'='vinculado'`)>=1,'gatilho de auditoria registra o cartão oculto');
  // Idempotente: repetir não muda nada.
  const antes=await total(db,'integracao_crm_auditoria');
  assert.equal(await existente(db,ANA,l,C1,ATIVO),C1);assert.equal(await total(db,'integracao_crm_auditoria'),antes);
  // Já ligado: outro cliente ou outros dados são recusados.
  await assert.rejects(()=>existente(db,ANA,l,C2,ATIVO),/Lead já convertido/);
  await assert.rejects(()=>existente(db,ANA,l,C1,CONTRATO),/Lead já convertido/);
  // Um segundo lead ligado ao mesmo cliente assume a venda (o cartão do primeiro fica oculto).
  const l2=await lead(db,141,{nome:'Alex',resp:BIA});
  await existente(db,BIA,l2,C1,ATIVO);
  assert.equal((await db.query(`select origem,cliente_id from integracao_crm_cards where id='${l}'`)).rows[0].origem,'vinculado');
  assert.equal(await total(db,'integracao_crm_ativacoes',`cliente_id='${C1}' and desfeito_em is null`),1);
 }finally{await db.close();}
});

test('ligar ao existente confere status, negociação anterior, município e cadastro ativo',async()=>{
 const db=await preparar();try{
  const l=await lead(db,150,{nome:'Alguém'});
  await assert.rejects(()=>existente(db,ANA,l,C2,{...CONTRATO,status:'Negociação'}),/Escolha Contrato/);
  await assert.rejects(()=>existente(db,ANA,l,C2,CONTRATO,{...ANTES,status:'Negociação'}),/A negociação mudou/);
  await assert.rejects(()=>existente(db,ANA,l,id(999)),/não encontrado/);
  await assert.rejects(()=>existente(db,ANA,l,id(37)),/outro município/);
  await db.exec(`update fin_receb_clientes set ativo=false where id='${C3}'`);
  await assert.rejects(()=>existente(db,ANA,l,C3),/desativado/);
  assert.equal((await db.query(`select cliente_id from integracao_crm_cards where id='${l}'`)).rows[0].cliente_id,null);
  // Lead sem município ligado a cliente de outro município: passa a ter o município do cliente.
  const semMunicipio=await lead(db,151,{nome:'Sem cidade',municipio:null});
  await existente(db,ANA,semMunicipio,id(37));
  assert.equal((await db.query(`select lead_municipio_id from integracao_crm_cards where id='${semMunicipio}'`)).rows[0].lead_municipio_id,M2);
 }finally{await db.close();}
});

test('migration repetida é idempotente e a reversão volta à conversão vigente',async()=>{
 const db=await preparar();try{
  await aplicar(db);
  const l=await lead(db,160,{nome:'ILH04_0082 Alex'});
  await recusa(converter(db,ANA,'integracao_crm_converter_lead',l));
  await db.exec(await ler(PASTA+'crm_conversao_sem_duplicar-reversao.sql'));
  await db.exec(await ler(PASTA+'crm_conversao_sem_duplicar-reversao.sql'));
  const restantes=(await db.query(`select proname from pg_proc where proname in ('candidatos_conversao','converter_lead_existente','integracao_crm_converter_lead_novo','integracao_crm_converter_lead_existente','integracao_crm_candidatos_conversao','nome_comparavel','nome_do_lead','codigo_citado')`)).rows;
  assert.deepEqual(restantes,[]);
  const novo=await converter(db,ANA,'integracao_crm_converter_lead',l);
  assert.equal((await db.query(`select codigo from fin_receb_clientes where id='${novo}'`)).rows[0].codigo,'ILH04_098','comportamento anterior (3 dígitos) volta');
 }finally{await db.close();}
});
