import { useState } from 'react';
import { Check } from 'lucide-react';
import { MOTIVO_MINIMO_MUNICIPIO, ERRO_SEM_VINCULO_MUNICIPIO, destinosMunicipio, erroDocumentoMunicipio, erroMovimentoMunicipio, mensagemFalhaMunicipio, moverClienteMunicipioApi, revisaoMunicipioPendente } from './mover-municipio.js';

// EDI-C9: janela da Diretoria para mover um cliente para outro município.
export function ModalMoverMunicipio({ db, p, usuario, rascunhoAberto, rotuloRemessa, demo, executarDemo, api = moverClienteMunicipioApi, aoConcluir, onFechar, ui }) {
  const { Modal } = ui;
  const grupos = destinosMunicipio(db, p);
  const [municipioId, setMunicipioId] = useState('');
  const [remessaId, setRemessaId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const grupo = grupos.find(g => g.municipioId === municipioId);
  const remessa = grupo?.remessas.find(r => r.id === remessaId) || null;
  const invalido = erroMovimentoMunicipio({ usuario, cliente: p, remessa, motivo, rascunhoAberto, exigirVinculo: !demo });
  const mover = async () => {
    if (invalido || enviando) return;
    setEnviando(true); setErro('');
    try {
      const resultado = demo ? await executarDemo({ remessaId, motivo }) : await api({ cliente: p, remessaId, motivo });
      await aoConcluir(resultado, remessa);
    } catch (e) {
      setErro(mensagemFalhaMunicipio(e, p));
      setEnviando(false);
    }
  };
  return (
    <Modal titulo={`Mover ${p.codigo} para outro município`} largura={540} onFechar={() => { if (!enviando) onFechar(); }}
      rodape={<><button className="btn" disabled={enviando} onClick={onFechar}>Voltar</button><button className="btn btn-perigo" disabled={!!invalido || enviando} onClick={mover}>{enviando ? 'Movendo...' : 'Mover cliente'}</button></>}>
      {invalido === ERRO_SEM_VINCULO_MUNICIPIO && <p role="alert" style={{ margin: '0 0 10px', color: 'var(--danger)' }}>{ERRO_SEM_VINCULO_MUNICIPIO}</p>}
      {erroDocumentoMunicipio(p) && <p role="alert" style={{ margin: '0 0 10px', color: 'var(--danger)' }}>{erroDocumentoMunicipio(p)}</p>}
      {rascunhoAberto && <p role="alert" style={{ margin: '0 0 10px', color: 'var(--danger)' }}>Salve ou descarte as alterações da ficha antes de mover o cliente.</p>}
      <fieldset disabled={enviando || rascunhoAberto} style={{ border: 0, padding: 0, margin: 0 }}>
        <label className="rot" htmlFor="mun-destino">Município de destino</label>
        <select id="mun-destino" className="inp" value={municipioId} onChange={e => { setMunicipioId(e.target.value); setRemessaId(''); }}>
          <option value="">Escolha</option>
          {grupos.map(g => <option key={g.municipioId} value={g.municipioId}>{g.nome}</option>)}
        </select>
        {!grupos.length && <div className="ajuda">Nenhum outro município tem remessa cadastrada.</div>}
        <label className="rot" htmlFor="mun-remessa" style={{ marginTop: 10 }}>Remessa de destino</label>
        <select id="mun-remessa" className="inp" value={remessaId} disabled={!grupo} onChange={e => setRemessaId(e.target.value)}>
          <option value="">Escolha</option>
          {(grupo?.remessas || []).map(r => <option key={r.id} value={r.id}>{rotuloRemessa(r)}</option>)}
        </select>
        <label className="rot" htmlFor="mun-motivo" style={{ marginTop: 10 }}>Motivo</label>
        <textarea id="mun-motivo" className="inp" rows={3} value={motivo} onChange={e => setMotivo(e.target.value)} />
        <div className="ajuda">Mínimo de {MOTIVO_MINIMO_MUNICIPIO} caracteres. Fica no histórico com o seu nome.</div>
      </fieldset>
      <ul style={{ margin: '12px 0 0', paddingLeft: 18, color: 'var(--muted)', fontSize: 13.5 }}>
        <li>O cliente ganha o próximo código livre da remessa de destino. O código atual ({p.codigo}) fica no histórico.</li>
        <li>Documentos já emitidos não mudam.</li>
        <li>O cliente sai do núcleo atual.</li>
        <li>Financeiro, CRM e Documental ficam marcados para revisão manual nesta ficha.</li>
      </ul>
      {erro && <p role="alert" style={{ margin: '10px 0 0', color: 'var(--danger)' }}>{erro}</p>}
    </Modal>
  );
}

// Aviso na ficha enquanto Financeiro, CRM ou Documental não revisaram a mudança.
export function AvisoRevisaoMunicipio({ p, podeMarcar, onMarcar, ui }) {
  const { Aviso } = ui;
  const [marcando, setMarcando] = useState('');
  const revisao = revisaoMunicipioPendente(p);
  if (!revisao) return null;
  const marcar = async area => { setMarcando(area); try { await onMarcar(area); } finally { setMarcando(''); } };
  return (
    <div style={{ marginBottom: 12 }} data-revisao-municipio="pendente">
      <Aviso acao={podeMarcar ? <span className="flex flex-wrap gap-2">{revisao.faltando.map(([k, rotulo]) => <button key={k} className="btn btn-sm" disabled={!!marcando} onClick={() => marcar(k)}><Check size={13} />{rotulo} revisado</button>)}</span> : null}>
        Cliente mudou de município{revisao.codigoAnterior ? ` (código anterior ${revisao.codigoAnterior})` : ''}. Revisar manualmente: {revisao.faltando.map(([, rotulo]) => rotulo).join(', ')}.
      </Aviso>
    </div>
  );
}

