// PEND-26: regras puras de aparelho parado (aviso ao entrar, painel e rotina diária).
import test from 'node:test';
import assert from 'node:assert/strict';
import {descarteVigente,minhasInstalacoesParadas,ambienteValido,plataformaDe,navegadorDe,contarFila,coletarAmbiente,
 descreverAmbiente,planejarAvisos,diaDeAviso,aparelhosComPendenciaParada} from '../src/aparelhos-parados.js';
import {filaParaRelato} from '../src/diagnostico-sincronizacao.js';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const agora=Date.parse('2026-12-03T11:30:00Z'),h=3600000;
const g=(quantidade,modulo='processos',estado='pendente_local')=>({estado,modulo,codigo:'SEM_ERRO',quantidade});
const relato=(usuario,inst,horas,resumo,extra={})=>({usuario_id:id(usuario),instalacao_id:id(inst),versao:'v1',ultimo_contato:new Date(agora-horas*h).toISOString(),resumo,...extra});

test('PEND-26: descarte vale até o aparelho fazer contato de novo',()=>{
 const r=relato(1,10,72,[g(3)]);
 assert.equal(descarteVigente(r,[{usuario_id:id(1),instalacao_id:id(10),descartado_em:new Date(agora-h).toISOString()}]),true);
 assert.equal(descarteVigente(r,[{usuario_id:id(1),instalacao_id:id(10),descartado_em:new Date(agora-80*h).toISOString()}]),false,'contato depois do descarte: volta a ser vigiado');
 assert.equal(descarteVigente(r,[{usuario_id:id(2),instalacao_id:id(10),descartado_em:new Date(agora).toISOString()}]),false,'descarte de outra conta não vale');
 assert.equal(descarteVigente(r,[{usuario_id:id(1),instalacao_id:id(10),descartado_em:'inválido'}]),false);
 assert.equal(descarteVigente(r,null),false);
 const lista=aparelhosComPendenciaParada([],[r],agora,undefined,[{usuario_id:id(1),instalacao_id:id(10),descartado_em:new Date(agora).toISOString()}]);
 assert.deepEqual(lista,[]);
});

test('PEND-26: ao entrar, a pessoa vê só as próprias instalações paradas, nunca a atual',()=>{
 const relatos=[relato(1,10,72,[g(3),g(2,'arquivos','bloqueado_validacao')]),relato(1,11,96,[g(1)]),relato(1,12,1,[g(9)]),relato(1,13,200,[]),relato(2,20,100,[g(5)])];
 const r=minhasInstalacoesParadas(relatos,{conta:id(1),instalacaoAtual:id(11),agora});
 assert.deepEqual(r.map(x=>[x.instalacao_id,x.dias,x.pendencias,x.arquivos,x.bloqueios]),[[id(10),3,5,2,2]]);
 assert.deepEqual(minhasInstalacoesParadas(relatos,{conta:id(1),instalacaoAtual:id(99),agora,descartes:[{usuario_id:id(1),instalacao_id:id(11),descartado_em:new Date(agora).toISOString()}]}).map(x=>x.instalacao_id),[id(10)]);
 assert.deepEqual(minhasInstalacoesParadas(null,{conta:id(1),agora}),[]);
});

test('PEND-26: ambiente do relato só leva as chaves e os valores permitidos',()=>{
 const bom={pendenciaMaisAntiga:'2026-11-20T10:00:00.000Z',raizes:2,dependentes:40,plataforma:'android',navegador:'chrome',instalado:true,persistente:false,discoUsadoMb:120,discoCotaMb:5000};
 assert.deepEqual(ambienteValido({...bom,cpf:'123',userAgent:'Mozilla/5.0 privado'}),bom);
 assert.deepEqual(ambienteValido({plataforma:'Android 14 do Fulano',navegador:'x',raizes:-1,dependentes:1.5,instalado:'sim',persistente:null,discoUsadoMb:'1',pendenciaMaisAntiga:'ontem'}),
  {pendenciaMaisAntiga:null,raizes:null,dependentes:null,plataforma:'outra',navegador:'outro',instalado:null,persistente:null,discoUsadoMb:null,discoCotaMb:null});
 for(const v of [null,[],'texto',1])assert.equal(ambienteValido(v),null);
 assert.match(descreverAmbiente(bom),/Android, Chrome · instalado · armazenamento não persistente · 120 MB em uso de 5000 MB · 2 raiz\(es\), 40 dependente\(s\) · pendência mais antiga de 20\/11\/2026/);
 assert.equal(descreverAmbiente(null),'');
});

test('PEND-26: plataforma e navegador viram uma lista fechada',()=>{
 const ua={
  android:'Mozilla/5.0 (Linux; Android 14; SM-A146M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  samsung:'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-A325M) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36',
  iphone:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  edge:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
  firefox:'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  ipad:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
 };
 assert.deepEqual([plataformaDe(ua.android),navegadorDe(ua.android)],['android','chrome']);
 assert.deepEqual([plataformaDe(ua.samsung),navegadorDe(ua.samsung)],['android','samsung']);
 assert.deepEqual([plataformaDe(ua.iphone),navegadorDe(ua.iphone)],['ios','safari']);
 assert.deepEqual([plataformaDe(ua.edge),navegadorDe(ua.edge)],['windows','edge']);
 assert.deepEqual([plataformaDe(ua.firefox),navegadorDe(ua.firefox)],['linux','firefox']);
 assert.deepEqual([plataformaDe(ua.ipad,5),plataformaDe(ua.ipad,0)],['ios','macos']);
 assert.deepEqual([plataformaDe(''),navegadorDe('')],['outra','outro']);
});

test('PEND-26: coletarAmbiente lê instalação, persistência e disco sem falhar quando a API não existe',async()=>{
 const navigator={userAgent:'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36',maxTouchPoints:5,
  storage:{persisted:async()=>true,estimate:async()=>({usage:5*1048576+1,quota:2048*1048576})}};
 const a=await coletarAmbiente({raizes:1,dependentes:2,pendenciaMaisAntiga:null},{navigator,matchMedia:q=>({matches:q==='(display-mode: standalone)'})});
 assert.deepEqual(a,{pendenciaMaisAntiga:null,raizes:1,dependentes:2,plataforma:'android',navegador:'chrome',instalado:true,persistente:true,discoUsadoMb:5,discoCotaMb:2048});
 const b=await coletarAmbiente({raizes:0,dependentes:0},{navigator:{userAgent:'x',storage:{persisted:async()=>{throw Error('privado');},estimate:()=>Promise.reject(Error('x'))}},matchMedia:()=>{throw Error('x');}});
 assert.deepEqual([b.instalado,b.persistente,b.discoUsadoMb],[null,null,null]);
 const c=await coletarAmbiente({},{navigator:undefined,matchMedia:undefined});assert.equal(c.plataforma,'outra');
});

test('PEND-26: raízes, dependentes e pendência mais antiga vêm da regra de espera da fila',()=>{
 const t=Date.parse('2026-11-20T10:00:00Z');
 const itens=[
  {id:id(1),pedido:id(1),ordem:1,estado:'bloqueado_validacao',criadoEm:t,original:{modulo:'processos',unidade:'processos:a'},erro:{codigo:'23514'}},
  {id:id(2),pedido:id(2),ordem:2,estado:'pendente_local',criadoEm:t+h,proximaTentativa:0,original:{modulo:'processos',unidade:'processos:a'}},
  {id:id(3),pedido:id(3),ordem:3,estado:'pendente_local',criadoEm:t+2*h,proximaTentativa:0,original:{modulo:'metas',unidade:'metas:b'}},
  {id:id(4),pedido:id(4),ordem:4,estado:'confirmado',criadoEm:t-10*h,original:{modulo:'metas',unidade:'metas:c'}},
 ];
 assert.deepEqual(filaParaRelato(itens,t+3*h),{raizes:2,dependentes:1,pendenciaMaisAntiga:'2026-11-20T10:00:00.000Z'});
 assert.deepEqual(filaParaRelato([],t),{raizes:0,dependentes:0,pendenciaMaisAntiga:null});
 assert.deepEqual(contarFila([{criadoEm:'x'}],()=> 'pronto_para_verificacao',t),{raizes:1,dependentes:0,pendenciaMaisAntiga:null});
});

test('PEND-26: cadência do aviso diário (2º, 3º, 5º, 7º dia e depois semanal)',()=>{
 assert.deepEqual([...Array(30).keys()].filter(diaDeAviso),[2,3,5,7,14,21,28]);
});

test('PEND-26: rotina diária avisa o dono e a Diretoria, com identificador do dia e sem aparelho descartado',()=>{
 const perfis=[{id:id(1),nome:'Pessoa A',tipo:'Topografia',ativo:true},{id:id(2),nome:'Pessoa B',tipo:'Comercial',ativo:false},{id:id(3),nome:'Diretora',tipo:'Administrador',ativo:true}];
 const relatos=[relato(1,10,50,[g(3)],{ambiente:{plataforma:'android',navegador:'chrome',instalado:false,persistente:false,raizes:1,dependentes:2}}),relato(1,11,24*4+1,[g(1)]),relato(2,20,24*3+2,[g(7)]),relato(1,12,24*9,[g(1)]),relato(3,30,1,[g(1)])];
 const {parados,devidos,avisos}=planejarAvisos({relatos,perfis,agora,descartes:[{usuario_id:id(1),instalacao_id:id(12),descartado_em:new Date(agora-h).toISOString()}]});
 assert.deepEqual(parados.map(r=>r.instalacao_id),[id(11),id(20),id(10)]);
 assert.deepEqual(devidos.map(r=>[r.instalacao_id,r.dias]),[[id(20),3],[id(10),2]]);
 assert.deepEqual(avisos.map(a=>a.registro_id),[`aparelhos-parados-2026-12-03-${id(1)}`,'aparelhos-parados-2026-12-03-diretoria'],'dono inativo não recebe; Diretoria recebe o resumo');
 const [dono,diretoria]=avisos;
 assert.equal(dono.dados.id,dono.registro_id);assert.deepEqual(dono.dados.usuarios,[`erp_${id(1)}`]);assert.deepEqual(dono.dados.setores,[]);
 assert.match(dono.dados.texto,/Android, Chrome · não instalado · armazenamento não persistente/);assert.doesNotMatch(dono.dados.texto,/00000000-0000-4000-8000-000000000011/);
 assert.deepEqual(diretoria.dados.setores,['diretoria']);assert.match(diretoria.dados.titulo,/^3 aparelho/);assert.match(diretoria.dados.texto,/Pessoa B: 00000000 · sem contato há 3 dias · 7 pendência/);
 for(const a of avisos)assert.deepEqual(Object.keys(a.dados).sort(),['data','id','lidaPor','rota','setores','texto','titulo','usuarios']);
 // Nenhum vence a cadência hoje: nada é criado.
 assert.deepEqual(planejarAvisos({relatos:[relato(1,11,24*4+1,[g(1)])],perfis,agora}).avisos,[]);
 // Às 01h UTC ainda é o dia anterior em Brasília.
 assert.match(planejarAvisos({relatos:[relato(1,10,50,[g(1)])],perfis,agora:Date.parse('2026-12-04T01:00:00Z')-0}).avisos[0]?.registro_id||'',/2026-12-03/);
});
