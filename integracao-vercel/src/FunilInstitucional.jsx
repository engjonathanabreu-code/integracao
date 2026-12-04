import {useEffect,useRef,useState} from 'react';
import {Archive,ArchiveRestore,ArrowDown,Cloud,Plus,X} from 'lucide-react';
import './funil-institucional.css';
import CardFunilInstitucional from './CardFunilInstitucional.jsx';
import {CampoCRM} from './modulo-ui.jsx';
import {acessoCRM} from './crm-regras.js';
import {alterarFunil, arquivada, CARTEIRAS_INSTITUCIONAIS, DESCRICAO_MAX, descreverHistorico, ETAPAS_ARQUIVAVEIS, ETAPAS_MUNICIPAIS, funilVazio} from './funil-institucional.js';

const municipioTexto = c => c ? [c.nome,c.uf].filter(Boolean).join('/') || null : null;
const etiquetasRegistro = (registro,etapa,legado=false) => [etapa,legado?'Vínculo anterior preservado':null,...(Array.isArray(registro.etiquetas)?registro.etiquetas.filter(x=>typeof x==='string'):[])].filter(Boolean);
const dataHora = valor => {const d=new Date(valor);return Number.isNaN(d.getTime())?'data não informada':d.toLocaleString('pt-BR');};
function DetalhesFunil({titulo,fechar,ocupado,children}) {
  const dialog=useRef(null);
  useEffect(()=>{const d=dialog.current;d.showModal();return()=>d.close();},[]);
  return <dialog ref={dialog} className="crm-ficha-dialogo crm-institucional-dialogo fi-detalhes" aria-label={titulo||"Detalhes do registro institucional"} onCancel={e=>{e.preventDefault();if(!ocupado)fechar();}}><button className="btn crm-ficha-fechar" disabled={ocupado} aria-label="Fechar detalhes do registro" onClick={fechar}><X size={20}/></button><h2>{titulo||'Registro institucional'}</h2>{children}</dialog>;
}
export default function FunilInstitucional({db, usuario, mutar, institucionais, abrirInstitucional}) {
  const fluxo = db.funilInstitucional || funilVazio();
  const acesso = acessoCRM(usuario);
  // Comercial e Diretoria criam, movem, detalham e arquivam cards e arquivam municípios; o servidor confere cada mudança.
  const pode = acesso.comercial;
  const [cadastrar,setCadastrar]=useState(false);
  const [nome,setNome] = useState(''), [uf,setUf] = useState('SC');
  const [ocupado,setOcupado] = useState(false), [erro,setErro] = useState('');
  const [novoCard,setNovoCard]=useState(null);
  const [cidadeId,setCidadeId] = useState(''),[nucleoNome,setNucleoNome] = useState(''),[descricao,setDescricao]=useState('');
  const [selecionado,setSelecionado]=useState(null);
  const [confirmarArquivo,setConfirmarArquivo]=useState(false);
  const [detalhesTexto,setDetalhesTexto]=useState(null);
  const salvar = async (acao,detalhe) => {
    if (!pode || ocupado) return false;
    setOcupado(true);setErro('');
    try {
      await mutar(d => {
        d.funilInstitucional = alterarFunil(d.funilInstitucional, {...acao, eventoId:crypto.randomUUID()}, {autor:usuario.nome});
        return d;
      }, 'Fluxo institucional atualizado', {detalhe:detalhe||(acao.tipo === 'nucleo' ? 'Núcleo no fluxo institucional' : 'Município no fluxo institucional')});
      if(acao.tipo==='cidade'&&!fluxo.cidades.some(c=>c.id===acao.id)){setNome('');setCadastrar(false);}
      return true;
    } catch(e) {setErro(e.message || 'Não foi possível salvar o fluxo.');return false;}
    finally {setOcupado(false);}
  };
  const verDetalhes=(tipo,id)=>{setErro('');setConfirmarArquivo(false);setDetalhesTexto(null);setSelecionado({tipo,id});};
  const abrirNovoCard=carteira=>{setErro('');setCidadeId('');setNucleoNome('');setDescricao('');setNovoCard({carteira});};
  const origem = c => institucionais?.find(i=>i.id===c.institucionalId);
  const nomeNucleo = item => item.nome || db.nucleos?.find(n=>n.id===item.nucleoId)?.codigo || null;
  const municipioNucleo = item => fluxo.cidades.find(c=>item.cidadeId?c.id===item.cidadeId:c.municipioId===item.municipioId);
  const ativas = fluxo.cidades.filter(c=>!arquivada(c)), arquivadas = fluxo.cidades.filter(arquivada);
  // Card arquivado sai das colunas e das contagens; o registro, a etapa e os detalhes ficam para restaurar.
  const cardsAtivos = fluxo.nucleos.filter(n=>!arquivada(n)), cardsArquivados = fluxo.nucleos.filter(arquivada);
  const cardsEm = carteira => cardsAtivos.filter(n=>n.carteira===carteira);
  const etapaCidade = c => pode&&!arquivada(c)&&<CampoCRM nome="Etapa municipal"><select className="inp" aria-label={`Etapa de ${c.nome||'município não informado'}`} disabled={ocupado} value={c.etapa} onChange={e=>salvar({tipo:'cidade',...c,etapa:e.target.value})}><option value="nuvens">Nuvens</option><option value="prospeccao">Prospecção</option>{c.etapa==='carteiras'&&<option value="carteiras">Núcleos nas etapas seguintes</option>}</select></CampoCRM>;
  const etapaNucleo = item => pode&&!arquivada(item)&&<CampoCRM nome="Mover para"><select className="inp" aria-label={`Carteira de ${nomeNucleo(item)||'núcleo não informado'}`} disabled={ocupado} value={item.carteira} onChange={e=>salvar({tipo:'nucleo',nucleoId:item.nucleoId,carteira:e.target.value})}>{CARTEIRAS_INSTITUCIONAIS.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></CampoCRM>;
  const cidade = (c,compacto=false) => <CardFunilInstitucional key={c.id} tipo="Município" titulo={municipioTexto(c)} municipio={municipioTexto(c)} referencia={ETAPAS_MUNICIPAIS[c.etapa]} etiquetas={etiquetasRegistro(c,arquivada(c)?'Arquivado':c.etapa==='nuvens'?'Nuvens':'Prospecção',!!c.municipioId&&!c.institucionalId)} compacto={compacto} controleEtapa={etapaCidade(c)} abrirDetalhes={()=>verDetalhes('cidade',c.id)} abrirNegocio={origem(c)?()=>abrirInstitucional(origem(c)):null}/>;
  const nomeCarteira = id => CARTEIRAS_INSTITUCIONAIS.find(c=>c.id===id)?.nome||'Não informado';
  const nucleo = (item,compacto=false) => {
    const municipal=municipioNucleo(item),cliente=municipal&&origem(municipal),arquivado=arquivada(item);
    return <CardFunilInstitucional key={item.nucleoId} tipo="Núcleo" titulo={nomeNucleo(item)} municipio={municipioTexto(municipal)} referencia={nomeCarteira(item.carteira)} etiquetas={etiquetasRegistro(item,arquivado?'Arquivado':nomeCarteira(item.carteira),!item.cidadeId)} compacto={compacto} controleEtapa={etapaNucleo(item)} abrirDetalhes={()=>verDetalhes('nucleo',item.nucleoId)} abrirNegocio={cliente?()=>abrirInstitucional(cliente):null}/>;
  };
  const detalheCidade = selecionado?.tipo==='cidade'&&fluxo.cidades.find(c=>c.id===selecionado.id);
  const detalheNucleo = selecionado?.tipo==='nucleo'&&fluxo.nucleos.find(n=>n.nucleoId===selecionado.id);
  const detalheMunicipio = detalheCidade||detalheNucleo&&municipioNucleo(detalheNucleo);
  const detalheTitulo = detalheCidade?municipioTexto(detalheCidade):detalheNucleo?nomeNucleo(detalheNucleo):null;
  const candidatos=ativas.filter(c=>c.etapa==='nuvens'), prospectados=ativas.filter(c=>c.etapa==='prospeccao');
  const municipiosCards=ativas.filter(c=>['prospeccao','carteiras'].includes(c.etapa));
  const textoDetalhes=detalhesTexto??detalheNucleo?.descricao??'';
  const arquivarCard=async(item,arquivar)=>{if(await salvar({tipo:'arquivo',nucleoId:item.nucleoId,nome:nomeNucleo(item),arquivar},arquivar?'Card arquivado no fluxo institucional':'Card restaurado no fluxo institucional')){setConfirmarArquivo(false);setSelecionado(null);}};
  const arquivar=async(c,arquivar)=>{if(await salvar({tipo:'arquivo',id:c.id,nome:c.nome,arquivar},arquivar?'Município arquivado no fluxo institucional':'Município restaurado no fluxo institucional')){setConfirmarArquivo(false);setSelecionado(null);}};
  return <section className="card fi-painel" aria-label="Fluxo institucional integrado">
    <div className="cabeca"><div><h2>Fluxo institucional</h2><p className="ajuda">Fluxo próprio de municípios e núcleos. Prospecção acompanha até quatro municípios; as etapas seguintes acompanham seus núcleos.</p></div></div>
    {erro && !selecionado && !novoCard && !cadastrar && <p role="alert" className="msg-erro">{erro}</p>}
    <section className="fi-nuvem" aria-label="Nuvens">
      <svg viewBox="0 0 1000 420" preserveAspectRatio="none" aria-hidden="true"><path d="M120 96 C120 38 205 18 267 57 C294 1 394 0 440 44 C499 3 611 6 648 62 C725 20 829 43 838 99 C937 86 988 150 966 205 C1000 270 957 348 877 348 C855 408 757 416 704 380 C650 421 544 422 498 390 C441 426 337 416 303 380 C238 415 143 393 131 349 C47 367 2 302 29 245 C-9 183 33 104 120 96 Z"/></svg>
      <div className="fi-nuvem-cabeca"><h3><Cloud size={22} aria-hidden="true"/>Nuvens <span className="pill">{candidatos.length} município(s)</span></h3>{pode&&<button type="button" className="btn btn-primario" onClick={()=>{setErro('');setCadastrar(true);}}><Plus size={18}/>Adicionar município</button>}</div>
      <div className="fi-nomes">{candidatos.map(c=>cidade(c,true))}{!candidatos.length&&<p className="ajuda">Nenhum município candidato.</p>}</div>
    </section>
    <details className="fi-candidatos"><summary>Gerenciar municípios nas Nuvens</summary>
      <div className="crm-grade">{candidatos.map(c=>cidade(c))}</div>
    </details>
    {!!arquivadas.length&&<details className="fi-candidatos fi-arquivados"><summary>Municípios arquivados ({arquivadas.length})</summary>
      <p className="ajuda">Saem do quadro e da contagem da Prospecção, com etapa e histórico preservados. Abra os detalhes para restaurar.</p>
      <div className="crm-grade">{arquivadas.map(c=>cidade(c,true))}</div>
    </details>}
      {cadastrar && pode && <DetalhesFunil titulo="Adicionar município às Nuvens" ocupado={ocupado} fechar={()=>setCadastrar(false)}>{erro&&<p role="alert" className="msg-erro">{erro}</p>}<form className="crm-form fi-form" onSubmit={e=>{e.preventDefault();salvar({tipo:'cidade',id:crypto.randomUUID(),nome,uf,etapa:'nuvens'});}}>
        <CampoCRM nome="Município candidato"><input className="inp" autoFocus placeholder="Nome do município" required minLength={2} maxLength={120} value={nome} onChange={e=>setNome(e.target.value)}/></CampoCRM>
        <CampoCRM nome="UF"><input className="inp" required pattern="[A-Z]{2}" maxLength={2} value={uf} onChange={e=>setUf(e.target.value.toUpperCase())}/></CampoCRM>
        <button className="btn btn-primario" disabled={ocupado}><Plus size={17}/>Adicionar às Nuvens</button>
      </form></DetalhesFunil>}
    <div className="fi-conexao" aria-hidden="true"><ArrowDown size={22}/></div>
    <ol className="fi-resumo" aria-label="Formato do funil comercial">{[{nome:'Prospecção',total:`${prospectados.length}/4 municípios`},...CARTEIRAS_INSTITUCIONAIS.map(c=>({nome:c.nome,total:`${cardsEm(c.id).length} núcleo(s)`}))].map(c=><li key={c.nome}><strong>{c.nome}</strong><span>{c.total}</span></li>)}</ol>
    <h3>Quadro das quatro etapas</h3><p className="ajuda fi-mobile">Deslize o quadro para consultar todas as etapas.</p>
    <div className="fi-quadro-rolagem" role="region" aria-label="Quadro das quatro etapas" tabIndex={0}>
    <div className="crm-quadro fi-quadro">
      <section className="crm-coluna fi-etapa" aria-label="Prospecção municipal"><h3>Prospecção</h3><p className="ajuda">{prospectados.length}/4 municípios</p>{prospectados.map(c=>cidade(c))}{!prospectados.length&&<p className="fi-vazio">Nenhum município em prospecção.</p>}</section>
      {CARTEIRAS_INSTITUCIONAIS.map(c=><section key={c.id} className="crm-coluna fi-etapa" aria-label={`Carteira ${c.nome}`}><h3>{c.nome}</h3><p className="ajuda">{cardsEm(c.id).length} núcleo(s) · {c.descricao}</p>
        {pode&&<button type="button" className="btn fi-novo-card" onClick={()=>abrirNovoCard(c.id)}><Plus size={17}/>Novo card em {c.nome}</button>}
        {cardsEm(c.id).map(item=>nucleo(item))}{!cardsEm(c.id).length&&<p className="fi-vazio">Nenhum núcleo nesta etapa.</p>}
      </section>)}
    </div></div>
    {!!cardsArquivados.length&&<details className="fi-candidatos fi-cards-arquivados"><summary>Cards arquivados ({cardsArquivados.length})</summary>
      <p className="ajuda">Saem das colunas e das contagens, com etapa, detalhes e histórico preservados. Abra os detalhes para restaurar.</p>
      <div className="crm-grade">{cardsArquivados.map(item=>nucleo(item,true))}</div>
    </details>}
    {novoCard&&pode&&<DetalhesFunil titulo={`Novo card em ${CARTEIRAS_INSTITUCIONAIS.find(c=>c.id===novoCard.carteira)?.nome||'etapa'}`} ocupado={ocupado} fechar={()=>setNovoCard(null)}>
      <p className="ajuda">Card próprio deste fluxo, ligado a um município que já passou pela Prospecção. Um município pode ter vários cards.</p>
      {erro&&<p role="alert" className="msg-erro">{erro}</p>}
      <form className="crm-form" onSubmit={async e=>{e.preventDefault();if(await salvar({tipo:'nucleo',nucleoId:crypto.randomUUID(),cidadeId,nome:nucleoNome,carteira:novoCard.carteira,descricao},'Card no fluxo institucional'))setNovoCard(null);}}><fieldset disabled={ocupado}>
        <CampoCRM nome="Título"><input className="inp" autoFocus required minLength={2} maxLength={120} value={nucleoNome} onChange={e=>setNucleoNome(e.target.value)} placeholder="Ex.: núcleo, loteamento ou bairro"/></CampoCRM>
        <CampoCRM nome="Município"><select className="inp" aria-label="Município do card" required value={cidadeId} onChange={e=>setCidadeId(e.target.value)}><option value="">Selecione</option>{municipiosCards.map(c=><option key={c.id} value={c.id}>{c.nome}/{c.uf}</option>)}</select></CampoCRM>
        {!municipiosCards.length&&<p className="ajuda">Nenhum município disponível. Leve um município das Nuvens para a Prospecção primeiro.</p>}
        <CampoCRM nome="Etapa"><select className="inp" aria-label="Etapa do card" value={novoCard.carteira} onChange={e=>setNovoCard({carteira:e.target.value})}>{CARTEIRAS_INSTITUCIONAIS.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></CampoCRM>
        <CampoCRM nome="Detalhes"><textarea className="inp" rows={4} maxLength={DESCRICAO_MAX} value={descricao} onChange={e=>setDescricao(e.target.value)} placeholder="Descrição do vendedor: contexto, próximos passos, contatos"/></CampoCRM>
        <div className="crm-acoes"><button className="btn btn-primario" disabled={ocupado||!municipiosCards.length}><Plus size={17}/>{ocupado?'Salvando…':'Criar card'}</button><button type="button" className="btn" onClick={()=>setNovoCard(null)}>Cancelar</button></div>
      </fieldset></form>
    </DetalhesFunil>}
    {selecionado&&<DetalhesFunil titulo={detalheTitulo} ocupado={ocupado} fechar={()=>setSelecionado(null)}>
      {erro&&<p role="alert" className="msg-erro">{erro}</p>}
      {!(detalheCidade||detalheNucleo)?<p>Registro indisponível. Feche os detalhes e atualize a tela.</p>:<>
        <dl className="fi-detalhes-campos"><dt>Tipo</dt><dd>{detalheCidade?'Município':'Núcleo'}</dd><dt>Identificação</dt><dd>{detalheTitulo||'Não informado'}</dd><dt>Município</dt><dd>{municipioTexto(detalheMunicipio)||'Não informado'}</dd><dt>Etapa</dt><dd>{detalheCidade?ETAPAS_MUNICIPAIS[detalheCidade.etapa]||'Não informado':nomeCarteira(detalheNucleo.carteira)}</dd>
          {arquivada(detalheCidade||detalheNucleo)&&<><dt>Arquivado</dt><dd>{dataHora((detalheCidade||detalheNucleo).arquivado.em)} — {(detalheCidade||detalheNucleo).arquivado.por||'responsável não informado'}</dd></>}
          {detalheNucleo&&(!pode||arquivada(detalheNucleo))&&<><dt>Detalhes</dt><dd>{detalheNucleo.descricao||'Sem detalhes'}</dd></>}
          <dt>Etiquetas</dt><dd>{(Array.isArray((detalheCidade||detalheNucleo).etiquetas)?(detalheCidade||detalheNucleo).etiquetas.filter(x=>typeof x==='string'):[]).join(' · ')||'Sem etiquetas adicionais'}</dd></dl>
        {detalheMunicipio?.municipioId&&!detalheMunicipio.institucionalId&&<p className="ajuda">Vínculo anterior preservado.</p>}
        {detalheMunicipio?.institucionalId&&<p className="ajuda">Referência institucional anterior preservada: {origem(detalheMunicipio)?.nome||'registro indisponível'}.</p>}
        {pode&&detalheCidade&&!arquivada(detalheCidade)&&<div className="crm-form">{etapaCidade(detalheCidade)}</div>}
        {detalheNucleo&&<div className="crm-form">{etapaNucleo(detalheNucleo)}</div>}
        {pode&&detalheNucleo&&!arquivada(detalheNucleo)&&<form className="crm-form" onSubmit={async e=>{e.preventDefault();if(await salvar({tipo:'nucleo',nucleoId:detalheNucleo.nucleoId,descricao:textoDetalhes},'Detalhes do card no fluxo institucional'))setDetalhesTexto(null);}}><fieldset disabled={ocupado}>
          <CampoCRM nome="Detalhes"><textarea className="inp" rows={5} maxLength={DESCRICAO_MAX} value={textoDetalhes} onChange={e=>setDetalhesTexto(e.target.value)} placeholder="Descrição do vendedor: contexto, próximos passos, contatos"/></CampoCRM>
          <div className="crm-acoes"><button className="btn btn-primario" disabled={ocupado||detalhesTexto===null||textoDetalhes.trim()===(detalheNucleo.descricao||'')}>{ocupado?'Salvando…':'Salvar detalhes'}</button></div>
        </fieldset></form>}
        {pode&&detalheCidade&&(arquivada(detalheCidade)
          ?<div className="crm-acoes"><button type="button" className="btn btn-primario" disabled={ocupado} onClick={()=>arquivar(detalheCidade,false)}><ArchiveRestore size={17}/>Restaurar município</button></div>
          :ETAPAS_ARQUIVAVEIS.includes(detalheCidade.etapa)&&(confirmarArquivo
            ?<div className="fi-confirmar" role="group" aria-label="Confirmar arquivamento"><p>Arquivar {municipioTexto(detalheCidade)}? Ele sai do quadro, mas o registro e o histórico ficam e podem ser restaurados.</p><div className="crm-acoes"><button type="button" className="btn btn-primario" disabled={ocupado} onClick={()=>arquivar(detalheCidade,true)}><Archive size={17}/>{ocupado?'Arquivando…':'Confirmar arquivamento'}</button><button type="button" className="btn" disabled={ocupado} onClick={()=>setConfirmarArquivo(false)}>Cancelar</button></div></div>
            :<div className="crm-acoes"><button type="button" className="btn" disabled={ocupado} onClick={()=>setConfirmarArquivo(true)}><Archive size={17}/>Arquivar município</button></div>))}
        {pode&&detalheNucleo&&(arquivada(detalheNucleo)
          ?<div className="crm-acoes"><button type="button" className="btn btn-primario" disabled={ocupado} onClick={()=>arquivarCard(detalheNucleo,false)}><ArchiveRestore size={17}/>{ocupado?'Restaurando…':'Restaurar card'}</button></div>
          :confirmarArquivo
            ?<div className="fi-confirmar" role="group" aria-label="Confirmar arquivamento"><p>Arquivar o card “{detalheTitulo||'sem título'}”? Ele sai da coluna {nomeCarteira(detalheNucleo.carteira)}, mas a etapa, os detalhes e o histórico ficam e podem ser restaurados.</p><div className="crm-acoes"><button type="button" className="btn btn-primario" disabled={ocupado} onClick={()=>arquivarCard(detalheNucleo,true)}><Archive size={17}/>{ocupado?'Arquivando…':'Confirmar arquivamento'}</button><button type="button" className="btn" disabled={ocupado} onClick={()=>setConfirmarArquivo(false)}>Cancelar</button></div></div>
            :<div className="crm-acoes"><button type="button" className="btn" disabled={ocupado} onClick={()=>setConfirmarArquivo(true)}><Archive size={17}/>Arquivar card</button></div>)}
        {detalheMunicipio&&origem(detalheMunicipio)&&<div className="crm-acoes"><button className="btn" onClick={()=>{setSelecionado(null);abrirInstitucional(origem(detalheMunicipio));}}>Abrir negócio</button></div>}
      </>}
    </DetalhesFunil>}
    <details className="fi-historico"><summary>Histórico do fluxo ({fluxo.historico.length})</summary>{[...fluxo.historico].reverse().map(h=><p key={h.id}>{dataHora(h.data)} — {h.autor}: {descreverHistorico(h.acao)}</p>)}</details>
  </section>;
}
