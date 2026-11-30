import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {podeMoverMunicipio,destinosMunicipio,erroMovimentoMunicipio,moverClienteDeMunicipio,revisaoMunicipioPendente,marcarRevisaoMunicipio,criarApiMoverMunicipio,ERRO_FUNCAO_AUSENTE_MUNICIPIO,ERRO_SEM_VINCULO_MUNICIPIO} from '../src/mover-municipio.js';
import {declaracoes} from './helpers/fonte-src.mjs';

const diretor={id:'erp_d',nome:'Diretora',setor:'diretoria',ativo:true};
const base=()=>({
 municipios:[{id:'m1',nome:'Guaratuba',prefixo:'GUA'},{id:'m2',nome:'Itapoá',prefixo:'ITA'},{id:'m3',nome:'Barra Velha',prefixo:'BVE'}],
 remessas:[{id:'r1',municipioId:'m1',numero:1},{id:'r2',municipioId:'m2',numero:2},{id:'r3',municipioId:'m2',numero:1},{id:'r4',municipioId:'m3',numero:1}],
 processos:[
  {id:'a',codigo:'GUA01_001',municipioId:'m1',remessaId:'r1',nucleoId:'n1',extras:{outro:true}},
  {id:'b',codigo:'ITA02_001',municipioId:'m2',remessaId:'r2',nucleoId:''},
  {id:'c',codigo:'ITA02_002',municipioId:'m2',remessaId:'r2',nucleoId:''},
  {id:'d',codigo:'ITA02_003',municipioId:'m9',remessaId:'rx',nucleoId:''},
 ],
});
const montar=(db,remessaId)=>n=>{const r=db.remessas.find(x=>x.id===remessaId);const m=db.municipios.find(x=>x.id===r.municipioId);return `${m.prefixo}${String(r.numero).padStart(2,'0')}_${String(n).padStart(3,'0')}`;};

test('EDI-C9: só a Diretoria com perfil ativo move cliente de município',()=>{
 assert.equal(podeMoverMunicipio(diretor),true);
 assert.equal(podeMoverMunicipio({...diretor,ativo:false}),false);
 assert.equal(podeMoverMunicipio({setor:'comercial',ativo:true}),false);
 assert.equal(podeMoverMunicipio(null),false);
});

test('EDI-C9: destinos são as remessas dos outros municípios, por município',()=>{
 const g=destinosMunicipio(base(),base().processos[0]);
 assert.deepEqual(g.map(x=>[x.nome,x.remessas.map(r=>r.id)]),[['Barra Velha',['r4']],['Itapoá',['r3','r2']]]);
});

test('EDI-C9: exige destino de outro município, motivo e ficha sem alteração pendente',()=>{
 const db=base(),cliente=db.processos[0];
 assert.match(erroMovimentoMunicipio({usuario:{setor:'comercial'},cliente,remessa:db.remessas[1],motivo:'cadastro errado'}),/Diretoria/);
 assert.match(erroMovimentoMunicipio({usuario:diretor,cliente:{...cliente,_resumo:true},remessa:db.remessas[1],motivo:'cadastro errado'}),/carregue a ficha/);
 assert.match(erroMovimentoMunicipio({usuario:diretor,cliente,remessa:db.remessas[1],motivo:'cadastro errado',rascunhoAberto:true}),/Salve ou descarte/);
 assert.match(erroMovimentoMunicipio({usuario:diretor,cliente,remessa:null,motivo:'cadastro errado'}),/remessa de destino/);
 assert.match(erroMovimentoMunicipio({usuario:diretor,cliente,remessa:db.remessas[0],motivo:'cadastro errado'}),/mesmo município/);
 assert.match(erroMovimentoMunicipio({usuario:diretor,cliente,remessa:db.remessas[1],motivo:'  curto   '}),/mínimo de 10/);
 assert.equal(erroMovimentoMunicipio({usuario:diretor,cliente,remessa:db.remessas[1],motivo:'cadastro no município errado'}),'');
});

test('EDI-C9: código novo na sequência da remessa de destino, antigo no histórico, núcleo desvinculado e revisão pendente',()=>{
 const db=base();
 const r=moverClienteDeMunicipio(db,{clienteId:'a',remessaId:'r2',motivo:' Cadastrado em Guaratuba por engano ',usuario:diretor,data:'2026-12-01T10:00:00.000Z',codigoAtual:'GUA01_001',montarCodigo:montar(db,'r2')});
 // ITA02_003 já pertence a outro cliente (outra remessa): segue para o próximo livre.
 assert.deepEqual(r,{codigo:'ITA02_004',codigoAnterior:'GUA01_001',numeroCliente:4});
 const a=db.processos[0];
 assert.deepEqual([a.municipioId,a.remessaId,a.nucleoId,a.codigo,a.numeroCliente],['m2','r2','','ITA02_004',4]);
 assert.equal(a.extras.outro,true);
 assert.deepEqual(a.extras.mudancasMunicipio,[{data:'2026-12-01T10:00:00.000Z',por:'Diretora',porId:'erp_d',motivo:'Cadastrado em Guaratuba por engano',codigoAnterior:'GUA01_001',codigoNovo:'ITA02_004',municipioAnterior:'m1',municipioNovo:'m2',remessaAnterior:'r1',remessaNova:'r2',nucleoAnterior:'n1'}]);
 assert.deepEqual(a.extras.revisaoMudancaMunicipio,{pendente:true,desde:'2026-12-01T10:00:00.000Z',codigoAnterior:'GUA01_001',codigoNovo:'ITA02_004',areas:{financeiro:null,crm:null,documental:null}});
 assert.throws(()=>moverClienteDeMunicipio(db,{clienteId:'a',remessaId:'r4',motivo:'outro engano qualquer',usuario:diretor,codigoAtual:'GUA01_001',montarCodigo:montar(db,'r4')}),/código deste cliente mudou/);
 // Segunda mudança acumula no histórico.
 moverClienteDeMunicipio(db,{clienteId:'a',remessaId:'r4',motivo:'outro engano qualquer',usuario:diretor,montarCodigo:montar(db,'r4')});
 assert.equal(a.codigo,'BVE01_001');
 assert.deepEqual(a.extras.mudancasMunicipio.map(h=>h.codigoAnterior),['GUA01_001','ITA02_004']);
});

test('EDI-C9: revisão de Financeiro, CRM e Documental some quando as três estão marcadas',()=>{
 const db=base();
 moverClienteDeMunicipio(db,{clienteId:'a',remessaId:'r3',motivo:'cadastrado no lugar errado',usuario:diretor,montarCodigo:montar(db,'r3')});
 const a=db.processos[0];
 assert.deepEqual(revisaoMunicipioPendente(a).faltando.map(([k])=>k),['financeiro','crm','documental']);
 marcarRevisaoMunicipio(a,'crm',{id:'erp_c',nome:'Comercial'},'2026-12-02T00:00:00.000Z');
 assert.deepEqual(a.extras.revisaoMudancaMunicipio.areas.crm,{por:'Comercial',porId:'erp_c',em:'2026-12-02T00:00:00.000Z'});
 assert.deepEqual(revisaoMunicipioPendente(a).faltando.map(([k])=>k),['financeiro','documental']);
 assert.throws(()=>marcarRevisaoMunicipio(a,'juridico',diretor),/inválida/);
 marcarRevisaoMunicipio(a,'financeiro',diretor);marcarRevisaoMunicipio(a,'documental',diretor);
 assert.equal(a.extras.revisaoMudancaMunicipio.pendente,false);
 assert.equal(revisaoMunicipioPendente(a),null);
 assert.throws(()=>marcarRevisaoMunicipio(a,'crm',diretor),/Não há revisão pendente/);
 assert.equal(revisaoMunicipioPendente(db.processos[1]),null);
});

const UUID_CLIENTE='10000000-0000-4000-8000-000000000301';
test('EDI-C9: o app chama a função do banco e explica quando ela ainda não foi aplicada',async()=>{
 const chamadas=[];
 const api=criarApiMoverMunicipio(async(path,opcoes)=>{chamadas.push([path,JSON.parse(opcoes.body)]);return {codigo:'ITA02_004',codigo_anterior:'GUA01_001',remessa_id:'r2'};});
 assert.equal((await api({cliente:{id:'local',financeiroRef:'fin',codigo:'GUA01_001'},remessaId:'r2',motivo:'  motivo informado  '})).codigo,'ITA02_004');
 assert.deepEqual(chamadas,[['rpc/integracao_mover_cliente_municipio',{p_cliente:'fin',p_remessa:'r2',p_motivo:'motivo informado',p_codigo_atual:'GUA01_001'}]]);
 const ausente=criarApiMoverMunicipio(async()=>{throw Object.assign(new Error('Could not find the function public.integracao_mover_cliente_municipio'),{code:'PGRST202',status:404});});
 await assert.rejects(ausente({cliente:{id:UUID_CLIENTE,codigo:'A'},remessaId:'r2',motivo:'motivo informado'}),e=>e.message===ERRO_FUNCAO_AUSENTE_MUNICIPIO);
 const recusa=criarApiMoverMunicipio(async()=>{throw Object.assign(new Error('Somente a Diretoria pode mover cliente para outro município.'),{code:'42501',status:403});});
 await assert.rejects(recusa({cliente:{id:UUID_CLIENTE,codigo:'A'},remessaId:'r2',motivo:'motivo informado'}),/Somente a Diretoria/);
 const vazia=criarApiMoverMunicipio(async()=>null);
 await assert.rejects(vazia({cliente:{id:UUID_CLIENTE,codigo:'A'},remessaId:'r2',motivo:'motivo informado'}),/não confirmou/);
});

test('EDI-C9: a ficha mostra a ação só para a Diretoria e o aviso de revisão',async()=>{
 const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
 assert.match(ficha,/podeMoverMunicipio\(usuario\) && <button[^\n]*?setModal\(\{ tipo: "municipio" \}\)/);
 assert.match(ficha,/<ModalMoverMunicipio [^>]*rascunhoAberto=\{sujo \|\| !!tentativaCadastro\.current\}/);
 assert.match(ficha,/<AvisoRevisaoMunicipio p=\{p\}/);
 assert.match(ficha,/recarregar\?\.\(\{ force: true, fichas: \[p\.id\] \}\)/);
 assert.match(ficha,/AMBIENTE\.DEMO \? mutar : mutar\.confirmado\)\(\(d\) => \{ const q = d\.processos\.find\(\(x\) => x\.id === p\.id\); if \(!q\) throw new Error\("Este cadastro está indisponível\. Reabra a ficha\."\); marcarRevisaoMunicipio/);
});

test('EDI-C9: ficha sem vínculo no Financeiro não chama o banco e explica o motivo',async()=>{
 const db=base(),cliente=db.processos[0];
 const semVinculo={...cliente,id:'p_local'};
 // A tela (fora da demonstração) bloqueia com a mensagem; a demonstração continua movendo a ficha local.
 assert.equal(erroMovimentoMunicipio({usuario:diretor,cliente:semVinculo,remessa:db.remessas[1],motivo:'cadastro no município errado',exigirVinculo:true}),ERRO_SEM_VINCULO_MUNICIPIO);
 assert.equal(erroMovimentoMunicipio({usuario:diretor,cliente:semVinculo,remessa:db.remessas[1],motivo:'cadastro no município errado'}),'');
 assert.equal(erroMovimentoMunicipio({usuario:diretor,cliente:{...cliente,id:'p_local',financeiroRef:UUID_CLIENTE},remessa:db.remessas[1],motivo:'cadastro no município errado',exigirVinculo:true}),'');
 assert.equal(erroMovimentoMunicipio({usuario:diretor,cliente:{...cliente,id:UUID_CLIENTE},remessa:db.remessas[1],motivo:'cadastro no município errado',exigirVinculo:true}),'');
 const chamadas=[];
 const api=criarApiMoverMunicipio(async(...a)=>{chamadas.push(a);return {codigo:'X',remessa_id:'r2'};});
 await assert.rejects(api({cliente:semVinculo,remessaId:'r2',motivo:'motivo informado'}),e=>e.message===ERRO_SEM_VINCULO_MUNICIPIO);
 assert.equal(chamadas.length,0,'nada enviado ao banco');
 // Se o banco ainda recusar o identificador (22P02), a mensagem técnica não chega à tela.
 const invalido=criarApiMoverMunicipio(async()=>{throw Object.assign(new Error('invalid input syntax for type uuid: "p_local"'),{code:'22P02',status:400});});
 await assert.rejects(invalido({cliente:{id:'p_local',financeiroRef:'nao-uuid',codigo:'A'},remessaId:'r2',motivo:'motivo informado'}),e=>e.message===ERRO_SEM_VINCULO_MUNICIPIO&&e.code==='22P02');
 const modal=await readFile(new URL('../src/MoverMunicipio.jsx',import.meta.url),'utf8');
 assert.match(modal,/erroMovimentoMunicipio\(\{ usuario, cliente: p, remessa, motivo, rascunhoAberto, exigirVinculo: !demo \}\)/);
 assert.match(modal,/invalido === ERRO_SEM_VINCULO_MUNICIPIO && <p role="alert"[^>]*>\{ERRO_SEM_VINCULO_MUNICIPIO\}<\/p>/);
});
