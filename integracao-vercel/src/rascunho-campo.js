// PEND-29: rascunho de uma unidade do levantamento de campo, gravado no
// aparelho a cada resposta até a unidade ser salva. Só lê o formato gravado
// pelo próprio formulário; qualquer outra coisa é ignorada.
const objeto=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function rascunhoCampoValido(texto){
 let r;try{r=typeof texto==='string'?JSON.parse(texto):null;}catch{return null;}
 if(!objeto(r)||r.versao!==1||typeof r.em!=='string'||!Number.isFinite(Date.parse(r.em))||!objeto(r.respostas)||!objeto(r.confrontantes)||
    !Array.isArray(r.fotos)||!r.fotos.every(f=>objeto(f)&&typeof f.id==='string'&&f.id&&!Object.hasOwn(f,'dataUrl')))return null;
 return {em:r.em,base:typeof r.base==='string'?r.base:'',respostas:r.respostas,confrontantes:r.confrontantes,fotos:r.fotos,geo:objeto(r.geo)?r.geo:null};
}
