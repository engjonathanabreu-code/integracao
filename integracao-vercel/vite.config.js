import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { identificadorBuild, carimbarSaida } from "./scripts/versao-build.mjs";

// Coloca no sw.js a lista de arquivos gerados, para o sistema abrir sem internet já depois do primeiro acesso
function guardarParaOffline(id) {
  let arquivos = [];
  let falhou = false;
  let saida = resolve("dist");
  return {
    name: "integracao-offline",
    apply: "build",
    configResolved(config) { saida = resolve(config.root, config.build.outDir); },
    buildEnd(erro) { falhou = !!erro; },
    generateBundle(_, bundle) {
      arquivos = Object.keys(bundle).filter((f) => !f.includes("mammoth")).map((f) => `/${f}`);
    },
    closeBundle() {
      if (falhou) return;
      carimbarSaida({ dir: saida, arquivos, id });
    },
  };
}

export default defineConfig(({ command }) => {
  const id = identificadorBuild();
  return {
    plugins: [react(), guardarParaOffline(id)],
    // No build, o identificador real substitui o VITE_BUILD_ID do ambiente (que era fixo).
    // Em desenvolvimento continua valendo o .env ou o valor de reserva do código.
    define: command === "build" ? { "import.meta.env.VITE_BUILD_ID": JSON.stringify(id) } : {},
    build: { chunkSizeWarningLimit: 2000 },
  };
});
