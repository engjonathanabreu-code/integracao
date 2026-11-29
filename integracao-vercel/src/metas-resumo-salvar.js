// USO-M7 — 13% das edições de meta vinham menos de 10 minutos depois de outra: a
// meta era salva e corrigida em seguida (prazo, setor, responsáveis). O formulário
// mostra, antes do Salvar, um resumo do que vai ser gravado. Regra pura.
const dataBR = dia => /^\d{4}-\d{2}-\d{2}$/.test(dia || '') ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : '';
const lista = itens => itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`;
const titulos = itens => (itens || []).map(x => String(x?.titulo || '').trim()).filter(Boolean);

// `antes` e `depois` têm a forma do formulário (titulo, prazo, semana_inicio, setor,
// status, responsaveis, checklistItens); `antes` nulo quer dizer meta nova.
export function resumoAntesDeSalvarMeta(antes, depois, nomeDe = id => id) {
 if (!depois) return [];
 const nomes = ids => lista((ids || []).map(nomeDe));
 const prazo = d => (d.devolutiva ? d.prazoDev : d.prazo) || '';
 if (!antes) {
  if (!(depois.responsaveis || []).length) return [];
  const partes = [`Para ${nomes(depois.responsaveis)}`, `semana de ${dataBR(depois.semana_inicio)}`, prazo(depois) ? `prazo ${dataBR(prazo(depois))}` : 'sem prazo'];
  const n = titulos(depois.checklistItens).length;
  if (n) partes.push(`${n} ${n === 1 ? 'item' : 'itens'} no checklist`);
  return [partes.join(', ') + '.'];
 }
 const linhas = [];
 if (String(antes.titulo || '').trim() !== String(depois.titulo || '').trim()) linhas.push(`Título: ${String(depois.titulo || '').trim()}`);
 if (prazo(antes) !== prazo(depois)) linhas.push(`Prazo: ${dataBR(prazo(antes)) || 'sem prazo'} → ${dataBR(prazo(depois)) || 'sem prazo'}`);
 if ((antes.semana_inicio || '') !== (depois.semana_inicio || '')) linhas.push(`Semana: ${dataBR(antes.semana_inicio)} → ${dataBR(depois.semana_inicio)}`);
 if ((antes.status || '') !== (depois.status || '')) linhas.push(`Status: ${antes.status} → ${depois.status}`);
 if ((antes.setor || '') !== (depois.setor || '')) linhas.push(`Setor: ${antes.setor || 'sem setor'} → ${depois.setor || 'sem setor'}`);
 const a = new Set(antes.responsaveis || []), d = new Set(depois.responsaveis || []);
 const entram = [...d].filter(x => !a.has(x)), saem = [...a].filter(x => !d.has(x));
 if (entram.length || saem.length) linhas.push(`Responsáveis: ${[entram.length ? `entra${entram.length > 1 ? 'm' : ''} ${nomes(entram)}` : '', saem.length ? `sai${saem.length > 1 ? 'em' : ''} ${nomes(saem)}` : ''].filter(Boolean).join('; ')}`);
 const ca = titulos(antes.checklistItens), cd = titulos(depois.checklistItens);
 if (JSON.stringify(ca) !== JSON.stringify(cd)) linhas.push(`Checklist: ${cd.length} ${cd.length === 1 ? 'item' : 'itens'} (antes ${ca.length})`);
 return linhas;
}
