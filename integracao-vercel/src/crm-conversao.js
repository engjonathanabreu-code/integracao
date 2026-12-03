// Conversão de lead em cliente sem cadastro duplicado (CRM, 02/12/2026).
// Funções puras: a tela usa para escolher a RPC e para ler a recusa do servidor.
export const REGRA_CLIENTE_JA_CADASTRADO='cliente_ja_cadastrado';
export const TEXTO_CRIAR_NOVO='Não é este cadastro: é outro cliente ou uma nova unidade (outro lote) deste cliente — criar cadastro novo';
export const TEXTO_LIGAR='É este cliente — ligar a venda';
export const TEXTO_NOVA_UNIDADE='É este cliente, em outro lote — nova unidade na remessa escolhida (cadastro novo copiando os dados dele)';

const texto=v=>v==null?'':String(v).trim();

// Linhas de integracao_crm_candidatos_conversao ou do DETAIL da recusa, num só formato.
export function normalizarCandidatos(lista){
 if(!Array.isArray(lista))return [];
 const vistos=new Set();
 return lista.map(c=>({id:texto(c?.cliente_id??c?.id),codigo:texto(c?.codigo),nome:texto(c?.nome),motivo:texto(c?.motivo),comercial:texto(c?.comercial),status:texto(c?.status_crm)}))
  .filter(c=>c.id&&!vistos.has(c.id)&&vistos.add(c.id));
}

// Recusa do servidor com a regra cliente_ja_cadastrado: devolve os candidatos; outra recusa: null.
export function candidatosDoErro(erro){
 let detalhe=erro?.details;
 if(typeof detalhe==='string'){try{detalhe=JSON.parse(detalhe);}catch{return null;}}
 if(!detalhe||detalhe.regra!==REGRA_CLIENTE_JA_CADASTRADO)return null;
 const lista=normalizarCandidatos(detalhe.candidatos);
 return lista.length?lista:null;
}

export const rotuloCandidato=c=>`${c.codigo||'Sem código'} · ${c.nome||'Sem nome'}`;
export function situacaoCandidato(c){
 if(!c.comercial&&!c.status)return '';
 return `No CRM${c.comercial?` com ${c.comercial}`:''}${c.status?` (${c.status})`:''}`;
}

// Qual RPC converter: ligar ao cadastro existente (escolha.cliente) ou criar cadastro novo.
export function pedidoConversao({card,municipio,remessa,dados,anterior,escolha={}}){
 if(escolha.cliente)return {rpc:'integracao_crm_converter_lead_existente',corpo:{p_card:card,p_cliente:escolha.cliente,p_dados:dados,p_anterior:anterior}};
 return {rpc:'integracao_crm_converter_lead_novo',corpo:{p_card:card,p_municipio:municipio,p_remessa:remessa,p_dados:dados,p_anterior:anterior}};
}
