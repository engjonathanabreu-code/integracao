import {igualSemantico} from './igualdade-semantica.js';
export {emSegundoPlano,MENSAGEM_SEGUNDO_PLANO} from './confirmacao-mutacoes.js';

// Fields the user actually changed in a form, compared with the values the
// form was opened with. Saving applies only these, so concurrent changes made
// by someone else to the other fields are not overwritten.
export function camposAlterados(inicial,atual){
 const alterados={};
 for(const k of Object.keys(atual))if(!igualSemantico(inicial?.[k]??null,atual[k]??null))alterados[k]=true;
 return alterados;
}

// The return block of an edited goal: apply only its sub-fields changed in this
// form, so an analysis or other field saved meanwhile by someone else stays.
// Turning the return on or off still writes the whole block.
export function devolutivaAoSalvar(atual,inicial,nova){
 if(!atual||!inicial||!nova)return nova;
 const resultado={...atual};
 for(const k of Object.keys(camposAlterados(inicial,nova)))resultado[k]=nova[k];
 return resultado;
}

// History text of an edit, built from the fields that are actually written
// (camposAlterados) and their saved values.
export function resumoEdicaoMeta(alterado,base,dataBR,checklistAlterado=false){
 const mud=[];
 if(alterado.titulo)mud.push('título');
 if(alterado.status)mud.push(`status ${base.status}`);
 if(alterado.prazo)mud.push(`prazo ${base.prazo?dataBR(base.prazo):'sem prazo'}`);
 if(alterado.semana_inicio)mud.push(`semana de ${dataBR(base.semana_inicio)}`);
 if(alterado.setor)mud.push(`setor ${base.setor||'sem setor'}`);
 if(alterado.responsaveis)mud.push('responsáveis');
 if(alterado.observacoes)mud.push('observações');
 if(alterado.associacao_tipo||alterado.associacao_id)mud.push('associação');
 if(alterado.devolutiva)mud.push('dados da devolutiva');
 if(alterado.icone)mud.push('ícone');
 if(checklistAlterado)mud.push('checklist');
 return mud;
}

// Keep one captured creation. Retrying confirmation never creates another goal.
export function criarConfirmacaoMeta(criar) {
 let iniciada=false,emCurso=null,retentar=null,confirmada=false,ultimoErro=null;
 return {
  naoEnviada:()=>!iniciada,
  podeRetentar:()=>!confirmada&&(!iniciada||!!retentar),
  executar(){
   if(emCurso)return emCurso;
   if(confirmada)return Promise.resolve();
   if(iniciada&&!retentar)return Promise.reject(ultimoErro);
   const acao=iniciada?retentar:criar;iniciada=true;
   emCurso=Promise.resolve().then(acao).then(()=>{confirmada=true;},e=>{
    ultimoErro=e;retentar=typeof e?.retentarConfirmacao==='function'?e.retentarConfirmacao:null;
    // These three guards in mutateConfirmed run before mutate/enqueue.
    // Never reset an uncertain request or a failure carrying its retry callback.
    if(!retentar&&(e?.naoEnviada===true||['SEM_CONEXAO','SESSAO_ENCERRADA','CONFLITO_EDICAO'].includes(e?.code)))iniciada=false;
    throw e;
   }).finally(()=>{emCurso=null;});
   return emCurso;
  }
 };
}
