// USO-M6 — 74% das metas não tinham nenhum item de checklist e o uso estava caindo.
// O formulário de meta com checklist vazio oferece, como modelo, o checklist da meta
// mais recente do mesmo tipo: primeiro a de mesmo título (metas que se repetem a cada
// semana), depois a do mesmo setor e da mesma associação (processo, plano, OS ou avulsa).
// Os itens vêm de metas reais da equipe, nada é inventado; entram desmarcados e só
// com o toque, e podem ser editados ou removidos antes de salvar.
const normalizar = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const itensDe = m => [...new Set((m.checklist || []).map(c => String(c?.titulo || '').trim()).filter(Boolean))];
const recente = (a, b) => String(b.semana_inicio || '').localeCompare(String(a.semana_inicio || '')) || String(b.prazo || '').localeCompare(String(a.prazo || '')) || String(a.id).localeCompare(String(b.id));
export const LIMITE_ITENS_MODELO = 20;

export function checklistModeloMeta(metas, {titulo = '', setor = '', associacao_tipo = '', devolutiva = false, excluirId = null} = {}) {
 const t = normalizar(titulo), s = normalizar(setor);
 const candidatas = (metas || []).filter(m => m && m.id !== excluirId && !!m.devolutiva === !!devolutiva && itensDe(m).length).sort(recente);
 const mesmoTitulo = t.length >= 3 ? candidatas.find(m => normalizar(m.titulo) === t) : null;
 const mesmoTipo = s ? candidatas.find(m => normalizar(m.setor) === s && (m.associacao_tipo || 'avulsa') === (associacao_tipo || 'avulsa')) : null;
 const escolhida = mesmoTitulo || mesmoTipo;
 if (!escolhida) return null;
 return {metaId: escolhida.id, titulo: String(escolhida.titulo || '').trim(), motivo: mesmoTitulo ? 'mesmo título' : 'mesmo setor', itens: itensDe(escolhida).slice(0, LIMITE_ITENS_MODELO)};
}
