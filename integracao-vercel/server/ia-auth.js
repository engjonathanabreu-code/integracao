import {ErroIA} from './openai.js';
// Confere a sessão e o perfil ativo. Com `permitido`, confere também a permissão do perfil (ativo, tipo, setor).
// Devolve o perfil e os dados de acesso ao ERP, para as conferências seguintes usarem a mesma sessão.
export async function exigirUsuarioIA(req,{permitido,negado}={}){
 const authorization=req.headers.authorization;
 if(!/^Bearer \S+$/.test(authorization||''))throw new ErroIA('Entre novamente e atualize a página para analisar com a IA.',401);
 const url=process.env.VITE_ERP_SUPABASE_URL||'https://ycdsyilyvaxslkwbkxyo.supabase.co',apikey=process.env.VITE_ERP_SUPABASE_KEY||'sb_publishable_A7fw5Et4_bfUnqohpGajCw_nfhT-3a4',headers={apikey,Authorization:authorization};
 const auth=await fetch(`${url}/auth/v1/user`,{headers,signal:AbortSignal.timeout(10000)});
 if(!auth.ok)throw new ErroIA('Sua sessão expirou. Entre novamente.',401);
 const user=await auth.json();
 const perfil=await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=ativo,tipo,setor`,{headers,signal:AbortSignal.timeout(10000)});
 if(!perfil.ok)throw new ErroIA('Não foi possível confirmar seu acesso. Tente novamente.');
 const ativo=(await perfil.json()).find(p=>p?.ativo===true);
 if(!ativo)throw new ErroIA('Conta sem acesso ativo à análise de IA.',403);
 if(typeof permitido==='function'&&!permitido(ativo))throw new ErroIA(negado||'Seu perfil não tem permissão para esta análise de IA.',403);
 return {user,perfil:ativo,url,headers};
}

// IA-M6: limite diário de chamadas pagas à IA por usuário, contado no banco pela função
// integracao_ia_consumir_cota (supabase/operacoes/pente-fino-onda2). IA_LIMITE_DIARIO ajusta o número.
export const LIMITE_DIARIO_IA_PADRAO=300;
export function limiteDiarioIA(env=process.env){
 const n=Number(env?.IA_LIMITE_DIARIO);
 return Number.isSafeInteger(n)&&n>0&&n<=100000?n:LIMITE_DIARIO_IA_PADRAO;
}
// Enquanto a função não estiver instalada, ou se o banco não responder, a análise segue sem limite
// (registrado no log): o limite controla custo e não pode derrubar a análise.
export async function consumirCotaIA({url,headers},{limite=limiteDiarioIA(),fetcher=fetch}={}){
 let resposta;
 try{resposta=await fetcher(`${url}/rest/v1/rpc/integracao_ia_consumir_cota`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({p_limite:limite}),signal:AbortSignal.timeout(10000)});}
 catch{console.warn('[ia_cota] limite diário não conferido: banco indisponível');return {aplicado:false,limite};}
 if(!resposta.ok){console.warn('[ia_cota] limite diário não conferido:',resposta.status);return {aplicado:false,limite};}
 let dados=null;try{dados=await resposta.json();}catch{/* resposta sem JSON */}
 if(dados?.permitido===false)throw new ErroIA(`Você chegou ao limite de ${limite} análises de IA por dia. O limite volta amanhã. Seus arquivos e textos foram preservados.`,429);
 return {aplicado:dados?.permitido===true,usadas:Number.isSafeInteger(dados?.usadas)?dados.usadas:null,limite};
}
