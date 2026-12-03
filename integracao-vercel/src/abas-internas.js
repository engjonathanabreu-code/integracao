// Abas internas do Integração (pedido do dono de 03/12/2026): enquanto a IA lê um
// documento numa ficha, a pessoa abre outra aba e continua trabalhando. Regras puras:
// - cada tela (a mesma ficha, núcleo, remessa, CRM...) fica aberta em uma aba só; pedir
//   de novo a mesma tela leva para a aba onde ela já está. Assim nunca existem dois
//   rascunhos da mesma ficha, e nada novo vira pendência: as gravações seguem o mesmo
//   caminho de sempre (mutar e o diário);
// - cada aba tem a própria rota e o próprio histórico do botão Voltar;
// - no máximo MAX_ABAS abas; a última aba não fecha.
export const MAX_ABAS = 6;
// Abrir abas novas é para o computador; no celular a navegação segue numa tela só.
export const LARGURA_MINIMA_ABAS = 1100;

const rotaInicial = () => ({ pag: 'home' });

// Identidade da tela: a página e o registro aberto, sem a sub-aba (cadastro, documentos...).
export function chaveDaRota(r) {
  const rota = r || rotaInicial();
  const registro = rota.pag === 'campo' ? rota.nucleoId : rota.pag === 'prf' ? rota.nucleoId : rota.pag === 'nucleo' ? (rota.id || (rota.semNucleo ? `sem_${rota.semNucleo}` : '')) : rota.id;
  return `${rota.pag || 'home'}:${registro ?? ''}`;
}

export const mesmaRota = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

export function estadoInicial(rota = rotaInicial()) {
  return { abas: [{ id: 'aba1', rota, historico: [] }], ativa: 'aba1', seq: 1 };
}

export const abaAtiva = estado => estado.abas.find(a => a.id === estado.ativa) || estado.abas[0];

// Telas sem edição que podem estar em mais de uma aba (a "Nova aba" abre no Início).
export const TELAS_LIVRES = Object.freeze(['home']);
const livre = rota => TELAS_LIVRES.includes((rota || rotaInicial()).pag || 'home');

// A aba onde esta tela já está aberta (fora a própria aba de onde se pediu).
export function abaComRota(estado, rota, exceto) {
  if (livre(rota)) return null;
  const chave = chaveDaRota(rota);
  return estado.abas.find(a => a.id !== exceto && chaveDaRota(a.rota) === chave) || null;
}

export function ativarAba(estado, id) {
  return estado.abas.some(a => a.id === id) && estado.ativa !== id ? { ...estado, ativa: id } : estado;
}

// Nova aba logo à direita da ativa, já ativa. null quando já há MAX_ABAS.
export function abrirAba(estado, rota = rotaInicial()) {
  if (estado.abas.length >= MAX_ABAS) return null;
  const seq = estado.seq + 1, nova = { id: `aba${seq}`, rota, historico: [] };
  const i = estado.abas.findIndex(a => a.id === estado.ativa);
  const abas = [...estado.abas.slice(0, i + 1), nova, ...estado.abas.slice(i + 1)];
  return { abas, ativa: nova.id, seq };
}

// Fecha a aba; se era a ativa, passa para a da direita (ou a da esquerda).
export function fecharAba(estado, id) {
  if (estado.abas.length <= 1) return estado;
  const i = estado.abas.findIndex(a => a.id === id);
  if (i < 0) return estado;
  const abas = estado.abas.filter(a => a.id !== id);
  const ativa = estado.ativa !== id ? estado.ativa : (abas[i] || abas[i - 1]).id;
  return { ...estado, abas, ativa };
}

// Troca a tela de uma aba. Voltando, tira a última entrada do histórico; indo, guarda a atual.
export function navegarNaAba(estado, id, rota, { voltando = false } = {}) {
  return {
    ...estado,
    abas: estado.abas.map(a => {
      if (a.id !== id || mesmaRota(a.rota, rota)) return a;
      return { ...a, rota, historico: voltando ? a.historico.slice(0, -1) : [...a.historico, a.rota].slice(-50) };
    }),
  };
}

// Só tira a última entrada do Voltar (quando a tela anterior já está aberta em outra aba).
export function descartarUltimoVoltar(estado, id) {
  return { ...estado, abas: estado.abas.map(a => (a.id === id ? { ...a, historico: a.historico.slice(0, -1) } : a)) };
}

// O que fazer com um pedido de navegação vindo de uma aba:
// - 'outra': a tela já está aberta em outra aba (vai para lá);
// - 'nova': abrir em aba nova (Ctrl/⌘+clique ou botão), se couber;
// - 'limite': pediu aba nova, mas já há MAX_ABAS;
// - 'mesma': troca a tela da própria aba.
export function destinoDaNavegacao(estado, abaId, rota, { novaAba = false } = {}) {
  const outra = abaComRota(estado, rota, abaId);
  if (outra) return { tipo: 'outra', abaId: outra.id };
  const aba = estado.abas.find(a => a.id === abaId);
  if (novaAba && (livre(rota) || !(aba && chaveDaRota(aba.rota) === chaveDaRota(rota)))) {
    return estado.abas.length >= MAX_ABAS ? { tipo: 'limite' } : { tipo: 'nova' };
  }
  return { tipo: 'mesma', abaId };
}

const NOMES = {
  home: 'Início', mailing: 'Mailing', financeiro: 'Financeiro', crm: 'CRM', marketing: 'Marketing', andamentos: 'Andamentos',
  semanal: 'Gestão Semanal', prefeitura: 'Andamentos', pessoalIA: 'IA pessoal', config: 'Configurações', importar: 'Configurações',
  campo: 'Top. Campo', campoOffline: 'Campo offline', prf: 'PRF', processos: 'Processos', metas: 'Metas', calendario: 'Calendário',
  planos: 'Planos de trabalho', plano: 'Plano de trabalho', chat: 'Chat', agentes: 'Gestão Técnica', municipios: 'Clientes',
  municipio: 'Município', remessa: 'Remessa', nucleo: 'Núcleo', processo: 'Ficha',
};

// Nome curto da aba: a ficha mostra o código e o primeiro nome do requerente.
export function tituloDaRota(rota, db = {}) {
  const r = rota || rotaInicial(), achar = (lista, id) => (db[lista] || []).find(x => x.id === id);
  if (r.pag === 'processo') {
    const p = achar('processos', r.id), nome = String(p?.requerente?.nome || '').trim().split(/\s+/)[0];
    return [p?.codigo, nome].filter(Boolean).join(' ') || NOMES.processo;
  }
  if (r.pag === 'municipio') return achar('municipios', r.id)?.nome || NOMES.municipio;
  if (r.pag === 'remessa') { const x = achar('remessas', r.id); return x ? `${achar('municipios', x.municipioId)?.nome || 'Remessa'} ${String(x.numero ?? '').padStart(2, '0')}`.trim() : NOMES.remessa; }
  if (['nucleo', 'campo', 'prf'].includes(r.pag)) {
    const n = achar('nucleos', r.nucleoId || r.id), base = n ? [n.codigo, n.nome].filter(Boolean).join(' ') : r.semNucleo ? 'Sem núcleo' : '';
    return r.pag === 'nucleo' ? base || NOMES.nucleo : `${NOMES[r.pag]}${base ? ` · ${base}` : ''}`;
  }
  return NOMES[r.pag] || 'Clientes';
}
