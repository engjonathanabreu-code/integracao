// Arquivo de pendências pelo suporte remoto, lado do aplicativo: o aparelho só
// envia com pedido aberto, com a prova da instalação, dentro do teto e na conta
// certa; a tela do operador pede, baixa com o nome padrão e apaga.
// Sem rede e sem armazenamento real; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {criarApiArquivoPendencias,criarEnvioArquivoPendencias,LIMITE_ARQUIVO_BYTES,PAUSA_CANAL_INDISPONIVEL_MS} from '../src/suporte-arquivo-pendencias.js';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const PROVA='a'.repeat(64),ARQUIVO={protocolo:1,exportadoPor:'Conta A',pendencias:[{id:id(70)},{id:id(71)}]};
const erroCom=(status,code,message='detalhe privado do banco')=>Object.assign(Error(message),{status,code});

function aparelho({pedido={id:id(4),expira_em:new Date(10000+300000).toISOString(),limite_bytes:4194304},respostas={},gerar=async()=>({dados:ARQUIVO}),opcoes={}}={}){
 let tempo=10000,geracao=0,pronto=true,online=true;
 const calls=[],controller=new AbortController();
 const capturarSessao=()=>{const gen=geracao;return {owner:id(1),signal:controller.signal,conferir:()=>{if(geracao!==gen)throw Object.assign(Error('x'),{code:'SESSAO_ALTERADA'});}};};
 const api={chamar:async(acao,args,options)=>{
  calls.push({acao,args:structuredClone(args),signal:options?.signal});
  const r=respostas[acao];if(typeof r==='function')return r(args,ctx);
  return acao==='receber'?{habilitado:true,pedido}:{aceito:true,estado:acao==='enviar'?'enviado':'recusado'};
 }};
 const sync={diagnosticoPronto:()=>pronto,gerarArquivoPendencias:async()=>gerar(ctx)};
 const envio=criarEnvioArquivoPendencias({usuario:id(1),habilitado:true,api,sync,capturarSessao,agora:()=>tempo,versao:'abc123-2026 1207',
  obterVinculo:async()=>({conta:id(1),instalacao_id:id(2),prova_instalacao:PROVA}),ambiente:()=>online,...opcoes});
 const ctx={envio,calls,sync,controller,acoes:()=>calls.map(c=>c.acao),trocar:()=>geracao++,offline:()=>{online=false;},indisponivel:()=>{pronto=false;},get tempo(){return tempo;},set tempo(v){tempo=v;}};
 return ctx;
}

test('sem pedido do operador o aparelho só consulta; nada é gerado nem enviado',async()=>{
 let gerados=0;
 const a=aparelho({pedido:null,gerar:async()=>{gerados++;return {dados:ARQUIVO};}});
 assert.equal(await a.envio.passo(),null);
 assert.deepEqual(a.acoes(),['receber']);assert.equal(gerados,0);
 assert.deepEqual(a.calls[0].args,{instalacao_id:id(2),prova_instalacao:PROVA});
});

test('com pedido aberto: gera o arquivo do botão, envia com a prova da instalação e não repete o mesmo pedido',async()=>{
 const a=aparelho();
 const r=await a.envio.passo();
 assert.equal(r.estado,'enviado');assert.equal(r.pendencias,2);
 assert.deepEqual(a.acoes(),['receber','enviar']);
 assert.deepEqual(a.calls[1].args,{id:id(4),instalacao_id:id(2),prova_instalacao:PROVA,conteudo:ARQUIVO,pendencias:2,versao:'abc123-20261207'});
 assert.equal(a.calls[1].signal,a.controller.signal);
 assert.equal(await a.envio.passo(),null,'o mesmo pedido entregue de novo não gera outro envio');
 assert.deepEqual(a.acoes(),['receber','enviar','receber']);
});

test('arquivo acima do teto ou recusado por tamanho pelo servidor: o aparelho avisa em vez de enviar',async()=>{
 const grande=aparelho({gerar:async()=>({dados:{pendencias:[],x:'a'.repeat(LIMITE_ARQUIVO_BYTES)}})});
 assert.deepEqual(await grande.envio.passo(),{estado:'recusado',motivo:'ARQUIVO_GRANDE'});
 assert.deepEqual(grande.acoes(),['receber','recusar']);assert.equal(grande.calls[1].args.motivo,'ARQUIVO_GRANDE');assert.equal('conteudo' in grande.calls[1].args,false);
 // O teto informado pelo servidor, com folga para o formato jsonb, vale quando é menor.
 const servidor=aparelho({pedido:{id:id(4),expira_em:new Date(400000).toISOString(),limite_bytes:40},gerar:async()=>({dados:{pendencias:[],x:'a'.repeat(40)}})});
 assert.equal((await servidor.envio.passo()).motivo,'ARQUIVO_GRANDE');
 const http413=aparelho({respostas:{enviar:()=>{throw Object.assign(Error('x'),{code:'ARQUIVO_GRANDE',status:413});}}});
 assert.deepEqual(await http413.envio.passo(),{estado:'recusado',motivo:'ARQUIVO_GRANDE'});
 assert.deepEqual(http413.acoes(),['receber','enviar','recusar']);
});

test('falha ao gerar vira recusa FALHA_LOCAL; resposta perdida do envio permite nova tentativa',async()=>{
 const falha=aparelho({gerar:async()=>{throw Error('IndexedDB');}});
 assert.deepEqual(await falha.envio.passo(),{estado:'recusado',motivo:'FALHA_LOCAL'});
 const vazio=aparelho({gerar:async()=>null});
 assert.equal((await vazio.envio.passo()).motivo,'FALHA_LOCAL');
 let n=0;
 const perdida=aparelho({respostas:{enviar:()=>{if(n++===0)throw Object.assign(Error('x'),{code:'SUPORTE_INDISPONIVEL'});return {aceito:true};}}});
 assert.equal(await perdida.envio.passo(),null);
 assert.equal((await perdida.envio.passo()).estado,'enviado');
 const tarde=aparelho({respostas:{enviar:()=>({aceito:false,estado:'vencido'})}});
 assert.deepEqual(await tarde.envio.passo(),{estado:'nao_aceito'});
});

test('não envia: desabilitado, offline, fila não pronta, outra conta, sessão trocada no meio, pedido vencido ou malformado',async()=>{
 const casos={
  desabilitado:aparelho({opcoes:{habilitado:false}}),
  'sem função de gerar':aparelho({opcoes:{sync:{diagnosticoPronto:()=>true}}}),
  'vínculo de outra conta':aparelho({opcoes:{obterVinculo:async()=>({conta:id(9),instalacao_id:id(2),prova_instalacao:PROVA})}}),
  'conta inativa na tela':aparelho({opcoes:{ativo:()=>false}}),
 };
 for(const [nome,a] of Object.entries(casos)){assert.equal(await a.envio.passo(),null,nome);assert.deepEqual(a.acoes(),[],nome);}
 const off=aparelho();off.offline();assert.equal(await off.envio.passo(),null);assert.deepEqual(off.acoes(),[]);
 const fila=aparelho();fila.indisponivel();assert.equal(await fila.envio.passo(),null);assert.deepEqual(fila.acoes(),[]);
 const vencido=aparelho({pedido:{id:id(4),expira_em:new Date(9000).toISOString()}});
 assert.equal(await vencido.envio.passo(),null);assert.deepEqual(vencido.acoes(),['receber']);
 const torto=aparelho({pedido:{id:'x',expira_em:new Date(400000).toISOString()}});
 assert.equal(await torto.envio.passo(),null);assert.deepEqual(torto.acoes(),['receber']);
 // A conta muda enquanto o arquivo é gerado: nada sai para o servidor.
 const troca=aparelho({gerar:async ctx=>{ctx.trocar();return {dados:ARQUIVO};}});
 assert.equal(await troca.envio.passo(),null);assert.deepEqual(troca.acoes(),['receber']);
 const fechado=aparelho();fechado.envio.fechar();assert.equal(await fechado.envio.passo(),null);assert.deepEqual(fechado.acoes(),[]);
});

test('canal ainda não aplicado no servidor: uma consulta e pausa longa, sem repetir a cada minuto',async()=>{
 const a=aparelho({respostas:{receber:()=>{throw Object.assign(Error('x'),{code:'CANAL_AUSENTE',status:404});}}});
 assert.equal(await a.envio.passo(),null);assert.equal(await a.envio.passo(),null);
 assert.deepEqual(a.acoes(),['receber']);
 a.tempo+=PAUSA_CANAL_INDISPONIVEL_MS;await a.envio.passo();
 assert.deepEqual(a.acoes(),['receber','receber']);
 // Instalação ainda não registrada pelo suporte: pausa curta.
 const b=aparelho({respostas:{receber:()=>{throw Object.assign(Error('x'),{code:'SUPORTE_RECUSADO',status:403});}}});
 await b.envio.passo();await b.envio.passo();assert.deepEqual(b.acoes(),['receber']);
 b.tempo+=120000;await b.envio.passo();assert.deepEqual(b.acoes(),['receber','receber']);
});

test('API: desabilitada não faz rede; erros do banco viram códigos fixos, sem a mensagem original',async()=>{
 let rede=0;
 const off=criarApiArquivoPendencias({habilitado:false,requisitar:async()=>{rede++;}});
 await assert.rejects(off.listar(),{code:'SUPORTE_DESATIVADO'});assert.equal(rede,0);
 const chamadas=[];
 const api=criarApiArquivoPendencias({habilitado:true,requisitar:async(caminho,opcoes)=>{chamadas.push([caminho,JSON.parse(opcoes.body)]);return {ok:true};}});
 await api.baixar(id(4));await api.apagar(id(4));await api.cancelar(id(4));await api.solicitar({id:id(4),usuario_id:id(1),instalacao_id:id(2)});
 assert.deepEqual(chamadas.map(c=>[c[0],c[1].acao]),[['rpc/integracao_suporte_pendencias','baixar'],['rpc/integracao_suporte_pendencias','apagar'],['rpc/integracao_suporte_pendencias','cancelar'],['rpc/integracao_suporte_pendencias','solicitar']]);
 await assert.rejects(api.chamar('outra'),{code:'SUPORTE_RECUSADO'});await assert.rejects(api.chamar('listar',[]),{code:'SUPORTE_RECUSADO'});
 for(const [status,code,esperado] of [[404,'PGRST202','CANAL_AUSENTE'],[413,'','ARQUIVO_GRANDE'],[403,'42501','SUPORTE_RECUSADO'],[400,'22023','SUPORTE_RECUSADO'],[500,'XX000','SUPORTE_INDISPONIVEL'],[undefined,'SESSAO_EXPIRADA','SESSAO_EXPIRADA']]){
  const falha=criarApiArquivoPendencias({habilitado:true,requisitar:async()=>{throw erroCom(status,code);}});
  await assert.rejects(falha.listar(),e=>e.code===esperado&&!/privado/.test(e.message)&&e.cause===undefined,esperado);
 }
});

test('tela do operador: explica a guarda, lista os estados e só oferece baixar o que chegou',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'integracao-suporte-arquivos-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
    import Painel,{textoEstadoArquivo} from './src/SuporteArquivosPendencias.jsx';
    export {textoEstadoArquivo};export const render=props=>renderToStaticMarkup(<Painel {...props}/>);`,
    resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent',define:{'import.meta.env':'{}'}});
  const {render,textoEstadoArquivo}=createRequire(import.meta.url)(arquivo);
  const html=render({conta:id(1),habilitado:true,dispositivos:[{usuario_id:id(2),instalacao_id:id(20),nome:'Conta A'}],disponivel:()=>true,api:{listar:async()=>({arquivos:[]})}});
  assert.match(html,/<section class="suporte-arquivos" aria-label="Arquivos de pendências">/);
  assert.match(html,/Só o operador do suporte lê o arquivo; ele fica guardado por 15 dias/);
  assert.match(html,/Pedir arquivo de pendências/);assert.match(html,/Conta A · 00000000/);
  assert.doesNotMatch(html,/role="alert"/);
  assert.equal(textoEstadoArquivo({estado:'enviado'}),'Arquivo recebido');
  assert.match(textoEstadoArquivo({estado:'vencido',motivo:'EXPIRADO'}),/^Pedido vencido: o aparelho não respondeu a tempo/);
  assert.match(textoEstadoArquivo({estado:'recusado',motivo:'ARQUIVO_GRANDE'}),/Baixar somente pendências/);
  assert.equal(textoEstadoArquivo({estado:'<x>',motivo:'<y>'}),'Estado não reconhecido');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('ligações: o painel entra na tela do Suporte remoto e o envio roda junto do executor, uma vez',()=>{
 const ler=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 const tela=ler('../src/SuporteRemoto.jsx'),executor=ler('../src/SuporteRemotoExecutor.jsx'),dados=ler('../src/use-dados-compartilhados.js');
 assert.equal(tela.match(/<SuporteArquivosPendencias\b/g)?.length,1);
 assert.equal(executor.match(/criarEnvioArquivoPendencias\(/g)?.length,1);
 assert.match(executor,/executor\.fechar\(\);arquivo\.fechar\(\);/);
 // O botão da tela e o envio ao suporte usam a mesma geração do arquivo.
 assert.match(dados,/const gerarArquivoPendencias=async\(\)=>\{/);
 assert.match(dados,/const gerado=await gerarArquivoPendencias\(\);/);
 assert.match(dados,/exportarSomentePendencias,gerarArquivoPendencias,/);
});
