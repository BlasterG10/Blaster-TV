import { useEffect } from "react";
import { Download, Loader2 } from "lucide-react";
import { useUpdate, startUpdateChecks } from "@/stores/update";
import { installedVersion } from "@/lib/updater";

const mb = (n: number) => (n / 1048576).toFixed(1);

/** Aviso de nueva versión: un solo botón «Actualizar» que lo hace todo dentro de la app. */
export function UpdateNotice() {
  const { info, phase, done, total, error, start, fallback } = useUpdate();
  useEffect(() => startUpdateChecks(), []);
  if (!info || phase === "idle") return null;

  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const busy = phase === "downloading" || phase === "installing" || phase === "confirm";
  const text =
    phase === "downloading"
      ? `Descargando… ${pct}% (${mb(done)} de ${mb(total)} MB)`
      : phase === "installing"
        ? "Instalando… Titan TV se reiniciará solo"
        : phase === "confirm"
          ? "Confirma la instalación en el cuadro del sistema"
          : phase === "permission"
            ? "Activa «Instalar apps desconocidas» para Titan TV y pulsa Actualizar otra vez"
            : phase === "error"
              ? `No se pudo actualizar: ${error ?? "error desconocido"}`
              : `Titan TV ${info.version} disponible (tienes la ${installedVersion()})`;

  return (
    <div data-update-notice className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-xl flex-col gap-2 rounded-2xl border border-border bg-surface p-3 shadow-2xl">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{phase === "error" ? "Error de actualización" : "Nueva versión"}</p>
          <p className="truncate text-xs text-muted-foreground" title={text}>
            {text}
          </p>
        </div>
        <button
          onClick={() => void start()}
          disabled={busy}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Actualizar
        </button>
      </div>
      {phase === "downloading" && (
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      {phase === "error" && (
        <button onClick={fallback} className="self-start text-xs text-muted-foreground underline outline-none focus-visible:text-foreground">
          Último recurso: abrir la descarga en el navegador
        </button>
      )}
    </div>
  );
}
