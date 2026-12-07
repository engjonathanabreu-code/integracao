// Painel do operador: pedir, baixar e apagar o arquivo de pendências de um
// aparelho (suporte-arquivo-pendencias.js). Só aparece dentro do Suporte remoto,
// que já exige o operador; o servidor confere de novo em toda chamada.
import {useEffect,useRef,useState} from 'react';
import {arquivoPendenciasApi} from './suporte-arquivo-pendencias.js';
import {nomeArquivoPendencias} from './exportar-somente-pendencias.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idSeguro=v=>typeof v==='string'&&UUID.test(v)?v:null;
const hora=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('pt-BR'):'—';
const nomeSeguro=v=>typeof v==='string'&&v.trim()?v.trim().slice(0,100):'Usuário';
const ESTADOS={pedido:'Aguardando o aparelho',enviado:'Arquivo recebido',recusado:'O aparelho não enviou',vencido:'Pedido vencido',cancelado:'Pedido cancelado',apagado:'Arquivo apagado'};
const MOTIVOS={ARQUIVO_GRANDE:'o arquivo passou do tamanho aceito; peça à pessoa a cópia pelo botão "Baixar somente pendências"',FALHA_LOCAL:'o aparelho não conseguiu gerar o arquivo',
 EXPIRADO:'o aparelho não respondeu a tempo (aplicativo fechado, sem internet ou em versão antiga)',OPERADOR_REVOGADO:'a sessão do operador mudou',SUPORTE_DESATIVADO:'o suporte remoto foi desativado',
 CANCELAMENTO_SOLICITADO:'cancelado pelo operador',APAGADO_PELO_OPERADOR:'apagado pelo operador',PRAZO_DE_GUARDA:'prazo de guarda encerrado'};
const tamanho=n=>Number.isSafeInteger(n)&&n>=0?(n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1).replace('.',',')} KB`:`${(n/1048576).toFixed(1).replace('.',',')} MB`):'—';
export const textoEstadoArquivo=a=>(Object.hasOwn(ESTADOS,a?.estado)?ESTADOS[a.estado]:'Estado não reconhecido')+(Object.hasOwn(MOTIVOS,a?.motivo)?`: ${MOTIVOS[a.motivo]}`:'');

function salvar(dados,nome){
 const url=URL.createObjectURL(new Blob([JSON.stringify(dados,null,2)],{type:'application/json'}));
 try{const a=document.createElement('a');a.href=url;a.download=nome;a.click();}
 finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}

export default function SuporteArquivosPendencias({conta,sinal,habilitado,dispositivos=[],disponivel=()=>false,agora=Date.now(),api=arquivoPendenciasApi,baixarArquivo=salvar}){
 const atual=useRef();atual.current={conta,sinal,api};
 const [lista,setLista]=useState(null),[erro,setErro]=useState(''),[aviso,setAviso]=useState(''),[ocupado,setOcupado]=useState(false),[escolhido,setEscolhido]=useState(''),[indisponivel,setIndisponivel]=useState('');
 const emCurso=useRef(false),sequencia=useRef(0),pedidoGuardado=useRef(null);
 const valido=c=>atual.current.conta===c.conta&&atual.current.sinal===c.sinal&&atual.current.api===c.api&&!c.sinal?.aborted;
 async function carregar(contexto={...atual.current}){
  const numero=++sequencia.current;
  try{const r=await api.listar();if(valido(contexto)&&numero===sequencia.current){setLista({conta:contexto.conta,dados:r});setIndisponivel('');}}
  catch(e){if(valido(contexto)&&numero===sequencia.current){setLista(null);setIndisponivel(e?.code==='CANAL_AUSENTE'?'O arquivo de pendências pelo suporte ainda não foi ativado no servidor.':'Não foi possível consultar os arquivos de pendências agora.');}}
 }
 useEffect(()=>{setLista(null);setIndisponivel('');setErro('');setAviso('');setOcupado(false);emCurso.current=false;pedidoGuardado.current=null;if(conta)carregar({...atual.current});return()=>{sequencia.current++;};},[conta,sinal,api]);
 const dados=lista?.conta===conta?lista.dados:null;
 const arquivos=Array.isArray(dados?.arquivos)?dados.arquivos.filter(a=>idSeguro(a.id)).slice(0,100):[];
 const aguardando=arquivos.some(a=>a.estado==='pedido');
 // Enquanto há pedido aberto, a lista se atualiza junto com o relógio do painel (15 s).
 useEffect(()=>{if(aguardando&&!emCurso.current)carregar({...atual.current});},[agora]);
 const opcoes=dispositivos.filter(d=>idSeguro(d.usuario_id)&&idSeguro(d.instalacao_id));
 const alvo=opcoes.find(d=>d.instalacao_id===escolhido)||null;
 const guarda=Number.isSafeInteger(dados?.guarda_dias)?dados.guarda_dias:15;
 async function agir(fn,falha){
  if(emCurso.current)return;emCurso.current=true;setOcupado(true);setErro('');setAviso('');const contexto={...atual.current};
  try{await fn(contexto);}
  catch(e){if(valido(contexto))setErro(typeof falha==='function'?falha(e):falha);}
  finally{if(valido(contexto)){emCurso.current=false;setOcupado(false);}}
 }
 const pedir=()=>agir(async contexto=>{
  if(!alvo)return;
  // O mesmo identificador é reutilizado se a resposta se perder: não cria outro pedido.
  const g=pedidoGuardado.current;
  const args=g&&g.instalacao_id===alvo.instalacao_id&&g.usuario_id===alvo.usuario_id?g:{id:crypto.randomUUID(),usuario_id:alvo.usuario_id,instalacao_id:alvo.instalacao_id};
  pedidoGuardado.current=args;await api.solicitar(args);pedidoGuardado.current=null;
  if(!valido(contexto))return;
  setAviso('Pedido registrado. O aparelho envia o arquivo em até cerca de um minuto, se o aplicativo estiver aberto e conectado.');await carregar(contexto);
 },e=>{if(e?.code==='SUPORTE_RECUSADO')pedidoGuardado.current=null;return e?.code==='SUPORTE_RECUSADO'?'Pedido recusado: o aparelho não está disponível agora ou já há um pedido aberto para ele.':'A resposta do pedido não foi confirmada. Toque em pedir de novo para repetir o mesmo pedido.';});
 const baixar=a=>agir(async contexto=>{
  const r=await api.baixar(a.id);
  if(!valido(contexto))return;
  if(!r||typeof r.conteudo!=='object'||r.conteudo===null)throw Error('vazio');
  const quando=Number.isFinite(Date.parse(r.enviado_em))?new Date(r.enviado_em):new Date();
  baixarArquivo(r.conteudo,nomeArquivoPendencias(nomeSeguro(r.nome),quando));await carregar(contexto);
 },'Não foi possível baixar o arquivo. Ele pode ter sido apagado ou o prazo de guarda terminou.');
 const cancelar=a=>agir(async contexto=>{await api.cancelar(a.id);if(valido(contexto))await carregar(contexto);},'Não foi possível confirmar o cancelamento.');
 const apagar=a=>agir(async contexto=>{
  if(!globalThis.confirm?.('Apagar agora este arquivo do servidor? Não é possível desfazer.'))return;
  await api.apagar(a.id);if(valido(contexto)){setAviso('Arquivo apagado do servidor.');await carregar(contexto);}
 },'Não foi possível confirmar que o arquivo foi apagado.');
 return <section className="suporte-arquivos" aria-label="Arquivos de pendências"><h3>Arquivos de pendências</h3>
  <p>Peça a um aparelho o arquivo de pendências dele (o mesmo do botão “Baixar somente pendências”, sem fotos nem documentos). Só o operador do suporte lê o arquivo; ele fica guardado por {guarda} dias depois do envio e é apagado sozinho.</p>
  {erro&&<p role="alert" className="msg-erro">{erro}</p>}{aviso&&<p role="status">{aviso}</p>}
  <label className="rot" htmlFor="suporte-arquivo-aparelho">Aparelho</label>
  <select className="inp" id="suporte-arquivo-aparelho" value={escolhido} disabled={ocupado||!habilitado} onChange={e=>setEscolhido(e.target.value)}>
   <option value="">Escolha o aparelho</option>
   {opcoes.map(d=><option key={d.instalacao_id} value={d.instalacao_id} disabled={!disponivel(d)}>{nomeSeguro(d.nome)} · {d.instalacao_id.slice(0,8)}{disponivel(d)?'':' · indisponível agora'}</option>)}
  </select>
  <button className="btn btn-primario" disabled={ocupado||!habilitado||!alvo||!disponivel(alvo)||!dados} onClick={pedir}>Pedir arquivo de pendências</button>
  {!dados&&<p role="status">{indisponivel||'Consultando arquivos…'}</p>}
  {dados&&!arquivos.length&&<p>Nenhum arquivo pedido ainda.</p>}
  {arquivos.map(a=><article className="card suporte-solicitacao" key={a.id} aria-label={`Arquivo de pendências ${a.id}`}>
   <h4>{nomeSeguro(a.nome)} · {textoEstadoArquivo(a)}</h4>
   <p>Pedido em {hora(a.criado_em)} · instalação <code>{idSeguro(a.instalacao_id)?a.instalacao_id.slice(0,8):'não informada'}</code>{a.estado==='pedido'&&<> · vale até {hora(a.expira_em)}</>}</p>
   {a.estado==='enviado'&&<p>Enviado em {hora(a.enviado_em)} · {Number.isSafeInteger(a.pendencias)?a.pendencias:0} {a.pendencias===1?'pendência':'pendências'} · {tamanho(a.tamanho)} · apagado sozinho em {hora(a.apagar_em)}{Number.isSafeInteger(a.baixados)&&a.baixados>0?` · baixado ${a.baixados} ${a.baixados===1?'vez':'vezes'}`:''}</p>}
   {a.estado==='enviado'&&<><button className="btn btn-sm btn-primario" disabled={ocupado} onClick={()=>baixar(a)}>Baixar arquivo</button><button className="btn btn-sm" disabled={ocupado} onClick={()=>apagar(a)}>Apagar agora</button></>}
   {a.estado==='pedido'&&<button className="btn btn-sm" disabled={ocupado} onClick={()=>cancelar(a)}>Cancelar pedido</button>}
  </article>)}
 </section>;
}
