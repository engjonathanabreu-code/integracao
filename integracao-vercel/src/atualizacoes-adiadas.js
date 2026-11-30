import {useSyncExternalStore} from 'react';
import {planejarAvisos} from './avisos-registros.js';
import {igualSemantico} from './igualdade-semantica.js';
// SYNC-M7/SYNC-C8/EDI-M5: avisos de tempo real adiados porque há uma janela,
// formulário ou ficha em edição (protecao-edicao.js). A tela não é trocada
// durante a edição; este estado só permite dizer que há atualizações, e quais.
// Avisos que chegam até JANELA_PROPRIA_MS depois de uma gravação deste
// aparelho no mesmo grupo são tratados como eco dela, não como de colegas.
export const JANELA_PROPRIA_MS=15000;
// Grupos que a pessoa vê nas telas. Presença (usuarios), auditoria/avisos
// (auxiliar) e '*' (conferência de foco/rede/outra aba) não indicam, sozinhos,
// mudança de um colega e não acendem o aviso.
export const GRUPOS_VISIVEIS=Object.freeze(['metas','clientes','processos','planos','calendario','chat']);
const VAZIO=Object.freeze({pendente:false,grupos:[],registros:{},contador:0});
let estado=VAZIO,aplicador=null,conferidor=null;
const ouvintes=new Set();
const avisar=()=>ouvintes.forEach(f=>{try{f();}catch{/* um ouvinte não impede os demais */}});

// pendentes: Map grupo -> Set|null (avisos-registros). alheios: grupos com ao
// menos um aviso que não era o eco de gravação deste aparelho. contador: total
// de avisos alheios recebidos, para quem precisa conferir de novo a cada um.
export function resumoAdiadas(pendentes,alheios=new Set(),contador=0){
 if(!pendentes?.size)return VAZIO;
 const filtrados=new Map([...pendentes].filter(([g])=>GRUPOS_VISIVEIS.includes(g)&&alheios.has(g)));
 if(!filtrados.size)return VAZIO;
 const {grupos,registros}=planejarAvisos(filtrados);
 if(!grupos.length&&!Object.keys(registros).length)return VAZIO;
 return {pendente:true,grupos,registros,contador};
}
export function definirAdiadas(pendentes,alheios,contador){
 const novo=resumoAdiadas(pendentes,alheios,contador);
 if(JSON.stringify(novo)===JSON.stringify(estado))return;
 estado=novo;avisar();
}
// O hook de sincronização registra como aplicar já (fora da espera) e como
// conferir uma ficha no servidor sem trocar a tela.
export function registrarAdiadas({aplicar=null,conferirFicha=null}={}){aplicador=aplicar;conferidor=conferirFicha;}
export const aplicarAdiadas=()=>aplicador?Promise.resolve().then(aplicador).catch(()=>false):Promise.resolve(false);
export const conferirFichaNoServidor=p=>conferidor?Promise.resolve().then(()=>conferidor(p)).catch(()=>false):Promise.resolve(false);
const assinar=f=>{ouvintes.add(f);return()=>ouvintes.delete(f);};
const obter=()=>estado;
export function useAtualizacoesAdiadas(){return useSyncExternalStore(assinar,obter,obter);}

export function adiadaParaMeta(e,id){
 return !!e?.pendente&&(e.grupos.includes('metas')||!!e.registros.metas?.includes(id));
}
export function adiadaParaFicha(e,ficha){
 if(!e?.pendente||!ficha)return false;
 if(e.grupos.includes('clientes'))return true;
 const ids=e.registros.clientes||[];
 return ids.includes(String(ficha.id))||ficha.financeiroRef!=null&&ids.includes(String(ficha.financeiroRef));
}

// EDI-M5: o que mudou numa meta entre a versão vista e a atual, com os nomes
// que a tela usa. O histórico acompanha qualquer mudança e não conta sozinho.
const ROTULOS_META=[['titulo','título'],['status','status'],['prazo','prazo'],['semana_inicio','semana'],['responsaveis','responsáveis'],['setor','setor'],['observacoes','observações'],['associacao_tipo','vínculo'],['associacao_id','vínculo'],['checklist','checklist'],['arquivos','anexos'],['comentarios','comentários'],['devolutiva','devolutiva'],['icone','ícone']];
const IGNORADOS_META=new Set(['historico','_compartilhado','erpId']);
export function camposMetaAlterados(antes,depois){
 if(!antes||!depois)return antes||depois?['a meta foi arquivada ou ficou indisponível']:[];
 const rotulos=[];
 for(const [k,r] of ROTULOS_META)if(!igualSemantico(antes[k]??null,depois[k]??null)&&!rotulos.includes(r))rotulos.push(r);
 const conhecidos=new Set([...ROTULOS_META.map(([k])=>k),...IGNORADOS_META]);
 if([...new Set([...Object.keys(antes),...Object.keys(depois)])].some(k=>!conhecidos.has(k)&&!igualSemantico(antes[k]??null,depois[k]??null)))rotulos.push('outros dados');
 return rotulos;
}
export const listaEmPortugues=itens=>itens.length<2?itens.join(''):`${itens.slice(0,-1).join(', ')} e ${itens.at(-1)}`;

// SYNC-C8: a ficha lida agora no servidor difere da base com que esta tela foi
// montada? Compara só as linhas da própria ficha (Financeiro e complemento),
// nas colunas presentes nas duas leituras; número e texto numérico iguais
// não contam como mudança.
const mesmoValor=(a,b)=>{
 if(String(a??'')===String(b??''))return true;
 const x=Number(a),y=Number(b);
 return a!==''&&b!==''&&a!=null&&b!=null&&Number.isFinite(x)&&Number.isFinite(y)&&x===y;
};
export function fichaMudouNoServidor(base,carga,ficha){
 if(!base||!carga||!ficha)return false;
 const refs=new Set([ficha.financeiroRef,...(carga.clientes||[]).map(c=>c.id)].filter(v=>v!=null).map(String));
 const ids=new Set([ficha.id,...(carga.complementos||[]).map(e=>e.registro_id)].filter(v=>v!=null).map(String));
 const clientesAntes=(base.fin_receb_clientes||[]).filter(c=>refs.has(String(c.id)));
 const complementosAntes=(base.integracao_moradores||[]).filter(e=>ids.has(String(e.registro_id)));
 if(carga.indisponivel)return clientesAntes.length+complementosAntes.length>0;
 for(const c of carga.clientes||[]){
  const a=clientesAntes.find(x=>String(x.id)===String(c.id));
  if(!a)return true;
  if(Object.keys(c).some(k=>Object.hasOwn(a,k)&&!mesmoValor(a[k],c[k])))return true;
 }
 if((carga.complementos||[]).length!==complementosAntes.length)return true;
 return (carga.complementos||[]).some(e=>{const a=complementosAntes.find(x=>String(x.registro_id)===String(e.registro_id));return !a||!igualSemantico(a.dados??null,e.dados??null);});
}
