// Concordância dos termos genéricos "(a)" dos documentos com o campo Sexo do cadastro
// (opcional): "brasileiro(a)" vira "brasileira" ou "brasileiro", "portador(a)" vira
// "portadora" ou "portador". Sem sexo informado, o texto fica como está.
export function flexionarGenero(texto,sexo){
 const s=String(texto??'');
 if(sexo!=='Feminino'&&sexo!=='Masculino')return s;
 const fem=sexo==='Feminino';
 return s.replace(/(\p{L})\(a\)/gu,(_,letra)=>letra==='o'?(fem?'a':'o'):letra+(fem?'a':''));
}
