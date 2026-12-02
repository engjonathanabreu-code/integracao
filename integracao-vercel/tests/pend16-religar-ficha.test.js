// PEND-16 (D10): regras da tela da Diretoria que religa a ficha ao cliente do Financeiro
// e a chamada às funções do banco. Dados fictícios.
import assert from 'node:assert/strict';
import test from 'node:test';
import {podeReligarFicha,erroReligacao,clientesSemFicha,criarApiReligarFicha,ERRO_FUNCAO_AUSENTE_RELIGAR,MOTIVOS_SEM_VINCULO} from '../src/religar-ficha.js';

const diretor={id:'erp_d',nome:'Diretora',setor:'diretoria',ativo:true};
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ficha={registro_id:'f1',motivo:'sem_referencia',codigo:'GUA01_001'};

test('só a Diretoria ativa religa; ficha, cliente e motivo de 10 caracteres são obrigatórios',()=>{
 assert.equal(podeReligarFicha(diretor),true);
 assert.equal(podeReligarFicha({...diretor,ativo:false}),false);
 assert.equal(podeReligarFicha({setor:'comercial',ativo:true}),false);
 const ok={usuario:diretor,ficha,clienteId:U(1),motivo:'Ficha sem cliente'};
 assert.equal(erroReligacao(ok),'');
 assert.match(erroReligacao({...ok,usuario:{setor:'comercial'}}),/Somente a Diretoria/);
 assert.match(erroReligacao({...ok,ficha:null}),/Escolha a ficha/);
 assert.match(erroReligacao({...ok,clienteId:'abc'}),/Escolha o cliente/);
 assert.match(erroReligacao({...ok,motivo:'   curto   '}),/mínimo de 10/);
 for(const m of ['sem_referencia','cliente_inexistente','referencia_duplicada'])assert.ok(MOTIVOS_SEM_VINCULO[m].length>20,m);
});

test('a escolha mostra só clientes sem ficha, pelo código ou pelo nome, sem acento',()=>{
 const indice={clientes:[{id:U(1),codigo:'GUA01_001',nome:'Ana'},{id:U(2),codigo:'GUA01_002',nome:'José'},{id:U(3),codigo:'GUA01_003',nome:'Bia'},{id:U(4),codigo:'GUA01_004',nome:'Caio'}],
  complementos:[{registro_id:'x',referencia_id:U(3)},{registro_id:U(4),referencia_id:null}]};
 assert.deepEqual(clientesSemFicha(indice,'gua01').map(c=>c.id),[U(1),U(2)]);
 assert.deepEqual(clientesSemFicha(indice,'jose').map(c=>c.id),[U(2)]);
 assert.deepEqual(clientesSemFicha(indice,'g'),[],'termo curto demais');
 assert.deepEqual(clientesSemFicha(null,'gua'),[]);
});

test('API: chama as duas funções com os parâmetros do banco e confere a resposta',async()=>{
 const chamadas=[];
 const api=criarApiReligarFicha(async(caminho,op)=>{chamadas.push([caminho,JSON.parse(op.body)]);
  return caminho.endsWith('fichas_sem_vinculo')?[ficha]:{registro_id:'f1',cliente_id:U(1),codigo:'GUA01_001'};});
 assert.deepEqual(await api.listar(),[ficha]);
 const r=await api.religar({registro:'f1',clienteId:U(1),motivo:'  Ficha sem cliente  '});
 assert.equal(r.codigo,'GUA01_001');
 assert.deepEqual(chamadas,[['rpc/integracao_fichas_sem_vinculo',{}],['rpc/integracao_religar_ficha',{p_registro:'f1',p_cliente:U(1),p_motivo:'Ficha sem cliente'}]]);
 const errada=criarApiReligarFicha(async()=>({registro_id:'outra',cliente_id:U(1)}));
 await assert.rejects(errada.religar({registro:'f1',clienteId:U(1),motivo:'Ficha sem cliente'}),/não confirmou/);
});

test('API: sem a função no banco, diz que depende da atualização e nada muda; outras recusas passam como vieram',async()=>{
 const ausente=criarApiReligarFicha(async()=>{throw Object.assign(new Error('Could not find the function public.integracao_religar_ficha'),{code:'PGRST202'});});
 await assert.rejects(ausente.listar(),e=>e.message===ERRO_FUNCAO_AUSENTE_RELIGAR);
 await assert.rejects(ausente.religar({registro:'f1',clienteId:U(1),motivo:'Ficha sem cliente'}),e=>e.message===ERRO_FUNCAO_AUSENTE_RELIGAR);
 const recusa=Object.assign(new Error('Este cliente do Financeiro já tem outra ficha.'),{code:'22023'});
 const outra=criarApiReligarFicha(async()=>{throw recusa;});
 await assert.rejects(outra.religar({registro:'f1',clienteId:U(1),motivo:'Ficha sem cliente'}),e=>e===recusa);
});
