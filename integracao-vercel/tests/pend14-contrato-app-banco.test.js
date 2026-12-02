// PEND-14: teste de contrato app × banco. Toda lista de valores que o aplicativo oferece (ou grava por
// construção) e que vai para uma coluna com CHECK precisa caber na CHECK. Foi assim que STATUS_CRM divergiu
// do CRM antes da Fase 0: a ficha oferecia "Novo", "Contato feito", "Proposta enviada" e "Cliente Ativo",
// que o cartão recusa (23514), e cada escolha virava pendência bloqueada.
//
// Fontes da verdade comparadas:
//  - banco: tests/fixtures/catalogo-checks-banco.json, lido do catálogo de produção (pega CHECK aplicada
//    fora das migrations, como as das tabelas do ERP). Regenerar: scripts/gerar-catalogo-checks.mjs.
//  - migrations: estado final das CHECK em supabase/migrations/ (o que um banco novo teria).
// Rodado por scripts/verificar.mjs (npm test), como todo tests/*.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {
  analisarDefinicaoCheck, analisarExpressaoCheck, valorAceito, restricoesDasMigrations, restricoesDoCatalogo,
  regrasDaColuna, listaConstante, listaAposTrecho, chavesConstante, compararContrato, divergenciasMigrationsCatalogo,
  montarCatalogo,
} from '../scripts/contrato-app-banco.mjs';
import {STATUS_CRM, ETAPAS_CRM} from '../src/crm-regras.js';
import {ETAPAS_PROCESSO} from '../src/processo-etapas.js';
import {ETAPAS_PREFEITURA} from '../src/processos-protocolados.js';
import {tabelasModulos} from '../src/persistencia-modulos.js';
import {formatarDocumento} from '../src/crm-edicao.js';

const raiz = new URL('../', import.meta.url);
const ler = p => readFileSync(new URL(p, raiz), 'utf8');
const app = ler('src/App.jsx');
const catalogo = JSON.parse(ler('tests/fixtures/catalogo-checks-banco.json'));
const pastaMigrations = new URL('supabase/migrations/', raiz);
const migrations = readdirSync(pastaMigrations).filter(n => n.endsWith('.sql')).map(nome => ({nome, texto: readFileSync(new URL(nome, pastaMigrations), 'utf8')}));
const fontes = {banco: restricoesDoCatalogo(catalogo.restricoes), migrations: restricoesDasMigrations(migrations)};

// Ícones que o seletor oferece (App.jsx, EscolhaIcone): reurb:<chave de ICONES_REURB> e ui:<chave de ICONES_GERAIS>.
const icones = () => [...chavesConstante(app, 'ICONES_REURB').map(k => `reurb:${k}`), ...chavesConstante(app, 'ICONES_GERAIS').map(k => `ui:${k}`)];

// O contrato. Cada linha: a lista do aplicativo, de onde ela vem e a coluna do banco que a recebe.
// Lista nova que vai para coluna com CHECK entra aqui.
const CONTRATOS = () => [
  {nome: 'STATUS_CRM', origem: 'src/crm-regras.js, ficha, negociação e etiquetas', tabela: 'integracao_crm_cards', coluna: 'status', valores: STATUS_CRM},
  {nome: 'STATUS_METAS', origem: 'src/App.jsx', tabela: 'metas', coluna: 'status', valores: listaConstante(app, 'STATUS_METAS')},
  {nome: 'Repetir (recorrência do evento)', origem: 'src/App.jsx, campo id="evr"', tabela: 'erp_eventos', coluna: 'recorrencia', valores: listaAposTrecho(app, 'id="evr"').map(([v]) => v)},
  {nome: 'STATUS_ETAPA_PLANO', origem: 'src/App.jsx', tabela: 'etapas_plano', coluna: 'status', valores: listaConstante(app, 'STATUS_ETAPA_PLANO')},
  {nome: 'PRIORIDADES (etapa do plano)', origem: 'src/App.jsx', tabela: 'etapas_plano', coluna: 'prioridade', valores: listaConstante(app, 'PRIORIDADES')},
  {nome: 'Situação do plano', origem: 'src/App.jsx, campo id="pl-status"', tabela: 'planos_trabalho', coluna: 'status', valores: listaAposTrecho(app, 'id="pl-status"')},
  {nome: 'ETAPAS_PROCESSO', origem: 'src/processo-etapas.js', tabela: 'processos_kanban', coluna: 'etapa_atual', valores: ETAPAS_PROCESSO},
  {nome: 'PRIORIDADES_PROCESSO', origem: 'src/App.jsx', tabela: 'processos_kanban', coluna: 'prioridade', valores: listaConstante(app, 'PRIORIDADES_PROCESSO')},
  {nome: 'ETAPAS_PREFEITURA', origem: 'src/processos-protocolados.js', tabela: 'processos_kanban', coluna: 'etapa_prefeitura', valores: ETAPAS_PREFEITURA},
  {nome: 'ETAPAS_PREFEITURA (pré-checagem)', origem: 'src/diagnostico-validacao.js', tabela: 'processos_kanban', coluna: 'etapa_prefeitura', valores: listaConstante(ler('src/diagnostico-validacao.js'), 'ETAPAS_PREFEITURA')},
  ...['metas', 'etapas_plano', 'planos_trabalho'].map(tabela => ({nome: `Ícones (${tabela})`, origem: 'src/App.jsx, ICONES_REURB e ICONES_GERAIS', tabela, coluna: 'icone', valores: icones()})),
  {nome: 'CPF/CNPJ do lead formatado', origem: 'src/crm-edicao.js, formatarDocumento', tabela: 'integracao_crm_cards', coluna: 'lead_cpf', valores: [formatarDocumento('52998224725'), formatarDocumento('11222333000181')]},
  ...Object.entries(tabelasModulos).map(([colecao, tabela]) => ({nome: `Coleção ${colecao}`, origem: 'src/persistencia-modulos.js, tabelasModulos', tabela, coluna: 'colecao', valores: [colecao]})),
];

// Divergências já conhecidas e com dono. Cada uma some daqui quando a frente que a trata for integrada
// (ou o SQL for aplicado e o catálogo regenerado); o teste falha se uma delas deixar de acontecer.
const DIVERGENCIAS_CONHECIDAS = [
  {tabela: 'erp_eventos', coluna: 'recorrencia', valor: 'quinzenal', pendencia: 'PEND-19',
    motivo: '"A cada 15 dias" é oferecido no evento, mas erp_eventos_recorrencia_check só aceita nenhuma, diaria, semanal e mensal.'},
];
const conhecida = d => DIVERGENCIAS_CONHECIDAS.some(k => k.tabela === d.tabela && k.coluna === d.coluna && k.valor === d.valor);

// Listas do aplicativo sem CHECK correspondente no banco (conferido no catálogo em 02/12/2026). Se um dia a
// coluna ganhar CHECK, o teste avisa para a lista entrar no contrato.
const SEM_LISTA_NO_BANCO = [
  {nome: 'SITUACOES (situação da ficha)', origem: 'src/PaginaProcesso.jsx', valores: () => listaConstante(ler('src/PaginaProcesso.jsx'), 'SITUACOES'),
    colunas: [['fin_receb_clientes', 'ativo'], ['integracao_moradores', 'dados']],
    motivo: 'grava fin_receb_clientes.ativo (booleano: "Ativo" = true) e, para Cancelado/Banido, dados.situacao em integracao_moradores (JSON sem CHECK).'},
];

const relatar = lista => lista.map(d => d.mensagem).join('\n');

test('lê as CHECK simples nas três formas do Postgres e recusa as que não são de uma coluna só', () => {
  assert.deepEqual(analisarDefinicaoCheck("CHECK ((status = ANY (ARRAY['a'::text, 'b''c'::text])))"), {coluna: 'status', valores: ['a', "b'c"], padroes: null, aceitaNulo: false});
  assert.deepEqual(analisarExpressaoCheck("(fluxo in ('interno','prefeitura'))").valores, ['interno', 'prefeitura']);
  assert.deepEqual(analisarDefinicaoCheck("CHECK ((colecao = 'processos'::text))").valores, ['processos']);
  const prefeitura = analisarDefinicaoCheck("CHECK (((etapa IS NULL) OR (etapa = ANY (ARRAY['CRF'::text])))) NOT VALID");
  assert.equal(prefeitura.aceitaNulo, true);
  assert.equal(valorAceito(prefeitura, null), true);
  assert.equal(valorAceito(prefeitura, 'CRF'), true);
  assert.equal(valorAceito(prefeitura, 'crf'), false);
  const cpf = analisarDefinicaoCheck(String.raw`CHECK (((lead_cpf IS NULL) OR (lead_cpf ~ '^[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}$'::text) OR (lead_cpf ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}$'::text)))`);
  assert.equal(cpf.padroes.length, 2);
  assert.equal(valorAceito(cpf, '529.982.247-25'), true);
  assert.equal(valorAceito(cpf, '52998224725'), false);
  // Mais de uma coluna, AND, número ou função: fora do contrato.
  assert.equal(analisarDefinicaoCheck("CHECK (((tipo = 'direto'::text) AND (cardinality(participantes) = 2)))"), null);
  assert.equal(analisarDefinicaoCheck("CHECK (((a = 'x'::text) OR (b = 'y'::text)))"), null);
  assert.equal(analisarDefinicaoCheck('CHECK ((prazo_dias = ANY (ARRAY[1, 2, 4])))'), null);
  assert.equal(analisarDefinicaoCheck("CHECK ((length(regexp_replace(cpf, '[^0-9]'::text, ''::text, 'g'::text)) = 11))"), null);
});

test('as migrations valem na ordem: drop + add troca a lista, coluna inline ganha o nome padrão', () => {
  const r = restricoesDasMigrations([
    {nome: '2_troca.sql', texto: "alter table public.t drop constraint t_status_check;\nalter table public.t add constraint t_status_check check(status in ('a','b','c'));"},
    {nome: '1_cria.sql', texto: "create table public.t (id uuid, status text not null default 'a' check(status in ('a','b')), dono text);\n-- check (status in ('z'))\ncreate policy p on public.t for insert with check (dono = 'x');"},
    {nome: '3_outra.sql', texto: "alter table public.u add column modulo text not null default 'm' check(modulo in ('m','f')); create function f() returns void language plpgsql as $$ begin perform 1 where 'a' in ('a'); end $$;"},
    {nome: '4_schema.sql', texto: "create table privado.v (id int,\n check (tipo in ('x')));\nalter table privado.v drop constraint v_tipo_check;"},
  ]);
  assert.deepEqual(r.map(x => [x.tabela, x.restricao, x.regra?.valores]), [['t', 't_status_check', ['a', 'b', 'c']], ['u', 'u_modulo_check', ['m', 'f']]]);
});

test('lê listas e chaves fixas do código-fonte e falha com o nome quando a lista deixa de ser literal', () => {
  assert.deepEqual(listaConstante('const X = ["a", \'b\'];', 'X'), ['a', 'b']);
  assert.deepEqual(listaConstante("const X=Object.freeze(['a','b']);", 'X'), ['a', 'b']);
  assert.deepEqual(listaAposTrecho('<select id="s">{[["v1", "Um"], ["v2", "Dois"]].map(', 'id="s"'), [['v1', 'Um'], ['v2', 'Dois']]);
  assert.deepEqual(chavesConstante('const O = { a: "x", "b-c": ["y", Icone], d: { e: 1 } };', 'O'), ['a', 'b-c', 'd']);
  assert.throws(() => listaConstante('const X = [...Y, "a"];', 'X'), /X: a lista deixou de ser só de textos fixos/);
  assert.throws(() => listaConstante('const Y = [];', 'X'), /Não encontrei a lista X/);
});

test('o catálogo de referência é o JSON gerado pelo script, com as colunas que o contrato usa', () => {
  assert.equal(catalogo.total, catalogo.restricoes.length);
  assert.ok(catalogo.restricoes.every(r => analisarDefinicaoCheck(r.definicao)), 'toda linha do catálogo precisa ser legível');
  const {catalogo: refeito} = montarCatalogo(catalogo.restricoes, {projeto: catalogo.projeto, geradoEm: catalogo.gerado_em});
  assert.deepEqual(refeito, catalogo, 'o JSON foi editado à mão ou fora de ordem; regenere com scripts/gerar-catalogo-checks.mjs');
});

test('nenhuma lista do aplicativo oferece valor que o banco ou as migrations recusam', () => {
  const divergencias = compararContrato(CONTRATOS(), fontes);
  const novas = divergencias.filter(d => !conhecida(d));
  assert.equal(novas.length, 0, `O aplicativo oferece valores que o banco recusa:\n${relatar(novas)}`);
  const resolvidas = DIVERGENCIAS_CONHECIDAS.filter(k => !divergencias.some(d => d.tabela === k.tabela && d.coluna === k.coluna && d.valor === k.valor));
  assert.equal(resolvidas.length, 0, `Divergência conhecida não acontece mais; tire-a de DIVERGENCIAS_CONHECIDAS: ${resolvidas.map(k => `${k.pendencia} ${k.tabela}.${k.coluna}=${k.valor}`).join(', ')}`);
});

test('aceite PEND-14: a lista de STATUS_CRM de antes da Fase 0 falha no contrato', () => {
  const antiga = [...ETAPAS_CRM, 'Novo', 'Contato feito', 'Proposta enviada', 'Cliente Ativo', 'Perdido'];
  const contratos = CONTRATOS().map(c => c.nome === 'STATUS_CRM' ? {...c, valores: antiga} : c);
  const recusados = compararContrato(contratos, fontes).filter(d => d.contrato === 'STATUS_CRM' && d.fonte === 'banco').map(d => d.valor);
  assert.deepEqual(recusados, ['Novo', 'Contato feito', 'Proposta enviada', 'Cliente Ativo']);
  assert.match(relatar(compararContrato(contratos, fontes)), /STATUS_CRM \(src\/crm-regras\.js, [^)]*\) oferece "Cliente Ativo", mas o banco recusa em integracao_crm_cards\.status \(integracao_crm_cards_status_check\)/);
});

test('onde as migrations declaram a lista, ela é a mesma do banco (CHECK aplicada fora das migrations aparece aqui)', () => {
  assert.deepEqual(divergenciasMigrationsCatalogo(CONTRATOS(), fontes), []);
  // As listas do CRM e das metas vêm das duas fontes: a comparação não é vazia por falta de dado.
  assert.ok(regrasDaColuna(fontes.migrations, 'integracao_crm_cards', 'status').length);
  assert.ok(regrasDaColuna(fontes.migrations, 'metas', 'status').length);
});

test('listas sem CHECK no banco continuam sem CHECK (senão entram no contrato)', () => {
  for (const s of SEM_LISTA_NO_BANCO) {
    assert.ok(s.valores().length, `${s.nome}: lista não encontrada em ${s.origem}`);
    for (const [tabela, coluna] of s.colunas) {
      assert.deepEqual(regrasDaColuna(fontes.banco, tabela, coluna), [], `${s.nome}: ${tabela}.${coluna} ganhou CHECK; inclua a lista em CONTRATOS`);
    }
  }
});
