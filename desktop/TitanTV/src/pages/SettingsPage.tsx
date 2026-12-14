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
import { hashParentalPin, verifyParentalPin, type ParentalLimit } from "@/lib/parental";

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
  const [parentalUnlocked, setParentalUnlocked] = useState(!settings.parentalPinHash);
  const [adminPin, setAdminPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [parentalError, setParentalError] = useState("");

  const unlockParental = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      if (await verifyParentalPin(adminPin, settings.parentalPinHash)) {
        setParentalUnlocked(true);
        setAdminPin("");
        setParentalError("");
      } else setParentalError("PIN incorrecto.");
    } catch {
      setParentalError("No se pudo comprobar el PIN en este dispositivo.");
    }
  };

  const saveParentalPin = async (event: React.FormEvent) => {
    event.preventDefault();
    setParentalError("");
    if (newPin !== confirmPin) return setParentalError("Los PIN no coinciden.");
    try {
      const parentalPinHash = await hashParentalPin(newPin);
      setSettings(settings.parentalPinHash
        ? { parentalPinHash }
        : { parentalPinHash, parentalEnabled: true, parentalMaxRating: "PG-13", blockAdultContent: true, blockUnratedContent: false });
      setParentalUnlocked(true);
      setNewPin("");
      setConfirmPin("");
      toast.success(settings.parentalPinHash ? "PIN parental actualizado" : "Control parental activado");
    } catch (e) {
      setParentalError(e instanceof Error ? e.message : "No se pudo guardar el PIN.");
    }
  };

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

        <Section title="Control parental">
          <p className="text-sm text-muted-foreground">
            Titan TV identifica clasificaciones MPAA/TV, edades y categorías o títulos para adultos cuando la fuente las proporciona. El PIN se guarda como hash en este dispositivo y no se incluye en las copias de seguridad.
          </p>
          {!settings.parentalPinHash ? (
            <form onSubmit={saveParentalPin} className="grid gap-3 sm:grid-cols-2">
              <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Crear PIN (4–8 dígitos)" aria-label="Crear PIN parental" />
              <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Repetir PIN" aria-label="Repetir PIN parental" />
              <div className="sm:col-span-2"><Button type="submit" disabled={newPin.length < 4 || confirmPin.length < 4}>Crear PIN y activar</Button></div>
            </form>
          ) : !parentalUnlocked ? (
            <form onSubmit={unlockParental} className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={adminPin} onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="PIN parental para cambiar ajustes" aria-label="PIN actual" />
              <Button type="submit" disabled={adminPin.length < 4}>Desbloquear ajustes</Button>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
                {settings.parentalEnabled
                  ? `Con protección activa, se pide el PIN por encima de ${settings.parentalMaxRating}${settings.blockAdultContent ? ", para adultos" : ""}${settings.blockUnratedContent ? " y sin clasificación" : ""}.`
                  : "La protección está pausada. Las reglas se conservan hasta volver a activarla."}
              </p>
              <label className="flex items-center justify-between gap-4 text-sm">
                <span><span className="block font-medium">Protección con PIN</span><span className="text-xs text-muted-foreground">Solicita el PIN antes de reproducir contenido bloqueado.</span></span>
                <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={settings.parentalEnabled} onChange={(e) => setSettings({ parentalEnabled: e.target.checked })} />
              </label>
              <label className="flex items-center justify-between gap-4 text-sm">
                <span>Permitir hasta esta clasificación</span>
                <select value={settings.parentalMaxRating} onChange={(e) => setSettings({ parentalMaxRating: e.target.value as ParentalLimit })} className="h-10 shrink-0 rounded-full bg-secondary px-3 text-sm">
                  {(["G", "PG", "PG-13", "TV-14", "R", "NC-17", "TV-MA"] as ParentalLimit[]).map((rating) => <option key={rating} value={rating}>{rating}</option>)}
                </select>
              </label>
              <label className="flex items-center justify-between gap-4 text-sm"><span>Bloquear contenido para adultos</span><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={settings.blockAdultContent} onChange={(e) => setSettings({ blockAdultContent: e.target.checked })} /></label>
              <label className="flex items-center justify-between gap-4 text-sm"><span>Bloquear contenido sin clasificación detectada</span><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={settings.blockUnratedContent} onChange={(e) => setSettings({ blockUnratedContent: e.target.checked })} /></label>
              <form onSubmit={saveParentalPin} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_1fr_auto]">
                <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Nuevo PIN (opcional)" aria-label="Nuevo PIN parental" />
                <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Repetir PIN" aria-label="Repetir nuevo PIN parental" />
                <Button type="submit" variant="secondary" disabled={newPin.length < 4 || confirmPin.length < 4}>Cambiar PIN</Button>
              </form>
              <Button type="button" variant="ghost" size="sm" onClick={() => setParentalUnlocked(false)}>Bloquear ajustes parentales</Button>
            </div>
          )}
          {parentalError && <p role="alert" className="text-sm text-destructive">{parentalError}</p>}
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
              <p className="font-semibold">Titan TV 2.0.7</p>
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
