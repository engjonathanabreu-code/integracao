import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {destinatariosPedidoConclusao,agruparAvisosPorMeta} from '../src/metas-avisos.js';

const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const sino=readFileSync(new URL('../src/NotificacoesUsuario.jsx',import.meta.url),'utf8');

test('USO-M5: pedido de conclusão vai para quem pode aprovar, não para o setor inteiro',()=>{
 const usuarios=[{id:'erp_a',setor:'diretoria'},{id:'erp_b',setor:'diretoria',podeAprovar:false},{id:'erp_c',setor:'posprotocolo',podeAprovar:true},{id:'erp_d',setor:'diretoria',ativo:false},{id:'erp_e',setor:'diretoria'}];
 const pode=u=>u.podeAprovar??u.setor==='diretoria';
 assert.deepEqual(destinatariosPedidoConclusao(usuarios,pode,'erp_e'),{usuarios:['erp_a','erp_c'],setores:[]},'sem inativos, sem quem não aprova e sem quem pediu');
 assert.deepEqual(destinatariosPedidoConclusao([],pode,'erp_e'),{usuarios:[],setores:['diretoria']},'sem aprovador conhecido, o aviso volta ao setor como antes');
 assert.deepEqual(destinatariosPedidoConclusao([{id:'erp_e',setor:'diretoria'}],pode,'erp_e'),{usuarios:[],setores:['diretoria']});
 assert.match(app,/titulo:`Conclusão solicitada: \$\{q\.titulo\}`[^\n]*\.\.\.destinatariosPedidoConclusao\(d\.usuarios,aprovaMetas,usuario\.id\),metaId:q\.id\}/,'usa a mesma regra do botão Aprovar');
});

test('USO-M5: avisos da mesma meta viram uma linha no sino, e os de outros assuntos seguem separados',()=>{
 const lista=[
  {id:'n4',metaId:'mt1',titulo:'Conclusão aprovada: A'},
  {id:'n3',titulo:'Mensagem de Ana'},
  {id:'n2',metaId:'mt1',titulo:'Conclusão solicitada: A'},
  {id:'n1',metaId:'mt1',titulo:'Nova meta: A'},
  {id:'n0',metaId:'mt2',titulo:'Nova meta: B'},
  {id:'v1',titulo:'Meta vencida: A'},
 ];
 const linhas=agruparAvisosPorMeta(lista);
 assert.deepEqual(linhas.map(l=>[l.id,l.grupo]),[['n4',['n4','n2','n1']],['n3',['n3']],['n0',['n0']],['v1',['v1']]]);
 assert.equal(linhas[0].titulo,'Conclusão aprovada: A','a linha mostra o aviso mais recente');
 assert.deepEqual(agruparAvisosPorMeta(undefined),[]);
 for(const k of ['Nova meta','Conclusão aprovada','Conclusão recusada'])assert.match(app,new RegExp(`titulo: ?\`${k}: [^\\n]*metaId: ?(q|m)\\.id`),`${k} leva a meta`);
});

test('USO-M5: ler, marcar ou arquivar a linha vale para todos os avisos da meta, e o contador conta linhas',()=>{
 assert.match(sino,/lista=agruparAvisosPorMeta\(todas\)\.slice\(0,50\)/);
 assert.match(sino,/qtdNaoLidas=agruparAvisosPorMeta\(naoLidas\)\.length/);
 assert.match(sino,/aria-label=\{`Notificações, \$\{qtdNaoLidas\} não lidas`\}/);
 assert.match(sino,/onClick=\{\(\)=>\{executar\(n\.grupo,'ler'\);setAberto\(false\);/);
 assert.match(sino,/executar\(n\.grupo,'ler'\)\}>Marcar lida/);
 assert.match(sino,/executar\(n\.grupo,arquivadas\?'restaurar':'arquivar'\)/);
 assert.doesNotMatch(sino,/executar\(\[n\.id\]/,'nenhuma ação vale só para um aviso do grupo');
});
