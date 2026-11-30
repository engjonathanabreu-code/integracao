// PEND-05 — identificador real de cada build. O mesmo valor vai para o
// aplicativo (VERSAO_CLIENTE), para o nome do cache do service worker e para
// /version.json, que o aparelho consulta para saber se há versão nova.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Regra das duas tabelas de dispositivos. O suporte remoto acrescenta "-crm1"
// depois de cortar em 59 caracteres; o identificador fica sempre abaixo disso.
const FORMATO = /^[a-zA-Z0-9._-]{1,59}$/;

// "<7 do commit>-<AAAAMMDD>T<HHMM>Z" (UTC). Fora da Vercel não há commit: "local".
export function identificadorBuild(env = process.env, agora = new Date()) {
  const sha = String(env?.VERCEL_GIT_COMMIT_SHA || "").trim().toLowerCase();
  const carimbo = agora.toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z";
  return `${/^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : "local"}-${carimbo}`;
}

// Roda depois do build, na pasta gerada: lista de arquivos e nome do cache no
// sw.js, e o version.json ao lado. Falha em vez de publicar um build sem versão.
export function carimbarSaida({ dir, arquivos, id, agora = new Date() }) {
  if (!FORMATO.test(id || "")) throw new Error("Identificador de build inválido.");
  const caminho = join(dir, "sw.js");
  const cache = `const CACHE = "integracao-${id}";`;
  const texto = readFileSync(caminho, "utf8")
    .replace('"__ARQUIVOS__"', arquivos.map((a) => JSON.stringify(a)).join(", "))
    .replace(/const CACHE = "[^"]+";/, cache);
  if (!texto.includes(cache)) throw new Error("sw.js sem o nome do cache para carimbar.");
  writeFileSync(caminho, texto);
  writeFileSync(join(dir, "version.json"), JSON.stringify({ versao: id, geradoEm: agora.toISOString() }) + "\n");
}
