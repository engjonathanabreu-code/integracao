// PEND-16: vínculo da ficha (integracao_moradores) com o cliente do Financeiro
// (fin_receb_clientes), lido do estado projetado do servidor ({base, bindings}).
//
// A preparação da fila recusa a edição de ficha compartilhada sem vínculo canônico
// (complementos em dados-compartilhados.js, código CLIENTE_SEM_VINCULO_CANONICO, apelido
// SVINC). Esse defeito é do dado no servidor: nenhuma tela de cadastro o conserta, só a
// religação pela Diretoria (decisão D10). Aqui a mesma regra é avaliada antes de salvar,
// para a tela avisar em vez de enfileirar uma edição que nunca vai passar.
//
// Só afirma o que o estado prova. Sem a linha da ficha lida do servidor, ou com a
// referência apontando para um cliente que não foi carregado neste aparelho, a resposta é
// null (desconhecido): a tela não bloqueia e a fila continua decidindo como antes.
const CANONICO='fin_receb_clientes',COMPARTILHADA_EM='integracao_moradores';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
// Mesmo critério de moradorCompartilhavel (dados-compartilhados.js).
const compartilhavel=f=>uuid(f?.id)||uuid(f?.financeiroRef)||(!!f?.remessaId&&!!f?.codigo);

// 'confirmado' | 'sem_referencia' | 'referencia_divergente' | 'referencia_duplicada' | null.
export function situacaoVinculoFicha(state,ficha){
 const id=typeof ficha==='string'?ficha:ficha?.id;
 if(typeof id!=='string'||!id)return null;
 const linhas=(state?.base?.integracao_complementos||[]).filter(x=>x?.colecao==='processos');
 const prior=linhas.find(x=>x.registro_id===id);
 if(!prior)return null;
 const b=(state?.bindings||[]).find(x=>!x.parent&&x.collection==='processos'&&x.id===id);
 const ligado=b?.table===CANONICO&&uuid(b.row?.id)?b.row.id:null;
 if(prior.referencia_tabela!==CANONICO||!uuid(prior.referencia_id))return 'sem_referencia';
 if(ligado&&prior.referencia_id!==ligado)return 'referencia_divergente';
 if(ligado)return linhas.some(x=>x!==prior&&x._tabela===COMPARTILHADA_EM&&x.referencia_id===ligado)?null:'confirmado';
 // Sem ligação: só é certeza quando o cliente está carregado (então ele ficou com outra ficha).
 return (state?.base?.fin_receb_clientes||[]).some(c=>c?.id===prior.referencia_id)?'referencia_duplicada':null;
}

// A edição desta ficha seria recusada na preparação por falta de vínculo (SVINC).
export function fichaSemVinculo(state,ficha){
 const f=typeof ficha==='string'?(state?.db?.processos||[]).find(p=>p?.id===ficha):ficha;
 if(!f||!compartilhavel(f))return false;
 const s=situacaoVinculoFicha(state,f);
 return s!==null&&s!=='confirmado';
}

// O que a tela diz: o que está errado e como corrigir. Também é a mensagem do validador.
export const MENSAGEM_FICHA_SEM_VINCULO='Esta ficha não está ligada a um cliente do Financeiro, por isso a alteração não pode ser salva. Peça à Diretoria para religar a ficha ao cliente certo (Configurações, aba "Fichas sem vínculo") e salve de novo depois.';

// A tela da ficha consulta o estado lido do servidor pelo que o hook de dados registra.
// Sem registro (demonstração, testes, antes de carregar) não há aviso.
let consulta=null;
export function registrarVinculoFicha(fn=null){consulta=typeof fn==='function'?fn:null;}
export function avisoFichaSemVinculo(ficha){try{return !!consulta?.(ficha);}catch{return false;}}
