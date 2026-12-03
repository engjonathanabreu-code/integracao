// PEND-28: medidor do espaço usado no aparelho e orientação para proteger os
// dados (instalar o app / pedir armazenamento persistente) antes de pré-carregar.
import { useEffect, useState } from "react";
import { HardDrive, ShieldCheck, AlertTriangle } from "lucide-react";
import { estadoArmazenamento, pedirProtecao, formatarBytes, orientacaoArmazenamento, COMO_INSTALAR } from "./armazenamento-aparelho.js";
import { resumoArquivosLocais } from "./arquivos-compartilhados.js";

export default function ArmazenamentoAparelho() {
  const [estado, setEstado] = useState(null);
  const [arquivos, setArquivos] = useState(null);
  const [pedindo, setPedindo] = useState(false);
  const atualizar = async () => {
    const [e, a] = await Promise.all([estadoArmazenamento(), resumoArquivosLocais().catch(() => null)]);
    setEstado(e); setArquivos(a);
  };
  useEffect(() => { let vivo = true; Promise.all([estadoArmazenamento(), resumoArquivosLocais().catch(() => null)]).then(([e, a]) => { if (vivo) { setEstado(e); setArquivos(a); } }); return () => { vivo = false; }; }, []);
  if (!estado) return null;
  const aviso = orientacaoArmazenamento(estado);
  const proteger = async () => { setPedindo(true); try { await pedirProtecao(); await atualizar(); } finally { setPedindo(false); } };
  const pct = Number.isFinite(estado.usado) && Number.isFinite(estado.cota) && estado.cota > 0 ? Math.min(100, Math.round((estado.usado / estado.cota) * 100)) : null;
  return (
    <div className="card" style={{ padding: 14, margin: "16px 0 0" }} aria-label="Armazenamento deste aparelho">
      <p className="flex items-center gap-2" style={{ margin: 0, fontWeight: 600 }}>
        <HardDrive size={16} />Espaço neste aparelho: {formatarBytes(estado.usado)}{Number.isFinite(estado.cota) ? ` de ${formatarBytes(estado.cota)}` : ""}{pct !== null ? ` (${pct}%)` : ""}
      </p>
      {pct !== null && <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Uso do espaço" style={{ height: 6, background: "var(--line)", borderRadius: 3, margin: "8px 0 0", overflow: "hidden" }}><div style={{ width: `${pct}%`, height: "100%", background: pct >= 80 ? "var(--warning)" : "var(--primary)" }} /></div>}
      {arquivos && arquivos.arquivos > 0 && <p className="ajuda" style={{ margin: "6px 0 0" }}>{arquivos.arquivos} arquivo(s) guardado(s), {formatarBytes(arquivos.bytes)}. Arquivos enviados há mais de 30 dias saem do aparelho e continuam no sistema.</p>}
      {estado.persistido === true && <p className="ajuda flex items-center gap-2" style={{ margin: "6px 0 0" }}><ShieldCheck size={14} />Dados protegidos: o navegador não apaga o que está neste aparelho.</p>}
      {aviso && (
        <div style={{ margin: "10px 0 0", color: "var(--warning)", fontWeight: 600 }} role="status">
          <p className="flex items-center gap-2" style={{ margin: 0 }}><AlertTriangle size={16} style={{ flex: "none" }} />{aviso.texto}</p>
          {aviso.acao === "instalar" && <p className="ajuda" style={{ margin: "6px 0 0" }}>{COMO_INSTALAR}</p>}
          {aviso.acao && <button className="btn btn-sm" style={{ marginTop: 8, minHeight: 40 }} disabled={pedindo} onClick={proteger}><ShieldCheck size={14} />Proteger dados</button>}
        </div>
      )}
    </div>
  );
}
