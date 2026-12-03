// PEND-26: o relato e os descartes funcionam com o banco atual (sem a coluna
// `ambiente` e sem a tabela de descartes) e passam a usá-los quando existirem.
import test from 'node:test';
import assert from 'node:assert/strict';
import {criarRelatoDispositivo,REVER_SUPORTE_MS} from '../src/relato-dispositivo.js';
import {executarAvisos} from '../api/aparelhos-parados.js';
import handler from '../api/aparelhos-parados.js';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const erro=(code,status=400,message='x')=>Object.assign(Error(message),{code,status});
const corpo={usuario_id:id(1),instalacao_id:id(10),versao:'v1',resumo:[],ambiente:{plataforma:'android',navegador:'chrome'}};

test('PEND-26 relato: banco sem a coluna recebe o relato de sempre e o aparelho revê depois de 6 h',async()=>{
 let tempo=0,temColuna=false;const chamadas=[];
 const requisitar=async(path,o={})=>{const b=o.body?JSON.parse(o.body):null;chamadas.push({path,b});if(b&&'ambiente' in b&&!temColuna)throw erro('PGRST204');return null;};
 const r=criarRelatoDispositivo({requisitar,agora:()=>tempo});
 assert.deepEqual(await r.relatar(corpo),{ambiente:false});
 assert.deepEqual(chamadas.map(c=>Object.keys(c.b).sort()),[['ambiente','instalacao_id','resumo','usuario_id','versao'],['instalacao_id','resumo','usuario_id','versao']]);
 assert.equal(chamadas[0].path,'integracao_sincronizacao_dispositivos?on_conflict=usuario_id,instalacao_id');
 chamadas.length=0;tempo+=REVER_SUPORTE_MS-1;await r.relatar(corpo);assert.equal(chamadas.length,1,'não insiste antes de 6 h');assert.equal('ambiente' in chamadas[0].b,false);
 temColuna=true;chamadas.length=0;tempo+=2;assert.deepEqual(await r.relatar(corpo),{ambiente:true});assert.equal(chamadas.length,1);
 // Validador novo recusa o ambiente: reenvia sem ele, não perde o relato.
 const v=criarRelatoDispositivo({requisitar:async(p,o)=>{if('ambiente' in JSON.parse(o.body))throw erro('22023',400,'Ambiente inválido');}});
 assert.deepEqual(await v.relatar(corpo),{ambiente:false});
 // Outros erros não são engolidos.
 const x=criarRelatoDispositivo({requisitar:async()=>{throw erro('42501',403);}});
 await assert.rejects(x.relatar(corpo),{code:'42501'});
 // Sem ambiente coletado: corpo antigo, sem tentativa extra.
 const sem=[];await criarRelatoDispositivo({requisitar:async(p,o)=>{sem.push(JSON.parse(o.body));}}).relatar({...corpo,ambiente:null});
 assert.equal(sem.length,1);assert.equal('ambiente' in sem[0],false);
});

test('PEND-26 relato: leitura dos relatos cai para as colunas atuais; descartes ausentes escondem a opção',async()=>{
 const paths=[];
 const r=criarRelatoDispositivo({requisitar:async path=>{paths.push(path);if(path.includes(',ambiente'))throw erro('42703');if(path.startsWith('integracao_sincronizacao_descartes'))throw erro('PGRST205',404);return [{usuario_id:id(1)}];}});
 assert.deepEqual(await r.lerRelatos({conta:id(1)}),[{usuario_id:id(1)}]);
 assert.match(paths[0],/select=usuario_id,instalacao_id,versao,resumo,ultimo_contato,ambiente&usuario_id=eq\.00000000/);
 assert.match(paths[1],/select=usuario_id,instalacao_id,versao,resumo,ultimo_contato&usuario_id=eq\./);
 assert.deepEqual(await r.lerDescartes(),{disponivel:false,descartes:[]});
 paths.length=0;assert.deepEqual(await r.lerDescartes(),{disponivel:false,descartes:[]});assert.equal(paths.length,0,'não repete a consulta que já falhou');
 const ok=criarRelatoDispositivo({requisitar:async()=>[{usuario_id:id(1),instalacao_id:id(2),descartado_em:'2026-12-03T00:00:00Z'}]});
 assert.equal((await ok.lerDescartes()).disponivel,true);
 await assert.rejects(criarRelatoDispositivo({requisitar:async()=>{throw erro('42501',403);}}).lerDescartes(),{code:'42501'});
});

test('PEND-26 relato: descartar manda só alvo e motivo; o banco preenche quem e quando',async()=>{
 const envios=[];const r=criarRelatoDispositivo({requisitar:async(path,o)=>{envios.push({path,o});}});
 await r.descartar({usuario_id:id(1),instalacao_id:id(10),motivo:'  celular perdido  '});
 await r.descartar({usuario_id:id(1),instalacao_id:id(11),motivo:'x'.repeat(500)});
 await r.descartar({usuario_id:id(1),instalacao_id:id(12)});
 assert.equal(envios[0].path,'integracao_sincronizacao_descartes');assert.equal(envios[0].o.method,'POST');
 assert.deepEqual(JSON.parse(envios[0].o.body),{usuario_id:id(1),instalacao_id:id(10),motivo:'celular perdido'});
 assert.equal(JSON.parse(envios[1].o.body).motivo.length,200);assert.equal(JSON.parse(envios[2].o.body).motivo,null);
});

test('PEND-26 rotina: banco atual (sem coluna e sem descartes) e gravação idempotente das notificações',async()=>{
 const agora=Date.parse('2026-12-03T11:30:00Z');const lidos=[];let gravado;
 const relatos=[{usuario_id:id(1),instalacao_id:id(10),versao:'v1',ultimo_contato:new Date(agora-50*3600000).toISOString(),resumo:[{estado:'pendente_local',modulo:'arquivos',codigo:'SEM_ERRO',quantidade:4}]}];
 const perfis=[{id:id(1),nome:'Pessoa',tipo:'Topografia',ativo:true},{id:id(9),nome:'Adm B',tipo:'Administrador',ativo:true},{id:id(3),nome:'Adm A',tipo:'Administrador',ativo:true}];
 const ler=async path=>{lidos.push(path);if(path.includes(',ambiente'))throw erro('42703');if(path.startsWith('integracao_sincronizacao_descartes'))throw erro('PGRST205',404);return path.startsWith('profiles')?perfis:relatos;};
 const r=await executarAvisos({agora,ler,gravar:async(path,o)=>{gravado={path,o};}});
 assert.deepEqual(r,{parados:1,devidos:1,criados:2});
 assert.equal(gravado.path,'integracao_notificacoes?on_conflict=colecao,registro_id');assert.match(gravado.o.headers.Prefer,/resolution=ignore-duplicates/);
 assert.deepEqual(gravado.o.body.map(n=>[n.colecao,n.registro_id,n.criado_por]),[['notificacoes',`aparelhos-parados-2026-12-03-${id(1)}`,id(3)],['notificacoes','aparelhos-parados-2026-12-03-diretoria',id(3)]]);
 assert.equal(lidos.length,4);
 // Erro de leitura que não é de versão do banco não vira "nenhum aparelho".
 await assert.rejects(executarAvisos({agora,ler:async()=>{throw erro('57014',500);},gravar:async()=>{}}),{code:'57014'});
 // Sem nada a avisar, nada é gravado.
 let gravou=false;assert.deepEqual(await executarAvisos({agora,ler:async p=>p.startsWith('profiles')?perfis:[],gravar:async()=>{gravou=true;}}),{parados:0,devidos:0,criados:0});assert.equal(gravou,false);
});

test('PEND-26 rotina: só o cron com o segredo executa; sem a chave de serviço, aguarda configuração',async()=>{
 const res=()=>{const r={headers:{},code:0,body:null,setHeader(k,v){r.headers[k]=v;},status(c){r.code=c;return r;},json(b){r.body=b;return r;}};return r;};
 const antes={s:process.env.CRON_SECRET,k:process.env.ERP_SERVICE_ROLE_KEY};
 try{
  process.env.CRON_SECRET='segredo-ficticio';delete process.env.ERP_SERVICE_ROLE_KEY;
  let r=res();await handler({method:'POST',headers:{}},r);assert.equal(r.code,405);
  r=res();await handler({method:'GET',headers:{authorization:'Bearer outro'}},r);assert.equal(r.code,401);
  r=res();await handler({method:'GET',headers:{authorization:'Bearer segredo-ficticio'}},r);assert.deepEqual([r.code,r.body],[200,{estado:'aguardando_configuracao'}]);
  assert.equal(r.headers['Cache-Control'],'private, no-store');
 }finally{for(const [k,v] of [['CRON_SECRET',antes.s],['ERP_SERVICE_ROLE_KEY',antes.k]])if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('PEND-26: a rotina está agendada uma vez por dia no vercel.json do aplicativo',async()=>{
 const {readFileSync}=await import('node:fs');
 const v=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.deepEqual(v.crons.filter(c=>c.path==='/api/aparelhos-parados'),[{path:'/api/aparelhos-parados',schedule:'30 11 * * *'}]);
 assert.equal(v.functions['api/aparelhos-parados.js'].maxDuration,60);
});
