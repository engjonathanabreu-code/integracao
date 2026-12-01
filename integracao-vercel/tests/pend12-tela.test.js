// PEND-12 (tela, frente 9 da Fase 1): toda pendência com ação.
// Regras puras da tela (src/acoes-pendencias.js) e o que a fila faz quando a
// tela pede uma saída. Fila real com IndexedDB em memória e relógio simulado,
// sobre a fila fictícia de referência (tests/fixtures/fila-ficticia-fase1.json);
// somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {provaParaDescartar,provaParaArquivarComCopia,levaArquivo,DIAS_ARQUIVAR_COM_COPIA} from '../src/saidas-pendencias.js';
import {recuperarAnexosMetas} from '../src/recuperacao-anexos-metas.js';
import {carregarFilaFicticia,CONTA} from './apoio-fila-ficticia.js';

const DIA=86400000;

// Defeito achado na integração da onda 1: o anexo de meta ainda não preparado
// aceitava o descarte de "nunca enviado"; os bytes ficavam no armazenamento
// local e, com o item encerrado, a cópia de recuperação deixava de reuni-los.
test('PEND-12 anexo de meta ainda não enviado: sem descarte nem arquivamento, e a cópia continua reunindo os bytes',async()=>{
 const f=await carregarFilaFicticia(),agora=f.relogio.agora,id=f.id('meta-anexo');
 try{
  const item=(await f.fila.listar(CONTA)).find(i=>i.id===id);
  assert.equal(item.estado,'pendente_local');
  assert.equal(levaArquivo(item),true,'leva arquivo: os bytes estão só neste aparelho');
  assert.equal(provaParaDescartar(item,agora),null);
  assert.equal(provaParaArquivarComCopia(item,agora+DIAS_ARQUIVAR_COM_COPIA*DIA),null);
  // A fila decide de novo e nega, sem mudar o item.
  const antes=f.ler('meta-anexo');
  for(const saida of ['descarte','arquivar_com_copia']){
   assert.equal((await f.fila.provaSemGravacao(CONTA,id,{saida})).prova,null,saida);
   await assert.rejects(f.fila.encerrarSemGravacao(CONTA,id,{saida,copiaBaixada:true}),{code:'REVISAO_NECESSARIA'});
  }
  f.relogio.agora+=DIAS_ARQUIVAR_COM_COPIA*DIA;
  await assert.rejects(f.fila.encerrarSemGravacao(CONTA,id,{saida:'arquivar_com_copia',copiaBaixada:true}),{code:'REVISAO_NECESSARIA'});
  assert.deepEqual(f.ler('meta-anexo'),antes,'o item fica exatamente como estava');
  // A cópia de recuperação continua levando os bytes do anexo.
  const chave='integracao-meta-arq-v1-ficticio',storage={get:async k=>k===chave?'data:application/pdf;base64,AAAA':null};
  const copia=await recuperarAnexosMetas({diario:await f.fila.exportar(CONTA),conta:CONTA,storage});
  assert.deepEqual(Object.keys(copia.arquivos),[chave]);
  // Outros itens de meta sem anexo novo continuam com a saída de antes.
  const comentario=(await f.fila.listar(CONTA)).find(i=>i.id===f.id('meta-comentario'));
  assert.equal(provaParaDescartar(comentario,f.relogio.agora),'nunca_enviado');
  // Uma edição de meta que só mantém um anexo já existente não leva arquivo novo.
  const anexo={id:'a1',chave:'integracao-meta-arq-v1-antigo'};
  const mantem={original:{intencao:{edicoes:[{colecao:'metas',id:'m',antes:{existe:true,valor:{id:'m',arquivos:[anexo]}},depois:{existe:true,valor:{id:'m',arquivos:[anexo],titulo:'novo'}}}],arquivos:{}}}};
  assert.equal(levaArquivo(mantem),false);
  // Meta nova já com anexo, e rascunho antigo que acrescenta anexo: levam arquivo.
  assert.equal(levaArquivo({original:{intencao:{edicoes:[{colecao:'metas',id:'m',antes:{existe:false},depois:{existe:true,valor:{id:'m',arquivos:[anexo]}}}]}}}),true);
  assert.equal(levaArquivo({original:{legado:{before:{metas:[{id:'m',arquivos:[]}]},after:{metas:[{id:'m',arquivos:[anexo]}]}},intencao:{edicoes:[]}}}),true);
 }finally{await f.fila.fechar();}
});
