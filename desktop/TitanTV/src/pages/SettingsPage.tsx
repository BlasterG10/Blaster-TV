import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { BackupPanel } from "@/components/BackupPanel";
import { toast } from "sonner";
import { useApp } from "@/stores/app";
import { PageHeader } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { isAndroid, isTauri } from "@/lib/net";
import { cn } from "@/lib/utils";
import { FIT_MODES, type FitMode } from "@/lib/screenFit";

// Fuera del componente: si se definiera dentro, cada tecla pulsada volvería a crear la sección
// y los campos de texto perderían el foco.
function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 space-y-4 rounded-3xl bg-card p-5 md:p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const clearHistory = useApp((s) => s.clearHistory);
  const historyCount = useApp((s) => s.history.length);
  const [key, setKey] = useState(settings.omdbKey);

  // "Restaurar copia" desde Fuentes o desde la pantalla de inicio vacía: ir directo a esa sección.
  const loc = useLocation();
  useEffect(() => {
    if ((loc.state as { focus?: string } | null)?.focus === "copia") {
      const el = document.getElementById("copia");
      el?.scrollIntoView({ block: "start" });
      el?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
  }, [loc.state]);

  return (
    <div className="pb-8">
      <PageHeader title="Ajustes" />
      <div className="grid max-w-3xl gap-4 px-4 md:px-6">
        <Section title="Cuentas y copia de seguridad" id="copia">
          <BackupPanel />
        </Section>

        <Section title="Apariencia">
          <div className="flex gap-2">
            {(["dark", "light"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setSettings({ theme: t })}
                className={cn("h-10 rounded-full px-5 text-sm font-medium", settings.theme === t ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground")}
              >
                {t === "dark" ? "Oscuro AMOLED" : "Claro"}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Reproducción">
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>
              Ajuste de pantalla
              <span className="block text-xs text-muted-foreground">
                Automático detecta el tamaño de este equipo ({document.documentElement.dataset.device === "tv" ? "televisor" : document.documentElement.dataset.device === "phone" ? "teléfono" : document.documentElement.dataset.device === "tablet" ? "tableta" : "PC"}, {window.innerWidth}×{window.innerHeight}). También puedes cambiarlo en el reproductor con el botón de ajustar o la tecla A.
              </span>
            </span>
            <select value={settings.videoFit} onChange={(e) => setSettings({ videoFit: e.target.value as FitMode })} className="h-10 shrink-0 rounded-full bg-secondary px-4 text-sm font-medium outline-none">
              {FIT_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Reproducir el siguiente episodio automáticamente</span>
            <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={settings.autoplayNext} onChange={(e) => setSettings({ autoplayNext: e.target.checked })} />
          </label>
          <div className="flex items-center justify-between gap-4 text-sm">
            <span>Historial ({historyCount} elementos)</span>
            <Button variant="secondary" onClick={() => (clearHistory(), toast.success("Historial borrado"))}>
              Borrar historial
            </Button>
          </div>
        </Section>

        <Section title="Fichas de películas (OMDb)">
          <p className="text-sm text-muted-foreground">
            Opcional. Con una clave gratuita de omdbapi.com se muestran sinopsis, reparto y nota IMDb en las películas. Las series usan TVmaze y no necesitan clave. La clave se guarda sólo en este dispositivo.
          </p>
          <div className="space-y-1.5">
            <Label>Clave de API OMDb</Label>
            <div className="flex gap-2">
              <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Sin configurar" autoCapitalize="off" />
              <Button className="h-11" onClick={() => (setSettings({ omdbKey: key.trim() }), toast.success("Guardado"))}>
                Guardar
              </Button>
            </div>
          </div>
        </Section>

        <Section title="Acerca de">
          <div className="flex items-center gap-4">
            <img src="/titan.svg" alt="" className="size-14" />
            <div className="text-sm">
              <p className="font-semibold">Titan TV 2.0.2</p>
              <p className="text-muted-foreground">
                {isTauri() ? (isAndroid() ? "Android" : "Escritorio") : "Navegador (modo desarrollo)"} · Basado en MagisTV · Interfaz inspirada en TeleDrive (GPL-3.0)
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Titan TV es un reproductor: no incluye ni distribuye canales ni contenido.</p>
        </Section>
      </div>
    </div>
  );
}
