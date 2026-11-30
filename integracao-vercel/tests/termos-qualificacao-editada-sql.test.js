import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { criarBancoTermosTeste, autenticarTermoTeste, operarTermoTeste, idsTermos as i, uuidTermoTeste as id } from './termos-banco-fixture.js';
import { preencherTermoMunicipal } from '../src/termos-municipais.js';
import { qualificacaoParaGravar } from '../src/qualificacoes-nucleo.js';

const ler = p => readFile(new URL('../supabase/operacoes/pente-fino-onda4/' + p, import.meta.url), 'utf8');
const contexto = modeloVersaoId => ({ processoId: i.processoA, unidadeId: i.unidadeA, modeloVersaoId });
// Modelo que NÃO marca {{qualificacao}} como obrigatória: era aqui que o termo saía vazio.
const modeloSemObrigatoria = { pedidoId: id(701), municipioId: i.municipioA, titulo: 'Termo fictício', variante: 'Social', corpo: '{{requerente.nome}}\n\n{{qualificacao}}', obrigatorios: ['requerente.nome'] };
const qualificacao = async (db, q) => {
  await db.exec('reset role');
  await db.query("update integracao_moradores set dados=jsonb_set(dados,'{qualificacao}',$1::jsonb) where registro_id=$2", [JSON.stringify(q), i.processoA]);
  await autenticarTermoTeste(db);
};

test('BD-C5: termo municipal não usa a Completa gerada gravada e nunca sai sem {{qualificacao}}', async () => {
  const db = await criarBancoTermosTeste();
  try {
    await db.exec(await ler('../../migrations/20261130132643_termos_qualificacao_editada.sql'));
    await autenticarTermoTeste(db, i.admin);
    const modelo = await operarTermoTeste(db, 'salvar_modelo', modeloSemObrigatoria);
    await autenticarTermoTeste(db);

    // Ficha antiga com a Completa gerada ainda gravada: ignorada (a tela recalcula).
    let prep = await operarTermoTeste(db, 'preparar', contexto(modelo.id));
    assert.equal(prep.dados.qualificacao, '');
    let previa = preencherTermoMunicipal(prep.modelo, prep.dados);
    assert.deepEqual(previa.faltas, ['qualificacao'], 'a prévia mostra a falta mesmo sem o modelo marcar');
    await assert.rejects(operarTermoTeste(db, 'emitir', { ...contexto(modelo.id), pedidoId: id(710), textoEsperado: previa.texto }), /obrigatório: qualificacao/);

    // Mesma ficha depois de salva pela versão nova (texto gerado removido): mesmo resultado.
    await qualificacao(db, qualificacaoParaGravar({ textos: { completa: 'Gerada.' }, origem: { completa: 'gerada' } }, { agora: 't' }));
    prep = await operarTermoTeste(db, 'preparar', contexto(modelo.id));
    assert.equal(prep.dados.qualificacao, '');
    await assert.rejects(operarTermoTeste(db, 'emitir', { ...contexto(modelo.id), pedidoId: id(711), textoEsperado: preencherTermoMunicipal(prep.modelo, prep.dados).texto }), /obrigatório: qualificacao/);

    // Completa editada à mão (ou trazida do Integrado) vale e emite.
    for (const [n, origem] of [[712, 'editada'], [713, 'migrada']]) {
      await qualificacao(db, { textos: { completa: `Completa ${origem}.` }, origem: { completa: origem }, desatualizada: false });
      prep = await operarTermoTeste(db, 'preparar', contexto(modelo.id));
      assert.equal(prep.dados.qualificacao, `Completa ${origem}.`);
      previa = preencherTermoMunicipal(prep.modelo, prep.dados);
      assert.deepEqual(previa.faltas, []);
      assert.match((await operarTermoTeste(db, 'emitir', { ...contexto(modelo.id), pedidoId: id(n), textoEsperado: previa.texto })).texto, new RegExp(`Completa ${origem}\\.`));
    }

    // Qualificação de compromisso continua tendo prioridade sobre a Completa.
    await db.exec('reset role');
    await db.query("update integracao_moradores set dados=jsonb_set(dados,'{qualificacaoRequerente}',$1::jsonb) where registro_id=$2", [JSON.stringify({ quali_compromisso: 'Compromisso.' }), i.processoA]);
    await autenticarTermoTeste(db);
    assert.equal((await operarTermoTeste(db, 'preparar', contexto(modelo.id))).dados.qualificacao, 'Compromisso.');

    // Reversão volta à regra antiga (Completa gerada como último recurso).
    await db.exec('reset role');
    await db.exec(await ler('termos_qualificacao_editada-reversao.sql'));
    await db.query("update integracao_moradores set dados=dados-'qualificacaoRequerente' where registro_id=$1", [i.processoA]);
    await qualificacao(db, { textos: { completa: 'Gerada antiga.' }, origem: { completa: 'gerada' } });
    assert.equal((await operarTermoTeste(db, 'preparar', contexto(modelo.id))).dados.qualificacao, 'Gerada antiga.');
  } finally { await db.close(); }
});

test('BD-C5: a limpeza da qualificação gerada recusa rodar com os termos antigos', async () => {
  const db = await criarBancoTermosTeste();
  try {
    await db.exec('reset role');
    const limpeza = await ler('20261201190300_qualificacao_gerada_limpeza.sql');
    const antes = (await db.query('select dados from integracao_moradores order by registro_id')).rows;
    await assert.rejects(db.exec(limpeza), /Aplique antes 20261130132643/);
    await db.exec('rollback');
    assert.deepEqual((await db.query('select dados from integracao_moradores order by registro_id')).rows, antes, 'nada alterado');
    await db.exec(await ler('../../migrations/20261130132643_termos_qualificacao_editada.sql'));
    await db.exec(limpeza);
    assert.equal((await db.query("select count(*)::int n from integracao_moradores where dados#>'{qualificacao,textos}' ? 'completa'")).rows[0].n, 0);
  } finally { await db.close(); }
});

