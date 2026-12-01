export const ETAPAS_CRM = ['Cliente novo', 'Negociação', 'Contrato', 'Cliente ativo'];
// Clientes ativos saem do funil; ficam no relatório de clientes ativados do Dashboard comercial.
export const ETAPAS_FUNIL = ETAPAS_CRM.filter(s => s !== 'Cliente ativo');
export const normalizarCRM = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Lista única do "Status do cliente": as etapas do funil mais "Perdido". São os cinco valores que o cartão aceita
// (CHECK integracao_crm_cards_status_check). Ficha, negociação e etiquetas usam esta lista; nada fora dela é oferecido.
export const STATUS_CRM = [...ETAPAS_CRM, 'Perdido'];
// Status antigos da ficha e o status atual de cada um (decisão do dono, D3, 30/11/2026). Chave: texto de normalizarCRM.
const STATUS_ANTIGOS = new Map([['novo', 'Cliente novo'], ['contato feito', 'Cliente novo'], ['proposta enviada', 'Negociação']]);
// Status atual de um texto já gravado: aceita caixa e acento diferentes e os status antigos. '' quando não reconhece.
export const statusAtualCRM = v => { const n = normalizarCRM(v); return STATUS_CRM.find(s => normalizarCRM(s) === n) || STATUS_ANTIGOS.get(n) || ''; };
export const MOTIVO_STATUS_SEM_CRM = 'Só quem tem acesso ao CRM (Comercial e Diretoria) altera o status do cliente.';
// "Status do cliente" na ficha. atual = valor no formulário; salvo = valor já gravado; crm = quem edita tem acesso ao CRM.
// - Só os cinco status são selecionáveis. Um valor antigo já gravado aparece como rótulo, não selecionável.
// - semVazio: a ficha não sabe se o cliente tem cartão (o cartão só é lido no CRM, e cada comercial só lê os seus),
//   então "Não definido" deixa de ser oferecido assim que há status gravado. O cartão recusaria o vazio e a ficha inteira ficaria sem gravar.
// - Sem acesso ao CRM o banco recusa o espelho no cartão: o campo fica desabilitado, com o motivo.
export function statusDaFicha({ atual, salvo = '', crm = true } = {}) {
  const valor = String(atual ?? ''), antigo = valor.trim() && !STATUS_CRM.includes(valor) ? valor : '', equivalente = statusAtualCRM(antigo);
  return {
    opcoes: [...STATUS_CRM.map(s => ({ v: s, t: s })), ...(antigo ? [{ v: antigo, t: `${antigo} (status antigo)`, dis: true }] : [])],
    semVazio: String(salvo ?? '').trim() !== '',
    bloqueado: !crm,
    ajuda: !crm ? MOTIVO_STATUS_SEM_CRM : !antigo ? '' : equivalente ? `Status antigo. Hoje equivale a "${equivalente}".` : 'Status antigo, fora da lista do CRM. Escolha um status atual.',
  };
}
// Conferência do Salvar: o status digitado nesta edição precisa ser um dos cinco. principal = requerente da ficha,
// o único espelhado no cartão; para ele, apagar um status já gravado também é recusado.
export function erroStatusFicha(novo, salvo, principal = true) {
  const a = String(novo ?? ''), b = String(salvo ?? '');
  if (a.trim() === b.trim()) return '';
  if (!a.trim()) return principal ? 'que não pode voltar para "Não definido"' : '';
  return STATUS_CRM.includes(a) ? '' : 'que precisa ser um da lista do CRM';
}
export function acessoCRM(u) {
  const tipo = normalizarCRM(u?.tipoERP || u?.tipo);
  const admin = u?.ativo !== false && ['administrador', 'diretor tecnico', 'diretor de projetos'].includes(tipo);
  const ativo = !!u && u.ativo !== false;
  return {admin, comercial: ativo && (admin || tipo === 'comercial'), pos: ativo && (admin || tipo === 'pos-protocolo'), marketing: ativo && (admin || ['marketing','pos-protocolo'].includes(tipo))};
}
// Remove only an exact, known code; never discard the first token of a person's name.
export function nomeSemPrefixo(nome, codigo) {
  const text = normalizarCRM(nome), code = normalizarCRM(codigo);
  if (!code || !text.startsWith(code)) return text;
  const suffix = text.slice(code.length);
  return /^[\s_:–—-]/.test(suffix) ? suffix.replace(/^[\s_:–—-]+/, '') : text;
}
export function candidatosIdentidade(clientes, {nome, cidade, documento}) {
  const doc = String(documento || '').replace(/\D/g, '');
  if (doc) return clientes.filter(c => String(c.cpf_cnpj || '').replace(/\D/g, '') === doc).map(c => ({id:c.id, motivo:'documento', confirmar:true}));
  const n = normalizarCRM(nome), city = normalizarCRM(cidade);
  if (n.length < 5) return [];
  const tokens = n.split(' ').filter(t => t.length > 2);
  return clientes.map(c => {
    const candidate = nomeSemPrefixo(c.nome, c.codigo), parts = candidate.split(' ');
    const score = tokens.length ? tokens.filter(t => parts.some(p => p === t || (t.length >= 4 && (p.startsWith(t)||distancia(t,p)<=1)))).length / tokens.length : 0;
    return {id:c.id, score, cidadeConfere:!!city && normalizarCRM(c.municipio) === city, confirmar:true};
  }).filter(c => c.score >= .75).sort((a,b) => Number(b.cidadeConfere)-Number(a.cidadeConfere) || b.score-a.score).slice(0,5);
}
function distancia(a,b){let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const row=[i];for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));prev=row;}return prev[b.length];}
export function progressoMarketing(etapas, registros) {
  const done = new Set(registros.filter(r => r.concluida).map(r => r.etapa_id));
  const sorted = [...etapas].sort((a,b) => a.fase_numero-b.fase_numero || a.ordem-b.ordem);
  const concluidas = sorted.filter(e => done.has(e.id)).length;
  return {concluidas,total:sorted.length,percentual:sorted.length ? Math.round(100*concluidas/sorted.length) : 0,fase:sorted.find(e => !done.has(e.id))?.fase_nome || (sorted.length ? 'Concluído' : 'Sem etapas')};
}
