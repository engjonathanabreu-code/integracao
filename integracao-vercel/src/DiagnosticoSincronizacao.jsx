import {useEffect,useRef,useState} from 'react';
import {resumoDiagnostico,instalacaoDiagnostico,coberturaDispositivos,aparelhosComPendenciaParada,filaParaRelato} from './diagnostico-sincronizacao.js';
import {coletarAmbiente,minhasInstalacoesParadas,descreverAmbiente} from './aparelhos-parados.js';
import {relatoDispositivo} from './relato-dispositivo.js';
// PEND-26: o relato e o aviso de aparelho parado valem em todo build (não
// dependem mais de VITE_DIAGNOSTICO_SINCRONIZACAO). O relato continua mínimo:
// contagens, versão e o ambiente do aparelho, nunca conteúdo da fila.
const REVER_MEUS_MS=30*60*1000;
// Pedido do dono (07/12/2026): o diagnóstico não fica fixo na tela. Só aparece
// quando há pendência parada, como aviso amarelo com borda em outro tom de amarelo.
const AVISO_AMARELO={margin:'8px 18px',padding:'10px 14px',background:'var(--warning-bg,#F8EED8)',border:'1px solid #E3B23C',borderRadius:10,color:'var(--text)'};

// "Este aparelho não existe mais": confirmação explícita; o banco registra quem e quando.
function Descartar({alvo,relato,aoConcluir}){
 const [aberto,setAberto]=useState(false),[motivo,setMotivo]=useState(''),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 if(!aberto)return <button className="btn btn-sm" onClick={()=>setAberto(true)}>Este aparelho não existe mais</button>;
 const confirmar=async()=>{setOcupado(true);setErro('');try{await relato.descartar({usuario_id:alvo.usuario_id,instalacao_id:alvo.instalacao_id,motivo});setAberto(false);aoConcluir();}
  catch{setErro('Não foi possível registrar agora. Nada foi alterado; tente de novo com conexão.');}finally{setOcupado(false);}};
 return <div role="group" aria-label="Confirmar que o aparelho não existe mais" style={{margin:'6px 0'}}>
  <p>As {alvo.pendencias} alteração(ões) que estão só nesse aparelho não serão enviadas e deixam de gerar aviso. O registro fica guardado com o seu nome e a data. Se o aparelho voltar a abrir o Integração, ele volta a ser acompanhado.</p>
  <label>Motivo (opcional) <input value={motivo} maxLength={200} onChange={e=>setMotivo(e.target.value)} style={{maxWidth:'100%'}}/></label>{' '}
  <button className="btn btn-sm" disabled={ocupado} onClick={confirmar}>{ocupado?'Registrando…':'Confirmar'}</button>{' '}
  <button className="btn btn-sm" disabled={ocupado} onClick={()=>setAberto(false)}>Cancelar</button>{erro&&<p role="status">{erro}</p>}
 </div>;
}
const textoParado=r=>`Aparelho ${r.instalacao_id?.slice(0,8)}${r.ambiente?` (${descreverAmbiente(r.ambiente)})`:''} · sem contato há ${r.dias} dias (desde ${new Date(r.ultimo_contato).toLocaleString('pt-BR')}) · ${r.pendencias} pendência(s)${r.arquivos?`, ${r.arquivos} de arquivos`:''} · versão ${r.versao}`;

export default function DiagnosticoSincronizacao({sync,usuario,usuarios,relato=relatoDispositivo}){
 const atual=useRef();atual.current={sync,usuario,relato};
 const [agora,setAgora]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>setAgora(Date.now()),60000);return()=>clearInterval(t);},[]);
 const [relatos,setRelatos]=useState(null),[descartes,setDescartes]=useState({disponivel:false,descartes:[]}),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false);
 const [meus,setMeus]=useState(null),[meusDescartes,setMeusDescartes]=useState(false),[fechado,setFechado]=useState(false);
 useEffect(()=>{
  setRelatos(null);setErro('');setOcupado(false);
  let ativo=true,enviando=false;
  const enviar=async()=>{
   const {sync:s,usuario:u,relato:r}=atual.current;
   if(!ativo||enviando||!s.diagnosticoPronto()||!u.erpRef||globalThis.navigator?.onLine===false)return;
   enviando=true;
   try{
    let ambiente=null;try{ambiente=await coletarAmbiente(filaParaRelato(s.todasIntencoes?.()||s.pendencias||[]));}catch{}
    await r.relatar({usuario_id:u.erpRef,instalacao_id:instalacaoDiagnostico(),versao:import.meta.env.VITE_BUILD_ID||'sync-recovery-v1',resumo:resumoDiagnostico(s.pendencias||[]),ambiente});if(ativo)setErro('');
   }
   catch{if(ativo)setErro('Diagnóstico indisponível. Isso não informa o estado das filas de outros aparelhos.');}
   finally{enviando=false;}
  };
  enviar();const timer=setInterval(enviar,120000);return()=>{ativo=false;clearInterval(timer);};
 },[usuario.erpRef]);
 // Ao entrar em qualquer aparelho: as outras instalações da própria conta paradas com pendência.
 const carregarMeus=async()=>{
  const {usuario:u,relato:r}=atual.current,conta=u.erpRef;if(!conta)return;
  try{
   const [rows,d]=await Promise.all([r.lerRelatos({conta}),r.lerDescartes().catch(()=>({disponivel:false,descartes:[]}))]);
   if(atual.current.usuario.erpRef!==conta)return;
   setMeusDescartes(d.disponivel);setMeus(minhasInstalacoesParadas(rows,{conta,instalacaoAtual:instalacaoDiagnostico(),agora:Date.now(),descartes:d.descartes}));
  }catch{/* sem rede ou sem permissão: nenhum aviso, nada muda na fila */}
 };
 useEffect(()=>{
  setMeus(null);setFechado(false);if(!usuario.erpRef)return;
  carregarMeus();const t=setInterval(carregarMeus,REVER_MEUS_MS);return()=>clearInterval(t);
 },[usuario.erpRef]);
 const consultar=async({silencioso=false}={})=>{const {usuario:u,relato:r}=atual.current,conta=u.erpRef;if(!silencioso)setOcupado(true);try{
  const [rows,d]=await Promise.all([r.lerRelatos(),r.lerDescartes().catch(()=>({disponivel:false,descartes:[]}))]);if(atual.current.usuario.erpRef!==conta)return;
  setRelatos(rows);setDescartes(d);setErro('');
 }catch{if(atual.current.usuario.erpRef===conta&&!silencioso){setErro('Não foi possível consultar os relatos. Os estados continuam desconhecidos.');setRelatos(null);}}finally{if(atual.current.usuario.erpRef===conta&&!silencioso)setOcupado(false);}};
 // A Diretoria não precisa abrir nada: a consulta roda sozinha e o painel só
 // aparece se algum aparelho estiver parado com pendência.
 useEffect(()=>{
  if(!usuario.erpRef||usuario.setor!=='diretoria')return;
  const ver=()=>{if(globalThis.navigator?.onLine!==false)consultar({silencioso:true});};
  ver();const t=setInterval(ver,REVER_MEUS_MS);return()=>clearInterval(t);
 },[usuario.erpRef,usuario.setor]);
 // Descartar pelo aviso próprio também atualiza o painel da Diretoria, que lê os mesmos descartes.
 const aposDescartarMeu=()=>{carregarMeus();if(atual.current.usuario.setor==='diretoria')consultar({silencioso:true});};
 const aviso=meus?.length>0&&!fechado&&<section role="status" aria-label="Seus aparelhos com pendência parada" style={AVISO_AMARELO}>
  <p><strong>{meus.length>1?`${meus.length} aparelhos seus têm alterações que ainda não chegaram ao servidor.`:'Um aparelho seu tem alterações que ainda não chegaram ao servidor.'}</strong> Abra o Integração nesse aparelho, com internet, para enviar. Não limpe os dados do navegador nem reinstale: o que está lá só existe lá.</p>
  <ul>{meus.map(r=><li key={r.instalacao_id}>{textoParado(r)}{meusDescartes&&<div><Descartar alvo={r} relato={relato} aoConcluir={aposDescartarMeu}/></div>}</li>)}</ul>
  <button className="btn btn-sm" onClick={()=>setFechado(true)}>Fechar</button>
 </section>;
 if(usuario.setor!=='diretoria')return aviso||null;
 const meusIds=new Set((meus||[]).map(r=>r.instalacao_id));
 // O que já está no aviso das próprias instalações não se repete no painel.
 const parados=relatos?aparelhosComPendenciaParada(usuarios,relatos,agora,undefined,descartes.descartes).filter(r=>!(r.usuario_id===usuario.erpRef&&meusIds.has(r.instalacao_id))):[];
 if(!parados.length)return aviso||null;
 return <>{aviso}<section role="status" aria-label="Diagnóstico dos dispositivos" style={AVISO_AMARELO}>
  <p><strong>Aparelhos com pendência há mais de 2 dias: {parados.length}</strong>. O que ficou neles só é enviado quando alguém abrir o sistema nesse aparelho, com conexão.</p>
  <ul>{parados.map(r=><li key={`${r.usuario_id}|${r.instalacao_id}`}>{r.nome} · {textoParado(r)}{descartes.disponivel&&<div><Descartar alvo={r} relato={relato} aoConcluir={()=>consultar()}/></div>}</li>)}</ul>
  <details><summary>Diagnóstico dos dispositivos</summary><p>Relatos incluem somente versão, último contato, contagens por módulo e código de erro e o ambiente do aparelho (sistema, navegador, instalação, armazenamento). Não acessam arquivos nem controlam aparelhos. Computadores ainda não registrados permanecem desconhecidos.</p>
  <button className="btn btn-sm" disabled={ocupado} onClick={()=>consultar()}>{ocupado?'Consultando…':'Consultar relatos'}</button>{erro&&<p role="status">{erro}</p>}
  <ul>{coberturaDispositivos(usuarios,relatos,agora).map((r,n)=><li key={r.instalacao_id||n}>{r.nome} · {r.instalacao_id?.slice(0,8)||'sem relato'} · {r.estado==='desconhecido'?'Estado desconhecido':'Relato recente'}{r.ultimo_contato&&<> · último contato {new Date(r.ultimo_contato).toLocaleString()} · versão {r.versao} · pendências no último relato: {r.resumo.reduce((n,x)=>n+x.quantidade,0)}{r.ambiente&&<> · {descreverAmbiente(r.ambiente)}</>}<details><summary>Ver contagens</summary><ul>{r.resumo.map((g,i)=><li key={i}>{g.modulo} · {g.estado} · {g.codigo}: {g.quantidade}</li>)}</ul></details></>}</li>)}</ul>
  </details>
 </section></>;
}
