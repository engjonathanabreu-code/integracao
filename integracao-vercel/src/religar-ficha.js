// PEND-16 (decisão D10): ação da Diretoria que religa uma ficha sem vínculo ao cliente do
// Financeiro, com motivo obrigatório e registro no histórico. No banco a gravação é
// atômica (integracao_religar_ficha e integracao_fichas_sem_vinculo, em
// supabase/operacoes/pendencias-20261130/20261202040000_religar_ficha_financeiro.sql);
// aqui ficam as regras da tela e a chamada.
import {podeArquivar} from './arquivamento.js';
import {requisicao} from './dados-compartilhados.js';

export const MOTIVO_MINIMO_RELIGAR=10;
export const ERRO_FUNCAO_AUSENTE_RELIGAR='Religar ficha ao Financeiro ainda depende da atualização do banco, que não foi aplicada. Nada foi alterado.';
export const MOTIVOS_SEM_VINCULO=Object.freeze({
 sem_referencia:'A ficha não aponta para nenhum cliente do Financeiro.',
 cliente_inexistente:'A ficha aponta para um cliente que não existe mais no Financeiro.',
 referencia_duplicada:'Outra ficha aponta para o mesmo cliente do Financeiro.',
});

// Perfil ativo da Diretoria: a mesma regra do arquivamento e de mover de município.
export const podeReligarFicha=usuario=>podeArquivar(usuario);

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function erroReligacao({usuario,ficha,clienteId,motivo}){
 if(!podeReligarFicha(usuario))return 'Somente a Diretoria pode religar a ficha ao cliente do Financeiro.';
 if(!ficha?.registro_id)return 'Escolha a ficha.';
 if(!UUID.test(String(clienteId??'')))return 'Escolha o cliente do Financeiro.';
 if(String(motivo??'').trim().length<MOTIVO_MINIMO_RELIGAR)return `Informe o motivo da religação (mínimo de ${MOTIVO_MINIMO_RELIGAR} caracteres).`;
 return '';
}

const normal=t=>String(t??'').normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase();
// Clientes do Financeiro que ainda não têm ficha (o servidor confere de novo ao religar),
// filtrados pelo código ou pelo nome. O índice é o da busca de clientes (lerIndiceClientes).
export function clientesSemFicha(indice,termo,limite=20){
 const comFicha=new Set();
 for(const e of indice?.complementos||[]){if(e?.referencia_id)comFicha.add(e.referencia_id);if(e?.registro_id)comFicha.add(e.registro_id);}
 const t=normal(termo);
 if(t.length<2)return [];
 return (indice?.clientes||[]).filter(c=>c?.id&&!comFicha.has(c.id)&&(normal(c.codigo).includes(t)||normal(c.nome).includes(t))).slice(0,limite);
}

const funcaoAusente=e=>e?.code==='PGRST202'||/PGRST202|could not find the function|function .*does not exist/i.test(String(e?.message||''));
const chamar=async(transportar,nome,corpo)=>{
 try{return await transportar('rpc/'+nome,{method:'POST',body:JSON.stringify(corpo)});}
 catch(e){if(funcaoAusente(e))throw Object.assign(new Error(ERRO_FUNCAO_AUSENTE_RELIGAR),{code:'PGRST202',cause:e});throw e;}
};
export function criarApiReligarFicha(transportar=requisicao){
 return {
  listar:async()=>{const r=await chamar(transportar,'integracao_fichas_sem_vinculo',{});return Array.isArray(r)?r:[];},
  religar:async({registro,clienteId,motivo})=>{
   const resposta=await chamar(transportar,'integracao_religar_ficha',{p_registro:registro,p_cliente:clienteId,p_motivo:String(motivo??'').trim()});
   const valor=Array.isArray(resposta)&&resposta.length===1?resposta[0]:resposta;
   if(!valor||typeof valor!=='object'||valor.registro_id!==registro||valor.cliente_id!==clienteId)throw new Error('O servidor não confirmou a religação. Atualize a lista antes de tentar de novo.');
   return valor;
  },
 };
}
export const religarFichaApi=criarApiReligarFicha();
