// SYNC-M9: enquanto a alteração não foi confirmada pelo servidor, a tela
// mantém o aviso de que ela está só neste aparelho.
import test from 'node:test';
import assert from 'node:assert/strict';
import {avisoAguardandoEnvio} from '../src/aviso-aguardando-envio.js';
const item=(estado,extra={})=>({id:estado,estado,proximaTentativa:0,original:{modulo:'metas',intencao:{edicoes:[]}},...extra});
test('conta só o que ainda vai ser enviado; revisão e encerradas ficam de fora',()=>{
 assert.equal(avisoAguardandoEnvio([]),'');
 assert.equal(avisoAguardandoEnvio([item('confirmado'),item('bloqueado_conflito'),item('persistencia_falhou')]),'');
 assert.equal(avisoAguardandoEnvio([item('pendente_local')]),'1 alteração guardada neste aparelho ainda não foi confirmada pelo servidor. Mantenha o app aberto até a confirmação.');
 const tres=[item('pendente_local'),item('resultado_desconhecido'),item('confirmado_aguardando_leitura'),item('bloqueado_validacao')];
 assert.match(avisoAguardandoEnvio(tres),/^3 alterações guardadas neste aparelho ainda não foram confirmadas/);
 assert.match(avisoAguardandoEnvio(tres,{online:false}),/Sem internet: o envio começa quando a conexão voltar, com o app aberto\.$/);
 assert.match(avisoAguardandoEnvio(tres,{sessao:false}),/Entre de novo nesta conta, conectado, para enviar\.$/);
 // Transitória adiada continua aguardando envio; parada para revisão, não.
 assert.equal(avisoAguardandoEnvio([item('falha_transitoria',{proximaTentativa:Date.now()+60000})])!=='',true);
 assert.equal(avisoAguardandoEnvio([item('falha_transitoria',{proximaTentativa:Number.MAX_SAFE_INTEGER})]),'');
});
