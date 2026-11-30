import test from 'node:test';
import assert from 'node:assert/strict';
import { erroCodigoMorador, resolverCodigoMorador, numeroDoCodigoMorador, proximoNumeroMorador } from '../src/codigo-morador.js';
const atual = {id:'a',codigo:'ITA01_212',remessaId:'r1',numeroCliente:212};
const processos = [atual,{id:'b',codigo:'ITA01_213'}];
const resolver = rascunho => resolverCodigoMorador({atual,rascunho,processos,codigoAutomatico:'ITA02_010',numeroAutomatico:10});
test('edita e normaliza código sem modificar registros ou identidade do morador',()=>{
 const antes = JSON.stringify(processos);
 assert.deepEqual(resolver({...atual,codigo:' ita01_215 '}),{codigo:'ITA01_215',numeroCliente:215});
 assert.equal(JSON.stringify(processos),antes);
});
test('duplicado, vazio e inválido não podem ser salvos; próprio código é permitido',()=>{
 assert.equal(erroCodigoMorador(atual.codigo,processos,atual.id),'');
 for(const codigo of ['ita01_213','','A B','X'.repeat(65)]) assert.throws(()=>resolver({...atual,codigo}));
});
test('edição de outros campos preserva códigos legados e não renumera',()=>{
 assert.equal(resolver({...atual,requerente:{nome:'Nome corrigido'}}),null);
});
test('trocar remessa preserva código e sequência, salvo código explicitamente editado',()=>{
 assert.equal(resolver({...atual,remessaId:'r2'}),null);
 assert.deepEqual(resolver({...atual,remessaId:'r2',codigo:'ITA02_030'}),{codigo:'ITA02_030',numeroCliente:30});
});

test('vinculação preserva código legado mesmo se o candidato automático estiver ocupado',()=>{
 const original=structuredClone(atual);
 assert.equal(resolverCodigoMorador({atual,rascunho:{...atual,nucleoId:'n2',remessaId:'r2'},processos,codigoAutomatico:'ITA01_213',numeroAutomatico:213}),null);
 assert.deepEqual(atual,original);
});

test('identidade normalizada e referência canônica não são falsos duplicados',()=>{
 assert.equal(erroCodigoMorador('A01_001',[{id:' ABC ',codigo:'A01_001'}],'abc'),'');
 assert.equal(erroCodigoMorador('A01_001',[{id:'alias',financeiroRef:'UUID-A',codigo:'A01_001'}],{id:'uuid-a'}),'');
 assert.match(erroCodigoMorador('A01_001',[{id:'uuid-b',codigo:'A01_001'}],{id:'uuid-a'}),/outro morador/);
});

test('sufixos acima do inteiro seguro permanecem distintos na edição, releitura e sequência',()=>{
 const a=resolver({...atual,codigo:'ITA01_9007199254740992'});
 const b=resolver({...atual,codigo:'ITA01_9007199254740993'});
 assert.equal(a.numeroCliente,'9007199254740992');
 assert.equal(b.numeroCliente,'9007199254740993');
 assert.equal(numeroDoCodigoMorador(b.codigo),b.numeroCliente);
 assert.equal(proximoNumeroMorador([{remessaId:'r1',...a},{remessaId:'r1',...b}], 'r1'),'9007199254740994');
 assert.equal(proximoNumeroMorador([{remessaId:'r1',...b,numeroCliente:9007199254740992}], 'r1'),'9007199254740994');
 assert.equal(proximoNumeroMorador([atual,{remessaId:'fora',...b}],'r1'),213);
 assert.equal(numeroDoCodigoMorador('ITA01_007'),7);
});

test('BD-C3: consulta no servidor só pelo código digitado, comparando como o banco (maiúsculas e espaços)',async()=>{
 const {consultarCodigoNoServidor,outrosComCodigo,mensagemCodigoRepetido}=await import('../src/codigo-morador.js');
 const chamadas=[];
 const lerTabela=async(tabela,campos,filtro)=>{chamadas.push([tabela,campos,filtro]);return [
  {id:'c1',codigo:'ita01_300 ',municipio_id:'m1',remessa_id:'r1'},{id:'c2',codigo:'ITA01X300',municipio_id:'m1',remessa_id:'r1'},{id:'c3',codigo:'ITA01_300',municipio_id:'m2',remessa_id:'r9'}];};
 const r=await consultarCodigoNoServidor(' ita01_300 ',lerTabela);
 assert.deepEqual(chamadas,[['fin_receb_clientes','id,codigo,municipio_id,remessa_id','&codigo=ilike.ITA01_300']],'sem CPF, sem nome, sem baixar a lista');
 assert.deepEqual(r.map(x=>x.id),['c1','c3'],'o curinga do ilike (_) não vira repetido');
 assert.deepEqual(await consultarCodigoNoServidor('A B',lerTabela),[]);assert.equal(chamadas.length,1,'código inválido nem consulta');
 const outros=outrosComCodigo(r,{id:'p3',financeiroRef:'c3'},'ITA01_300','m2');
 assert.deepEqual(outros.map(x=>x.id),['c1'],'o próprio cliente não conta');
 assert.deepEqual(outrosComCodigo(r,{id:'novo'},'ITA01_300','m2').map(x=>x.id),['c3','c1'],'mesmo município primeiro');
 assert.equal(mensagemCodigoRepetido(outros,'m2',()=>'Itapema'),'O código ITA01_300 já é usado por outro cliente em Itapema. Escolha outro código.');
 assert.equal(mensagemCodigoRepetido([],'m2'),'');
});
