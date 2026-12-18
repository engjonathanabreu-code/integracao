import {useEffect,useRef,useState} from 'react';
import {rpcCRM} from './crm-api.js';
import {capturarSessao,temSessao} from './dados-compartilhados.js';
import {diasPrazoFollowup} from './crm-followup.js';
import {normalizarCRM} from './crm-regras.js';
import {agendarFollowUpGrupo,LIMITE_GRUPO_FOLLOWUP,prepararFollowUpGrupo} from './crm-followup-grupo.js';
import PrazoFollowUp from './PrazoFollowUp.jsx';

export default function FollowUpGrupoCRM({itens,ocupado,setOcupado,atualizar,fechar}){
 const [ids,setIds]=useState([]),[filtro,setFiltro]=useState(''),[limite,setLimite]=useState(40);
 const [prazo,setPrazo]=useState({modo:''}),[plano,setPlano]=useState(null),[erro,setErro]=useState('');
 const [aviso,setAviso]=useState('');
 const enviando=useRef(false),sessao=useRef(null),vivo=useRef(true);
 useEffect(()=>{vivo.current=true;return()=>{vivo.current=false;};},[]);
 const dias=diasPrazoFollowup(prazo);
 const busca=normalizarCRM(filtro);
 const lista=itens.filter(i=>!busca||normalizarCRM(`${i.nome} ${i.municipio||''}`).includes(busca));
 const confirmados=plano?.filter(i=>i.estado==='confirmado').length||0;
 const encerrado=!!plano&&confirmados===plano.length;
 const alternar=id=>setIds(a=>a.includes(id)?a.filter(i=>i!==id):a.length<LIMITE_GRUPO_FOLLOWUP?[...a,id]:a);
 const enviar=async e=>{
  e.preventDefault();if(enviando.current||encerrado)return;
  enviando.current=true;setOcupado(true);setErro('');setAviso('');
  try{
   const proximo=plano||prepararFollowUpGrupo(ids,itens,dias);
   if(!sessao.current)sessao.current=capturarSessao();
   const conferir=()=>{if(!vivo.current)throw Error('Formulário fechado.');sessao.current.conferir();if(!temSessao())throw Error('Entre novamente para consultar os agendamentos no CRM.');};
   conferir();
   setPlano(proximo);
   const resultado=await agendarFollowUpGrupo(proximo,{gravar:rpcCRM,conferir,atualizar:setPlano});
   const ok=resultado.filter(i=>i.estado==='confirmado').length;
   setAviso(ok===resultado.length?`Agendamentos confirmados: ${ok} de ${resultado.length}.`:`${ok} de ${resultado.length} agendamentos confirmados. Confira os resultados abaixo.`);
  }catch(e){if(vivo.current)setErro(e.message||'Não foi possível agendar o grupo.');}
  finally{enviando.current=false;if(vivo.current){setOcupado(false);atualizar();}}
 };
 return <form className="crm-form" onSubmit={enviar} data-edicao-pendente={ids.length>0&&!encerrado}>
  <h2>Agendar FollowUp em grupo</h2>
  <p>Escolha os clientes e aplique o mesmo prazo a todos. O registro é interno, não envia mensagens e não troca os prazos já agendados. Para um único cliente, use a ficha individual.</p>
  {!plano&&<fieldset disabled={ocupado} className="crm-comerciais">
   <legend>Clientes e prazo</legend>
   <label>Buscar clientes do grupo<input type="search" className="inp" value={filtro} onChange={e=>{setFiltro(e.target.value);setLimite(40);}} /></label>
   <div role="group" aria-label="Clientes para agendar">
    {lista.slice(0,limite).map(i=><label key={i.card.id} className="crm-tarefa">
     <input type="checkbox" checked={ids.includes(i.card.id)} disabled={ids.length>=LIMITE_GRUPO_FOLLOWUP&&!ids.includes(i.card.id)} onChange={()=>alternar(i.card.id)}/>
     {i.nome}{i.municipio?` · ${i.municipio}`:''}
    </label>)}
    {!lista.length&&<p>Nenhum cliente disponível para esse grupo.</p>}
    {lista.length>limite&&<button className="btn btn-sm" type="button" onClick={()=>setLimite(v=>v+40)}>Mais clientes</button>}
   </div>
   <p className="ajuda">{ids.length} de {LIMITE_GRUPO_FOLLOWUP} clientes selecionados.</p>
   <PrazoFollowUp value={prazo} onChange={setPrazo}/>
  </fieldset>}
  {aviso&&<p role="status">{aviso}</p>}
  {erro&&<p role="alert" className="crm-erro">{erro}</p>}
  {plano&&<ul aria-label="Resultado dos agendamentos">{plano.map(i=><li key={i.id}>{i.nome}: {i.estado==='confirmado'?'confirmado':i.estado==='revisar'?i.erro:'aguardando envio'}</li>)}</ul>}
  <div className="crm-acoes">
   {!encerrado&&<button className="btn btn-primario" disabled={ocupado||(!plano&&(!dias||ids.length<2))}>{ocupado?'Salvando…':plano?'Tentar só os não confirmados':`Agendar ${ids.length||0} no grupo`}</button>}
   <button type="button" className="btn" disabled={ocupado} onClick={fechar}>{!plano?'Cancelar':'Fechar'}</button>
  </div>
 </form>;
}
