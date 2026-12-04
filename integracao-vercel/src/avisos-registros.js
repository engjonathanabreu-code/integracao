import {escopoDaIntencao} from './leitura-intencoes.js';
import {GRUPOS_TEMPO_REAL} from './sincronizacao-regras.js';
// SYNC-M6/USO-M4: o aviso de tempo real pode trazer os ids dos registros que a
// transação mudou (coluna integracao_revisoes.registros, preparada em
// supabase/operacoes/pente-fino-onda2). null = não se sabe: relê o módulo,
// como antes. Lista (até 50, inclusive vazia) = relê só esses registros.
export const LIMITE_REGISTROS_AVISO=50;
// Módulos com leitor por registro neste aparelho. Os demais relêem o grupo.
// Clientes (SYNC-C7): o banco só manda ids na edição de ficha existente.
export const MODULOS_POR_REGISTRO=Object.freeze(['metas','clientes']);
// PEND-32: nos demais módulos lidos pela base o banco (supabase/migrations/
// 20261204122305_pend32_aviso_por_registro.sql, aplicada em 04/12/2026) manda "tabela:chave", só para as
// tabelas "folha" (nenhuma outra tabela do módulo depende da linha para existir
// ou ficar visível). A chave é a coluna abaixo, a mesma do gatilho. Tabela pai
// (conversa, agenda, evento, plano, etapa, projeto, processo, perfil) continua
// avisando o módulo inteiro (registros null), e o aparelho relê o grupo.
export const CHAVE_AVISO=Object.freeze({
 integracao_arquivos:'registro_id',integracao_notificacoes:'registro_id',
 erp_evento_respostas:'evento_id',integracao_calendario:'registro_id',
 erp_mensagens:'id',erp_exclusoes_chat:'id',integracao_chat:'registro_id',
 integracao_complementos:'registro_id',integracao_configuracoes:'registro_id',
 entregaveis:'id',comentarios_plano:'id',documentos:'id',integracao_planos:'registro_id',
 processos_kanban_andamentos:'id',processos_kanban_historico:'id',processos_kanban_observacoes:'id',integracao_nucleos:'registro_id',
 integracao_usuarios:'registro_id',
});
export const MODULOS_POR_TABELA=Object.freeze(Object.keys(GRUPOS_TEMPO_REAL).filter(g=>!MODULOS_POR_REGISTRO.includes(g)&&GRUPOS_TEMPO_REAL[g].some(t=>Object.hasOwn(CHAVE_AVISO,t))));
// "tabela:chave" de uma tabela folha do próprio módulo, ou null.
export function registroDaTabela(grupo,id){
 const m=typeof id==='string'?/^([a-z_]+):(.+)$/.exec(id):null;
 if(!m||!Object.hasOwn(CHAVE_AVISO,m[1])||!GRUPOS_TEMPO_REAL[grupo]?.includes(m[1]))return null;
 return {tabela:m[1],coluna:CHAVE_AVISO[m[1]],chave:m[2]};
}
const idsValidos=(grupo,registros)=>{
 if(!Array.isArray(registros))return null;
 if(MODULOS_POR_REGISTRO.includes(grupo))return registros;
 return MODULOS_POR_TABELA.includes(grupo)&&registros.every(id=>registroDaTabela(grupo,id))?registros:null;
};

export function registrosDoAviso(registro){
 const r=registro?.registros;
 if(!Array.isArray(r)||r.length>LIMITE_REGISTROS_AVISO||!r.every(x=>typeof x==='string'&&x))return null;
 return [...new Set(r)];
}

// pendentes: Map grupo -> Set de ids | null (desconhecido). '*' = base inteira.
// Desconhecido nunca vira conhecido dentro da mesma espera.
export function acumularAviso(pendentes,grupo,registros=null){
 const g=grupo||'*';
 const ids=g!=='*'?idsValidos(g,registros):null;
 if(!ids){pendentes.set(g,null);return pendentes;}
 if(!pendentes.has(g))pendentes.set(g,new Set(ids));
 else{const atual=pendentes.get(g);if(atual)for(const id of ids)atual.add(id);}
 const atual=pendentes.get(g);
 if(atual&&atual.size>LIMITE_REGISTROS_AVISO)pendentes.set(g,null);
 return pendentes;
}

// O que reler: base inteira, grupos inteiros e/ou registros por módulo.
export function planejarAvisos(pendentes){
 if(pendentes.has('*'))return {completo:true,grupos:[],registros:{}};
 const grupos=[],registros={};
 for(const [g,ids] of pendentes){
  if(ids===null)grupos.push(g);
  else if(ids.size)registros[g]=[...ids].sort();
 }
 return {completo:false,grupos,registros};
}

// PEND-32: escopo de leitura (C3) dos avisos "tabela:chave" de um ou mais
// módulos: cada tabela relida pela coluna da chave, como substituirEscopo
// espera (linha ausente na leitura = apagada ou fora da RLS). null quando algum
// id não é de tabela folha do módulo: quem chama relê os grupos.
export function escopoDosRegistros(porModulo){
 const escopo={};
 for(const [grupo,ids] of Object.entries(porModulo||{})){
  if(!MODULOS_POR_TABELA.includes(grupo)||!Array.isArray(ids))return null;
  for(const id of ids){
   const r=registroDaTabela(grupo,id);if(!r)return null;
   const atual=escopo[r.tabela]??={coluna:r.coluna,ids:[]};
   if(!atual.ids.includes(r.chave))atual.ids.push(r.chave);
  }
 }
 return Object.keys(escopo).length?escopo:null;
}

// Módulos em que a leitura por escopo (que sempre relê perfis, usuários e
// arquivos inteiros, tabelasCompletasDoEscopo) custa menos que reler o grupo.
// Configurações e usuários são pequenos: com ids, continuam relendo o grupo,
// mas sem o aviso do módulo auxiliar.
export const MODULOS_LEITURA_ESCOPO=Object.freeze(['processos','planos','calendario','chat']);

// PEND-32: com o SQL da fase final, a auditoria deixa de avisar o módulo
// auxiliar (era quase toda gravação). Toda gravação que escreve auditoria muda
// também outro módulo da base; ao reler esse módulo, o aparelho pede só as
// linhas novas da auditoria (leitura incremental, LEITURA_INCREMENTAL). Quando o
// próprio auxiliar é relido inteiro, ou a base inteira, a auditoria já vem junto.
export const MODULOS_COM_AUDITORIA=Object.freeze(['metas','clientes','processos','planos','calendario','chat','usuarios','config']);
export function lerAuditoriaJunto(pendentes){
 if(!pendentes?.size||pendentes.has('*'))return false;
 if(pendentes.has('auxiliar')&&pendentes.get('auxiliar')===null)return false;
 return [...pendentes.keys()].some(g=>MODULOS_COM_AUDITORIA.includes(g));
}

// Escopo de leitura (C3) das metas avisadas, reaproveitando o mapa de
// escopoDaIntencao: meta, filhos por meta_id e complementos da meta e dos itens
// já conhecidos; filhos novos entram pela segunda passagem (incluirDe).
export function escopoDasMetas(ids,metasAtuais=[]){
 if(!Array.isArray(ids)||!ids.length)return null;
 const porId=new Map((metasAtuais||[]).map(m=>[m.id,m]));
 const edicoes=ids.map(id=>{const valor=porId.get(id);return {colecao:'metas',id,antes:valor?{existe:true,valor}:{existe:false},depois:valor?{existe:true,valor}:{existe:false}};});
 return escopoDaIntencao({edicoes},{});
}

// SYNC-C7: fichas abertas neste aparelho (não resumos) citadas no aviso, pelo
// id da ficha ou pelo id financeiro. Ficha que não está aberta aqui não
// precisa ser relida agora: entra na próxima vez que o município for aberto.
export function fichasDoAviso(ids,processos=[]){
 if(!Array.isArray(ids)||!ids.length)return [];
 const alvo=new Set(ids.map(String));
 return (processos||[]).filter(p=>p&&!p._resumo&&(alvo.has(String(p.id))||p.financeiroRef!=null&&alvo.has(String(p.financeiroRef))));
}
