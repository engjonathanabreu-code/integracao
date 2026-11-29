import {escopoDaIntencao} from './leitura-intencoes.js';
// SYNC-M6/USO-M4: o aviso de tempo real pode trazer os ids dos registros que a
// transação mudou (coluna integracao_revisoes.registros, preparada em
// supabase/operacoes/pente-fino-onda2). null = não se sabe: relê o módulo,
// como antes. Lista (até 50, inclusive vazia) = relê só esses registros.
export const LIMITE_REGISTROS_AVISO=50;
// Módulos com leitor por registro neste aparelho. Os demais relêem o grupo.
// Clientes (SYNC-C7): o banco só manda ids na edição de ficha existente.
export const MODULOS_POR_REGISTRO=Object.freeze(['metas','clientes']);

export function registrosDoAviso(registro){
 const r=registro?.registros;
 if(!Array.isArray(r)||r.length>LIMITE_REGISTROS_AVISO||!r.every(x=>typeof x==='string'&&x))return null;
 return [...new Set(r)];
}

// pendentes: Map grupo -> Set de ids | null (desconhecido). '*' = base inteira.
// Desconhecido nunca vira conhecido dentro da mesma espera.
export function acumularAviso(pendentes,grupo,registros=null){
 const g=grupo||'*';
 const ids=g!=='*'&&MODULOS_POR_REGISTRO.includes(g)&&Array.isArray(registros)?registros:null;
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
