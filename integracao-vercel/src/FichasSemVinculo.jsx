import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Link2 } from 'lucide-react';
import { lerIndiceClientes } from './dados-compartilhados.js';
import { MOTIVO_MINIMO_RELIGAR, MOTIVOS_SEM_VINCULO, clientesSemFicha, erroReligacao, podeReligarFicha, religarFichaApi } from './religar-ficha.js';

// PEND-16 (D10): lista das fichas que o aplicativo não consegue gravar por falta de
// vínculo com o Financeiro, e a ação da Diretoria que religa cada uma ao cliente certo.
// Depois da religação, as edições presas dessas fichas são tentadas mais uma vez nos
// aparelhos onde estão guardadas (rearme único, vinculo-ficha.js).
export default function FichasSemVinculo({ db, usuario, setToast, api = religarFichaApi, lerIndice = lerIndiceClientes }) {
  const [lista, setLista] = useState(null);
  const [erroLista, setErroLista] = useState('');
  const [aberta, setAberta] = useState(null);
  const carregar = async () => {
    setErroLista('');
    try { setLista(await api.listar()); } catch (e) { setLista([]); setErroLista(e?.message || 'Não foi possível ler a lista. Tente de novo.'); }
  };
  useEffect(() => { if (podeReligarFicha(usuario)) carregar(); }, []);
  if (!podeReligarFicha(usuario)) return <p>Somente a Diretoria religa fichas ao Financeiro.</p>;
  const municipio = id => (db?.municipios || []).find(m => m.id === id)?.nome || '';
  return (
    <div className="card" style={{ padding: 18 }} data-fichas-sem-vinculo={lista ? lista.length : 'carregando'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div style={{ fontWeight: 700, color: 'var(--titulo)', fontSize: 16 }}>Fichas sem vínculo com o Financeiro</div>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)', maxWidth: '70ch' }}>Essas fichas não podem ser alteradas até serem ligadas ao cliente certo do Financeiro. Religar exige motivo e fica no histórico da ficha com o seu nome.</p>
        </div>
        <button className="btn btn-sm" disabled={lista === null} onClick={() => { setLista(null); carregar(); }}><RefreshCw size={13} />Atualizar</button>
      </div>
      {erroLista && <p role="alert" style={{ margin: '10px 0 0', color: 'var(--danger)' }}>{erroLista}</p>}
      {lista === null ? <p className="flex items-center gap-2" style={{ marginTop: 12 }}><Loader2 size={15} className="girando" />Carregando…</p>
        : !lista.length ? (!erroLista && <p style={{ marginTop: 12 }}>Nenhuma ficha sem vínculo.</p>)
        : <>
          <p style={{ margin: '12px 0 6px', fontWeight: 600 }}>{lista.length === 1 ? '1 ficha sem vínculo' : `${lista.length} fichas sem vínculo`}</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {lista.map(f => (
              <li key={f.registro_id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }} data-ficha={f.registro_id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong style={{ fontWeight: 650 }}>{f.codigo || '(sem código)'}</strong> {f.nome || '(sem nome)'}{municipio(f.municipio_id) ? `, ${municipio(f.municipio_id)}` : ''}<br /><span style={{ color: 'var(--muted)', fontSize: 13.5 }}>{MOTIVOS_SEM_VINCULO[f.motivo] || f.motivo}</span></span>
                  {aberta !== f.registro_id && <button className="btn btn-sm" onClick={() => setAberta(f.registro_id)}><Link2 size={13} />Religar</button>}
                </div>
                {aberta === f.registro_id && <FormReligar ficha={f} usuario={usuario} api={api} lerIndice={lerIndice} onCancelar={() => setAberta(null)}
                  aoConcluir={r => { setAberta(null); setToast?.(`Ficha ${f.codigo || ''} ligada ao cliente ${r.codigo || ''} do Financeiro.`.replace(/\s+/g, ' ')); setLista(null); carregar(); }} />}
              </li>
            ))}
          </ul>
        </>}
    </div>
  );
}

function FormReligar({ ficha, usuario, api, lerIndice, onCancelar, aoConcluir }) {
  const [indice, setIndice] = useState(null);
  const [termo, setTermo] = useState(ficha.codigo || '');
  const [clienteId, setClienteId] = useState(ficha.sugestao_cliente || '');
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => { let vivo = true; lerIndice().then(i => { if (vivo) setIndice(i); }, e => { if (vivo) setErro(e?.message || 'Não foi possível ler os clientes do Financeiro.'); }); return () => { vivo = false; }; }, []);
  const opcoes = clientesSemFicha(indice, termo);
  const sugestao = ficha.sugestao_cliente && (indice?.clientes || []).find(c => c.id === ficha.sugestao_cliente);
  const escolhas = sugestao && !opcoes.some(c => c.id === sugestao.id) ? [sugestao, ...opcoes] : opcoes;
  const invalido = erroReligacao({ usuario, ficha, clienteId, motivo });
  const religar = async () => {
    if (invalido || enviando) return;
    setEnviando(true); setErro('');
    try { aoConcluir(await api.religar({ registro: ficha.registro_id, clienteId, motivo })); }
    catch (e) { setErro(e?.message || 'Não foi possível religar a ficha. Nada foi alterado.'); setEnviando(false); }
  };
  const id = ficha.registro_id.replace(/[^a-z0-9_-]/gi, '');
  return (
    <fieldset disabled={enviando} style={{ border: 0, padding: '8px 0 0', margin: 0 }}>
      <label className="rot" htmlFor={`religar-busca-${id}`}>Cliente do Financeiro (código ou nome)</label>
      <input id={`religar-busca-${id}`} className="inp" value={termo} onChange={e => setTermo(e.target.value)} />
      {indice === null && !erro ? <div className="ajuda">Carregando clientes…</div>
        : <select className="inp" aria-label="Cliente escolhido" style={{ marginTop: 6 }} value={clienteId} onChange={e => setClienteId(e.target.value)}>
          <option value="">{escolhas.length ? 'Escolha o cliente' : 'Nenhum cliente sem ficha com esse código ou nome'}</option>
          {escolhas.map(c => <option key={c.id} value={c.id}>{c.codigo || '(sem código)'} {c.nome || ''}{c.id === ficha.sugestao_cliente ? ' (sugerido: mesmo código e remessa)' : ''}</option>)}
        </select>}
      <div className="ajuda">Só aparecem clientes que ainda não têm ficha. Confira o nome antes de religar: a ficha passa a responder por esse cliente.</div>
      <label className="rot" htmlFor={`religar-motivo-${id}`} style={{ marginTop: 10 }}>Motivo</label>
      <textarea id={`religar-motivo-${id}`} className="inp" rows={2} value={motivo} onChange={e => setMotivo(e.target.value)} />
      <div className="ajuda">Mínimo de {MOTIVO_MINIMO_RELIGAR} caracteres. Fica no histórico com o seu nome.</div>
      {erro && <p role="alert" style={{ margin: '8px 0 0', color: 'var(--danger)' }}>{erro}</p>}
      <div className="flex gap-2" style={{ marginTop: 10 }}>
        <button className="btn btn-sm" onClick={onCancelar}>Voltar</button>
        <button className="btn btn-sm btn-primario" disabled={!!invalido || enviando} title={invalido || undefined} onClick={religar}>{enviando ? 'Religando…' : 'Religar ficha'}</button>
      </div>
    </fieldset>
  );
}
