// Correção em massa (EDI-C12): mover clientes selecionados na lista para outra
// remessa ou outro núcleo do mesmo município, com as mesmas regras da ficha:
// - mover para uma remessa tira o cliente do núcleo que pertence a outra remessa
//   (como a troca de remessa na ficha); núcleo ainda sem remessa fica;
// - mover para um núcleo leva o cliente também para a remessa do núcleo; núcleo
//   sem remessa não é destino (na ficha, ele seria vinculado à remessa do
//   cliente, o que numa seleção com várias remessas fica ambíguo);
// - o código do cliente não muda (mover não renumera, como na ficha);
// - cliente que não está ativo ou cujo cadastro ainda não foi carregado fica de
//   fora, com o motivo.
// Cada cliente é gravado num pedido próprio, confirmado pelo servidor antes do
// próximo (a tela faz isso); aqui só ficam as regras.

const ativo = p => p?.situacao === 'Ativo';

// Mesma permissão que libera remessa e núcleo na ficha para quem está ativo (EDI-C1: Consulta só lê).
export const podeMoverClientes = perm => !!perm?.editarClientes;

// Destinos possíveis no município: todas as remessas e os núcleos que já têm remessa.
export function destinosMover(db, municipioId) {
  const remessas = (db.remessas || []).filter(r => r.municipioId === municipioId);
  const nucleos = (db.nucleos || []).filter(n => n.municipioId === municipioId && n.remessaId && remessas.some(r => r.id === n.remessaId));
  return { remessas, nucleos };
}

// Resultado para um cliente: {remessaId, nucleoId, saiDoNucleo} ou {motivo}.
export function movimentoDoCliente(db, p, destino) {
  if (!p) return { motivo: 'Cadastro não encontrado. Recarregue a lista.' };
  if (p._resumo) return { motivo: 'Cadastro ainda não carregado. Abra o município e tente de novo.' };
  if (!ativo(p)) return { motivo: `Cliente ${String(p.situacao || 'inativo').toLowerCase()}: mude pela ficha.` };
  if (destino?.tipo === 'remessa') {
    const r = (db.remessas || []).find(x => x.id === destino.id);
    if (!r || r.municipioId !== p.municipioId) return { motivo: 'A remessa escolhida não é do município do cliente.' };
    if (p.remessaId === r.id) return { motivo: 'Já está nesta remessa.' };
    const nuc = p.nucleoId ? (db.nucleos || []).find(n => n.id === p.nucleoId) : null;
    const saiDoNucleo = !!(nuc && nuc.remessaId && nuc.remessaId !== r.id);
    return { remessaId: r.id, nucleoId: saiDoNucleo ? '' : (p.nucleoId || ''), saiDoNucleo };
  }
  if (destino?.tipo === 'nucleo') {
    const n = (db.nucleos || []).find(x => x.id === destino.id);
    if (!n || n.municipioId !== p.municipioId) return { motivo: 'O núcleo escolhido não é do município do cliente.' };
    if (!n.remessaId) return { motivo: 'O núcleo escolhido ainda não está em uma remessa.' };
    if (p.nucleoId === n.id && p.remessaId === n.remessaId) return { motivo: 'Já está neste núcleo.' };
    return { remessaId: n.remessaId, nucleoId: n.id, saiDoNucleo: false };
  }
  return { motivo: 'Escolha o destino.' };
}

// Separa a seleção em quem será movido e quem fica de fora (com o motivo).
export function planejarMovimento(db, clientes, destino) {
  const mover = [], ignorados = [];
  for (const p of clientes || []) {
    const m = movimentoDoCliente(db, p, destino);
    if (m.motivo) ignorados.push({ id: p?.id, codigo: p?.codigo || '', motivo: m.motivo });
    else mover.push({ id: p.id, codigo: p.codigo || '', de: { remessaId: p.remessaId || '', nucleoId: p.nucleoId || '' }, ...m });
  }
  return { mover, ignorados };
}

// Aplica um movimento dentro da gravação, conferindo de novo sobre a versão
// atual do cadastro (pode ter mudado desde a seleção).
export function aplicarMovimento(d, id, destino) {
  const q = (d.processos || []).find(x => x.id === id);
  const m = movimentoDoCliente(d, q, destino);
  if (m.motivo) throw new Error(m.motivo);
  q.remessaId = m.remessaId;
  q.nucleoId = m.nucleoId;
  return d;
}

// Resumo final, em português, do que foi gravado.
// pendente: a gravação chegou à fila (o erro traz retentarConfirmacao), mas o servidor não a confirmou.
export function resumoMovimento({ movidos = 0, total = 0, ignorados = 0, erro = null, codigoErro = '', pendente = false }) {
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const partes = [`${plural(movidos, 'cliente movido', 'clientes movidos')} de ${total}`];
  if (erro) {
    partes.push(`Parou em ${codigoErro || 'um cliente'}: ${String(erro).replace(/[.\s]+$/, '')}`);
    if (pendente) partes.push(`A gravação de ${codigoErro || 'esse cliente'} não foi confirmada pelo servidor: confira em Pendências de sincronização${total - movidos > 1 ? '. Os seguintes não foram alterados' : ''}`);
    else partes.push(total - movidos > 1 ? 'Esse e os seguintes não foram alterados' : 'Esse não foi alterado');
  }
  if (ignorados) partes.push(`${plural(ignorados, 'ficou', 'ficaram')} de fora`);
  return `${partes.join('. ')}.`;
}
