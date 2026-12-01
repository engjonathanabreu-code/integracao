import {igualSemantico} from './igualdade-semantica.js';
// PEND-11: o que uma exclusão (ou o arquivamento do núcleo no kanban) confere.
// integracao_gravar compara só as colunas enviadas em `expected`; com a linha
// inteira, qualquer mudança alheia (até updated_at) virava PT409. A identidade é
// a chave, que o servidor já usa para achar e travar a linha. Além dela vai só a
// coluna de situação da tabela: se ela mudou, quem excluiu decidiu sobre outro
// estado do registro e o conflito é real. Tabela fora da lista: só a identidade.
const SITUACAO_POR_TABELA=Object.freeze({
 metas:['status'],meta_checklist:['concluido'],planos_trabalho:['status'],etapas_plano:['status'],entregaveis:['concluido'],
 fin_receb_clientes:['ativo'],meta_setores:['ativo'],processos_kanban:['excluido_erp','ativo'],
});
export const esperadoNaExclusao=(tabela,linha)=>Object.fromEntries(
 (SITUACAO_POR_TABELA[tabela]||[]).filter(c=>Object.hasOwn(linha||{},c)).map(c=>[c,linha[c]??null]));
// O complemento de um registro que tem linha canônica sai no mesmo pedido que
// ela, e a decisão é conferida nela. Dele vai só o vínculo: se outra sessão o
// apontou para outro registro, não é mais o complemento que se quis excluir.
// Sem linha canônica o registro é o próprio `dados`, e o servidor não compara
// parte de um JSON na exclusão: continua o valor inteiro.
export const esperadoComplementoNaExclusao=(complemento,temLinhaCanonica)=>temLinhaCanonica
 ?Object.fromEntries(['referencia_tabela','referencia_id'].filter(c=>Object.hasOwn(complemento,c)).map(c=>[c,complemento[c]??null]))
 :{dados:complemento.dados};

// A mesma regra na junção feita no aparelho (base da edição × exclusão × leitura
// do servidor), com o nome que o campo tem no registro projetado. `caminho` é
// relativo ao registro; '*' é um item de lista com id. Coleção ou lista fora
// daqui continua como antes: qualquer diferença pede revisão.
const SITUACAO_POR_CAMINHO=Object.freeze([
 {colecao:'metas',caminho:[],campos:['status']},
 {colecao:'metas',caminho:['checklist','*'],campos:['concluido']},
 {colecao:'planos',caminho:[],campos:['status']},
 {colecao:'planos',caminho:['etapas','*'],campos:['status']},
 {colecao:'planos',caminho:['etapas','*','entregaveis','*'],campos:['concluido']},
 {colecao:'processos',caminho:[],campos:['situacao']},
 {colecao:'nucleos',caminho:[],campos:['ativo']},
 {colecao:'setoresMeta',caminho:[],campos:['ativo']},
 {colecao:'municipios',caminho:[],campos:[]},
 {colecao:'remessas',caminho:[],campos:[]},
 {colecao:'ordensServico',caminho:[],campos:[]},
 {colecao:'agendas',caminho:[],campos:[]},
]);
const objeto=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
// true: o registro que se quis excluir ainda existe no servidor e não mudou no
// campo que decide; a exclusão segue mesmo com outras mudanças alheias. Um
// resumo (ficha não carregada) nunca prova a situação.
export function exclusaoSemDisputa(colecao,caminho,base,remoto){
 const regra=colecao&&SITUACAO_POR_CAMINHO.find(r=>r.colecao===colecao&&r.caminho.length===caminho.length&&r.caminho.every((p,i)=>p===caminho[i]));
 return !!regra&&objeto(base)&&objeto(remoto)&&!base._resumo&&!remoto._resumo&&regra.campos.every(k=>igualSemantico(base[k],remoto[k]));
}
