import {RemessaLead,converterLead,buscarCandidatosConversao} from './LeadCRM.jsx';
import {candidatosDoErro,rotuloCandidato,situacaoCandidato,TEXTO_CRIAR_NOVO,TEXTO_LIGAR,TEXTO_NOVA_UNIDADE} from './crm-conversao.js';
import {useState} from 'react';
import {STATUS_CRM} from './crm-regras.js';
import {CampoCRM} from './modulo-ui.jsx';
import {formularioNegociacao,prepararNegociacao,resumoNegociacao,lerValorReais} from './crm-negociacao.js';
// Painel "Este cliente já está cadastrado?": ligar a venda a um cadastro ou criar cadastro novo.
export function CandidatosConversao({candidatos,ocupado,ligar,criarNovo,voltar,novaUnidade}){
 return <section className="crm-painel crm-candidatos" aria-label="Este cliente já está cadastrado?"><h3>Este cliente já está cadastrado?</h3>
  <p>Encontramos {candidatos.length===1?'um cadastro parecido':'cadastros parecidos'} neste município. Se for a mesma pessoa, ligue a venda ao cadastro existente para não duplicar o cliente.</p>
  <ul className="crm-candidatos-lista">{candidatos.map(c=><li key={c.id}><strong>{rotuloCandidato(c)}</strong>{c.motivo&&<span>Motivo: {c.motivo}</span>}{situacaoCandidato(c)&&<span>{situacaoCandidato(c)}</span>}<button type="button" className="btn btn-primario btn-sm" disabled={ocupado} aria-label={`${TEXTO_LIGAR}: ${rotuloCandidato(c)}`} onClick={()=>ligar(c)}>{TEXTO_LIGAR}</button>{novaUnidade&&<button type="button" className="btn btn-sm" disabled={ocupado} aria-label={`${TEXTO_NOVA_UNIDADE}: ${rotuloCandidato(c)}`} onClick={()=>novaUnidade(c)}>{TEXTO_NOVA_UNIDADE}</button>}</li>)}</ul>
  <button type="button" className="btn" disabled={ocupado} onClick={criarNovo}>{TEXTO_CRIAR_NOVO}</button>
  <button type="button" className="btn btn-sm" disabled={ocupado} onClick={voltar}>Voltar sem salvar</button>
 </section>;
}
export default function NegociacaoCRM({card,ocupado,onSalvar,onConverter,statusSugerido,onNovaUnidade}){
 const [base,setBase]=useState(card),[form,setForm]=useState(()=>formularioNegociacao(card)),[status,setStatus]=useState(statusSugerido||card.status),[erro,setErro]=useState('');
 const [municipio,setMunicipio]=useState(card.lead_municipio_id||card.municipio_id||''),[remessa,setRemessa]=useState('');
 const [candidatos,setCandidatos]=useState(null),[consultando,setConsultando]=useState(false);
 const converter=!card.cliente_id&&['Contrato','Cliente ativo'].includes(status);
 const mudou=JSON.stringify(form)!==JSON.stringify(formularioNegociacao(base))||status!==base.status;
 // Atualiza dados remotos apenas quando não há edição local em andamento.
 if(!mudou&&JSON.stringify(card)!==JSON.stringify(base)){setBase(card);setForm(formularioNegociacao(card));setStatus(card.status);}
 const editar=(k,v)=>{setForm(f=>({...f,[k]:v}));setErro('');};
 let resumo='';try{resumo=resumoNegociacao(prepararNegociacao(form));}catch{}
 const aplicar=salvo=>{setBase({...base,...salvo});setForm(formularioNegociacao(salvo));setStatus(salvo.status);};
 // Converte pela escolha do vendedor. Se o servidor recusar por cadastro já existente
 // (outro aparelho, corrida ou candidato que a tela não viu), o mesmo painel aparece.
 const converterComo=async escolha=>{try{const dados={status,...prepararNegociacao(form)};setErro('');
  let novoId=null;
  const ok=await onConverter(async()=>{try{const r=await converterLead(card,dados,base,municipio,remessa,escolha);novoId=Array.isArray(r)?r[0]:r;return r;}catch(e){const lista=candidatosDoErro(e);if(lista){setCandidatos(lista);throw new Error('Este cliente já parece estar cadastrado. Escolha abaixo se a venda é de um destes cadastros.');}throw e;}},dados.status);
  if(ok){setCandidatos(null);aplicar(dados);
   // Nova unidade: o cadastro novo foi criado na remessa escolhida; os dados do cliente de origem são copiados para ele.
   if(escolha.copiarDe&&typeof novoId==='string')await onNovaUnidade?.({origem:escolha.copiarDe,novo:novoId,municipio});}}catch(e){setErro(e.message);}};
 const salvar=async e=>{e.preventDefault();try{const dados={status,...prepararNegociacao(form)};if(converter){
  // Antes de converter, confere se a pessoa já está cadastrada no município.
  setConsultando(true);let lista;try{lista=await buscarCandidatosConversao(card,municipio);}finally{setConsultando(false);}
  if(lista.length){setCandidatos(lista);return;}
  await converterComo({});}else await onSalvar(dados,base,aplicar);}catch(e){setErro(e.message);}};
 const trocarMunicipio=v=>{setMunicipio(v);setCandidatos(null);};
 return <form data-edicao-pendente={mudou} className="crm-negociacao" aria-label={`Negociação de ${card.nome||card.lead_nome||'Contato'}`} onSubmit={salvar}>
  <CampoCRM nome="Status"><select className="inp" aria-label="Status" value={status} disabled={ocupado} onChange={e=>setStatus(e.target.value)}>{STATUS_CRM.map(s=><option key={s}>{s}</option>)}</select></CampoCRM>
  {converter&&<RemessaLead card={card} municipio={municipio} setMunicipio={trocarMunicipio} remessa={remessa} setRemessa={setRemessa}/>}
  {converter&&candidatos&&<CandidatosConversao candidatos={candidatos} ocupado={ocupado||consultando} ligar={c=>converterComo({cliente:c.id})} criarNovo={()=>converterComo({novo:true})} novaUnidade={onNovaUnidade?c=>converterComo({novo:true,copiarDe:c.id}):null} voltar={()=>setCandidatos(null)}/>}
  <CampoCRM nome="Valor total (R$)"><input className="inp" inputMode="decimal" placeholder="R$ 0,00" value={form.valor} disabled={ocupado} onChange={e=>editar('valor',e.target.value)} onBlur={()=>{try{editar('valor',lerValorReais(form.valor).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}));}catch{}}}/></CampoCRM>
  <CampoCRM nome="Forma de negociação"><select className="inp" value={form.forma} disabled={ocupado} onChange={e=>setForm(f=>({...f,forma:e.target.value,parcelas:'',desconto:'',entrada:''}))}><option value="">Selecione</option><option value="parcelado">Parcelado</option><option value="avista">À vista</option><option value="entrada_parcelas">Entrada mais parcelas</option></select></CampoCRM>
  {form.forma==='avista'&&<CampoCRM nome="Desconto à vista (%)"><input className="inp" inputMode="decimal" value={form.desconto} disabled={ocupado} onChange={e=>editar('desconto',e.target.value)}/></CampoCRM>}
  {form.forma==='entrada_parcelas'&&<CampoCRM nome="Entrada (R$)"><input className="inp" inputMode="decimal" placeholder="Ex.: 1.500,00" value={form.entrada} disabled={ocupado} onChange={e=>editar('entrada',e.target.value)}/></CampoCRM>}
  {['parcelado','entrada_parcelas'].includes(form.forma)&&<CampoCRM nome={form.forma==='entrada_parcelas'?'Parcelas do saldo restante':'Quantidade de parcelas'}><input className="inp" type="number" min="1" max="999" step="1" value={form.parcelas} disabled={ocupado} onChange={e=>editar('parcelas',e.target.value)}/></CampoCRM>}
  {resumo&&<p className="crm-negociacao-resumo" aria-label="Resumo da negociação">{resumo}</p>}
  {erro&&<p className="msg-erro" role="alert">{erro}</p>}
  {!(converter&&candidatos)&&<button className="btn btn-primario" disabled={ocupado||consultando||!mudou||(converter&&(!municipio||!remessa))}>{consultando?'Conferindo cadastros…':'Salvar negociação e status'}</button>}
  {mudou&&<small role="status">Alterações ainda não salvas.</small>}
 </form>;
}
