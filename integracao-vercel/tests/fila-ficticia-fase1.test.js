// PEND-12 (Fase 1): a fila fictícia de referência (formato do commit f0ef086)
// aberta pelo código desta branch. Nada some e nada muda de estado sem motivo.
//
// Quem mudar de propósito o que a fila faz ao abrir acrescenta a mudança em
// MUDANCAS_AO_ABRIR, com o motivo. O arquivo da fila não é regenerado para um
// teste passar: ele é o formato que já está gravado nos aparelhos.
// Fila real com IndexedDB em memória e relógio simulado; somente dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {processarIntencao,checksumIntencao} from '../src/fila-intencoes.js';
import {criarDiarioCompartilhado} from '../src/diario-compartilhado.js';
import {terminal,motivoEspera,revisaoDeRecusa,VERSAO_REGRAS_STATUS_CRM,VERSAO_REGRAS_CONFIRMACAO} from '../src/estado-sincronizacao.js';
import {resumoDiagnostico,VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';
import {validarReciboOperacoes} from '../src/recibo-operacoes.js';
import {carregarFilaFicticia,lerFilaFicticia,ordenarBanco,CONTA,CONTA_B,CONTA_C,CONTA_CAMPO,CONTAS} from './apoio-fila-ficticia.js';

const MAX=Number.MAX_SAFE_INTEGER;
const daConta=(itens,conta)=>itens.filter(i=>i.conta===conta);
const chave=i=>i.conta+'|'+i.id;
const imutaveis=({conta,id,pedido,checksum,original,ordem,payload,preparado,recibo,criadoEm})=>({conta,id,pedido,checksum,original,ordem,payload,preparado,recibo,criadoEm});

test('o arquivo da fila fictícia é íntegro e descreve cada item',async()=>{
 const f=lerFilaFicticia(),{intencoes,originais,sequencias}=f.banco;
 assert.deepEqual(Object.keys(f.contas),CONTAS);
 assert.deepEqual(f.banco,ordenarBanco(f.banco),'o arquivo já está na ordem em que é comparado');
 assert.equal(new Set(intencoes.map(chave)).size,intencoes.length,'identificador repetido na mesma conta');
 for(const i of intencoes){
  // O conteúdo original de cada intenção chegou inteiro ao arquivo: o checksum gravado pela fila confere.
  assert.equal(await checksumIntencao(i.original),i.checksum,i.id);
  assert.equal(i.original.protocolo,2);
  assert.equal(i.clienteVersao,f.versaoCliente);
  for(const d of i.dependencias||[])assert.ok(intencoes.some(x=>x.conta===i.conta&&x.id===d),`dependência ${d} de ${i.id} ausente`);
  if(i.substituidaPor)assert.ok(intencoes.some(x=>x.conta===i.conta&&x.id===i.substituidaPor));
 }
 for(const o of originais)assert.equal(await checksumIntencao(o.texto),o.checksum);
 for(const s of sequencias)assert.ok(s.valor>=Math.max(...daConta(intencoes,s.conta).map(i=>i.ordem)));
 // Todo item tem rótulo, e todo rótulo aponta para um item no estado que ele descreve.
 const rotulados=new Map(Object.entries(f.rotulos).map(([nome,r])=>[r.conta+'|'+r.id,{nome,...r}]));
 assert.equal(rotulados.size,Object.keys(f.rotulos).length,'dois rótulos para o mesmo item');
 assert.deepEqual([...rotulados.keys()].sort(),intencoes.map(chave).sort());
 for(const i of intencoes){
  const r=rotulados.get(chave(i));
  assert.deepEqual([r.estado,r.modulo],[i.estado,i.original.modulo],r.nome);
  assert.ok(r.descricao.length>20,r.nome);
 }
 // Os recibos que o servidor fictício emitiu são os dos pedidos que o aparelho tem (ou que ele não sabe que foram gravados).
 for(const [pedido,recibo] of Object.entries(f.recibosNoServidor)){
  const item=intencoes.find(i=>i.conta===CONTA&&i.pedido===pedido);
  assert.ok(item,pedido);
  if(item.recibo)assert.deepEqual(item.recibo,recibo);
  if(recibo.protocoloRecibo)assert.equal(validarReciboOperacoes(recibo,item.payload,pedido),true);
 }
 assert.equal(f.versaoCliente,VERSAO_CLIENTE,'nos testes o identificador do build é o mesmo que gravou o arquivo: nenhuma retomada "por versão" dispara ao abrir');
});

test('a fila fictícia cobre os estados, os recibos, os anexos, os dependentes, a gravação de vários registros e o rascunho antigo',()=>{
 const f=lerFilaFicticia(),{intencoes}=f.banco,rot=n=>intencoes.find(i=>i.conta===f.rotulos[n].conta&&i.id===f.rotulos[n].id);
 // Todos os estados que a fila grava (legado_revisao e persistencia_falhou não ficam no IndexedDB).
 assert.deepEqual([...new Set(intencoes.map(i=>i.estado))].sort(),
  ['bloqueado_conflito','bloqueado_validacao','confirmado','confirmado_aguardando_leitura','dispensado','falha_transitoria','pendente_local','resultado_desconhecido','substituido']);
 // Com recibo (antigo e tipado) e sem recibo, entre os vivos e entre os encerrados.
 const vivos=intencoes.filter(i=>!terminal(i));
 assert.ok(vivos.some(i=>i.recibo?.protocoloRecibo===1)&&vivos.some(i=>i.recibo&&!i.recibo.protocoloRecibo)&&vivos.some(i=>!i.recibo&&i.enviadoEm)&&vivos.some(i=>!i.enviadoEm));
 assert.ok(intencoes.some(i=>i.estado==='confirmado'&&i.recibo.protocoloRecibo===1)&&intencoes.some(i=>i.estado==='confirmado'&&!i.recibo.protocoloRecibo));
 // Recusa comprovada, recusa não comprovada (antes e depois da consulta do pedido), resultado desconhecido.
 assert.deepEqual([rot('recusa-varios'),rot('recusa-nao-comprovada'),rot('recusa-nao-comprovada-consultada')].map(i=>[i.estado,i.erro.rejeicaoConfirmada,!!i.reciboReconciliacaoConsultado,revisaoDeRecusa(i)]),
  [['bloqueado_validacao',true,false,true],['bloqueado_validacao',false,false,false],['bloqueado_validacao',false,true,false]]);
 // O aparelho não sabe, mas o servidor gravou: só a consulta do pedido distingue os dois "resultado desconhecido".
 assert.deepEqual(['resposta-perdida','desconhecido-rede'].map(n=>[rot(n).estado,!!rot(n).recibo,Object.hasOwn(f.recibosNoServidor,rot(n).pedido)]),
  [['resultado_desconhecido',false,true],['resultado_desconhecido',false,false]]);
 // Reserva ativa no momento da fotografia e reserva abandonada, já vencida.
 assert.ok(rot('reserva-ativa').leaseAte>f.geradaEm&&rot('reserva-ativa').dono&&rot('reserva-ativa').reserva);
 assert.ok(rot('reserva-abandonada').leaseAte<f.geradaEm&&rot('reserva-abandonada').enviadoEm&&!rot('reserva-abandonada').erro);
 // Com anexo: junto de uma gravação de dados, em arquivo de valor inteiro e como anexo de meta (unidade própria).
 assert.deepEqual(Object.keys(rot('recusa-anexo').original.intencao.arquivos),['integracao-foto-v4-ficticia-10']);
 assert.ok(rot('recusa-anexo').original.recursos.includes('arquivo:integracao-foto-v4-ficticia-10')&&Object.keys(rot('recusa-anexo').preparado.sent).length===1);
 assert.equal(rot('comercial-v1').original.unidade,'arquivo:'+CONTA+'|integracao-comercial-offline-v1');
 assert.match(rot('meta-anexo').original.unidade,/^anexo-meta:/);assert.ok(rot('meta-anexo').original.apos.length);
 // Com dependentes: mesma unidade, cadeia transitiva por gravações de vários registros, identidade criada, `apos` e arquivo.
 // O relógio é o da fotografia: a espera depende de quem está em reserva naquele momento (PEND-10).
 const espera=n=>{const i=rot(n),m=motivoEspera(i,daConta(intencoes,i.conta),f.geradaEm);return m&&[f.rotulos[n].conta,m.itemId,m.causaRaiz.itemId];};
 const idDe=n=>f.rotulos[n].id;
 // Fase 1, PEND-10: dep-c não toca nenhuma ficha da raiz recusada e não cruza campo com dep-b na ficha 8;
 // deixou de esperar. dep-d (mesma ficha 9, mesmo campo) continua atrás de dep-c, que agora é quem anda.
 assert.deepEqual(['corr-crm','dep-b','dep-c','dep-d','corr-anexo','dep-evento','meta-anexo','foto-v2','legado-rascunho'].map(espera),[
  [CONTA,idDe('recusa-crm'),idDe('recusa-crm')],[CONTA,idDe('recusa-varios'),idDe('recusa-varios')],null,[CONTA,idDe('dep-c'),idDe('dep-c')],
  [CONTA,idDe('recusa-anexo'),idDe('recusa-anexo')],[CONTA,idDe('recusa-evento'),idDe('recusa-evento')],[CONTA,idDe('meta-comentario'),idDe('meta-comentario')],[CONTA,idDe('foto-v1'),idDe('foto-v1')],
  [CONTA,idDe('legado-tentativa-recusada'),idDe('legado-tentativa-recusada')]]);
 assert.ok(rot('dep-evento').original.referencias.some(r=>rot('recusa-evento').original.criadas.includes(r)),'o dependente referencia a identidade que a raiz criaria');
 assert.equal(motivoEspera(rot('seguinte-da-divergente'),daConta(intencoes,CONTA)),null);
 // Item de vários registros: uma gravação, duas fichas, dois recursos.
 const registros=i=>i.original.recursos.filter(r=>r.startsWith('["processos"'));
 assert.deepEqual(['recusa-varios','dep-b','dep-c','dep-d'].map(n=>registros(rot(n)).length),[2,2,2,1]);
 assert.equal(registros(rot('dep-b')).filter(r=>registros(rot('recusa-varios')).includes(r)).length,1,'dep-b divide uma ficha com a raiz');
 assert.equal(registros(rot('dep-c')).filter(r=>registros(rot('recusa-varios')).includes(r)).length,0,'dep-c não toca nenhuma ficha da raiz');
 // Item legado: tentativa do rascunho do protocolo 1 (recusada, e com recibo) e o original bruto preservado.
 assert.deepEqual(['legado-tentativa-recusada','legado-tentativa-com-recibo'].map(n=>[rot(n).original.preparar,rot(n).estado,!!rot(n).erro,!!rot(n).recibo,rot(n).payload.length]),
  [[false,'bloqueado_validacao',false,false,1],[false,'confirmado_aguardando_leitura',false,true,1]]);
 assert.deepEqual(f.banco.originais.map(o=>[o.conta,o.protocoloOrigem,o.estado]),[[CONTA,1,'aguardando_classificacao'],[CONTA_B,1,'aguardando_classificacao'],[CONTA_C,1,'aguardando_classificacao']]);
 assert.deepEqual(Object.keys(f.rascunhosLegados),[CONTA,CONTA_B,CONTA_C]);
 // Os grupos que os aparelhos relatam em produção (fase1-antes.md, consulta 1) existem na fila fictícia.
 // Dois deles mudaram de nome no relato desde o PEND-07: metas/SEM_ERRO do rascunho recusado é LEGAD, e o OUTRO das recusas locais é SVINC.
 const relatados=new Set(CONTAS.flatMap(c=>resumoDiagnostico(daConta(intencoes,c))).map(g=>[g.estado,g.modulo,g.codigo].join('/')));
 for(const grupo of ['pendente_local/arquivos/SEM_ERRO','pendente_local/processos/SEM_ERRO','bloqueado_validacao/processos/23514','pendente_local/metas/SEM_ERRO','bloqueado_conflito/arquivos/PT409',
  'bloqueado_validacao/processos/SVINC','confirmado_aguardando_leitura/usuarios/LEITURA_DIVERGENTE','pendente_local/outros/SEM_ERRO','bloqueado_validacao/outros/P0001','bloqueado_validacao/processos/P0001',
  'confirmado_aguardando_leitura/arquivos/TRANSPORTE','confirmado_aguardando_leitura/outros/LEITURA_DIVERGENTE','bloqueado_conflito/metas/PT409','pendente_local/remessas/SEM_ERRO','bloqueado_validacao/eventos/23P01',
  'bloqueado_validacao/metas/LEGAD'])assert.ok(relatados.has(grupo),grupo);
});

// O que o código desta branch muda ao abrir a fila (fila.listar roda a migração
// da abertura). Cada entrada diz o motivo e devolve o item como deve ficar.
const MUDANCAS_AO_ABRIR={
 // PEND-01: a recusa do espelho do status do CRM é rearmada a cada abertura,
 // mesmo pedido e mesma carga, com a consulta do recibo antes do reenvio.
 // (statusCrmRearmadoEm já está no item: é a data do primeiro rearme.)
 'recusa-crm':(i,agora)=>({...i,estado:'resultado_desconhecido',statusCrmRegrasVersao:VERSAO_REGRAS_STATUS_CRM,proximaTentativa:agora,atualizadoEm:agora}),
 // Fase 1, PEND-11: as regras da junção mudaram (VERSAO_REGRAS_CONFIRMACAO 2 -> 3). O conflito achado na
 // preparação, antes de qualquer envio, ganha uma única nova preparação: mesmo pedido, nada enviado, e o
 // marcador da versão gravado. Se o conflito persistir, volta à revisão e não é tentado de novo.
 'conflito-preparacao-meta':(i,agora)=>({...i,estado:'pendente_local',fase:'preparacao',conflitoRegrasVersao:VERSAO_REGRAS_CONFIRMACAO,proximaTentativa:agora,atualizadoEm:agora}),
 // Fusão de versões de arquivo (coalescerArquivos): no aparelho de campo que
 // não abria desde antes dela, só a versão mais nova continua viva; as outras
 // ficam arquivadas como substituídas, com os bytes e o estado anterior.
 ...Object.fromEntries([1,2,3,4,5,6].map(n=>['campo-parado-v'+n,(i,agora,id)=>({...i,estado:'substituido',substituidaPor:id('campo-parado-v7'),atualizadoEm:agora,
  decisao:{tipo:'versao_de_arquivo_superada',em:agora,por:id('campo-parado-v7'),estadoAnterior:i.estado}})])),
 // A sobrevivente deixa de esperar as versões que superou.
 'campo-parado-v7':i=>({...i,dependencias:[]}),
 // Fase 1, PEND-09: recusa comprovada no envio, sem recibo, ganha uma nova tentativa do mesmo pedido por
 // build novo (até 5), com a consulta do recibo antes. Na fila gravada nenhum item tem o marcador: foram
 // recusados pelo código de antes, ou seja, por outro build. Mesmo pedido, mesma carga; o marcador guarda
 // o build e a contagem. recusa-anexo e recusa-evento não: a correção que espera atrás delas
 // (corr-anexo, dep-evento) é composta com elas na passagem. recusa-crm fica com o PEND-01; conflitos
 // (PT409) com a junção automática; a recusa local de vínculo e a não comprovada não saem desta regra;
 // permissão negada (recusa-permissao) e registro indisponível (recusa-indisponivel) ficam na revisão.
 ...Object.fromEntries(['recusa-varios','recusa-notificacao'].map(n=>[n,(i,agora)=>({...i,estado:'resultado_desconhecido',
  reenvioVersao:{versao:VERSAO_CLIENTE,reenvios:1,em:agora},proximaTentativa:agora,atualizadoEm:agora})])),
};

test('abrir a fila fictícia com o código da branch: nada some e nada muda de estado sem motivo',async()=>{
 const f=await carregarFilaFicticia(),gravado=f.dados.banco,agora=f.dados.geradaEm;
 assert.deepEqual(f.fotografia(),gravado,'carregada como está no arquivo, antes de qualquer abertura');
 assert.deepEqual(await f.fila.contarPorConta(),{[CONTA]:46,[CONTA_B]:2,[CONTA_CAMPO]:7},'alterações não encerradas por conta, antes da abertura');
 const listados={};
 for(const conta of CONTAS)listados[conta]=await f.fila.listar(conta);
 const aberto=f.fotografia();
 // Nada some: os mesmos itens, na mesma ordem, e o que nunca muda continua igual em todos.
 assert.deepEqual(aberto.intencoes.map(chave),gravado.intencoes.map(chave));
 assert.deepEqual(aberto.intencoes.map(imutaveis),gravado.intencoes.map(imutaveis),'original, checksum, pedido, ordem, carga, preparo e recibo não mudam ao abrir');
 assert.deepEqual([aberto.originais,aberto.sequencias],[gravado.originais,gravado.sequencias]);
 for(const conta of CONTAS)assert.deepEqual(listados[conta].map(i=>i.id),daConta(aberto.intencoes,conta).map(i=>i.id),conta);
 // Nada muda sem motivo: só os itens previstos, e exatamente como previsto.
 const mudaram=aberto.intencoes.filter((i,n)=>{try{assert.deepEqual(i,gravado.intencoes[n]);return false;}catch{return true;}}).map(i=>f.rotuloDe(i.id,i.conta));
 assert.deepEqual(mudaram.sort(),Object.keys(MUDANCAS_AO_ABRIR).sort());
 for(const [rotulo,depois] of Object.entries(MUDANCAS_AO_ABRIR)){
  const antes=gravado.intencoes.find(i=>i.id===f.id(rotulo)&&i.conta===f.dados.rotulos[rotulo].conta);
  assert.deepEqual(f.ler(rotulo),depois(antes,agora,f.id),rotulo);
 }
 // Nenhum item encerrado volta a ficar pendente, e nenhum pendente é encerrado sem decisão registrada.
 for(const [n,i] of aberto.intencoes.entries()){
  const antes=gravado.intencoes[n];
  if(terminal(antes))assert.deepEqual(i,antes);
  if(!terminal(antes)&&terminal(i))assert.ok(i.decisao?.tipo&&i.decisao.estadoAnterior===antes.estado,f.rotuloDe(i.id,i.conta));
 }
 // Abrir de novo não muda mais nada: mesma conexão, e conexão nova (outra abertura do sistema).
 for(const conta of CONTAS)await f.fila.listar(conta);
 assert.deepEqual(f.fotografia(),aberto);
 await f.fila.fechar();
 const outra=f.abrir();
 for(const conta of CONTAS)await outra.listar(conta);
 assert.deepEqual(f.fotografia(),aberto,'a migração da abertura é idempotente');
 // O original de tudo continua exportável, inclusive do que está encerrado.
 for(const conta of CONTAS){
  const exportado=await outra.exportar(conta);
  assert.deepEqual(ordenarBanco({intencoes:exportado.intencoes,originais:exportado.originais,sequencias:[]}).intencoes,daConta(aberto.intencoes,conta));
  assert.deepEqual(exportado.originais,aberto.originais.filter(o=>o.conta===conta));
 }
 assert.deepEqual(await outra.contarPorConta(),{[CONTA]:46,[CONTA_B]:2,[CONTA_CAMPO]:1});
 await outra.fechar();
});

test('uma passagem sem rede sobre a fila fictícia não envia, não encerra e não manda nada para revisão',async()=>{
 const f=await carregarFilaFicticia();
 for(const conta of CONTAS)await f.fila.listar(conta);
 const antes=f.fotografia().intencoes,chamadas={preparar:[],consultarRecibo:[],enviar:[],reler:[]};
 const semRede=nome=>async item=>{chamadas[nome].push(f.rotuloDe(item.id,item.conta));throw new TypeError('fetch failed');};
 for(const conta of CONTAS){
  const tentados=[];
  for(let n=0;n<100;n++){
   let r;
   try{r=await processarIntencao(f.fila,{conta,dono:'passagem-sem-rede',sessaoAtual:()=>true,travas:null,ignorarIds:tentados,aoReservar:id=>tentados.push(id),
    preparar:semRede('preparar'),consultarRecibo:semRede('consultarRecibo'),enviar:semRede('enviar'),reler:semRede('reler')});}catch{r=true;}
   if(!r)break;
  }
 }
 const depois=f.fotografia().intencoes;
 assert.deepEqual(chamadas.enviar,[],'sem a consulta do pedido responder, nenhum pedido que já saiu do aparelho é reenviado; os demais nem chegam ao envio');
 // Quem já saiu do aparelho passa pela consulta do pedido; quem nunca saiu, pela preparação.
 assert.deepEqual(chamadas.consultarRecibo.sort(),['desconhecido-rede','foto-v1','legado-tentativa-com-recibo','leitura-divergente','leitura-divergente-notificacao','pausa-versao','recusa-crm','recusa-notificacao','recusa-varios','reserva-abandonada','resposta-perdida','sessao-401']);
 // Fase 1: entra na preparação o conflito reavaliado pela versão de regras (PEND-11). dep-c não: a raiz
 // recusa-varios foi rearmada pelo reenvio por versão (PEND-09) e, enquanto o resultado dela é desconhecido,
 // ninguém passa à frente (PEND-10). Recusada de novo, dep-c volta a andar (fase0-integracao, (g)).
 assert.deepEqual(chamadas.preparar.sort(),['campo-parado-v7','comercial-v1','conflito-preparacao-meta','meta-comentario','pendente-ficha','pendente-meta-nova','pendente-config','pendente-remessa','preparacao-sem-rede'].sort());
 assert.equal(f.ler('dep-c').ultrapassados,undefined);
 assert.deepEqual(chamadas.reler,[]);
 assert.deepEqual(depois.map(imutaveis),antes.map(imutaveis));
 for(const [n,i] of depois.entries()){
  const a=antes[n],rotulo=f.rotuloDe(i.id,i.conta);
  assert.equal(terminal(i),terminal(a),rotulo);
  assert.equal(i.estado.startsWith('bloqueado'),a.estado.startsWith('bloqueado'),rotulo);
  // Encerrados, bloqueados, quem espera outro item, quem está reservado por outra aba e quem não venceu: intocados.
  // (A primeira passagem só congela o escopo de arquivos de quem ainda não o tinha: congelarEscopos.)
  if(terminal(a)||a.estado.startsWith('bloqueado')||motivoEspera(a,daConta(antes,a.conta),f.relogio.agora)||a.leaseAte>f.relogio.agora||a.proximaTentativa>f.relogio.agora)
   assert.deepEqual(i,!a.escopoArquivos&&i.escopoArquivos?.versao===1?{...a,escopoArquivos:i.escopoArquivos}:a,rotulo);
  else assert.ok(i.proximaTentativa>f.relogio.agora&&i.proximaTentativa<MAX&&i.erro?.categoria==='transitoria'&&!i.leaseAte,`${rotulo}: falha de rede tem nova tentativa marcada, sem revisão`);
 }
 await f.fila.fechar();
});

test('os rascunhos antigos da fila fictícia: reimportar não duplica, e o ilegível volta a ser avisado como legado_revisao',async()=>{
 const f=await carregarFilaFicticia();
 const diario=conta=>criarDiarioCompartilhado({conta,fila:f.abrir(),ativo:()=>true,atualizou(){},carregar:async()=>({db:{}}),preparar:async()=>({operacoes:[]}),enviar:async()=>({}),consultarRecibo:f.consultarRecibo,confirmar:async()=>{}});
 const aberta=[];
 for(const conta of CONTAS)aberta.push(...await f.fila.listar(conta));
 const antes=f.fotografia();
 // O sistema reimporta o rascunho antigo a cada abertura (o texto continua guardado no aparelho).
 for(const conta of [CONTA,CONTA_B]){
  const d=diario(conta);
  await d.migrar(f.rascunhoLegado(conta));
  assert.deepEqual(d.itens().map(i=>i.id),daConta(antes.intencoes,conta).sort((a,b)=>a.ordem-b.ordem).map(i=>i.id),conta);
  await d.esperar();d.fechar();
 }
 // Rascunho ilegível: nenhuma intenção, o original bruto preservado uma única vez e o aviso recriado.
 const c=diario(CONTA_C);
 await c.migrar(f.rascunhoLegado(CONTA_C));
 const avisos=c.itens();
 assert.deepEqual(avisos.map(a=>[a.estado,a.id]),[['legado_revisao','legado:'+antes.originais.find(o=>o.conta===CONTA_C).checksum]]);
 assert.deepEqual((await c.exportar()).originais.map(o=>o.texto),[f.rascunhoLegado(CONTA_C)]);
 assert.deepEqual(f.fotografia(),antes,'reimportar os rascunhos antigos não cria, não muda e não duplica nada');
 c.fechar();await f.fila.fechar();
});
