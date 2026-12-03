import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decidirAtualizacao,lerVersaoPublicada,criarVerificadorAtualizacao,INTERVALO_VERSAO_MS} from '../src/atualizacao-aplicativo.js';
import {atualizarSuporteComSeguranca} from '../src/suporte-remoto-executor.js';
import {prepararRecuperacaoAtualizacao,filaPermiteAtualizar} from '../src/suporte-remoto-local.js';
import {abrirArquivos,fecharArquivos,agendarArquivo,arquivosPendentes,arquivosPendentesGravados} from '../src/arquivos-compartilhados.js';

const A='12eb153-20261201T0312Z',B='9b745c4-20261202T1105Z';
const base={versaoLocal:A,versaoPublicada:B,pendencias:0,editando:false,tentada:null};

test('mesma versão ou versão ilegível não faz nada',()=>{
 assert.equal(decidirAtualizacao({...base,versaoPublicada:A}),'nada');
 for(const versaoPublicada of [null,undefined,'',42,'<!doctype html>','a'.repeat(65),{versao:B}])assert.equal(decidirAtualizacao({...base,versaoPublicada}),'nada');
 for(const versaoLocal of [null,'','com espaço'])assert.equal(decidirAtualizacao({...base,versaoLocal}),'nada');
 assert.equal(decidirAtualizacao(),'nada');
});
test('versão nova com fila vazia e sem edição recarrega',()=>{
 assert.equal(decidirAtualizacao(base),'recarregar');
 assert.equal(decidirAtualizacao({...base,versaoLocal:B,versaoPublicada:A}),'recarregar','publicação revertida também troca a versão do aparelho');
});
test('pendência ou edição nunca recarrega sozinha: só avisa',()=>{
 assert.equal(decidirAtualizacao({...base,pendencias:1}),'avisar');
 assert.equal(decidirAtualizacao({...base,pendencias:300}),'avisar');
 assert.equal(decidirAtualizacao({...base,editando:true}),'avisar');
 for(const pendencias of [undefined,null,NaN,'0',-1])assert.equal(decidirAtualizacao({...base,pendencias}),'avisar','quantidade desconhecida não é fila vazia');
});
test('recarga que não trouxe a versão nova não se repete sozinha',()=>{
 assert.equal(decidirAtualizacao({...base,tentada:B}),'avisar');
 assert.equal(decidirAtualizacao({...base,tentada:A}),'recarregar','tentativa de outra versão não bloqueia a atual');
});

test('version.json é lido sem cache e só vale dentro da regra da versão',async()=>{
 const pedidos=[];
 assert.equal(await lerVersaoPublicada(async(url,opcoes)=>{pedidos.push([url,opcoes]);return Response.json({versao:B,geradoEm:'2026-12-02T11:05:00.000Z'});}),B);
 assert.deepEqual(pedidos,[['/version.json',{cache:'no-store',credentials:'omit'}]]);
 assert.equal(await lerVersaoPublicada(async()=>new Response('<!doctype html><html></html>',{headers:{'Content-Type':'text/html'}})),null,'sem o arquivo, o servidor devolve a página');
 assert.equal(await lerVersaoPublicada(async()=>Response.json({versao:B},{status:404})),null);
 assert.equal(await lerVersaoPublicada(async()=>Response.json({versao:'fora da regra'})),null);
 assert.equal(await lerVersaoPublicada(async()=>Response.json(null)),null);
 assert.equal(await lerVersaoPublicada(async()=>{throw new TypeError('Failed to fetch');}),null);
});

function memoria(inicial={}){const m=new Map(Object.entries(inicial));return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>{m.set(k,String(v));},removeItem:k=>{m.delete(k);}};}
function caso(patch={}){
 const c={publicada:B,pendencias:0,editando:false,online:true,visivel:true,libera:true,recargas:0,leituras:0,avisos:[],mem:memoria(),...patch};
 c.verificador=criarVerificadorAtualizacao({versaoLocal:A,lerVersao:async()=>{c.leituras++;return c.publicada;},pendencias:()=>c.pendencias,editando:()=>c.editando,
  recarregar:async()=>{if(c.libera instanceof Error)throw c.libera;if(c.libera)c.recargas++;return c.libera;},memoria:c.mem,online:()=>c.online,visivel:()=>c.visivel,onAviso:a=>c.avisos.push(a)});
 return c;
}
test('checagem acompanha o tique de 120 s da sincronização',()=>assert.equal(INTERVALO_VERSAO_MS,120000));
// A versão publicada só vale na segunda leitura seguida com o mesmo valor.
const primeiraLeitura=async c=>{assert.equal(await c.verificador.passo(),'nada','a primeira leitura de uma versão diferente não decide nada');assert.equal(c.recargas,0);assert.deepEqual(c.avisos,[]);assert.equal(c.mem.m?.size??0,0);};
test('fila vazia e sem edição: recarrega uma vez, na segunda leitura seguida da mesma versão, e registra a tentativa antes',async()=>{
 const c=caso();
 await primeiraLeitura(c);
 assert.equal(await c.verificador.passo(),'recarregar');
 assert.equal(c.recargas,1);assert.deepEqual(c.avisos,[]);assert.deepEqual([...c.mem.m.values()],[B]);
 // A mesma aba volta com a versão antiga (recarga sem rede, por exemplo): não entra em laço.
 const depois=caso({mem:c.mem});
 assert.equal(await depois.verificador.passo(),'nada');
 assert.equal(await depois.verificador.passo(),'avisar');assert.equal(depois.recargas,0);assert.deepEqual(depois.avisos,[{versao:B}]);
});
test('service worker antigo responde com a versão da checagem anterior: uma leitura só nunca recarrega nem avisa',async()=>{
 // A aba já está em A (recarregada à mão) e o worker antigo ainda devolve o version.json guardado da publicação anterior, B.
 const c=caso({publicada:B});
 await primeiraLeitura(c);
 // A checagem seguinte já vem atualizada pelo próprio worker: é a versão local.
 c.publicada=A;assert.equal(await c.verificador.passo(),'nada');
 assert.equal(c.recargas,0);assert.deepEqual(c.avisos,[null]);assert.equal(c.mem.m.size,0);
 // Com pendência, a leitura isolada também não mostra o aviso de versão nova.
 const p=caso({publicada:B,pendencias:3});
 await primeiraLeitura(p);p.publicada=A;await p.verificador.passo();assert.deepEqual(p.avisos,[null]);
 // Leituras que se alternam não contam; a mesma duas vezes seguidas conta, inclusive depois de uma falha de leitura.
 const C='c0ffee1-20261203T0900Z',d=caso({publicada:B});
 await primeiraLeitura(d);d.publicada=C;await primeiraLeitura(d);d.publicada=B;await primeiraLeitura(d);
 d.publicada=null;assert.equal(await d.verificador.passo(),'nada');
 d.publicada=B;assert.equal(await d.verificador.passo(),'recarregar');assert.equal(d.recargas,1);
});
test('com pendência ou edição o ponto de recarga nem é chamado',async()=>{
 for(const patch of [{pendencias:2},{editando:true},{pendencias:undefined}]){
  const c=caso(patch);
  await primeiraLeitura(c);
  assert.equal(await c.verificador.passo(),'avisar');
  assert.equal(c.recargas,0);assert.deepEqual(c.avisos,[{versao:B}]);assert.equal(c.mem.m.size,0);
 }
});
test('ponto seguro que recusa ou falha vira aviso e permite nova tentativa automática',async()=>{
 for(const libera of [false,new Error('sessão alterada')]){
  const c=caso({libera});
  await primeiraLeitura(c);
  assert.equal(await c.verificador.passo(),'recusada');
  assert.equal(c.recargas,0);assert.deepEqual(c.avisos,[{versao:B}]);assert.equal(c.mem.m.size,0,'nada foi recarregado: a tentativa não fica registrada');
  c.libera=true;assert.equal(await c.verificador.passo(),'recarregar');assert.equal(c.recargas,1);
 }
});
test('sem conseguir lembrar da tentativa não há recarga automática',async()=>{
 const semLeitura=caso({mem:{getItem:()=>{throw new DOMException('bloqueado','SecurityError');},setItem:()=>{},removeItem:()=>{}}});
 await primeiraLeitura(semLeitura);
 assert.equal(await semLeitura.verificador.passo(),'avisar');assert.equal(semLeitura.recargas,0);
 const semGravacao=caso({mem:{getItem:()=>null,setItem:()=>{throw new DOMException('cota','QuotaExceededError');},removeItem:()=>{}}});
 await primeiraLeitura(semGravacao);
 assert.equal(await semGravacao.verificador.passo(),'avisar');assert.equal(semGravacao.recargas,0);
});
test('sem rede, com a aba oculta ou sem resposta, nada muda e o aviso anterior fica',async()=>{
 const c=caso({pendencias:1});
 await primeiraLeitura(c);await c.verificador.passo();assert.deepEqual(c.avisos,[{versao:B}]);
 c.online=false;assert.equal(await c.verificador.passo(),'nada');assert.equal(c.leituras,2,'sem rede nem consulta');
 c.online=true;c.visivel=false;assert.equal(await c.verificador.passo(),'nada');assert.equal(c.leituras,2);
 c.visivel=true;c.publicada=null;assert.equal(await c.verificador.passo(),'nada');assert.equal(c.leituras,3);
 assert.deepEqual(c.avisos,[{versao:B}],'falha passageira não apaga o aviso');
});
test('aparelho já na versão publicada retira o aviso',async()=>{
 const c=caso({pendencias:1});await primeiraLeitura(c);await c.verificador.passo();
 c.publicada=A;assert.equal(await c.verificador.passo(),'nada');assert.deepEqual(c.avisos,[{versao:B},null]);
});
test('checagens sobrepostas não disparam duas recargas e nada roda depois de fechar',async()=>{
 const c=caso();await primeiraLeitura(c);
 const [a,b]=await Promise.all([c.verificador.passo(),c.verificador.passo()]);
 assert.deepEqual([a,b].sort(),['nada','recarregar']);assert.equal(c.recargas,1);
 const f=caso();f.verificador.fechar();assert.equal(await f.verificador.passo(),'nada');assert.equal(f.leituras,0);
 const g=caso({pendencias:1});await primeiraLeitura(g);const pendente=g.verificador.passo();g.verificador.fechar();assert.equal(await pendente,'nada');assert.deepEqual(g.avisos,[]);
});
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('recarga automática usa o ponto seguro do suporte e repassa que é automática',async()=>{
 const sessao=()=>({owner:id(1),signal:new AbortController().signal,conferir:()=>{}});
 const recebidos=[];let recargas=0;
 const sync={prepararAtualizacaoSuporte:async opcoes=>{recebidos.push(opcoes);return true;}};
 assert.equal(await atualizarSuporteComSeguranca({owner:id(1),sync,capturarSessao:sessao,emEdicao:()=>false,recarregar:()=>recargas++,preparo:{automatica:true}}),true);
 assert.equal(await atualizarSuporteComSeguranca({owner:id(1),sync,capturarSessao:sessao,emEdicao:()=>false,recarregar:()=>recargas++}),true);
 assert.deepEqual(recebidos,[{automatica:true},undefined],'o pedido do suporte continua sem opções');assert.equal(recargas,2);
 assert.equal(await atualizarSuporteComSeguranca({owner:id(1),sync,capturarSessao:sessao,emEdicao:()=>true,recarregar:()=>recargas++,preparo:{automatica:true}}),false);
 assert.equal(recargas,2);assert.equal(recebidos.length,2,'em edição o ponto seguro nem começa');
});
test('cópia de recuperação da atualização automática é uma só por conta; a do suporte continua acumulando',async()=>{
 const mapa=new Map(),dados={conta:id(1),n:1};
 const args={conta:id(1),storage:{set:async(k,v)=>mapa.set(k,v),get:async k=>mapa.get(k)},snapshot:()=>dados,seguro:()=>true,conferir:()=>{},esperar:async()=>{}};
 assert.equal(await prepararRecuperacaoAtualizacao({...args,automatica:true}),true);
 dados.n=2;assert.equal(await prepararRecuperacaoAtualizacao({...args,automatica:true}),true);
 assert.deepEqual([...mapa.keys()],[`integracao-atualizacao-recuperacao-v1-${id(1)}`]);
 assert.deepEqual(JSON.parse([...mapa.values()][0]),{conta:id(1),n:2},'fica a cópia mais recente');
 assert.equal(await prepararRecuperacaoAtualizacao(args),true);assert.equal(await prepararRecuperacaoAtualizacao(args),true);
 assert.equal(mapa.size,3);
 assert.equal([...mapa.keys()].filter(k=>k.startsWith(`integracao-suporte-recuperacao-v1-${id(1)}-`)).length,2);
});
test('fila: sozinha só atualiza encerrada; pelo botão basta estar toda gravada no aparelho',()=>{
 const encerrada=['confirmado','substituido','dispensado'].map(estado=>({estado}));
 assert.equal(filaPermiteAtualizar([]),true);assert.equal(filaPermiteAtualizar(encerrada),true);assert.equal(filaPermiteAtualizar(encerrada,true),true);
 for(const estado of ['pendente_local','resultado_desconhecido','confirmado_aguardando_leitura','bloqueado_validacao','bloqueado_conflito','legado_revisao']){
  assert.equal(filaPermiteAtualizar([...encerrada,{estado}]),false,`${estado} impede a recarga automática`);
  assert.equal(filaPermiteAtualizar([...encerrada,{estado}],true),true,`${estado} está gravado: o botão pode recarregar`);
 }
 for(const comPendencias of [false,true])assert.equal(filaPermiteAtualizar([...encerrada,{estado:'persistencia_falhou'}],comPendencias),false,'alteração que o aparelho não gravou nunca é recarregada');
});

test('botão com arquivo aguardando envio: libera quando a fila de arquivos gravada no aparelho é a que está em memória',async()=>{
 const dados=new Map(),chave='integracao-prf-modelo-v4',chaveFila='integracao-fila-arquivos-v2-a';let falhar=false,segurar=null;
 const storage={get:async k=>dados.get(k),set:async(k,v)=>{if(falhar&&k===chaveFila)throw new DOMException('cota','QuotaExceededError');if(segurar&&k===chaveFila)await segurar;dados.set(k,v);}};
 try{
  assert.equal(await arquivosPendentesGravados(),true,'sem conta aberta não há arquivo pendente');
  await abrirArquivos({erpRef:'a'},{integracao_arquivos:[]},storage);
  assert.deepEqual([arquivosPendentes(),await arquivosPendentesGravados()],[false,true]);
  // Foto ou pacote sem rede: fica na fila de arquivos até a confirmação do envio.
  await agendarArquivo(chave,'conteúdo aguardando envio');
  assert.deepEqual([arquivosPendentes(),await arquivosPendentesGravados()],[true,true],'pendente, mas já guardado: a recarga lê a mesma fila ao abrir');
  // Gravação em curso: espera terminar antes de responder.
  let soltar;segurar=new Promise(r=>soltar=r);
  const agendando=agendarArquivo(chave,'segunda versão'),resposta=arquivosPendentesGravados();
  let respondeu=false;resposta.then(()=>{respondeu=true;});await new Promise(r=>setTimeout(r,5));
  assert.equal(respondeu,false);soltar();segurar=null;await agendando;assert.equal(await resposta,true);
  // PEND-28: a fila guardada aponta para o registro do conteúdo, não carrega o valor.
  const ref=JSON.parse(dados.get(chaveFila))[chave].ref;
  assert.equal(JSON.parse(dados.get(`integracao-arquivo-a-${ref.hash}`)).conteudo,'segunda versão');
  // O aparelho não conseguiu guardar a versão nova: o botão não recarrega.
  falhar=true;await assert.rejects(()=>agendarArquivo(chave,'terceira versão'),{name:'QuotaExceededError'});falhar=false;
  assert.deepEqual([arquivosPendentes(),await arquivosPendentesGravados()],[true,false]);
  // Cópia guardada diferente da memória (outra aba regravou a chave) também não é prova.
  await agendarArquivo(chave,'quarta versão');assert.equal(await arquivosPendentesGravados(),true);
  dados.set(chaveFila,'{}');assert.equal(await arquivosPendentesGravados(),false);
 }finally{fecharArquivos();}
});

const fonte=nome=>readFileSync(new URL(`../src/${nome}`,import.meta.url),'utf8');
test('aviso de versão nova é montado uma vez, fora do modo demo, e recarrega só pelo ponto seguro',()=>{
 const app=fonte('App.jsx'),tela=fonte('AtualizacaoAplicativo.jsx'),gancho=fonte('use-dados-compartilhados.js');
 assert.equal(app.match(/<AtualizacaoAplicativo\b/g)?.length,1);
 assert.match(app,/!AMBIENTE\.DEMO && <AtualizacaoAplicativo usuario=\{usuario\} sync=\{compartilhado\}\/>/);
 assert.doesNotMatch(tela+fonte('atualizacao-aplicativo.js'),/location\.reload|skipWaiting/,'a recarga só existe em atualizarSuporteComSeguranca');
 assert.equal(tela.match(/atualizarSuporteComSeguranca\(\{owner,sync:atual\.current\.sync,preparo:\{automatica:true\}\}\)/g)?.length,1,'recarga automática: ponto seguro com a fila encerrada');
 assert.equal(tela.match(/atualizarSuporteComSeguranca\(\{owner,sync:atual\.current\.sync,preparo:\{comPendencias:true\}\}\)/g)?.length,1,'botão: mesmo ponto seguro, aceitando pendências gravadas');
 assert.equal(tela.match(/atualizarSuporteComSeguranca\(/g)?.length,2);
 assert.match(tela,/sync\?\.pendencias\?\.length/);assert.match(tela,/temEdicaoEmAndamento\(\)\|\|edicaoVisivelParaAtualizar\(\)/);
 assert.match(gancho,/prepararAtualizacaoSuporte=async\(\{automatica=false,comPendencias=false\}=\{\}\)=>/);
 assert.match(gancho,/const semEdicao=\(\)=>[^;]*&&!temEdicaoEmAndamento\(\)&&!edicaoVisivelParaAtualizar\(\)&&filaPermiteAtualizar\(d\.itens\(\),comPendencias\);/,'edição impede a recarga nos dois modos');
 assert.match(gancho,/const seguro=\(\)=>semEdicao\(\)&&!arquivosPendentes\(\);/,'sozinha, arquivo aguardando envio impede a recarga');
 assert.match(gancho,/if\(comPendencias\)\{if\(!semEdicao\(\)\)return false;await saveDraft\(\);conferirGeracao\(gen\);await d\.esperar\(\);conferirGeracao\(gen\);const gravados=!arquivosPendentes\(\)\|\|await arquivosPendentesGravados\(\);conferirGeracao\(gen\);return gravados&&semEdicao\(\);\}\n\s+if\(!seguro\(\)\)return false;/,
  'botão: arquivo aguardando envio só libera com a fila de arquivos gravada no aparelho');
 assert.match(gancho,/prepararRecuperacaoAtualizacao\(\{conta,storage,automatica,snapshot:/);
});
