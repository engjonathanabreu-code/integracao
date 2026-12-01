// PEND-12 (Fase 1): gera tests/fixtures/fila-ficticia-fase1.json, a fila
// fictícia de referência no formato que os aparelhos têm hoje.
//
// A fila NÃO é escrita à mão. Este roteiro executa o código real do aplicativo
// (src/diario-compartilhado.js sobre src/fila-intencoes.js, com projetar e
// prepararEdicao de src/dados-compartilhados.js) contra um servidor fictício em
// memória, e grava o conteúdo das três lojas do IndexedDB como ficaram.
// É fictício só o que fica fora do aparelho: as respostas do servidor, o envio
// dos bytes dos arquivos (mesmo formato de prepararArmazenamento) e o relógio.
// Os poucos itens que o código atual não produz mais, mas que os aparelhos
// ainda guardam, saem do código real e recebem um ajuste declarado em
// `ajusteHistorico` (ver o fim do roteiro e o campo de mesmo nome no rótulo).
//
// O formato de referência é o de src/ no commit f0ef086 (Fase 0 publicada).
// Rodar de novo com src/ alterado produz OUTRO formato: só regenere de
// propósito, e nunca para fazer um teste passar.
//
//   node tests/fixtures/gerar-fila-ficticia.mjs            regrava o arquivo
//   node tests/fixtures/gerar-fila-ficticia.mjs --conferir compara com o gravado
//
// Somente dados inventados. Nenhuma rede, nenhum armazenamento real.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

// Relógio e identificadores determinísticos: duas execuções dão o mesmo arquivo.
const DataReal=Date;let relogio=DataReal.UTC(2026,10,19,12,0,0);
globalThis.Date=class extends DataReal{constructor(...a){if(a.length)super(...a);else super(relogio);}static now(){return relogio;}};
let serie=0;
Object.defineProperty(globalThis.crypto,'randomUUID',{configurable:true,value:()=>`f1c70000-0000-4000-8000-${String(++serie).padStart(12,'0')}`});
const em=(dia,mes,hora=12,minuto=0,segundo=0)=>{const t=DataReal.UTC(2026,mes-1,dia,hora,minuto,segundo);if(t<relogio)throw new Error('O relógio do roteiro não volta.');relogio=t;};
const avancar=ms=>{relogio+=ms;};

const {abrirFilaIntencoes}=await import('../../src/fila-intencoes.js');
const {criarDiarioCompartilhado}=await import('../../src/diario-compartilhado.js');
const {projetar,prepararEdicao}=await import('../../src/dados-compartilhados.js');
const {alteracoesConfirmadas}=await import('../../src/confirmacao-mutacoes.js');
const {igualSemantico}=await import('../../src/igualdade-semantica.js');
const {terminal}=await import('../../src/estado-sincronizacao.js');
const {VERSAO_CLIENTE}=await import('../../src/diagnostico-sincronizacao.js');
const {criarIndexedDBMemoria}=await import('../apoio-indexeddb-memoria.js');
const {fixture,blank,id}=await import('../fixture.js');

const ARQUIVO=fileURLToPath(new URL('./fila-ficticia-fase1.json',import.meta.url));
const NOME='integracao-intencoes-v2',MAX=Number.MAX_SAFE_INTEGER,MIN=60000,HORA=3600000;
// Contas fictícias: A é o aparelho de uso diário; B e C só têm rascunho antigo;
// D é um aparelho de campo parado desde antes da fusão de versões de arquivo.
const CONTA='conta-fixture',CONTA_B='conta-fixture-b',CONTA_C='conta-fixture-c',CONTA_D='conta-fixture-campo';
const erroCom=(mensagem,props)=>Object.assign(new Error(mensagem),props);
const semRede=()=>new TypeError('fetch failed');
const conflito=()=>erroCom('Registro alterado por outra pessoa.',{code:'PT409',status:409});
const divergiu=()=>erroCom('O recibo existe, mas a leitura ainda diverge. Nenhuma gravação será repetida.',{code:'LEITURA_DIVERGENTE',status:409});
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------- servidor
const ficha=n=>id(200+n),meta=n=>id(300+n);
function criarServidor(){
 const base=fixture();
 base.integracao_moradores=[];base.integracao_arquivos||=[];
 // A coluna existe no banco real (nula ou texto); sem ela a projeção devolve undefined, que o JSON não guarda.
 base.profiles[0].setor=null;
 for(let n=1;n<=24;n++){
  base.fin_receb_clientes.push({id:ficha(n),municipio_id:id(2),remessa_id:id(3),codigo:'TST01_'+(100+n),nome:'Cliente Fictício '+n,cpf_cnpj:'',ativo:true});
  base.integracao_moradores.push({colecao:'processos',registro_id:ficha(n),dados:{nucleoId:'',endereco:{bairro:'',rua:''},requerente:{statusCRM:'Cliente novo'}},criado_por:id(1),referencia_tabela:'fin_receb_clientes',referencia_id:ficha(n)});
 }
 for(let n=1;n<=10;n++){
  base.metas.push({...base.metas[0],id:meta(n),titulo:'Meta fictícia '+n});
  base.meta_responsaveis.push({meta_id:meta(n),usuario_id:id(1)});
 }
 const s={base,recibos:new Map(),roteiro:new Map(),envios:[],semLeitura:new Set(),versoes:0};
 const de=pedido=>s.roteiro.get(pedido)||{};
 const linhaDe=op=>(base[op.table]||=[]).find(l=>Object.entries(op.key).every(([k,v])=>l[k]===v));
 // A mesma comparação do valor anterior que integracao_gravar faz, tudo ou nada.
 function aplicar(payload,r){
  for(const op of payload){
   if(op.action)continue;
   const linha=linhaDe(op);
   if(op.insert?!!linha:!linha)throw conflito();
   for(const [k,v] of Object.entries(op.expected||{}))if(!igualSemantico(linha[k],v))throw conflito();
  }
  for(const op of payload){
   if(op.action)continue;
   const linhas=base[op.table],linha=linhaDe(op);
   if(op.remove)linhas.splice(linhas.indexOf(linha),1);
   else if(op.insert)linhas.push({...structuredClone(op.key),...structuredClone(op.changes)});
   else Object.assign(linha,structuredClone(r.reescrever?r.reescrever(op.changes):op.changes));
  }
 }
 const reciboTipado=(payload,pedido)=>({protocoloRecibo:1,pedido,aliases:{},confirmadoEm:new Date().toISOString(),
  resultados:payload.map((op,indice)=>{
   const versao=String(++s.versoes).padStart(32,'0');
   return op.action&&!op.remove?{indice,tipo:'acao',acao:op.action,versao,canonico:null}
    :{indice,tipo:'registro',tabela:op.table,chave:structuredClone(op.key),removido:!!op.remove,disponivel:true,versao,canonico:op.remove?null:structuredClone(linhaDe(op))};
  })});
 s.carregar=async edicoes=>{
  if((edicoes||[]).some(e=>s.semLeitura.has(e.id)))throw semRede();
  return projetar(structuredClone(base),blank());
 };
 s.enviar=async(payload,pedido)=>{
  const r=de(pedido);s.envios.push(pedido);
  if(r.antesDoEnvio){const f=r.antesDoEnvio;delete r.antesDoEnvio;f();}
  if(r.enviar)throw r.enviar();
  aplicar(payload,r);
  const recibo=r.recibo==='legado'?{aliases:{}}:reciboTipado(payload,pedido);
  s.recibos.set(pedido,recibo);
  // Gravou e a resposta se perdeu: o recibo existe no servidor, o aparelho não sabe.
  if(r.perderResposta)throw semRede();
  return structuredClone(recibo);
 };
 s.consultarRecibo=async item=>{const r=de(item.pedido);if(r.consultar)throw r.consultar();return structuredClone(s.recibos.get(item.pedido)??null);};
 s.confirmar=async(item,st)=>{
  const r=de(item.pedido);if(r.confirmar)throw r.confirmar();
  if(item.preparado&&!alteracoesConfirmadas(item.preparado.antes,item.preparado.depois,st.db,item.recibo?.aliases||{},item.payload||[]))throw divergiu();
 };
 // Mesmo formato de prepararArmazenamento (src/arquivos-compartilhados.js), sem o envio dos bytes.
 s.armazenamento=(conta,selecionados)=>{
  const sent=structuredClone(selecionados),operations=[];
  for(const [arquivoId,item] of Object.entries(sent)){
   const key={colecao:'arquivos',registro_id:arquivoId};
   if(item.value===null){if(item.expected)operations.push({table:'integracao_arquivos',key,expected:{dados:item.expected},remove:true});continue;}
   const bytes=new TextEncoder().encode(item.value),hash=sha256(bytes),dados={chave:item.key,path:conta+'/'+hash,hash,bytes:bytes.length};
   operations.push(item.expected?{table:'integracao_arquivos',key,expected:{dados:item.expected},changes:{dados,updated_at:new Date().toISOString()}}
    :{table:'integracao_arquivos',key,insert:true,changes:{dados,criado_por:conta,referencia_tabela:null,referencia_id:null}});
  }
  return {operations,sent,identicos:{}};
 };
 return s;
}

// ------------------------------------------------------------------ aparelho
const mem=criarIndexedDBMemoria();
const rotulos={};
function rotular(rotulo,conta,itemId,descricao,extra={}){
 if(rotulos[rotulo])throw new Error('Rótulo repetido: '+rotulo);
 if(!itemId)throw new Error('Item sem identificador: '+rotulo);
 rotulos[rotulo]={conta,id:itemId,descricao,...extra};return itemId;
}
// Uma abertura do sistema: conexão nova com a fila (a migração da abertura roda de novo) e diário novo.
function abrir(conta,servidor){
 const fila=abrirFilaIntencoes({indexedDB:mem.indexedDB,nome:NOME,agora:()=>Date.now(),aleatorio:()=>1});
 const d=criarDiarioCompartilhado({conta,fila,ativo:()=>true,atualizou(){},estadoSessao:()=>'valida',
  carregar:servidor.carregar,
  preparar:async(st,dep,arquivos)=>{
   const assets=servidor.armazenamento(conta,arquivos||{});
   return {operacoes:[...prepararEdicao(st.db,dep,st,st.db.usuarios[0]),...assets.operations],sent:assets.sent,identicos:assets.identicos};
  },
  enviar:servidor.enviar,consultarRecibo:servidor.consultarRecibo,confirmar:servidor.confirmar,
  conferirArquivo:async()=>false,concluirArquivos:async()=>{}});
 // A tela antes da edição é o que o usuário vê: o servidor com as pendências deste aparelho por cima.
 const visao=async()=>{await d.atualizar();return d.materializar((await projetar(structuredClone(servidor.base),blank())).db);};
 const auditoria=(db,acao='Cadastro alterado')=>db.auditoria.push({id:crypto.randomUUID(),acao,usuarioId:db.usuarios[0].id,usuario:db.usuarios[0].nome,data:new Date().toISOString()});
 // Uma gravação do usuário (um `mutate`): pode tocar vários registros.
 async function editar(rotulo,descricao,mudar,{arquivos={},roteiro=null,semAuditoria=false}={}){
  const antes=await visao(),depois=structuredClone(antes);
  mudar(depois);if(!semAuditoria)auditoria(depois);
  const item=await d.adicionar(antes,depois,arquivos);
  rotular(rotulo,conta,item?.id,descricao);
  if(roteiro)servidor.roteiro.set(item.id,roteiro);
  return item;
 }
 // Uma versão de arquivo de valor inteiro, como agendarArquivo a deixa na fila de arquivos.
 async function arquivo(rotulo,descricao,chave,valor,{registro=chave,esperado=null,roteiro=null}={}){
  const antes=new Set((await fila.listar(conta)).map(i=>i.id));
  await d.adicionarArquivos(await visao(),{[registro]:{key:chave,value:valor,version:crypto.randomUUID(),expected:esperado}});
  const novo=(await fila.listar(conta)).find(i=>!antes.has(i.id));
  rotular(rotulo,conta,novo?.id,descricao);
  if(roteiro)servidor.roteiro.set(novo.id,roteiro);
  return novo;
 }
 // Uma passagem da fila, como flushDiario. A troca de sessão no meio do envio aborta a passagem.
 const passar=async()=>{try{await d.executar();}catch(e){if(e.code!=='SESSAO_ALTERADA')throw e;}};
 const fechar=async()=>{await d.esperar();await fila.fechar();d.fechar();await new Promise(r=>setImmediate(r));};
 return {fila,d,editar,arquivo,passar,fechar,visao,ler:itemId=>mem.ler(NOME,conta,itemId)};
}
const bairro=(n,valor)=>db=>{db.processos.find(p=>p.id===ficha(n)).endereco.bairro=valor;};
const rua=(n,valor)=>db=>{db.processos.find(p=>p.id===ficha(n)).endereco.rua=valor;};
const titulo=(n,valor)=>db=>{db.metas.find(m=>m.id===meta(n)).titulo=valor;};
const linhaFicha=(s,n)=>s.base.integracao_moradores.find(l=>l.registro_id===ficha(n));

// Rascunho do protocolo 1 (chave integracao-compartilhado-<conta> do aparelho), com uma tentativa em curso.
function rascunhoAntigo(metaId,resultado){
 const m={id:metaId,titulo:'Meta do rascunho antigo',status:'Em andamento',observacoes:''};
 const antes={metas:[m]},depois={metas:[{...m,titulo:'Meta do rascunho antigo, revisada'}]},atual={metas:[{...depois.metas[0],observacoes:'Anotação feita depois da tentativa'}]};
 return JSON.stringify({baseline:antes,db:atual,pending:true,attempt:{id:crypto.randomUUID(),before:antes,after:depois,sent:{},
  operations:[{table:'metas',key:{id:metaId},expected:{titulo:m.titulo},changes:{titulo:depois.metas[0].titulo}}],...resultado}});
}
const rascunhosLegados={};
async function importarRascunho(conta,servidor,texto,rotulosDaConta){
 rascunhosLegados[conta]=texto;
 const a=abrir(conta,servidor);
 await a.d.migrar(texto);
 const itens=await a.fila.listar(conta);
 for(const [rotulo,descricao,achar] of rotulosDaConta)rotular(rotulo,conta,itens.find(achar)?.id,descricao);
 await a.fechar();
}

// =================================================================== conta D
// 19/11: aparelho de campo. O pacote offline é um arquivo inteiro por conta;
// outro aparelho da mesma conta gravou antes, e cada toque gerou uma versão.
{
 em(19,11,12);
 const s=criarServidor(),registro=CONTA_D+'|integracao-campo-offline-v1';
 s.base.integracao_arquivos.push({colecao:'arquivos',registro_id:registro,dados:{chave:'integracao-campo-offline-v1',path:CONTA_D+'/'+'e'.repeat(64),hash:'e'.repeat(64),bytes:10},criado_por:CONTA_D});
 const a=abrir(CONTA_D,s);
 const pacote=n=>JSON.stringify({unidades:Array.from({length:n},(_,k)=>({id:'unidade-ficticia-'+(k+1),alterado:true}))});
 await a.arquivo('campo-parado-v1','Pacote de Campo, versão 1: outro aparelho gravou antes (PT409 no envio).','integracao-campo-offline-v1',pacote(1),{registro});
 await a.passar();
 for(let n=2;n<=7;n++){avancar(5*MIN);await a.arquivo('campo-parado-v'+n,`Pacote de Campo, versão ${n}: toque seguinte, nunca enviado.`,'integracao-campo-offline-v1',pacote(n),{registro});}
 await a.fechar();
}

// =================================================================== conta A
const s=criarServidor();
// 20/11 — primeira abertura no protocolo 2: o rascunho antigo é importado.
em(20,11,12);
await importarRascunho(CONTA,s,rascunhoAntigo(meta(6),{rejeitada:true}),[
 ['legado-tentativa-recusada','Tentativa do rascunho antigo importada como recusada: bloqueado_validacao sem erro guardado.',i=>i.original.preparar===false],
 ['legado-rascunho','Diferença do rascunho antigo depois da tentativa: espera a tentativa recusada (dependência explícita).',i=>i.original.preparar===true]]);
{
 const a=abrir(CONTA,s);
 await a.editar('ok-recibo-legado','Meta gravada, recibo antigo (só aliases) e leitura conferida.',titulo(1,'Meta fictícia 1, revisada'),{roteiro:{recibo:'legado'}});
 await a.editar('ok-recibo-tipado','Ficha gravada, recibo tipado (protocoloRecibo 1) e leitura conferida.',bairro(1,'Centro'));
 await a.editar('descartada','Ficha recusada (P0001) e descartada pelo usuário na revisão: dispensado, manter_remoto.',bairro(2,'Bairro recusado'),
  {roteiro:{enviar:()=>erroCom('Regra de negócio fictícia.',{code:'P0001',status:400})}});
 await a.passar();
 const descartada=rotulos.descartada.id;
 await a.d.previa(descartada);await a.d.descartar(descartada);
 await a.fechar();
}
// 21/11 — conflitos.
em(21,11,12);
{
 const a=abrir(CONTA,s);
 await a.editar('conflito-conciliado','Ficha: outra pessoa mudou OUTRO campo antes do envio (PT409); a junção automática única substituiu o pedido.',bairro(3,'Centro'),
  {roteiro:{antesDoEnvio:()=>{linhaFicha(s,3).dados.endereco.rua='Rua de outra pessoa';}}});
 await a.editar('conflito-envio-ficha','Ficha: outra pessoa mudou o MESMO campo antes do envio (PT409); junção automática já gasta, continua em revisão.',bairro(4,'Centro'),
  {roteiro:{antesDoEnvio:()=>{linhaFicha(s,4).dados.endereco.bairro='Bairro de outra pessoa';}}});
 await a.editar('conflito-envio-meta','Meta: outra pessoa mudou o mesmo campo antes do envio (PT409 no envio).',titulo(2,'Meta fictícia 2, minha versão'),
  {semAuditoria:true,roteiro:{antesDoEnvio:()=>{s.base.metas.find(m=>m.id===meta(2)).titulo='Meta fictícia 2, de outra pessoa';}}});
 await a.editar('conflito-preparacao-meta','Meta: conflito de três versões achado na preparação, antes de qualquer envio.',titulo(3,'Meta fictícia 3, minha versão'),{semAuditoria:true});
 s.base.metas.find(m=>m.id===meta(3)).titulo='Meta fictícia 3, de outra pessoa';
 await a.editar('conflito-envio-nucleo','Núcleo (módulo fora da junção automática): PT409 no envio, sem marcador de junção.',db=>{db.nucleos[0].etapa=1;},
  {semAuditoria:true,roteiro:{enviar:conflito}});
 await a.passar();avancar(MIN);await a.passar();
 const itens=await a.fila.listar(CONTA);
 rotular('conflito-conciliado-novo',CONTA,itens.find(i=>i.id===rotulos['conflito-conciliado'].id)?.substituidaPor,'Pedido novo criado pela junção automática (original.substitui), gravado e conferido.');
 await a.fechar();
}
// 22/11 — recusas de validação e o que ficou atrás delas.
em(22,11,12);
{
 const a=abrir(CONTA,s);
 const recusa=(code,status,mensagem)=>()=>erroCom(mensagem,{code,status});
 await a.editar('recusa-crm','Ficha recusada pelo espelho do status do CRM (23514, integracao_crm_cards_status_check): rearmada a cada abertura da fila (PEND-01).',
  db=>{db.processos.find(p=>p.id===ficha(5)).requerente.statusCRM='Cliente Ativo';},
  {roteiro:{enviar:recusa('23514',400,'new row for relation "integracao_crm_cards" violates check constraint "integracao_crm_cards_status_check"')}});
 await a.editar('recusa-varios','Uma gravação que tocou DUAS fichas (6 e 7), recusada por regra da ficha 6 (23514): raiz da cadeia.',
  db=>{bairro(6,'Bairro com valor recusado')(db);bairro(7,'Centro')(db);},
  {roteiro:{enviar:recusa('23514',400,'Use até 64 letras, números, hífens ou sublinhados no código')}});
 const foto={key:'integracao-foto-v4-ficticia-10',value:'data:text/plain;base64,Zm90byBmaWN0aWNpYQ==',version:crypto.randomUUID(),expected:null};
 await a.editar('recusa-anexo','Ficha com anexo (foto) recusada (P0001): a gravação leva o arquivo junto.',
  db=>{const p=db.processos.find(p=>p.id===ficha(10));p.endereco.bairro='Centro';p.foto=foto.key;},
  {arquivos:{[foto.key]:foto},roteiro:{enviar:recusa('P0001',400,'Regra de negócio fictícia da ficha.')}});
 await a.editar('recusa-notificacao','Notificação recusada (P0001); o módulo é relatado como "outros".',
  db=>{db.notificacoes=[...(db.notificacoes||[]),{id:crypto.randomUUID(),usuarioId:db.usuarios[0].id,titulo:'Aviso fictício',lida:false,data:new Date().toISOString()}];},
  {semAuditoria:true,roteiro:{enviar:recusa('P0001',400,'Regra de negócio fictícia da notificação.')}});
 const evento=crypto.randomUUID();
 await a.editar('recusa-evento','Evento NOVO recusado por sobreposição de reserva (23P01): a identidade criada não existe no servidor.',
  db=>{db.eventos.push({id:evento,titulo:'Vistoria fictícia',descricao:'',publico:false,inicio:'2026-12-02T12:00:00.000Z',fim:'2026-12-02T13:00:00.000Z',criadoPor:db.usuarios[0].id,participantes:[]});},
  {semAuditoria:true,roteiro:{enviar:recusa('23P01',409,'conflicting key value violates exclusion constraint "integracao_reserva_sem_sobreposicao"')}});
 await a.editar('recusa-permissao','Remessa nova recusada por permissão (42501, HTTP 403).',
  db=>{db.remessas.push({id:crypto.randomUUID(),municipioId:id(2),numero:2,titulo:'Remessa fictícia 2',criada:'2026-11-22'});},
  {semAuditoria:true,roteiro:{enviar:recusa('42501',403,'permission denied for table fin_receb_remessas')}});
 await a.editar('recusa-indisponivel','Ficha que deixou de estar disponível para a conta (P0001 "Registro indisponível").',bairro(12,'Centro'),
  {roteiro:{enviar:recusa('P0001',400,'Registro indisponível para esta conta.')}});
 // A ficha 11 está no servidor sem o vínculo com o cadastro financeiro: a própria preparação recusa (prepararEdicao).
 Object.assign(linhaFicha(s,11),{referencia_tabela:null,referencia_id:null});
 await a.editar('recusa-vinculo','Ficha sem vínculo confirmado no servidor (CLIENTE_SEM_VINCULO_CANONICO, relatado como SVINC): recusada na preparação, nada saiu do aparelho; a retomada única do vínculo já foi gasta.',bairro(11,'Centro'));
 await a.editar('recusa-nao-comprovada','Recusa NÃO comprovada (HTTP 500 com 22P02): saiu do aparelho e a consulta do pedido ainda não respondeu.',bairro(13,'Centro'),
  {roteiro:{enviar:recusa('22P02',500,'invalid input syntax'),consultar:semRede}});
 await a.editar('recusa-nao-comprovada-consultada','Recusa não comprovada (HTTP 500 com 22P02) cuja consulta do pedido já respondeu null explícito (reciboReconciliacaoConsultado).',bairro(14,'Centro'),
  {roteiro:{enviar:recusa('22P02',500,'invalid input syntax')}});
 await a.passar();avancar(3*MIN);await a.passar();
 // O usuário corrige e segue trabalhando: tudo entra atrás das recusas.
 avancar(10*MIN);
 await a.editar('corr-crm','Correção da ficha 5 feita depois da recusa: mesmo registro, espera a recusa.',db=>{db.processos.find(p=>p.id===ficha(5)).requerente.statusCRM='Cliente novo';bairro(5,'Centro')(db);});
 await a.editar('dep-b','Gravação que tocou as fichas 7 e 8: divide a ficha 7 com a raiz recusada.',db=>{rua(7,'Rua A')(db);bairro(8,'Centro')(db);});
 await a.editar('dep-c','Gravação que tocou as fichas 8 e 9: ligada à raiz só por dep-b.',db=>{rua(8,'Rua B')(db);bairro(9,'Centro')(db);});
 await a.editar('dep-d','Gravação só da ficha 9: ligada à raiz só por dep-c.',rua(9,'Rua C'));
 await a.editar('corr-anexo','Correção da ficha 10 que tira a foto: mesmo registro e mesmo arquivo da recusa com anexo.',
  db=>{const p=db.processos.find(p=>p.id===ficha(10));delete p.foto;p.endereco.rua='Rua D';},
  {arquivos:{[foto.key]:{key:foto.key,value:null,version:crypto.randomUUID(),expected:null}}});
 await a.editar('dep-evento','Edição do evento que a recusa-evento criaria: referencia identidade que ainda não existe no servidor.',
  db=>{db.eventos.find(e=>e.id===evento).titulo='Vistoria fictícia, remarcada';},{semAuditoria:true});
 await a.passar();
 await a.fechar();
}
// 24/11 — falhas que não são do pedido: versão do sistema e tempo-limite do banco.
em(24,11,12);
{
 const a=abrir(CONTA,s);
 await a.editar('versao-esgotada','Meta parada por diferença de versão (42703) por mais de 3 dias: virou revisão com versaoEsgotada.',titulo(4,'Meta fictícia 4, revisada'),
  {semAuditoria:true,roteiro:{enviar:()=>erroCom('column "x" does not exist',{code:'42703',status:400})}});
 await a.editar('tempo-limite','Meta cujo envio estoura o tempo-limite do banco (57014) repetidamente: teto de uma tentativa por hora (tempoLimiteRepetido).',titulo(7,'Meta fictícia 7, revisada'),
  {semAuditoria:true,roteiro:{enviar:()=>erroCom('canceling statement due to statement timeout',{code:'57014',status:500})}});
 await a.editar('repetida-500','Meta com o mesmo erro interno 500 repetido: revisão sem recusa comprovada (repetida).',titulo(8,'Meta fictícia 8, revisada'),
  {semAuditoria:true,roteiro:{enviar:()=>erroCom('datatype mismatch',{code:'42804',status:500})}});
 for(let n=0;n<9;n++){await a.passar();avancar(5*MIN+1000);}
 await a.fechar();
}
// 26/11 — gravações com recibo.
em(26,11,12);
{
 const a=abrir(CONTA,s);
 const maiusculas=mudancas=>({...mudancas,dados:{...mudancas.dados,endereco:{...mudancas.dados.endereco,bairro:mudancas.dados.endereco.bairro.toUpperCase()}}});
 await a.editar('leitura-divergente','Ficha gravada (recibo) cuja leitura nunca confere (o servidor reescreve o valor): "gravado; conferindo".',bairro(15,'Centro'),{roteiro:{reescrever:maiusculas}});
 await a.editar('seguinte-da-divergente','Edição seguinte da mesma ficha: saiu sem esperar a conferência da anterior (PEND-02) e foi confirmada.',rua(15,'Rua E'));
 await a.editar('leitura-divergente-notificacao','Notificação gravada (recibo) com leitura divergente; módulo relatado como "outros".',
  db=>{db.notificacoes=[...(db.notificacoes||[]),{id:crypto.randomUUID(),usuarioId:db.usuarios[0].id,titulo:'Segundo aviso fictício',lida:false,data:new Date().toISOString()}];},
  {semAuditoria:true,roteiro:{confirmar:divergiu}});
 await a.arquivo('foto-v1','Arquivo gravado (recibo) cuja leitura de conferência falha por rede: segura a versão seguinte.','integracao-foto-v4-ficticia-20','data:text/plain;base64,dmVyc2FvIDE=',{roteiro:{confirmar:semRede}});
 await a.passar();
 const esperado=structuredClone(s.base.integracao_arquivos.find(l=>l.registro_id==='integracao-foto-v4-ficticia-20').dados);
 await a.arquivo('foto-v2','Versão seguinte do mesmo arquivo: espera a anterior, que tem recibo e ainda pode conferir sozinha.','integracao-foto-v4-ficticia-20','data:text/plain;base64,dmVyc2FvIDI=',{esperado});
 // Pacote de Campo neste aparelho: com a fusão de versões, sobra um conflito e as superadas ficam arquivadas.
 const registro=CONTA+'|integracao-campo-offline-v1';
 s.base.integracao_arquivos.push({colecao:'arquivos',registro_id:registro,dados:{chave:'integracao-campo-offline-v1',path:CONTA+'/'+'d'.repeat(64),hash:'d'.repeat(64),bytes:10},criado_por:CONTA});
 const pacote=n=>JSON.stringify({unidades:[{id:'unidade-ficticia-1',alterado:true,toque:n}]});
 await a.arquivo('campo-v1','Pacote de Campo, versão 1: recusada por conflito e depois superada (substituido).','integracao-campo-offline-v1',pacote(1),{registro});
 await a.passar();
 await a.arquivo('campo-v2','Pacote de Campo, versão 2: nunca enviada, superada pela seguinte (substituido).','integracao-campo-offline-v1',pacote(2),{registro});
 await a.arquivo('campo-v3','Pacote de Campo, versão 3: a mais nova, recusada por conflito (PT409) e em revisão.','integracao-campo-offline-v1',pacote(3),{registro});
 avancar(MIN);await a.passar();
 await a.fechar();
}
// 28/11 — o aparelho abre de novo: passou do limite da pausa de versão.
em(28,11,13);
{const a=abrir(CONTA,s);await a.passar();await a.fechar();}
// 30/11 e 01/12 — o que está em curso no momento da fotografia (01/12, 14:11 UTC).
em(30,11,18);
{
 const a=abrir(CONTA,s);
 await a.editar('pausa-versao','Meta em pausa por diferença de versão (42703), ainda dentro do limite: volta sozinha.',titulo(9,'Meta fictícia 9, revisada'),
  {semAuditoria:true,roteiro:{enviar:()=>erroCom('column "y" does not exist',{code:'42703',status:400})}});
 await a.passar();
 await a.fechar();
}
em(1,12,14,0);
{
 const a=abrir(CONTA,s);
 await a.editar('falha-429','Ficha cujo envio recebe 429: falha_transitoria, com nova tentativa marcada.',bairro(16,'Centro'),
  {roteiro:{enviar:()=>erroCom('Too Many Requests',{status:429,retryAfterMs:20*MIN})}});
 s.semLeitura.add(ficha(17));
 await a.editar('preparacao-sem-rede','Ficha cuja preparação falhou por rede: nada foi fixado nem enviado.',bairro(17,'Centro'));
 await a.editar('desconhecido-rede','Ficha enviada sem resposta (rede) e com a consulta do pedido também sem resposta: resultado desconhecido; o servidor NÃO gravou.',bairro(18,'Centro'),
  {roteiro:{enviar:semRede,consultar:semRede}});
 await a.editar('resposta-perdida','Ficha enviada, GRAVADA no servidor e com a resposta perdida: resultado desconhecido no aparelho, recibo existente no servidor.',bairro(19,'Centro'),
  {roteiro:{perderResposta:true,consultar:semRede}});
 await a.passar();
 em(1,12,14,6,0);
 await a.editar('sessao-401','Ficha cujo envio recebeu 401: erro informativo de sessão, estado e contadores preservados.',bairro(20,'Centro'),
  {roteiro:{enviar:()=>erroCom('JWT expired',{status:401})}});
 await a.passar();
 em(1,12,14,6,1);
 await a.editar('reserva-abandonada','Ficha cuja aba trocou de sessão no meio do envio: reserva deixada para expirar (dono, reserva e leaseAte gravados, já vencida).',bairro(21,'Centro'),
  {roteiro:{enviar:()=>erroCom('Sessão encerrada.',{code:'SESSAO_ALTERADA'})}});
 await a.passar();
 // Últimas edições, feitas sem que a fila tenha passado de novo.
 em(1,12,14,9,0);
 await a.editar('pendente-ficha','Ficha livre, nunca enviada.',bairro(22,'Centro'));
 await a.editar('reserva-ativa','Ficha livre que outra aba está preparando agora: reserva ATIVA no momento da fotografia (vence 30 s depois).',bairro(23,'Centro'));
 await a.editar('pendente-meta-nova','Meta NOVA, nunca enviada (identidade criada neste aparelho).',
  db=>{const nova={...structuredClone(db.metas.find(m=>m.id===meta(10))),id:crypto.randomUUID(),titulo:'Meta fictícia criada offline'};delete nova.erpId;db.metas.push(nova);},{semAuditoria:true});
 await a.editar('pendente-remessa','Remessa nova, nunca enviada.',db=>{db.remessas.push({id:crypto.randomUUID(),municipioId:id(2),numero:3,titulo:'Remessa fictícia 3',criada:'2026-12-01'});},{semAuditoria:true});
 await a.editar('pendente-config','Configuração de campos (módulo relatado como "outros"), nunca enviada.',db=>{db.campos={lista:[{id:'campo-ficticio',nome:'Campo fictício'}]};},{semAuditoria:true});
 await a.arquivo('comercial-v1','Pacote do Comercial offline, nunca enviado.','integracao-comercial-offline-v1',JSON.stringify({rascunhos:[{id:'rascunho-ficticio-1'}]}),{registro:CONTA+'|integracao-comercial-offline-v1'});
 const anexo={id:crypto.randomUUID(),nome:'documento-ficticio.pdf',tipo:'application/pdf',tamanho:10,chave:'integracao-meta-arq-v1-ficticio',por:'Equipe Teste',data:new Date().toISOString()};
 const historico=acao=>({id:crypto.randomUUID(),acao,descricao:'',autor:'Equipe Teste',data:new Date().toISOString()});
 await a.editar('meta-comentario','Comentário numa meta, nunca enviado.',db=>{const m=db.metas.find(m=>m.id===meta(5));m.comentarios=[...(m.comentarios||[]),{id:crypto.randomUUID(),texto:'Comentário fictício'}];m.historico=[historico('Comentário'),...(m.historico||[])];},{semAuditoria:true});
 await a.editar('meta-anexo','Anexo da mesma meta: unidade própria (anexo-meta), vem depois do comentário por `apos` (SYNC-M3).',db=>{const m=db.metas.find(m=>m.id===meta(5));m.arquivos=[...(m.arquivos||[]),anexo];m.historico=[historico('Arquivo enviado'),...(m.historico||[])];},{semAuditoria:true});
 await a.editar('recibo-lote-vazio','Lote vazio com recibo local fabricado pelo cliente antigo e releitura esgotada (PEND-03).',db=>{db.usuarios[0].funcao='Advogado';},{semAuditoria:true});
 await a.d.esperar();
 em(1,12,14,10,30);
 const reservado=await a.fila.reservar(CONTA,{dono:'outra-aba',somenteId:rotulos['reserva-ativa'].id});
 if(reservado?.id!==rotulos['reserva-ativa'].id)throw new Error('A reserva ativa não foi feita.');
 await a.fila.fechar();a.d.fechar();
}
// =============================================================== contas B e C
{
 const sB=criarServidor();
 await importarRascunho(CONTA_B,sB,rascunhoAntigo(meta(1),{confirmacao:{aliases:{}}}),[
  ['legado-tentativa-com-recibo','Tentativa do rascunho antigo importada com a confirmação que ele guardava: confirmado_aguardando_leitura, recibo antigo.',i=>i.original.preparar===false],
  ['legado-rascunho-b','Diferença do rascunho antigo depois da tentativa com recibo: espera a leitura dela.',i=>i.original.preparar===true]]);
 // Rascunho ilegível: só o original bruto é preservado; o aviso `legado_revisao` é recriado a cada abertura a partir deste texto.
 rascunhosLegados[CONTA_C]='{"baseline":{"metas":[{"id":"'+meta(2)+'","titulo":"Rascunho antigo cortado no meio"';
 const c=abrir(CONTA_C,criarServidor());
 await c.d.migrar(rascunhosLegados[CONTA_C]);
 await c.fechar();
}
em(1,12,14,11,0);

// ========================================================= ajustes históricos
// Formas que os aparelhos guardam e que o código atual não produz mais. Cada
// item saiu da fila real acima; aqui só se repõe o que o cliente antigo deixou.
const ajustesHistoricos={};
{
 // (1) PEND-03: até 23/11 a fila fixava o lote vazio, "enviava" sem rede e o
 // adaptador devolvia {aliases:{}}; a releitura esgotou em 5 falhas. É a forma
 // `preso` de tests/fase0-integracao.test.js e de tests/pend-03-recibos-sem-gravacao.test.js.
 const r=rotulos['recibo-lote-vazio'],t=DataReal.UTC(2026,10,21,15,0,0);
 mem.editar(NOME,r.conta,r.id,i=>Object.assign(i,{criadoEm:t,atualizadoEm:t+70000,estado:'confirmado_aguardando_leitura',fase:'releitura',payload:[],recibo:{aliases:{}},
  preparado:{antes:{usuarios:[]},depois:{usuarios:[]},sent:{}},tentativas:1,tentativasTotais:1,falhas:5,enviadoEm:t+1000,confirmadoEm:t+2000,falhouEm:t+70000,proximaTentativa:MAX,
  erro:{status:409,codigo:'LEITURA_DIVERGENTE',categoria:'leitura',rejeicaoConfirmada:false,fase:'releitura'}}));
 r.ajusteHistorico=ajustesHistoricos.recibo_local_de_lote_vazio='Estado, lote vazio, recibo local e releitura esgotada repostos como o cliente de antes de 23/11 os deixou (forma `preso` dos testes do PEND-03).';
 // (2) Aparelho parado desde antes da fusão de versões de arquivo (24/11): a
 // fusão que o código atual fez ao enfileirar é desfeita. Cada versão volta ao
 // estado que a própria fila registrou em decisao.estadoAnterior e a depender de
 // todas as anteriores da mesma unidade, como a regra de dependências grava.
 // Forma aproximada: o código de 19 a 22/11 não foi executado.
 const versoes=Object.entries(rotulos).filter(([k])=>k.startsWith('campo-parado-v')).map(([,v])=>v);
 const anteriores=[];
 for(const v of versoes){
  mem.editar(NOME,v.conta,v.id,i=>{
   if(i.estado==='substituido'){
    if(i.decisao?.tipo!=='versao_de_arquivo_superada')throw new Error('Ajuste histórico inesperado em '+i.id);
    i.estado=i.decisao.estadoAnterior;i.atualizadoEm=i.estado==='pendente_local'?i.criadoEm:i.falhouEm;delete i.decisao;delete i.substituidaPor;
   }
   i.dependencias=[...anteriores];
  });
  anteriores.push(v.id);
  v.ajusteHistorico=ajustesHistoricos.fusao_de_versoes_desfeita='Fusão de versões de arquivo desfeita: estado de decisao.estadoAnterior e dependência de todas as versões anteriores, como num aparelho que não abriu desde antes de 24/11. Forma aproximada.';
 }
}

// ================================================================== gravação
const linhas=loja=>[...mem.registros(NOME,loja).values()].map(v=>structuredClone(v));
const banco={
 intencoes:linhas('intencoes').sort((a,b)=>a.conta.localeCompare(b.conta)||a.ordem-b.ordem||a.id.localeCompare(b.id)),
 originais:linhas('originais').sort((a,b)=>a.conta.localeCompare(b.conta)||a.checksum.localeCompare(b.checksum)),
 sequencias:linhas('sequencias').sort((a,b)=>a.conta.localeCompare(b.conta))};
// O arquivo é JSON: nada que o JSON não represente pode existir na fila gerada.
(function conferir(v,caminho){
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return;
 if(Array.isArray(v))return v.forEach((x,n)=>conferir(x,caminho+'['+n+']'));
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return Object.entries(v).forEach(([k,x])=>conferir(x,caminho+'.'+k));
 throw new Error('Valor que o JSON não representa em '+caminho);
})(banco,'banco');
for(const [rotulo,r] of Object.entries(rotulos)){
 const item=banco.intencoes.find(i=>i.conta===r.conta&&i.id===r.id);
 if(!item)throw new Error('Rótulo sem item: '+rotulo);
 r.estado=item.estado;r.modulo=item.original.modulo;
}
const semRotulo=banco.intencoes.filter(i=>!Object.values(rotulos).some(r=>r.conta===i.conta&&r.id===i.id));
if(semRotulo.length)throw new Error('Itens sem rótulo: '+semRotulo.map(i=>i.id+' '+i.estado).join(', '));
const cabecalho={
 descricao:'Fila fictícia de referência da Fase 1 (PEND-12): conteúdo das lojas do IndexedDB integracao-intencoes-v2 como o aplicativo do commit f0ef086 as grava. Somente dados inventados.',
 geradaPor:'tests/fixtures/gerar-fila-ficticia.mjs',formatoDoCommit:'f0ef086',versaoCliente:VERSAO_CLIENTE,
 // Momento da fotografia. Reservas, intervalos de tentativa e prazos da fila são relativos a ele.
 geradaEm:relogio,geradaEmTexto:new DataReal(relogio).toISOString(),
 contas:{[CONTA]:'Aparelho de uso diário: todos os estados.',[CONTA_B]:'Só o rascunho antigo importado com recibo.',[CONTA_C]:'Só o rascunho antigo ilegível (nenhuma intenção; um original preservado).',[CONTA_D]:'Aparelho de campo parado: conflito do pacote e versões nunca enviadas, sem a fusão.'},
 ajustesHistoricos};
// Recibos que o servidor fictício emitiu: o que integracao_consultar_pedido responderia para cada pedido (ausente = null explícito).
const recibosNoServidor=Object.fromEntries([...s.recibos].sort(([a],[b])=>a.localeCompare(b)));
const vivos=banco.intencoes.filter(i=>!terminal(i)).length;
const texto=['{',
 ...Object.entries(cabecalho).map(([k,v])=>` ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
 ' "rotulos": {',...Object.entries(rotulos).map(([k,v],n,l)=>`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${n<l.length-1?',':''}`),' },',
 ' "rascunhosLegados": '+JSON.stringify(rascunhosLegados)+',',
 ' "recibosNoServidor": {',...Object.entries(recibosNoServidor).map(([k,v],n,l)=>`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${n<l.length-1?',':''}`),' },',
 ' "banco": {',
 ...Object.entries(banco).map(([loja,registros],n,l)=>[`  ${JSON.stringify(loja)}: [`,...registros.map((r,k)=>`   ${JSON.stringify(r)}${k<registros.length-1?',':''}`),`  ]${n<l.length-1?',':''}`].join('\n')),
 ' }','}',''].join('\n');
JSON.parse(texto);
if(process.argv.includes('--conferir')){
 const gravado=await readFile(ARQUIVO,'utf8').catch(()=>null);
 if(gravado!==texto){console.error('A fila gerada agora difere de '+ARQUIVO+'.');process.exit(1);}
 console.log('Igual ao arquivo gravado.');
}else await writeFile(ARQUIVO,texto);
console.log(`${banco.intencoes.length} intenções (${vivos} não encerradas), ${banco.originais.length} originais, ${Object.keys(rotulos).length} rótulos, ${Buffer.byteLength(texto)} bytes.`);
const porEstado={};for(const i of banco.intencoes)porEstado[i.estado]=(porEstado[i.estado]||0)+1;
console.log(JSON.stringify(porEstado));
process.exit(0);
