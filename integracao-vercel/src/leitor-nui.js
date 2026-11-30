import {problemaSugestao} from './documentos-ia-plausibilidade.js';
const texto=v=>typeof v==='string'?v.trim():'';
const isoLido=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v:/^\d{2}\/\d{2}\/\d{4}$/.test(v||'')?v.split('/').reverse().join('-'):'';
const hojeLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
// IA-C8: '' quando a data existe no calendário e não está no futuro. Atos antigos (antes de 1900) são aceitos.
export function problemaDataMatricula(valor,hoje=hojeLocal()){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor??''));if(!m)return 'Data em formato inválido.';
 const [ano,mes,dia]=[Number(m[1]),Number(m[2]),Number(m[3])],real=new Date(Date.UTC(ano,mes-1,dia));
 if(ano<1||mes<1||mes>12||dia<1||real.getUTCFullYear()!==ano||real.getUTCMonth()!==mes-1||real.getUTCDate()!==dia)return 'Data impossível: esse dia não existe no calendário.';
 return String(valor)>hoje?'Data no futuro.':'';
}
const data=v=>{const iso=isoLido(v);return iso&&!problemaDataMatricula(iso)?iso:'';};
const avisoData=(v,rotulo)=>{const iso=isoLido(texto(v));return iso&&problemaDataMatricula(iso)?[`${rotulo} lida como "${texto(v)}": ${problemaDataMatricula(iso).replace(/\.$/,'')}. O campo ficou vazio; confira na matrícula.`]:[];};
// IA-C8: CPF ou CNPJ pelo número de dígitos, com os mesmos validadores do cadastro.
export function problemaCpfCnpj(valor){
 const d=String(valor??'').replace(/\D/g,'');
 if(!String(valor??'').trim())return '';
 if(d.length===11)return problemaSugestao('cpf',d);
 if(d.length===14)return problemaSugestao('cnpj',d);
 return 'CPF/CNPJ inválido: deve ter 11 ou 14 dígitos.';
}
// Problemas que impedem confirmar o registro, conferidos no valor atual (inclusive o que o técnico digitou).
export function problemasRegistroNUI(item){
 const out=[];
 const doc=(v,quem)=>{const p=problemaCpfCnpj(v);if(p)out.push(`${quem}: ${p}`);};
 (Array.isArray(item?.proprietarios)?item.proprietarios:[]).forEach((p,i)=>doc(p?.cpfCnpj,`Proprietário ${p?.nome||i+1}`));
 doc(item?.cpfCnpj,'CPF / CNPJ');
 for(const [k,r] of [['data','Data'],['dataCertidao','Data da certidão']])if(texto(item?.[k])){const p=problemaDataMatricula(item[k]);if(p)out.push(`${r}: ${p}`);}
 return out;
}
export function sugestoesDaLeitura(d,secao){
 const matricula=texto(d?.matricula?.numero),atos=Array.isArray(d?.historico_registro)?d.historico_registro:[];
 if(secao==='matriculas'){
  const m=d?.imovel||{},p=d?.proprietario||{},unidade=texto(m.unidade_area).toLowerCase().replace('²','2');
  // Converte somente uma unidade de área explicitamente declarada.
  const fator=['m2','m²'].includes(unidade)?1:['ha','hectare','hectares'].includes(unidade)?10000:null;
  return [{numero:matricula,cartorio:[texto(d?.matricula?.cartorio),texto(d?.matricula?.comarca)].filter(Boolean).join(' / '),descricao:texto(m.descricao),area:Number.isFinite(m.area_registral)&&fator?String(m.area_registral*fator).replace('.',','):'',proprietarios:p.nome?[{nome:texto(p.nome),cpfCnpj:texto(p.cpf)||texto(p.cnpj)}]:[],observacoes:[texto(d?.situacao_matricula?.texto_origem),...atos.map(a=>[a.ato,a.tipo,a.descricao].filter(Boolean).join(' — '))].filter(Boolean).join('\n')}];
 }
 if(secao==='dominial')return atos.filter(a=>a.de||a.para).map(a=>comAvisos({nome:texto(a.para),matricula,registro:texto(a.ato),data:data(a.data),titulo:texto(a.tipo),observacoes:[a.de?'Transmitente: '+texto(a.de):'',texto(a.descricao),a.data?'Data no documento: '+texto(a.data):''].filter(Boolean).join('\n')},avisoData(a.data,'Data do ato')));
 if(secao==='usucapiao')return atos.filter(a=>/usucapi[aã]o/i.test(a.tipo||'')).map(a=>comAvisos({nome:texto(a.ato),matricula,beneficiario:texto(a.para),data:data(a.data),documento:[texto(a.ato),texto(a.descricao),a.data&&!data(a.data)?'Data no documento: '+texto(a.data):''].filter(Boolean).join(' — ')},avisoData(a.data,'Data do reconhecimento')));
 return [];
}
// Avisos da leitura (valor descartado por ser inválido) só aparecem na conferência; não são gravados.
function comAvisos(item,avisos){return avisos.length?{...item,_avisos:avisos}:item;}
export const LISTA_LEITURA={matriculas:'matriculas',dominial:'proprietariosCadeiaDominial',usucapiao:'areasUsucapidas'};
// IA-C9: cada sugestão leva uma cópia do que a IA propôs, para a confirmação registrar o que o técnico mudou.
export function comSugestaoOriginal(itens){return (Array.isArray(itens)?itens:[]).map(({_avisos,_sugestaoIA,...item})=>({...item,...(_avisos?{_avisos}:{}),_sugestaoIA:structuredClone(item)}));}
const semInternos=({_avisos,_sugestaoIA,id,leituraId,...item})=>item;
export function camposAlteradosNUI(sugerido,confirmado){
 const a=semInternos(sugerido||{}),b=semInternos(confirmado||{}),vazio=v=>v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length);
 return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!(vazio(a[k])&&vazio(b[k]))&&JSON.stringify(a[k])!==JSON.stringify(b[k])).sort();
}
export function incluirSugestoesNUI(draft,resultado,secao,itens,usuario,agora=new Date().toISOString()){
 const lista=LISTA_LEITURA[secao];if(!lista||!itens.length)throw new Error('Selecione ao menos um registro.');
 if(!resultado.hash||!usuario?.id)throw new Error('Origem da análise ou responsável ausente.');
 if(itens.some(i=>problemasRegistroNUI(i).length))throw new Error('Há CPF/CNPJ ou data inválidos nos registros selecionados. Corrija ou apague os valores destacados antes de confirmar.');
 if((draft.leiturasMatriculas||[]).some(r=>r.hash===resultado.hash&&r.secao===secao))throw new Error('Este arquivo já foi confirmado nesta seção. Revise os registros existentes.');
 const revisao={id:crypto.randomUUID(),hash:resultado.hash,arquivo:resultado.arquivo,modelo:resultado.modelo,analisadoEm:resultado.analisadoEm,secao,confirmadoPorId:usuario.id,confirmadoPor:usuario.nome,confirmadoEm:agora};
 const registros=itens.map(({_avisos,_sugestaoIA,...item})=>({...structuredClone(item),id:crypto.randomUUID(),leituraId:revisao.id}));
 // IA-C9: o registro de auditoria guarda, por registro confirmado, o que a IA sugeriu e os campos alterados.
 const sugestoes=itens.map((item,k)=>item._sugestaoIA?{registroId:registros[k].id,sugerido:structuredClone(item._sugestaoIA),alterados:camposAlteradosNUI(item._sugestaoIA,item)}:null).filter(Boolean);
 if(sugestoes.length)revisao.sugestoes=sugestoes;
 return {...draft,[lista]:[...(draft[lista]||[]),...registros],leiturasMatriculas:[...(draft.leiturasMatriculas||[]),revisao]};
}
