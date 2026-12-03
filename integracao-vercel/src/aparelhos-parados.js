// PEND-26 — aparelho parado com pendência gera aviso.
// Regras puras usadas pelo aplicativo (aviso ao entrar e painel da Diretoria) e
// pela rotina diária do servidor (api/aparelhos-parados.js). Nada aqui lê
// conteúdo da fila: só o relato mínimo de cada instalação.

// USO-C4 — aparelhos cujo último relato tinha pendências e que estão sem
// contato há mais de dois dias: o que ficou neles só sai quando alguém abrir o
// sistema ali. Aparelho com contato recente nunca entra na lista.
export const LIMITE_PENDENCIA_PARADA_MS=48*60*60*1000;
const DIA_MS=86400000;
const quantidade=g=>Number.isSafeInteger(g?.quantidade)&&g.quantidade>0?g.quantidade:0;

// Descarte ("este aparelho não existe mais") vale enquanto o aparelho não fizer
// contato depois dele: se o aparelho voltar a relatar, volta a ser vigiado.
export function descarteVigente(relato,descartes){
 const contato=Date.parse(relato?.ultimo_contato);
 return (descartes||[]).some(d=>d?.usuario_id===relato?.usuario_id&&d?.instalacao_id===relato?.instalacao_id&&
  Number.isFinite(Date.parse(d?.descartado_em))&&(!Number.isFinite(contato)||Date.parse(d.descartado_em)>=contato));
}

export function aparelhosComPendenciaParada(usuarios,relatos,agora=Date.now(),limite=LIMITE_PENDENCIA_PARADA_MS,descartes=[]){
 const nomes=new Map((usuarios||[]).filter(u=>u?.erpRef).map(u=>[u.erpRef,u.nome]));
 return (relatos||[]).filter(r=>!descarteVigente(r,descartes)).map(r=>{
  const resumo=Array.isArray(r?.resumo)?r.resumo:[],contato=Date.parse(r?.ultimo_contato);
  return {usuario_id:r?.usuario_id,instalacao_id:r?.instalacao_id,nome:nomes.get(r?.usuario_id)||'Conta fora da lista de usuários',versao:r?.versao||'',
   ultimo_contato:r?.ultimo_contato,semContatoMs:Number.isFinite(contato)?agora-contato:NaN,
   pendencias:resumo.reduce((n,g)=>n+quantidade(g),0),arquivos:resumo.filter(g=>g?.modulo==='arquivos').reduce((n,g)=>n+quantidade(g),0),
   bloqueios:resumo.filter(g=>String(g?.estado||'').startsWith('bloqueado')).reduce((n,g)=>n+quantidade(g),0),
   ambiente:ambienteValido(r?.ambiente)};
 }).filter(r=>r.pendencias>0&&r.semContatoMs>limite)
  .map(r=>({...r,dias:Math.floor(r.semContatoMs/DIA_MS)}))
  .sort((a,b)=>b.semContatoMs-a.semContatoMs||b.pendencias-a.pendencias||String(a.instalacao_id).localeCompare(String(b.instalacao_id)));
}

// Ao entrar em qualquer aparelho: as outras instalações da própria conta que
// estão paradas com pendência. A instalação atual nunca entra (ela está aqui).
export function minhasInstalacoesParadas(relatos,{conta,instalacaoAtual,agora=Date.now(),descartes=[]}={}){
 return aparelhosComPendenciaParada([],(relatos||[]).filter(r=>r?.usuario_id===conta&&r?.instalacao_id!==instalacaoAtual),agora,LIMITE_PENDENCIA_PARADA_MS,descartes);
}

// ---- Ambiente do aparelho no relato (coluna `ambiente`, SQL fase-final) ----
export const PLATAFORMAS=Object.freeze(['android','ios','windows','macos','linux','chromeos','outra']);
export const NAVEGADORES=Object.freeze(['chrome','edge','firefox','safari','samsung','opera','outro']);
const inteiro=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
const booleano=v=>typeof v==='boolean'?v:null;
const instante=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))?v:null;
// Lista positiva: o que não estiver aqui não sai do aparelho nem é exibido.
export function ambienteValido(a){
 if(!a||typeof a!=='object'||Array.isArray(a))return null;
 return {pendenciaMaisAntiga:instante(a.pendenciaMaisAntiga),raizes:inteiro(a.raizes,9999999),dependentes:inteiro(a.dependentes,9999999),
  plataforma:PLATAFORMAS.includes(a.plataforma)?a.plataforma:'outra',navegador:NAVEGADORES.includes(a.navegador)?a.navegador:'outro',
  instalado:booleano(a.instalado),persistente:booleano(a.persistente),discoUsadoMb:inteiro(a.discoUsadoMb,10000000),discoCotaMb:inteiro(a.discoCotaMb,100000000)};
}
export function plataformaDe(ua='',toques=0){
 if(/Android/i.test(ua))return 'android';
 if(/iPhone|iPad|iPod/i.test(ua)||/Macintosh/i.test(ua)&&toques>1)return 'ios';
 if(/CrOS/i.test(ua))return 'chromeos';
 if(/Windows/i.test(ua))return 'windows';
 if(/Macintosh|Mac OS X/i.test(ua))return 'macos';
 if(/Linux/i.test(ua))return 'linux';
 return 'outra';
}
export function navegadorDe(ua=''){
 if(/SamsungBrowser/i.test(ua))return 'samsung';
 if(/EdgA?\/|EdgiOS\//i.test(ua))return 'edge';
 if(/OPR\/|Opera/i.test(ua))return 'opera';
 if(/Firefox\/|FxiOS\//i.test(ua))return 'firefox';
 if(/CriOS\/|Chrome\/|Chromium\//i.test(ua))return 'chrome';
 if(/Safari\//i.test(ua))return 'safari';
 return 'outro';
}
// Raízes: itens abertos que não esperam outro item; dependentes: os que esperam
// (pedido anterior do mesmo registro ou dependência). `motivo(i)` vem do
// diagnóstico da fila (diagnosticoOperacao(...).espera.motivo).
export function contarFila(abertos,motivo,agora=Date.now()){
 let raizes=0,dependentes=0,maisAntiga=Infinity;
 for(const i of abertos||[]){
  if(['pedido_anterior','dependencia'].includes(motivo(i)))dependentes++;else raizes++;
  if(Number.isSafeInteger(i?.criadoEm)&&i.criadoEm>0&&i.criadoEm<=agora)maisAntiga=Math.min(maisAntiga,i.criadoEm);
 }
 return {raizes,dependentes,pendenciaMaisAntiga:Number.isFinite(maisAntiga)?new Date(maisAntiga).toISOString():null};
}
const MB=1048576;
export async function coletarAmbiente(fila,{navigator=globalThis.navigator,matchMedia=globalThis.matchMedia}={}){
 const ua=String(navigator?.userAgent||'');
 let instalado=null,persistente=null,discoUsadoMb=null,discoCotaMb=null;
 try{instalado=!!(matchMedia?.('(display-mode: standalone)')?.matches||navigator?.standalone===true);}catch{}
 try{const p=await navigator?.storage?.persisted?.();persistente=typeof p==='boolean'?p:null;}catch{}
 try{const e=await navigator?.storage?.estimate?.();if(Number.isFinite(e?.usage))discoUsadoMb=Math.round(e.usage/MB);if(Number.isFinite(e?.quota))discoCotaMb=Math.round(e.quota/MB);}catch{}
 return ambienteValido({...fila,plataforma:plataformaDe(ua,Number(navigator?.maxTouchPoints)||0),navegador:navegadorDe(ua),instalado,persistente,discoUsadoMb,discoCotaMb});
}
const ROTULO_PLATAFORMA={android:'Android',ios:'iPhone/iPad',windows:'Windows',macos:'Mac',linux:'Linux',chromeos:'Chromebook',outra:'outro sistema'};
const ROTULO_NAVEGADOR={chrome:'Chrome',edge:'Edge',firefox:'Firefox',safari:'Safari',samsung:'Samsung Internet',opera:'Opera',outro:'outro navegador'};
export function descreverAmbiente(a){
 const v=ambienteValido(a);if(!v)return '';
 const partes=[`${ROTULO_PLATAFORMA[v.plataforma]}, ${ROTULO_NAVEGADOR[v.navegador]}`];
 if(v.instalado!==null)partes.push(v.instalado?'instalado':'não instalado');
 if(v.persistente!==null)partes.push(v.persistente?'armazenamento persistente':'armazenamento não persistente');
 if(v.discoUsadoMb!==null)partes.push(`${v.discoUsadoMb} MB em uso${v.discoCotaMb?` de ${v.discoCotaMb} MB`:''}`);
 if(v.raizes!==null&&v.dependentes!==null)partes.push(`${v.raizes} raiz(es), ${v.dependentes} dependente(s)`);
 if(v.pendenciaMaisAntiga)partes.push(`pendência mais antiga de ${new Date(v.pendenciaMaisAntiga).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}`);
 return partes.join(' · ');
}

// ---- Rotina diária (servidor) ----
// Avisa no 2º, 3º, 5º e 7º dia sem contato e depois uma vez por semana, para o
// aviso não virar ruído diário. A Diretoria recebe um resumo só nos dias em que
// algum aparelho vence a cadência; o dono recebe o dos próprios aparelhos.
export const diaDeAviso=dias=>[2,3,5,7].includes(dias)||dias>7&&dias%7===0;
const DIRETORIA=new Set(['Administrador','Diretor Técnico','Diretor de Projetos','Diretor de Projeto']);
export const ehDiretoria=p=>DIRETORIA.has(p?.tipo);
const linha=r=>`${r.instalacao_id?.slice(0,8)} · sem contato há ${r.dias} dias · ${r.pendencias} pendência(s)${r.bloqueios?`, ${r.bloqueios} bloqueada(s)`:''}${r.ambiente?` · ${descreverAmbiente(r.ambiente)}`:''}`;
export function planejarAvisos({relatos,descartes=[],perfis=[],agora=Date.now()}){
 const usuarios=(perfis||[]).map(p=>({erpRef:p.id,nome:p.nome||'Sem nome'}));
 const ativos=new Set((perfis||[]).filter(p=>p.ativo).map(p=>p.id));
 const parados=aparelhosComPendenciaParada(usuarios,relatos,agora,LIMITE_PENDENCIA_PARADA_MS,descartes);
 const devidos=parados.filter(r=>diaDeAviso(r.dias));
 const dia=new Date(agora-3*3600000).toISOString().slice(0,10); // dia em Brasília (UTC-3)
 const data=new Date(agora).toISOString(),rota={pag:'home'},avisos=[];
 const porDono=new Map();for(const r of devidos)if(ativos.has(r.usuario_id))porDono.set(r.usuario_id,[...(porDono.get(r.usuario_id)||[]),r]);
 for(const [dono,lista] of porDono){
  const total=lista.reduce((n,r)=>n+r.pendencias,0);
  avisos.push({registro_id:`aparelhos-parados-${dia}-${dono}`,dados:{id:`aparelhos-parados-${dia}-${dono}`,data,titulo:lista.length>1?`${lista.length} aparelhos seus têm pendências paradas`:'Um aparelho seu tem pendências paradas',
   texto:`${total} alteração(ões) ainda não chegaram ao servidor. Abra o Integração nesse aparelho com internet para enviar. Se o aparelho não existe mais, informe na tela inicial. ${lista.map(linha).join(' | ')}`,
   rota,setores:[],usuarios:[`erp_${dono}`],lidaPor:[]}});
 }
 if(devidos.length){
  avisos.push({registro_id:`aparelhos-parados-${dia}-diretoria`,dados:{id:`aparelhos-parados-${dia}-diretoria`,data,titulo:`${parados.length} aparelho(s) com pendência parada há mais de 2 dias`,
   texto:parados.map(r=>`${r.nome}: ${linha(r)}`).join(' | '),rota,setores:['diretoria'],usuarios:[],lidaPor:[]}});
 }
 return {parados,devidos,avisos};
}
