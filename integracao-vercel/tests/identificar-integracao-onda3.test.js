import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import handler from '../api/identificar-integracao.js';

// Dados fictícios. Nenhum teste usa a rede: o banco é simulado pelo fetch ou pelo PGlite.
const CLIENTES=[{id:1,nome:'Maria Fictícia Souza',codigo:'A_001',cpf_cnpj:'529.982.247-25',municipio_id:10},{id:2,nome:'João Fictício Lima',codigo:'A_002',cpf_cnpj:'11222333000181',municipio_id:10}];
async function chamar(body,{rpc}){
 const env=['CRM_INTEGRACAO_SUPABASE_URL','CRM_INTEGRACAO_SERVICE_ROLE_KEY','INTEGRACAO_AGENT_READ_SECRET'],antes=Object.fromEntries(env.map(k=>[k,process.env[k]])),fetchAntes=globalThis.fetch;
 Object.assign(process.env,{CRM_INTEGRACAO_SUPABASE_URL:'https://crm.example.invalid',CRM_INTEGRACAO_SERVICE_ROLE_KEY:'chave-ficticia',INTEGRACAO_AGENT_READ_SECRET:'segredo-ficticio'});
 const pedidos=[];
 globalThis.fetch=async(url,options={})=>{const caminho=String(url).replace('https://crm.example.invalid/rest/v1/','');pedidos.push(caminho);
  if(caminho.startsWith('integracao_crm_conversas'))return Response.json([{id:'c1',identidade_confirmada:false}]);
  if(caminho.startsWith('rpc/integracao_identificar_cliente_documento'))return rpc(JSON.parse(options.body));
  if(caminho.startsWith('fin_receb_clientes'))return Response.json(CLIENTES);
  if(caminho.startsWith('fin_receb_municipios'))return Response.json([{id:10,nome:'Cidade Fictícia'}]);
  throw new Error('rota inesperada '+caminho);};
 const res={status(c){this.code=c;return this},json(d){this.data=d;return this},setHeader(){}};
 try{await handler({method:'POST',headers:{authorization:'Bearer segredo-ficticio'},body:{conversation_id:'123',...body}},res);}
 finally{globalThis.fetch=fetchAntes;for(const [k,v] of Object.entries(antes)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
 return {res,pedidos};
}

test('IA-C11: com CPF a rota usa a busca no banco e não lê a base inteira',async()=>{
 let recebido;
 const {res,pedidos}=await chamar({documento:'529.982.247-25'},{rpc:b=>{recebido=b;return Response.json([CLIENTES[0]]);}});
 assert.deepEqual(recebido,{p_documento:'52998224725'});
 assert.equal(pedidos.some(p=>p.startsWith('fin_receb_clientes')),false);
 assert.equal(res.code,200);assert.equal(res.data.acao,'confirmar_com_cliente_e_revisar_vinculo');
 assert.deepEqual(res.data.candidatos,[{referencia:1,municipio:'Cidade Fictícia',cidade_confere:false}]);
 assert.ok(!JSON.stringify(res.data).includes('Maria'));
});

test('IA-C11: sem a função no banco (ou com falha) a rota volta à leitura paginada, com o mesmo resultado',async()=>{
 const {res,pedidos}=await chamar({documento:'52998224725'},{rpc:()=>Response.json({code:'PGRST202'},{status:404})});
 assert.ok(pedidos.some(p=>p.startsWith('fin_receb_clientes?')));
 assert.deepEqual(res.data.candidatos,[{referencia:1,municipio:'Cidade Fictícia',cidade_confere:false}]);
 // Busca por nome continua como antes e não chama a função de documento.
 const nome=await chamar({nome:'Joao Ficticio Lima',cidade:'Cidade Fictícia'},{rpc:()=>{throw new Error('não deveria chamar');}});
 assert.equal(nome.pedidos.some(p=>p.startsWith('rpc/')),false);
 assert.deepEqual(nome.res.data.candidatos,[{referencia:2,municipio:'Cidade Fictícia',cidade_confere:true}]);
});

test('IA-C11: função preparada compara só os dígitos, devolve só identidade e é exclusiva do servidor',async()=>{
 const sql=p=>readFile(new URL('../supabase/operacoes/pente-fino-onda3/'+p,import.meta.url),'utf8');
 const pg=new PGlite();
 try{
  await pg.exec(`create role anon; create role authenticated; create role service_role;
   create table public.fin_receb_clientes(id int primary key,nome text,codigo text,cpf_cnpj text,municipio_id int,valor_global numeric);
   insert into public.fin_receb_clientes values (1,'Maria Fictícia','A_001','529.982.247-25',10,1000),(2,'Outra Fictícia','A_002','52998224725',11,2000),(3,'Sem documento','A_003',null,10,0),(4,'CNPJ Fictício','A_004','11.222.333/0001-81',10,0);
   grant select on public.fin_receb_clientes to service_role,authenticated;`);
  const aplicar=await sql('../../migrations/20261130090339_identificar_cliente_documento.sql');
  await pg.exec(aplicar);await pg.exec(aplicar); // idempotente
  const buscar=async d=>(await pg.query('select public.integracao_identificar_cliente_documento($1) r',[d])).rows[0].r;
  await pg.exec('set role service_role');
  assert.deepEqual((await buscar('529 982 247-25')).map(c=>c.id),[1,2]);
  assert.deepEqual(Object.keys((await buscar('52998224725'))[0]).sort(),['codigo','cpf_cnpj','id','municipio_id','nome']);
  assert.deepEqual((await buscar('11222333000181')).map(c=>c.id),[4]);
  assert.deepEqual(await buscar(''),[]);assert.deepEqual(await buscar(null),[]);assert.deepEqual(await buscar('abc'),[]);
  await pg.exec('reset role; set role authenticated');
  await assert.rejects(buscar('52998224725'),e=>e.code==='42501');
  await pg.exec('reset role');
  assert.equal((await pg.query("select count(*)::int n from pg_indexes where indexname='fin_receb_clientes_cpf_cnpj_digitos_idx'")).rows[0].n,1);
  await pg.exec(await sql('identificar_cliente_documento-reversao.sql'));
  assert.equal((await pg.query("select count(*)::int n from pg_proc where proname='integracao_identificar_cliente_documento'")).rows[0].n,0);
  assert.equal((await pg.query("select count(*)::int n from pg_indexes where indexname='fin_receb_clientes_cpf_cnpj_digitos_idx'")).rows[0].n,0);
  assert.equal((await pg.query('select count(*)::int n from public.fin_receb_clientes')).rows[0].n,4);
 }finally{await pg.close();}
});
