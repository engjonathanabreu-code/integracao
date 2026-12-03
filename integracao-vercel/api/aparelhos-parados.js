import {ERP_URL,autorizadoPorSegredo} from './_calendario.js';
import {planejarAvisos} from '../src/aparelhos-parados.js';
export const config={maxDuration:60};

// PEND-26 — rotina diária (vercel.json, crons): lê o último relato de cada
// instalação e cria notificações internas para o dono do aparelho e para a
// Diretoria. Só a chave de serviço do servidor lê os relatos de todas as contas;
// ela nunca sai desta função. Nada da fila dos aparelhos é lido ou alterado.
async function servico(caminho,{method='GET',body,headers={}}={}){
 const chave=process.env.ERP_SERVICE_ROLE_KEY;
 const r=await fetch(`${ERP_URL()}/rest/v1/${caminho}`,{method,headers:{apikey:chave,Authorization:`Bearer ${chave}`,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const texto=r.status===204?'':await r.text();let json=null;try{json=texto?JSON.parse(texto):null;}catch{}
 if(!r.ok)throw Object.assign(new Error(`Consulta indisponível (${r.status})`),{status:r.status,code:json?.code});
 return json;
}
const colunaAusente=e=>['42703','PGRST204'].includes(e?.code);
const tabelaAusente=e=>['PGRST205','42P01'].includes(e?.code)||e?.status===404;
async function lerTudo(caminho){const rows=[];for(let offset=0;;offset+=1000){const page=await servico(`${caminho}&limit=1000&offset=${offset}`);rows.push(...(page||[]));if(!page||page.length<1000)return rows;}}

export async function executarAvisos({agora=Date.now(),ler=lerTudo,gravar=servico}={}){
 const campos='usuario_id,instalacao_id,versao,resumo,ultimo_contato';
 // Banco sem o SQL da fase final: sem a coluna `ambiente` e sem a tabela de descartes.
 let relatos;
 try{relatos=await ler(`integracao_sincronizacao_dispositivos?select=${campos},ambiente&order=usuario_id,instalacao_id`);}
 catch(e){if(!colunaAusente(e))throw e;relatos=await ler(`integracao_sincronizacao_dispositivos?select=${campos}&order=usuario_id,instalacao_id`);}
 let descartes=[];
 try{descartes=await ler('integracao_sincronizacao_descartes?select=usuario_id,instalacao_id,descartado_em&order=id');}catch(e){if(!tabelaAusente(e))throw e;}
 const perfis=await ler('profiles?select=id,nome,tipo,ativo&order=id');
 const {parados,devidos,avisos}=planejarAvisos({relatos,descartes,perfis,agora});
 if(!avisos.length)return {parados:parados.length,devidos:0,criados:0};
 // Mesmo critério do monitor de laços: criado_por é o Administrador ativo de menor id.
 const autor=perfis.filter(p=>p.ativo&&p.tipo==='Administrador').map(p=>p.id).sort()[0];
 if(!autor)return {parados:parados.length,devidos:devidos.length,criados:0,erro:'sem_administrador_ativo'};
 // Identificador do dia: rodar de novo no mesmo dia não duplica o aviso.
 await gravar('integracao_notificacoes?on_conflict=colecao,registro_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},
  body:avisos.map(a=>({colecao:'notificacoes',registro_id:a.registro_id,dados:a.dados,criado_por:autor}))});
 return {parados:parados.length,devidos:devidos.length,criados:avisos.length};
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({message:'Use GET.'});}
 if(!autorizadoPorSegredo(req))return res.status(401).json({message:'Não autorizado.'});
 if(!process.env.ERP_SERVICE_ROLE_KEY)return res.status(200).json({estado:'aguardando_configuracao'});
 try{
  const resultado=await executarAvisos();
  console.info('aparelhos-parados',resultado);
  return res.status(200).json(resultado);
 }catch(erro){
  console.error('aparelhos-parados',{tipo:erro.name,status:erro.status});
  return res.status(503).json({message:'Não foi possível verificar os aparelhos agora.'});
 }
}
