// Nova unidade do mesmo cliente (decisão do dono de 02/12/2026, Fase 3): quem
// contratou numa remessa (ex.: Remessa 1, um lote) e contrata de novo em outra
// (ex.: Remessa 3, outro lote) entra na remessa nova como uma CÓPIA do cadastro,
// com código novo, para estar sempre no núcleo da sua unidade imobiliária. Cada
// cópia segue com os próprios dados a partir dali: não é vínculo nem
// sincronização. Unidade a mais na MESMA remessa continua sendo a letra no
// código do mesmo cliente (Adicionar unidade).
// Regras puras; a tela é o Novo cliente (ModalMorador) aberto com `copiarDe`.

// Vão para a cópia: o que é da pessoa e da família. Ficam de fora: o que é do
// lote (imóvel, endereço do imóvel, unidades, núcleo, campo, ocupantes do lote),
// do andamento (etapa, checklist, conferências, qualificação) e do contrato
// (condições comerciais, distrato, compromisso). O status do Financeiro não vai
// e o do CRM começa como "Cliente novo", como em qualquer cadastro novo.
export const SECOES_COPIADAS=Object.freeze(['requerente','conjuge','corequerentes','endereco','social']);
// Documentos pessoais (RG/CNH, certidão, comprovantes de residência e renda):
// valem para a pessoa em qualquer lote. Documentos de posse não vão.
export const categoriaCopiavel=c=>c==='pessoal';

const clonar=v=>v===undefined?undefined:structuredClone(v);
const texto=v=>v==null?'':String(v);

// Remessas para onde a cópia pode ir: as outras remessas do mesmo município.
export function remessasParaNovaUnidade(remessas,origem){
 return (Array.isArray(remessas)?remessas:[]).filter(r=>r&&r.municipioId===origem?.municipioId&&r.id!==origem?.remessaId);
}

// Aplica a cópia num cadastro novo já montado (código, remessa e id dele não
// mudam). `categorias` diz a categoria de cada tipo de documento. Devolve um
// objeto novo; nada da origem é alterado nem compartilhado (cópia profunda).
// `manterDoNovo`: o cadastro novo já existe com nome, documento, telefone e
// status vindos de outro lugar (conversão do CRM): esses valores, quando
// preenchidos, ficam os do cadastro novo.
const MANTIDOS=['nome','cpf','cnpj','tipoPessoa','telefone','statusCRM','statusFinanceiro'];
export function aplicarNovaUnidade(novo,origem,{categorias={},em=new Date().toISOString(),manterDoNovo=false}={}){
 if(!novo||!origem)return novo;
 const r=structuredClone(novo),antes=r.requerente||{};
 for(const s of SECOES_COPIADAS)if(origem[s]!==undefined)r[s]=clonar(origem[s]);
 r.requerente={...(r.requerente||{}),statusCRM:'Cliente novo',statusFinanceiro:''};
 if(manterDoNovo)for(const k of MANTIDOS)if(antes[k]!==undefined&&antes[k]!==null&&antes[k]!=='')r.requerente[k]=antes[k];
 const proprios=Array.isArray(r.docs)?r.docs:[],ids=new Set(proprios.map(d=>d?.id));
 r.docs=[...proprios,...(Array.isArray(origem.docs)?origem.docs:[]).filter(d=>d&&!ids.has(d.id)&&categoriaCopiavel(categorias[d.tipo]))
  .map(d=>({...structuredClone(d),copiadoDe:texto(origem.codigo)}))];
 r.novaUnidadeDe={id:texto(origem.id),codigo:texto(origem.codigo),remessaId:texto(origem.remessaId),em};
 return r;
}

// O Novo cliente encontra o CPF em outro cadastro: é a origem da nova unidade
// (mesmo município, outra remessa) e não pede a confirmação de CPF repetido.
// O outro cadastro pode vir do aparelho (id da ficha) ou do servidor (id do Financeiro).
export const mesmoCadastro=(a,b)=>!!a&&!!b&&[a.id,a.financeiroRef].filter(Boolean).some(x=>x===b.id||x===b.financeiroRef);
export const ehOrigemDaNovaUnidade=(outro,origem)=>mesmoCadastro(outro,origem);

export const textoNovaUnidade=origem=>`Nova unidade de ${texto(origem?.codigo)||'cliente'}: os dados pessoais, do cônjuge, da família e os documentos pessoais são copiados para o cadastro novo. Os dados do lote começam em branco. Depois de criado, cada cadastro segue com os próprios dados.`;
