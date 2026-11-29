// IA-M7: formatos de resposta exigidos na própria chamada à OpenAI (Structured Outputs, modo estrito).
// O navegador só escolhe o nome; o esquema fica no servidor. A resposta continua passando pelos
// validadores de devolutivas-ia-validacao.js antes de chegar à meta.
import {CATEGORIAS_DEVOLUTIVA_IA,STATUS_CONFERENCIA_DEVOLUTIVA} from '../src/devolutivas-ia-validacao.js';
import {ErroIA} from './openai.js';
const texto={type:'string'};
const lista=items=>({type:'array',items});
const objeto=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const FORMATOS_IA={
 devolutiva_teor:objeto({
  resumo:texto,
  itens:lista(objeto({categoria:{type:'string',enum:[...CATEGORIAS_DEVOLUTIVA_IA]},descricao:texto,statusEsperado:texto})),
  naoIdentificado:lista(texto),
 }),
 devolutiva_conferencia:objeto({
  resumo:texto,
  pronto:{type:'boolean'},
  itens:lista(objeto({refItemId:texto,status:{type:'string',enum:[...STATUS_CONFERENCIA_DEVOLUTIVA]},observacao:texto})),
  pendencias:lista(objeto({refItemId:texto,descricao:texto,oQueFazer:texto})),
  naoIdentificado:lista(texto),
 }),
};
// Parâmetro `text.format` da API Responses; null quando o pedido não exige formato.
export function formatoRespostaIA(nome){
 if(nome===undefined||nome===null||nome==='')return null;
 if(typeof nome!=='string'||!Object.hasOwn(FORMATOS_IA,nome))throw new ErroIA('Formato de resposta desconhecido.',400);
 return {type:'json_schema',name:nome,strict:true,schema:FORMATOS_IA[nome]};
}
