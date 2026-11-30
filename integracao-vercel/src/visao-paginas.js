import { dadosVisiveis } from './arquivamento.js';
import { metasAtivas } from './metas-arquivo.js';
import { metaOperacional } from './planejamento-metas.js';

// VIZ-C11: one view per loaded base. The App re-renders on every toast, menu
// or route change; the pages get the same filtered object until db changes.
const visoes = new WeakMap();
export function visaoDasPaginas(db) {
  if (!db) return db;
  if (!visoes.has(db)) visoes.set(db, dadosVisiveis({...db,metas:metasAtivas(db.metas.filter(metaOperacional))}));
  return visoes.get(db);
}
