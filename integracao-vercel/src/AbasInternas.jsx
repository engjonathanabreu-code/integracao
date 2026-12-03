// Abas internas (pedido do dono de 03/12/2026). Regras em abas-internas.js.
// Cada aba fica montada o tempo todo, então rascunhos e a leitura da IA continuam
// quando a pessoa troca de aba. A aba que não está à vista fica num nó fora da
// página (portal do React): seus campos não repetem identificadores na tela, não
// recebem cliques e não entram nas conferências de "sair da tela" da aba ativa.
import React, { createContext, useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Plus, X } from 'lucide-react';
import { MAX_ABAS } from './abas-internas.js';
import { NOS_ABAS, noDaAba, estadoEdicaoEm, existeEm, SELETOR_IA, rolagem } from './abas-internas-dom.js';

export { NOS_ABAS, estadoEdicaoEm, existeEm, todasAsRaizes, podeDeixarTela, guardarRolagem } from './abas-internas-dom.js';

// Abrir uma aba nova a partir de uma tela (ex.: enquanto a IA lê um documento). null no celular.
export const AbasContext = createContext({ abrirNova: null });

// Rascunho e leitura da IA de cada aba, para o marcador na barra. Relê quando algo
// muda dentro das abas (no máximo uma vez por quadro).
function useMarcas(estado) {
  const [marcas, setMarcas] = useState({});
  useEffect(() => {
    if (estado.abas.length < 2) { setMarcas({}); return undefined; }
    let quadro = 0;
    const ler = () => {
      quadro = 0;
      setMarcas(antes => {
        const novas = Object.fromEntries(estado.abas.map(a => { const no = NOS_ABAS.get(a.id); return [a.id, { edicao: !!estadoEdicaoEm([no]), ia: existeEm([no], SELETOR_IA) }]; }));
        return JSON.stringify(novas) === JSON.stringify(antes) ? antes : novas;
      });
    };
    const agendar = () => { if (!quadro) quadro = requestAnimationFrame(ler); };
    const observador = new MutationObserver(agendar);
    for (const a of estado.abas) observador.observe(noDaAba(a.id), { subtree: true, childList: true, attributes: true, attributeFilter: ['data-estado-edicao', 'data-ia-analisando'] });
    ler();
    return () => { observador.disconnect(); if (quadro) cancelAnimationFrame(quadro); };
  }, [estado]);
  return marcas;
}

export function BarraAbas({ estado, titulo, ativar, fechar, abrirNova, podeAbrir }) {
  const marcas = useMarcas(estado);
  const teclas = (e, i) => {
    const alvo = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? estado.abas.length - 1 : null;
    if (alvo === null) return;
    e.preventDefault();
    const a = estado.abas[(alvo + estado.abas.length) % estado.abas.length];
    ativar(a.id);
    requestAnimationFrame(() => document.getElementById(`aba-${a.id}`)?.focus());
  };
  const cheio = estado.abas.length >= MAX_ABAS;
  return (
    <div className="abas-internas">
      <div role="tablist" aria-label="Abas abertas" className="abas-internas-lista">
        {estado.abas.map((a, i) => {
          const ativa = a.id === estado.ativa, m = marcas[a.id] || {}, nome = titulo(a);
          return (
            <div key={a.id} className={`aba-interna${ativa ? ' ativa' : ''}`}>
              <button type="button" role="tab" id={`aba-${a.id}`} aria-selected={ativa} aria-controls="painel-aba-ativa" tabIndex={ativa ? 0 : -1}
                title={nome} onClick={() => ativar(a.id)} onKeyDown={e => teclas(e, i)}>
                {m.ia && <Loader2 size={14} className="girando" aria-label="IA lendo documento" />}
                <span className="aba-interna-nome">{nome}</span>
                {m.edicao && <span className="aba-interna-rascunho" aria-label="com alterações não salvas" title="Alterações não salvas">•</span>}
              </button>
              {estado.abas.length > 1 && <button type="button" className="aba-interna-fechar" aria-label={`Fechar aba ${nome}`} title="Fechar aba" onClick={() => fechar(a.id)}><X size={14} /></button>}
            </div>
          );
        })}
      </div>
      {podeAbrir && <button type="button" className="aba-interna-nova" disabled={cheio} onClick={abrirNova}
        aria-label="Abrir nova aba" title={cheio ? `Feche uma aba para abrir outra (máximo ${MAX_ABAS})` : 'Abrir nova aba (ou Ctrl+clique em um item)'}><Plus size={16} />Nova aba</button>}
    </div>
  );
}

// Mostra a aba ativa e mantém as outras montadas fora da página.
export function AreaAbas({ estado, render, comBarra }) {
  const { ativa } = estado;
  // A aba ativa entra na página antes dos efeitos das telas (foco automático, medidas).
  const ancora = useCallback(el => { if (el) { const no = noDaAba(ativa); if (no.parentNode !== el) el.replaceChildren(no); } }, [ativa]);
  useLayoutEffect(() => { window.scrollTo(0, rolagem.get(ativa) || 0); }, [ativa]);
  useLayoutEffect(() => {
    for (const [id, no] of NOS_ABAS) if (!estado.abas.some(a => a.id === id)) { no.remove(); NOS_ABAS.delete(id); rolagem.delete(id); }
  });
  return (
    <>
      <div ref={ancora} className="aba-painel" {...(comBarra ? { role: 'tabpanel', id: 'painel-aba-ativa', 'aria-labelledby': `aba-${ativa}` } : {})} />
      {estado.abas.map(a => createPortal(render(a), noDaAba(a.id), a.id))}
    </>
  );
}
