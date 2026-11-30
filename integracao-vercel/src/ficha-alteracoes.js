// Achata um objeto em caminhos "a.b.c" -> valor (listas viram a.0, a.1...).
export function achatar(o, pre = "") {
  return Object.entries(o || {}).reduce((acc, [k, v]) => {
    const p = pre ? `${pre}.${k}` : k;
    if (v && typeof v === "object") Object.assign(acc, achatar(v, p)); else acc[p] = v;
    return acc;
  }, {});
}

// Única regra de "alteração não salva" da ficha do cliente: compara campo a campo
// como texto, de modo que vazio, ausente e número digitado como texto contam igual.
// O aviso de rascunho e a atualização vinda dos colegas usam esta mesma comparação.
export function camposAlteradosFicha(atual, salvo) {
  const a = achatar(atual), s = achatar(salvo);
  return Object.keys({ ...a, ...s }).filter((k) => String(a[k] ?? "") !== String(s[k] ?? ""));
}
