// USO-M4: o histórico das metas deixa a leitura completa e é baixado ao abrir
// a meta. A leitura completa traz só as linhas de conclusão (pedido, recusa e
// aprovação), que as contagens de recusas usam em todas as metas, mais o
// histórico inteiro das metas já abertas neste aparelho ou que a fila de
// gravações precisa conferir. O histórico só recebe linhas novas (BD-M8), então
// a conciliação por id entre um histórico parcial e o inteiro não perde nada:
// uma linha ausente da leitura nunca vira remoção.
export const FILTRO_HISTORICO_RESUMO='&acao=ilike.*conclus*';
// Metas com histórico inteiro guardadas na base (as mais recentes ficam).
export const LIMITE_HISTORICO_METAS=100;
export function juntarHistoricoMetas(...listas){
 const ids=[];
 for(const lista of listas)for(const id of lista||[]){
  if(id==null||id==='')continue;
  const s=String(id),i=ids.indexOf(s);
  if(i>=0)ids.splice(i,1);
  ids.push(s);
 }
 return ids.slice(-LIMITE_HISTORICO_METAS);
}
// Metas cujas edições a fila confere: o histórico delas é lido inteiro.
export const metasDasEdicoes=edicoes=>[...new Set((edicoes||[]).filter(e=>e?.colecao==='metas'&&e.id).map(e=>String(e.id)))];
// Sem a marca, a base não é parcial (leitura antiga ou demonstração).
export const historicoMetaNaBase=(base,id)=>!Array.isArray(base?._historicoMetas)||base._historicoMetas.includes(String(id));

// O hook registra como saber e como carregar; sem registro (demonstração) o
// histórico já está inteiro.
let consulta=null,carregador=null;
export function registrarHistoricoMetas({completo=null,carregar=null}={}){consulta=completo;carregador=carregar;}
export const historicoMetaCompleto=id=>!consulta||!!consulta(id);
export const carregarHistoricoMeta=id=>carregador?Promise.resolve().then(()=>carregador(id)).then(r=>!!r,()=>false):Promise.resolve(true);
