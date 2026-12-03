import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {situacaoInatividade, textoAvisoInatividade, AVISO_OCIOSO_ANTES_MS} from '../src/sessao-inatividade.js';
import {lerApp} from './helpers/fonte-src.mjs';

// USO-C12: a sessão era encerrada depois de 2 horas sem uso, sem aviso.
const LIMITE=2*60*60*1000, MIN=60*1000;

test('fases da inatividade: ativo, aviso nos 5 minutos finais e encerrar no limite',()=>{
  assert.equal(AVISO_OCIOSO_ANTES_MS,5*MIN);
  const em=ocioso=>situacaoInatividade({agora:ocioso,ultimoUso:0,limite:LIMITE});
  assert.equal(em(0).fase,'ativo');
  assert.equal(em(LIMITE-5*MIN-1).fase,'ativo');
  assert.deepEqual(em(LIMITE-5*MIN),{fase:'aviso',restanteMs:5*MIN});
  assert.deepEqual(em(LIMITE-30*1000),{fase:'aviso',restanteMs:30*1000});
  assert.deepEqual(em(LIMITE),{fase:'encerrar',restanteMs:0});
  assert.deepEqual(em(LIMITE*3),{fase:'encerrar',restanteMs:0});
});

test('no limite, uma gravação em andamento termina antes de encerrar',()=>{
  const fim={agora:LIMITE+1,ultimoUso:0,limite:LIMITE};
  assert.equal(situacaoInatividade({...fim,edicao:'enviando'}).fase,'aguardando-envio');
  for(const edicao of ['pendente',undefined])assert.equal(situacaoInatividade({...fim,edicao}).fase,'encerrar');
});

test('USO-C12 (onda 4): com rascunho não salvo a sessão não encerra nem avisa; sem rascunho volta a regra de 2 horas',()=>{
  for(const agora of [0,LIMITE-5*MIN,LIMITE,LIMITE*5]){
    assert.deepEqual(situacaoInatividade({agora,ultimoUso:0,limite:LIMITE,edicao:'rascunho'}),{fase:'adiado',restanteMs:LIMITE});
    // Outro formulário na fila ("pendente") ou enviando não esconde o rascunho aberto.
    assert.equal(situacaoInatividade({agora,ultimoUso:0,limite:LIMITE,edicao:'pendente',rascunho:true}).fase,'adiado');
    assert.equal(situacaoInatividade({agora,ultimoUso:0,limite:LIMITE,edicao:'enviando',rascunho:true}).fase,'adiado');
  }
  // Rascunho salvo ou descartado: o App renovou o último uso no último instante adiado.
  const salvo=LIMITE*5;
  assert.equal(situacaoInatividade({agora:salvo+1000,ultimoUso:salvo,limite:LIMITE}).fase,'ativo');
  assert.equal(situacaoInatividade({agora:salvo+LIMITE-5*MIN,ultimoUso:salvo,limite:LIMITE}).fase,'aviso');
  assert.equal(situacaoInatividade({agora:salvo+LIMITE,ultimoUso:salvo,limite:LIMITE,rascunho:false}).fase,'encerrar');
});

test('texto do aviso diz quanto falta',()=>{
  assert.equal(textoAvisoInatividade(5*MIN),'A sessão será encerrada por falta de uso em 5 minutos. Mexa na tela ou toque em Continuar para seguir conectado.');
  assert.match(textoAvisoInatividade(20*1000),/em 1 minuto\./);
  assert.match(textoAvisoInatividade(4*MIN+1),/em 5 minutos\./);
  assert.doesNotMatch(textoAvisoInatividade(4*MIN),/formulário aberto/,'com rascunho a sessão fica adiada, sem aviso');
});

test('App mostra o aviso com Continuar e usa a regra para encerrar',()=>{
  const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
  assert.match(fonte,/import \{situacaoInatividade, textoAvisoInatividade\} from '\.\/sessao-inatividade\.js';/);
  // Abas internas: o rascunho de qualquer aba aberta também segura a sessão.
  assert.match(fonte,/rascunho = existeEm\(todasAsRaizes\(\), '\[data-estado-edicao="rascunho"\]'\);/);
  assert.match(fonte,/situacaoInatividade\(\{ agora: Date\.now\(\), ultimoUso: ultimoUso\.current, limite: LIMITE_OCIOSO_MS, edicao, rascunho \}\)/);
  assert.match(fonte,/if \(fase === "adiado"\) \{ ultimoUso\.current = Date\.now\(\);/,'enquanto há rascunho a contagem fica parada');
  assert.match(fonte,/if \(fase === "encerrar"\) \{/);
  assert.match(fonte,/role="alertdialog" aria-label="Sessão prestes a encerrar"[^>]*><span style=\{\{ flex: 1 \}\}>\{avisoOcioso\}<\/span><button type="button" className="btn btn-sm" onClick=\{[^\n]*?\}>Continuar<\/button>/);
  assert.doesNotMatch(lerApp(),/Date\.now\(\) - ultimoUso\.current > LIMITE_OCIOSO_MS/,'o encerramento passa pela regra única');
});
