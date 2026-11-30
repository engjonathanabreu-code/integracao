// PEND-07 (auditoria de 30/11/2026, A-fila seção 4 e B-validacao L10, L11 e L13):
// tabela de classificação de erros, um caso por linha, e o efeito de cada
// categoria nova na fila. Somente dados fictícios; nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import {processarIntencao} from '../src/fila-intencoes.js';
import {classificarFalha,requerRevisaoFila,revisaoDeRecusa,orientacaoPendencia} from '../src/estado-sincronizacao.js';
import {resumoDiagnostico,diagnosticoOperacao,VERSAO_CLIENTE} from '../src/diagnostico-sincronizacao.js';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
import {CONTA,uuid,novaFila,enfileirarMeta,erroCom} from './apoio-sync-fila.js';

const MAX=Number.MAX_SAFE_INTEGER;
const semRede=()=>{throw new Error('callback de rede não esperado neste teste');};
const opcoes=extra=>({conta:CONTA,dono:'consumidor-teste',sessaoAtual:()=>true,consultarRecibo:semRede,enviar:semRede,reler:semRede,...extra});
const passar=async(fila,extra)=>{try{return await processarIntencao(fila,opcoes(extra));}catch(e){return e;}};
const operacao=metaId=>({table:'metas',key:{id:metaId},changes:{titulo:'Depois'}});
const preparar=metaId=>async()=>({operacoes:[operacao(metaId)],antes:{},depois:{}});

// Uma linha = um erro como o transporte o entrega = uma categoria.
const CLASSIFICACAO=[
 ['rede: TypeError de fetch',()=>new TypeError('fetch failed'),'transitoria'],
 ['tempo-limite do cliente (TimeoutError)',()=>new DOMException('tempo esgotado','TimeoutError'),'transitoria'],
 ['requisição interrompida (AbortError)',()=>new DOMException('interrompido','AbortError'),'transitoria'],
 ['tempo-limite do banco: 500 / 57014',()=>erroCom('canceling statement due to statement timeout',{status:500,code:'57014'}),'transitoria'],
 ['trava do banco: 500 / 55P03',()=>erroCom('lock not available',{status:500,code:'55P03'}),'transitoria'],
 ['erro interno: 500 / XX000',()=>erroCom('internal',{status:500,code:'XX000'}),'transitoria'],
 ['serialização: 500 / 40001',()=>erroCom('could not serialize',{status:500,code:'40001'}),'transitoria'],
 ['servidor indisponível: 503',()=>erroCom('Indisponível',{status:503}),'transitoria'],
 ['limite de requisições: 429',()=>erroCom('Muitas requisições',{status:429}),'transitoria'],
 ['sessão: 401',()=>erroCom('não autenticado',{status:401}),'sessao'],
 ['sessão: SESSAO_EXPIRADA',()=>erroCom('expirou',{code:'SESSAO_EXPIRADA'}),'sessao'],
 ['sessão: SESSAO_AUSENTE',()=>erroCom('ausente',{code:'SESSAO_AUSENTE'}),'sessao'],
 ['sessão: PGRST301',()=>erroCom('JWT',{code:'PGRST301'}),'sessao'],
 ['sessão: mensagem JWT expired',()=>erroCom('JWT expired',{status:400}),'sessao'],
 ['permissão: 403 / 42501',()=>erroCom('negado',{status:403,code:'42501'}),'permissao'],
 ['conflito de edição: 409 / PT409',()=>erroCom('Conflito',{status:409,code:'PT409'}),'conflito'],
 ['conflito de edição: 409 sem código',()=>erroCom('Conflito',{status:409}),'conflito'],
 ['chave estrangeira: 409 / 23503',()=>erroCom('violates foreign key constraint',{status:409,code:'23503'}),'validacao'],
 ['valor único repetido: 409 / 23505',()=>erroCom('duplicate key value violates unique constraint',{status:409,code:'23505'}),'validacao'],
 ['restrição de exclusão: 409 / 23001',()=>erroCom('restrict violation',{status:409,code:'23001'}),'validacao'],
 ['regra de campo: 400 / 23514',()=>erroCom('violates check constraint',{status:400,code:'23514'}),'validacao'],
 ['campo obrigatório: 400 / 23502',()=>erroCom('null value',{status:400,code:'23502'}),'validacao'],
 ['sobreposição: 400 / 23P01',()=>erroCom('conflicting key value violates exclusion constraint',{status:400,code:'23P01'}),'validacao'],
 ['regra de gatilho: 400 / P0001',()=>erroCom('Regra violada',{status:400,code:'P0001'}),'validacao'],
 ['valor malformado: 400 / 22P02',()=>erroCom('invalid input syntax',{status:400,code:'22P02'}),'validacao'],
 ['registro indisponível: 400 / P0001',()=>erroCom('Registro indisponível ou sem permissão: metas',{status:400,code:'P0001'}),'registro_indisponivel'],
 ['leitura divergente após recibo: 409',()=>erroCom('diverge',{status:409,code:'LEITURA_DIVERGENTE'}),'leitura'],
 ['preparação sem operações (local)',()=>erroCom('sem operações',{code:'INTENCAO_SEM_OPERACOES'}),'validacao'],
 ['cadastro local sem vínculo (local, 422)',()=>erroCom('sem vínculo',{status:422,code:'CADASTRO_LOCAL_SEM_VINCULO'}),'validacao'],
 ['armazenamento: QuotaExceededError',()=>new DOMException('cota','QuotaExceededError'),'armazenamento'],
 ['armazenamento: PERSISTENCIA_ABORTADA',()=>erroCom('abortada',{code:'PERSISTENCIA_ABORTADA'}),'armazenamento'],
];
for(const [nome,criar,categoria] of CLASSIFICACAO)test(`classificação — ${nome} → ${categoria}`,()=>{
 const direto=classificarFalha(criar());
 assert.equal(direto.categoria,categoria,JSON.stringify(direto));
 // O transporte pode embrulhar o erro original em `cause`.
 assert.equal(classificarFalha(new Error('embrulhado',{cause:criar()})).categoria,categoria);
});

// Efeito na fila de uma falha no ENVIO: estado, próxima tentativa e revisão.
const EFEITO_NO_ENVIO=[
 ['409 / PT409',{status:409,code:'PT409'},'bloqueado_conflito','nunca',true],
 ['409 / 23505',{status:409,code:'23505'},'bloqueado_validacao','nunca',true],
 ['409 / 23503',{status:409,code:'23503'},'bloqueado_validacao','nunca',true],
 ['400 / 23514',{status:400,code:'23514'},'bloqueado_validacao','nunca',true],
 ['400 / P0001',{status:400,code:'P0001'},'bloqueado_validacao','nunca',true],
 ['403 / 42501',{status:403,code:'42501'},'bloqueado_validacao','nunca',true],
 ['500 / 57014',{status:500,code:'57014'},'resultado_desconhecido','recuo',false],
 ['503',{status:503},'resultado_desconhecido','recuo',false],
 ['429',{status:429},'falha_transitoria','recuo',false],
];
for(const [nome,props,estado,proxima,revisao] of EFEITO_NO_ENVIO)test(`efeito no envio — ${nome} → ${estado}, próxima tentativa: ${proxima}`,async()=>{
 const {fila,relogio,ler}=novaFila({aleatorio:()=>1});
 const item=await enfileirarMeta(fila),falha=erroCom('recusa fictícia',props);
 assert.equal(await passar(fila,{preparar:preparar(uuid(1)),enviar:async()=>{throw falha;}}),falha);
 const atual=ler(item.id),espera=atual.proximaTentativa-relogio.agora;
 assert.equal(atual.estado,estado);
 assert.equal(requerRevisaoFila(atual),revisao);
 // "Nunca": o pedido fica em revisão e não é reservado de novo, nem um dia depois.
 if(proxima==='nunca'){relogio.agora+=86400000;assert.equal(await fila.reservar(CONTA,{dono:'outro'}),null);if(estado==='bloqueado_validacao')assert.equal(atual.proximaTentativa,MAX);}
 if(proxima==='recuo')assert.ok(espera>0&&espera<=300000,`recuo fora do intervalo: ${espera}`);
 if(proxima==='pausa_versao'){
  assert.equal(espera,60000,'primeira pausa por versão: 1 minuto');
  assert.deepEqual({categoria:atual.erro.categoria,rejeicaoConfirmada:atual.erro.rejeicaoConfirmada,versaoCliente:atual.erro.versaoCliente},{categoria:'versao',rejeicaoConfirmada:false,versaoCliente:VERSAO_CLIENTE});
 }
 assert.deepEqual(atual.payload,[operacao(uuid(1))],'o pedido enviado continua guardado');
 assert.equal(atual.pedido,item.id,'mesma identidade de pedido');
 await fila.fechar();
});

test('23505 e 23503 deixam de abrir a tela de conflito: texto próprio, inclusive para item gravado como conflito pelo cliente antigo',()=>{
 const novo=codigo=>({estado:'bloqueado_validacao',enviadoEm:1,erro:{status:409,codigo,categoria:'validacao',rejeicaoConfirmada:true,fase:'envio'}});
 const antigo=codigo=>({estado:'bloqueado_conflito',enviadoEm:1,erro:{status:409,codigo,categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}});
 for(const item of [novo('23505'),antigo('23505')]){assert.match(orientacaoPendencia(item),/mesmo valor único/);assert.doesNotMatch(orientacaoPendencia(item),/Compare a base original/);}
 for(const item of [novo('23503'),antigo('23503')])assert.match(orientacaoPendencia(item),/registro que não existe mais/);
 // O conflito de edição de verdade continua com a comparação de três versões.
 assert.match(orientacaoPendencia({estado:'bloqueado_conflito',enviadoEm:1,erro:{status:409,codigo:'PT409',categoria:'conflito',rejeicaoConfirmada:true,fase:'envio'}}),/Compare a base original/);
 assert.equal(revisaoDeRecusa(novo('23505')),true,'recusa comprovada continua em revisão');
});
