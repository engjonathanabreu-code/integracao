import {useEffect, useId, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {Search} from 'lucide-react';
import {lerIndiceClientes, obterIndiceClientes, observarIndiceClientes, versaoIndiceClientes, sessaoIndiceClientes} from './dados-compartilhados.js';
import {filtrarClientes, reunirClientes, termoBuscaSuficiente, limitarResultados, indiceAtivoBusca, MINIMO_BUSCA_CLIENTES, LOTE_BUSCA_CLIENTES} from './busca-clientes.js';

// Same input used by the previous municipality step and both client searches.
export function CampoBusca(props) {
  return <div style={{flex:'1 1 240px', maxWidth:360, position:'relative'}}>
    <Search aria-hidden="true" size={16} style={{position:'absolute', left:11, top:11, color:'var(--muted)'}} />
    <input {...props} className="inp" style={{paddingLeft:34}} />
  </div>;
}

export function BuscaClientes({db, municipioId, abrirCliente, demo=false, autoFocus=false, emModal=false, incluirConjuge=false}) {
  const id = useId();
  const [busca, setBusca] = useState('');
  const [cache, setCache] = useState(() => ({sessao:sessaoIndiceClientes(), dados:obterIndiceClientes()}));
  const temIndice = useRef(cache.dados !== null);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState(false);
  const [clienteAtivo, setClienteAtivo] = useState(null);
  const versao = useSyncExternalStore(observarIndiceClientes, versaoIndiceClientes);
  const sessao = sessaoIndiceClientes();
  const mesmaSessao = sessao === cache.sessao;
  const indice = mesmaSessao ? cache.dados : null;
  const [abrindo, setAbrindo] = useState(false);
  const lista = useRef(null);
  useEffect(() => {
    let vivo = true;
    setErro('');
    if (demo) return;
    // Coalesce bursts of Realtime invalidations and ignore stale in-flight responses.
    const timer = setTimeout(() => {
      lerIndiceClientes().then(r => {
        if (vivo && versao === versaoIndiceClientes()) {temIndice.current=true;setCache({sessao,dados:r});}
      }).catch(e => {
        if (vivo && versao === versaoIndiceClientes()) setErro(e.message);
      });
    }, temIndice.current ? 180 : 0);
    return () => { vivo = false; clearTimeout(timer); };
  }, [demo, tentativa, versao, sessao]);
  const clientes = useMemo(() => demo || mesmaSessao ? reunirClientes(indice?.clientes || [], indice?.complementos || [], db._baseArquivo || db) : [], [demo, mesmaSessao, indice, db]);
  const [limite, setLimite] = useState(LOTE_BUSCA_CLIENTES);
  const suficiente = termoBuscaSuficiente(busca);
  const encontrados = useMemo(() => suficiente ? filtrarClientes(clientes, busca, municipioId, {incluirConjuge}) : [], [clientes, busca, municipioId, incluirConjuge, suficiente]);
  const {visiveis: resultados, total, restantes} = useMemo(() => limitarResultados(encontrados, limite), [encontrados, limite]);
  const ativo = indiceAtivoBusca(resultados, clienteAtivo);
  const visivel = aberto && !!busca.trim();
  useEffect(() => { lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'}); }, [ativo]);
  const escolher = async p => {
    if (abrindo) return;
    setAbrindo(true); setErro('');
    try { await abrirCliente(p); setAberto(false); } catch(e) { setErro(e.message); }
    finally { setAbrindo(false); }
  };
  return <div style={{position:'relative', width:'100%', maxWidth:520}} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setAberto(false); }}>
    <CampoBusca id={id} autoFocus={autoFocus} autoComplete="off" role="combobox" aria-label={incluirConjuge?"Buscar cliente por nome, cônjuge ou código":"Buscar cliente por nome ou código"} aria-autocomplete="list" aria-expanded={visivel} aria-controls={`${id}-lista`} aria-activedescendant={visivel && ativo >= 0 && resultados[ativo] ? `${id}-${ativo}` : undefined}
      placeholder={incluirConjuge?"Nome, cônjuge ou código":"Buscar cliente por nome ou código"} value={busca} onFocus={() => setAberto(true)} onChange={e => {setBusca(e.target.value); setClienteAtivo(null); setLimite(LOTE_BUSCA_CLIENTES); setAberto(true);}}
      onKeyDown={e => {
        if (e.key === 'Escape') {setAberto(false); e.stopPropagation();}
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {e.preventDefault(); setAberto(true); setClienteAtivo(resultados[Math.max(0, Math.min(resultados.length - 1, ativo + (e.key === 'ArrowDown' ? 1 : -1)))]?.id ?? null);}
        if (e.key === 'Enter' && visivel && resultados[ativo]) {e.preventDefault(); escolher(resultados[ativo]);}
      }} />
    {visivel && <div className="lista-busca" id={`${id}-lista`} role="listbox" aria-label="Clientes encontrados" ref={lista} style={{position:emModal ? 'relative' : 'absolute', zIndex:30, width:'100%', maxHeight:300, overflowY:'auto', background:'var(--card, white)', boxShadow:'0 8px 20px #1233'}}>
      {resultados.map((p,i) => <button type="button" key={p.id} id={`${id}-${i}`} className={`item-busca${ativo === i ? ' ativo' : ''}`} role="option" aria-selected={ativo === i} disabled={abrindo} onMouseDown={e => e.preventDefault()} onClick={() => escolher(p)}>
        <span><strong>{p.requerente?.nome || 'Cliente sem nome'}</strong><span className="ajuda" style={{display:'block', margin:0}}>{p.codigo || 'Sem código'} · {p.requerente?.tipoPessoa === 'juridica' ? 'PJ' : 'PF'} · {db.municipios.find(m => m.id === p.municipioId)?.nome || 'Sem município'}{!p.remessaId ? ' · Sem remessa' : ''}</span></span>
      </button>)}
      {restantes > 0 && <button type="button" className="btn btn-sm" style={{margin:8}} disabled={abrindo} onMouseDown={e => e.preventDefault()} onClick={() => setLimite(v => v + LOTE_BUSCA_CLIENTES)}>Mostrar mais {Math.min(restantes, LOTE_BUSCA_CLIENTES)} de {restantes} restantes</button>}
      {!resultados.length && <div className="ajuda" style={{padding:10}}>{!suficiente ? `Digite pelo menos ${MINIMO_BUSCA_CLIENTES} letras ou números.` : erro ? 'Busca indisponível.' : (demo || indice) ? 'Nenhum cliente encontrado.' : 'Carregando clientes…'}</div>}
    </div>}
    <div className="ajuda" role="status">{abrindo ? 'Abrindo ficha do cliente…' : erro ? 'Não foi possível concluir a busca.' : !demo && !indice ? 'Carregando clientes…' : busca.trim() ? (!suficiente ? `Digite pelo menos ${MINIMO_BUSCA_CLIENTES} letras ou números para buscar.` : restantes > 0 ? `${total} cliente(s) encontrado(s). Mostrando os ${resultados.length} primeiros; refine a busca ou use Mostrar mais.` : `${total} cliente(s) encontrado(s).`) : incluirConjuge?'Pesquise PF ou PJ por nome, cônjuge, prefixo ou código.':'Pesquise PF ou PJ por nome, prefixo ou código.'}</div>
    {erro && <div role="alert" className="msg-erro">{erro} <button className="btn btn-sm" onClick={() => setTentativa(v => v+1)}>Tentar novamente</button></div>}
  </div>;
}
