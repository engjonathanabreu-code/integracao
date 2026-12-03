// PEND-28: quanto o aparelho usa e se o navegador protege os dados.
// `navigator.storage.estimate()` dá uso e cota; `persisted()` diz se o navegador
// promete não apagar os dados quando faltar espaço. No Chrome/Android a proteção
// costuma vir com o app instalado; no iPhone, só o app na Tela de Início escapa
// da limpeza de ~7 dias sem uso. Por isso a orientação vem antes de pré-carregar.
export async function estadoArmazenamento({nav=globalThis.navigator,janela=globalThis.window}={}){
 const st=nav?.storage;
 let usado=null,cota=null,persistido=null;
 try{const e=await st?.estimate?.();if(e){usado=Number.isFinite(e.usage)?e.usage:null;cota=Number.isFinite(e.quota)?e.quota:null;}}catch{/* sem estimativa */}
 try{if(typeof st?.persisted==='function')persistido=await st.persisted();}catch{/* desconhecido */}
 let instalado=false;
 try{instalado=!!(janela?.matchMedia?.('(display-mode: standalone)')?.matches||nav?.standalone===true);}catch{/* idem */}
 return {usado,cota,persistido,instalado};
}
export async function pedirProtecao({nav=globalThis.navigator}={}){
 try{return typeof nav?.storage?.persist==='function'?await nav.storage.persist():false;}catch{return false;}
}
export function formatarBytes(n){
 if(!Number.isFinite(n)||n<0)return '—';
 const u=['B','KB','MB','GB'];let i=0;
 while(n>=1024&&i<u.length-1){n/=1024;i++;}
 return (i?n.toFixed(n<10?1:0):String(Math.round(n))).replace('.',',')+' '+u[i];
}
// Texto da orientação, ou null quando não há o que dizer.
export function orientacaoArmazenamento(e){
 if(!e)return null;
 const cheio=Number.isFinite(e.usado)&&Number.isFinite(e.cota)&&e.cota>0&&e.usado/e.cota>=0.8;
 if(e.persistido===false&&!e.instalado)return {nivel:'pend',acao:'instalar',texto:'Antes de pré-carregar, instale o aplicativo na tela inicial. Sem isso, o navegador pode apagar o que está só neste aparelho quando faltar espaço (no iPhone, depois de alguns dias sem abrir).'};
 if(e.persistido===false)return {nivel:'pend',acao:'proteger',texto:'O navegador ainda não protegeu os dados deste aparelho. Toque em "Proteger dados" antes de pré-carregar.'};
 if(cheio)return {nivel:'pend',acao:null,texto:'O espaço deste aparelho está quase cheio. Envie as pendências e remova do aparelho o que já foi enviado antes de pré-carregar mais.'};
 return null;
}
export const COMO_INSTALAR='No Android (Chrome): menu ⋮ e "Instalar app" ou "Adicionar à tela inicial". No iPhone (Safari): botão Compartilhar e "Adicionar à Tela de Início". Depois, abra pelo ícone.';
