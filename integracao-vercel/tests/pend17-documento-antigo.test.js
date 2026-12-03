// PEND-17: CPF/CNPJ antigo fora da regra do banco. A CHECK NOT VALID de 30/11
// (fin_receb_clientes_cpf_cnpj_tamanho_check) é conferida em todo UPDATE da linha, então
// mudar nome, código, remessa, situação ou condições de venda de um dos 22 clientes
// antigos é recusado por um documento que ninguém tocou. Enquanto o SQL que só confere
// o documento quando ele muda não for aplicado, a tela recusa essa gravação antes de ela
// virar pendência e diz como corrigir; a ficha avisa sempre. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validarRegistro,avisoDocumentoGravado,BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,REGRAS_VALIDADORES,simularBancoConfereDocumentoEmTodaGravacao} from '../src/validadores.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';

const ficha=(requerente={},extra={})=>({id:'c1',codigo:'ABC01_001',municipioId:'m1',remessaId:'r1',situacao:'Ativo',
 requerente:{nome:'Cliente Fictício',cpf:'123.456.789',...requerente},comercial:{valorTotal:'1000',parcelas:'10',diaVencimento:'5',primeiroVencimento:''},endereco:{logradouro:'Rua A'},...extra});
const com=(r,caminho,valor)=>{const c=structuredClone(r),k=caminho.split('.'),u=k.pop();k.reduce((x,p)=>x[p],c)[u]=valor;return c;};

// Desde 02/12/2026 o SQL do gatilho está aplicado e a regra vem desligada
// (tests/pend17-documento-liberado.test.js cobre esse caminho). Os testes abaixo cobrem o
// banco sem aquele SQL: a regra ligada, como volta a ficar se ele for revertido.
test('a regra vem desligada: o banco só confere o documento quando ele muda',()=>{
 assert.equal(BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,false);
 simularBancoConfereDocumentoEmTodaGravacao(true);
 assert.equal(BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO,true);
});

test('documento antigo fora da regra: mudar coluna da linha do cliente é recusado, apontando o documento',()=>{
 const antes=ficha();
 for(const [caminho,valor] of [['requerente.nome','Outro Nome'],['codigo','ABC01_002'],['municipioId','m2'],['remessaId','r2'],['situacao','Inativo'],
  ['comercial.valorTotal','2000'],['comercial.entrada','100'],['comercial.parcelas','12'],['comercial.valorParcela','90'],['comercial.diaVencimento','10'],['comercial.primeiroVencimento','2027-01-10']]){
  const problemas=validarRegistro('processos',com(antes,caminho,valor),antes);
  assert.equal(problemas.length,1,caminho);
  const [p]=problemas;
  assert.deepEqual([p.campo,p.regra],['requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check'],caminho);
  assert.ok(REGRAS_VALIDADORES.has(p.regra));
  assert.match(p.mensagem,/^CPF do requerente: o CPF gravado deste cliente não tem 11 dígitos.*Corrija o CPF na aba Cadastro.*Financeiro\.$/,caminho);
  assert.doesNotMatch(p.mensagem,/123/,'a mensagem não repete o documento');
  // O campo CPF da aba Cadastro corta em 11 dígitos: o CNPJ vai pelo Tipo de pessoa.
  assert.doesNotMatch(p.mensagem,/14 se for CNPJ/,caminho);
  assert.match(p.mensagem,/Corrija o CPF na aba Cadastro \(11 dígitos\) ou deixe o campo vazio, e salve de novo\. Se for empresa, mude Tipo de pessoa para Pessoa jurídica e informe o CNPJ \(14 dígitos\)\./,caminho);
 }
});

test('documento antigo fora da regra: o que não grava na linha do cliente passa',()=>{
 const antes=ficha();
 for(const [caminho,valor] of [['endereco.logradouro','Rua B'],['requerente.telefone','(48) 99999-9999'],['requerente.statusCRM','Negociação'],['comercial.observacoes','Combinado por telefone']])
  assert.deepEqual(validarRegistro('processos',com(antes,caminho,valor),antes),[],caminho);
 assert.deepEqual(validarRegistro('processos',{...antes,conjuge:{nome:'Cônjuge'}},antes),[]);
 assert.deepEqual(validarRegistro('processos',antes,antes),[],'gravação sem mudança');
});

test('documento corrigido ou apagado na mesma gravação libera as outras mudanças',()=>{
 const antes=ficha();
 for(const cpf of ['123.456.789-09','12.345.678/0001-95','',null]){
  const depois=com(com(antes,'requerente.cpf',cpf),'situacao','Inativo');
  assert.deepEqual(validarRegistro('processos',depois,antes),[],String(cpf));
 }
 // Trocado por outro valor fora da regra: só a regra do documento novo, uma vez.
 const [p,...resto]=validarRegistro('processos',com(com(antes,'requerente.cpf','1234'),'requerente.nome','Outro'),antes);
 assert.equal(resto.length,0);
 assert.match(p.mensagem,/^CPF do requerente: o CPF precisa ter 11 dígitos/);
});

test('pessoa jurídica: o CNPJ gravado é o documento conferido',()=>{
 const antes=ficha({tipoPessoa:'juridica',cpf:'',cnpj:'12.345.678/0001'});
 const [p]=validarRegistro('processos',com(antes,'requerente.nome','Empresa Fictícia'),antes);
 assert.deepEqual([p.campo,p.regra],['requerente.cnpj','fin_receb_clientes_cpf_cnpj_tamanho_check']);
 assert.match(p.mensagem,/^CNPJ do requerente: o CNPJ gravado deste cliente não tem 14 dígitos/);
 assert.doesNotMatch(p.mensagem,/Tipo de pessoa/);
 assert.deepEqual(validarRegistro('processos',com(antes,'requerente.cnpj','12.345.678/0001-95'),antes),[]);
});

test('troca de tipo de pessoa sem o documento novo mantém o antigo gravado: continua recusado',()=>{
 const antes=ficha();
 const depois=com(com(com(antes,'requerente.tipoPessoa','juridica'),'requerente.cnpj',''),'requerente.nome','Empresa Fictícia');
 assert.deepEqual(validarRegistro('processos',depois,antes).map(p=>[p.campo,p.regra]),[['requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check']]);
 // Com o CNPJ novo válido, a coluna recebe o CNPJ e a gravação passa.
 assert.deepEqual(validarRegistro('processos',com(depois,'requerente.cnpj','12.345.678/0001-95'),antes),[]);
});

test('documento gravado dentro da regra, vazio, ou cliente novo: esta regra não se aplica',()=>{
 for(const cpf of ['','123.456.789-09','12.345.678/0001-95']){
  const antes=ficha({cpf});
  assert.deepEqual(validarRegistro('processos',com(antes,'situacao','Inativo'),antes),[],cpf);
 }
 assert.deepEqual(validarRegistro('processos',ficha({cpf:''}),null),[],'cliente novo sem documento');
});

test('aviso da ficha: aponta o documento, diz o tamanho e como corrigir, sem repetir o número',()=>{
 assert.equal(avisoDocumentoGravado(ficha({cpf:''})),null);
 assert.equal(avisoDocumentoGravado(ficha({cpf:'529.982.247-25'})),null);
 assert.equal(avisoDocumentoGravado({}),null);
 const a=avisoDocumentoGravado(ficha());
 assert.equal(a.campo,'requerente.cpf');
 assert.match(a.mensagem,/^O CPF gravado deste cliente tem 9 dígitos, e o banco só aceita CPF com 11 ou CNPJ com 14\. Até ele ser corrigido, não dá para salvar mudanças de nome, código, remessa, situação ou condições de venda deste cliente\. Corrija o CPF na aba Cadastro/);
 assert.doesNotMatch(a.mensagem,/123/);
 const pj=avisoDocumentoGravado(ficha({tipoPessoa:'juridica',cnpj:'1'}));
 assert.equal(pj.campo,'requerente.cnpj');assert.match(pj.mensagem,/^O CNPJ gravado deste cliente tem 1 dígito,/);
 // Com o gatilho aplicado, o banco só confere o documento quando ele muda: o aviso não promete bloqueio.
 const depoisDoSql=avisoDocumentoGravado(ficha(),{bancoConfereSempre:false});
 assert.doesNotMatch(depoisDoSql.mensagem,/não dá para salvar/);
 assert.match(depoisDoSql.mensagem,/Corrija o CPF na aba Cadastro ou, se não tiver o documento certo, peça ao Financeiro\.$/);
});

test('na fila: a gravação recusada não cria pendência e não toca o que já estava guardado',async()=>{
 const guardado={id:'p1',estado:'bloqueado_validacao',original:{modulo:'clientes',intencao:{edicoes:[]}}};
 const copia=structuredClone(guardado),itens=[guardado];
 const fila={itens,enfileirar:async p=>{itens.push(p);return p;},listar:async()=>itens,fechar:()=>{}};
 const d=criarDiarioCompartilhado({conta:'fixture',ativo:()=>true,atualizou:()=>{},fila});
 try{
  await d.atualizar();
  const antes={processos:[ficha()]};
  let erro;
  try{d.adicionar(antes,{processos:[com(ficha(),'situacao','Inativo')]},{}, {validar:true});}catch(e){erro=e;}
  assert.equal(erro?.code,'VALIDACAO_LOCAL');
  assert.deepEqual(erro.problemas.map(p=>[p.colecao,p.id,p.campo]),[['processos','c1','requerente.cpf']]);
  await d.esperar();
  assert.equal(itens.length,1,'nenhuma pendência nova');
  assert.deepEqual(itens[0],copia,'a pendência já guardada não mudou');
  // Mudança que não grava na linha do cliente segue para a fila normalmente.
  await d.adicionar(antes,{processos:[com(ficha(),'endereco.logradouro','Rua B')]},{}, {validar:true});
  assert.equal(itens.length,2);
 }finally{d.fechar();}
});

test('mover de município (RPC fora da fila): documento antigo fora da regra recusa na tela e a recusa do banco é traduzida',async()=>{
 const {erroMovimentoMunicipio,erroDocumentoMunicipio,mensagemFalhaMunicipio,criarApiMoverMunicipio}=await import('../src/mover-municipio.js');
 const {PGlite}=await import('@electric-sql/pglite');
 const {readFile}=await import('node:fs/promises');
 const id='00000000-0000-4000-8000-000000000001';
 const p={...ficha(),id,financeiroRef:id};
 const usuario={id:'u',nome:'Diretora',setor:'diretoria',ativo:true};
 const remessa={id:'00000000-0000-4000-8000-0000000000b2',municipioId:'m2',numero:1};
 const motivo='Cadastrado no município errado';
 const erro=erroMovimentoMunicipio({usuario,cliente:p,remessa,motivo,exigirVinculo:true});
 assert.match(erro,/^CPF do requerente: o CPF gravado deste cliente não tem 11 dígitos.*Corrija o CPF na aba Cadastro/);
 assert.equal(erroDocumentoMunicipio(p),erro);
 // Documento dentro da regra ou vazio: nada muda.
 for(const cpf of ['529.982.247-25',''])
  assert.equal(erroMovimentoMunicipio({usuario,cliente:{...p,requerente:{...p.requerente,cpf}},remessa,motivo,exigirVinculo:true}),'',cpf);
 // Se o banco recusar mesmo assim (ficha desatualizada), o modal não mostra o texto cru da CHECK.
 const db=new PGlite();
 try{
  await db.exec(`create table public.fin_receb_clientes(id uuid primary key,nome text,codigo text,municipio_id uuid,remessa_id uuid,cpf_cnpj text,ativo boolean default true);
   insert into fin_receb_clientes values('${id}','Cliente Fictício','ABC01_001',null,null,'123.456.789',true);`);
  await db.exec(await readFile(new URL('../supabase/migrations/20261130011625_clientes_cpf_cnpj_tamanho.sql',import.meta.url),'utf8'));
  let banco;
  try{await db.query(`update public.fin_receb_clientes set remessa_id='${remessa.id}', codigo='XYZ01_001' where id='${id}'`);}catch(e){banco=e;}
  assert.equal(banco?.code,'23514');
  const api=criarApiMoverMunicipio(async()=>{throw Object.assign(new Error(banco.message),{status:400,code:banco.code});});
  let falha;try{await api({cliente:p,remessaId:remessa.id,motivo});}catch(e){falha=e;}
  const texto=mensagemFalhaMunicipio(falha,p);
  assert.doesNotMatch(texto,/violates check constraint/);
  assert.match(texto,/^CPF do requerente: .*Corrija o CPF na aba Cadastro.* Nada foi alterado\.$/);
  // Outras falhas continuam com a mensagem de sempre.
  assert.equal(mensagemFalhaMunicipio(new Error('Outra falha'),p),'Outra falha');
 }finally{await db.close();}
});

test('pendência recusada que mudou a linha: voltar o campo ao valor do servidor passa; mudar outro campo continua recusado',async()=>{
 const {comporEdicoes}=await import('../src/composicao-intencoes.js');
 const servidor=ficha({nome:'Nome Antigo'});
 const recusada=com(servidor,'requerente.nome','Nome Novo');// o que a tela mostra (pendência bloqueada aplicada)
 const contexto={registroServidor:(colecao,id)=>colecao==='processos'&&id===servidor.id?servidor:null};
 const desfazer=structuredClone(servidor);
 assert.deepEqual(validarRegistro('processos',desfazer,recusada,contexto),[]);
 // A composição com a recusa não deixa nada a gravar.
 const e=(a,d)=>({colecao:'processos',id:servidor.id,antes:{existe:true,valor:a},depois:{existe:true,valor:d}});
 assert.deepEqual(comporEdicoes([[e(servidor,recusada)],[e(recusada,desfazer)]]),[]);
 // Mudar outro campo da linha, diferente do servidor: recusado.
 assert.deepEqual(validarRegistro('processos',com(recusada,'situacao','Inativo'),recusada,contexto).map(p=>p.regra),['fin_receb_clientes_cpf_cnpj_tamanho_check']);
 // Sem o registro do servidor (cliente novo ainda não lido, preparação), vale o antes local.
 assert.equal(validarRegistro('processos',desfazer,recusada,{registroServidor:()=>null}).length,1);
 assert.equal(validarRegistro('processos',desfazer,recusada).length,1);
});

test('a tela passa à validação o registro lido do servidor',async()=>{
 const {readFile}=await import('node:fs/promises');
 const fonte=await readFile(new URL('../src/use-dados-compartilhados.js',import.meta.url),'utf8');
 assert.match(fonte,/contexto:\{fichaSemVinculo:[^}]*\),registroServidor:\(colecao,id\)=>\(server\.current\?\.db\?\.\[colecao\]\|\|\[\]\)\.find\(r=>r\?\.id===id\)\|\|null\}/);
});
