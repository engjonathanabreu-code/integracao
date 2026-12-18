// Pedido de 07/12/2026: resolver pendência de forma mais fácil, em uma janela
// (popup) que diz qual é a alteração, o que aconteceu e o que a pessoa precisa
// escolher. A lógica de resolução é a mesma de antes; muda a apresentação e
// há um atalho fora da lista. Somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const FICHA=JSON.stringify(['processos','ficha-1']);
const ed=(antes,depois)=>({colecao:'processos',id:'ficha-1',antes:{existe:true,valor:{id:'ficha-1',codigo:'TST01_104',...antes}},depois:{existe:true,valor:{id:'ficha-1',codigo:'TST01_104',...depois}}});
const item=(id,ordem,extra={})=>({id,pedido:id,ordem,estado:'pendente_local',tentativas:0,falhas:0,proximaTentativa:0,dependencias:[],
 original:{unidade:FICHA,recursos:[FICHA],modulo:'processos',dependencias:[],operacoes:[],preparar:true,intencao:{edicoes:[ed({telefone:'1'},{telefone:'2'})],arquivos:{}}},...extra});
const recusa=item('aaaaaaaa-0000-4000-8000-000000000001',1,{estado:'bloqueado_conflito',tentativas:1,erro:{codigo:'PT409',categoria:'conflito',fase:'preparacao',status:409,rejeicaoConfirmada:true}});
const espera=n=>item(`bbbbbbbb-0000-4000-8000-00000000000${n}`,1+n,{dependencias:[recusa.id]});
const conflitos=[{chave:'k1',caminho:['processos','ficha-1','telefone'],base:'1',local:'2',remoto:'3'}];
const previa={id:recusa.id,item:recusa,conflitos,dados:{processos:[{id:'ficha-1',codigo:'TST01_104'}]},edicoes:recusa.original.intencao.edicoes};

async function comTela(fn){
 const dir=await mkdtemp(join(tmpdir(),'integracao-popup-pendencia-'));
 try{
  const arquivo=join(dir,'ui.cjs');
  await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
    import Pendencias from './src/PendenciasSincronizacao.jsx';
    export const render=sync=>renderToStaticMarkup(<Pendencias sync={sync} abrirRegistro={()=>{}}/>);`,
    resolveDir:fileURLToPath(new URL('../',import.meta.url)),sourcefile:'ui.jsx',loader:'jsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:arquivo,logLevel:'silent'});
  await fn(createRequire(import.meta.url)(arquivo).render);
 }finally{await rm(dir,{recursive:true,force:true});}
}

test('a revisão abre em janela própria, fora da lista recolhida, com os três blocos em ordem',()=>comTela(render=>{
 const html=render({pendencias:[recusa,espera(1),espera(2)],previaPendencia:previa,abrirPendencia(){},fecharPrevia(){},resolverPendencia(){}});
 assert.match(html,/class="modal-fundo" role="dialog" aria-modal="true" aria-label="Resolver pendência"/);
 // Fora do <details>: aparece mesmo com a lista recolhida.
 assert.ok(html.indexOf('</details>')<html.indexOf('role="dialog"'),'a janela não fica dentro da lista recolhida');
 const ordem=['Resolver pendência</h2>','>Alteração<','Há 2 outras alterações esperando por esta','>O que aconteceu<','>O que você precisa fazer<','Revisar alterações simultâneas','Sua alteração: 2','Valor atual compartilhado: 3','Salvar escolhas e continuar','Fechar prévia'].map(t=>html.indexOf(t));
 assert.ok(ordem.every(i=>i>=0),`todos os trechos presentes: ${ordem}`);
 assert.deepEqual(ordem,[...ordem].sort((a,b)=>a-b),'na ordem: qual alteração, o que aconteceu, o que fazer');
 // O botão de salvar nasce bloqueado e diz quantas escolhas faltam.
 assert.match(html,/0 de 1 campo escolhido\. Escolha uma opção em cada campo para continuar\./);
 assert.match(html,/<button class="btn btn-sm btn-primario" disabled="">Salvar escolhas e continuar<\/button>/);
 assert.match(html,/aria-label="Fechar janela da pendência"/);
 // A região de sempre continua existindo, para leitores de tela e jornadas de navegador.
 assert.match(html,/<section aria-label="Prévia da recuperação"/);
}));

test('quantas alterações esperam: singular, plural e nenhuma',()=>comTela(render=>{
 const base={previaPendencia:previa,abrirPendencia(){},fecharPrevia(){}};
 assert.match(render({...base,pendencias:[recusa,espera(1)]}),/Há 1 outra alteração esperando por esta\. Ela segue sozinha/);
 assert.doesNotMatch(render({...base,pendencias:[recusa]}),/esperando por esta/);
}));

test('atalho "Resolver pendência agora" fora da lista: só quando há o que revisar, e some com a janela aberta',()=>comTela(render=>{
 const sync={pendencias:[recusa,espera(1)],abrirPendencia(){},fecharPrevia(){},flush(){},reopen(){}};
 const html=render(sync);
 assert.equal(html.match(/Resolver pendência agora/g)?.length,1);
 assert.ok(html.indexOf('Resolver pendência agora')<html.indexOf('<details'),'o atalho fica antes da lista recolhida');
 assert.doesNotMatch(html,/role="dialog"/);
 assert.doesNotMatch(render({...sync,previaPendencia:previa}),/Resolver pendência agora/);
 // Sem ação de abrir (tela somente leitura) ou sem nada em revisão, não há atalho.
 assert.doesNotMatch(render({...sync,abrirPendencia:undefined}),/Resolver pendência agora/);
 assert.doesNotMatch(render({...sync,pendencias:[item('cccccccc-0000-4000-8000-000000000009',9)]}),/Resolver pendência agora/);
}));
