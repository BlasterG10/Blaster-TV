// Ajustes → Cuentas y copia de seguridad:
//  - Crear copia cifrada con PIN (código TITAN1:… para copiar o guardar como archivo).
//  - Restaurar una copia (pegar código o abrir archivo) sin duplicar cuentas.
//  - Recibir desde el teléfono (sólo en la app): el televisor muestra dirección + PIN y la
//    cuenta se escribe cómodamente en el navegador del móvil.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Download, Loader2, Lock, Smartphone, Upload, X } from "lucide-react";
import { useApp } from "@/stores/app";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { checkPin, decryptBackup, encryptBackup, sourceFromFields, type BackupData } from "@/lib/backup";
import { isTauri } from "@/lib/net";
import { errMsg } from "@/lib/utils";

function summary(r: { added: number; existing: number; favorites: number }) {
  const parts = [`${r.added} cuenta${r.added === 1 ? "" : "s"} nueva${r.added === 1 ? "" : "s"}`];
  if (r.existing) parts.push(`${r.existing} ya estaba${r.existing === 1 ? "" : "n"}`);
  if (r.favorites) parts.push(`${r.favorites} favorito${r.favorites === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function CreateBackup() {
  const buildBackup = useApp((s) => s.buildBackup);
  const count = useApp((s) => s.sources.filter((x) => !(x.kind === "m3u" && x.fromFile)).length);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const bad = checkPin(pin);
    if (bad) return toast.error(bad);
    if (pin !== pin2) return toast.error("Los dos PIN no coinciden");
    setBusy(true);
    try {
      setCode(await encryptBackup(buildBackup(), pin));
      setPin("");
      setPin2("");
      toast.success("Copia creada. Guárdala en un sitio seguro (y recuerda el PIN).");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Código copiado");
    } catch {
      toast.error("No se pudo copiar: selecciona el texto y cópialo a mano");
    }
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    a.download = `titan-tv-copia-${new Date().toISOString().slice(0, 10)}.titan`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  if (!count) return <p className="text-sm text-muted-foreground">Todavía no hay cuentas que copiar.</p>;
  return (
    <div className="space-y-3">
      {!code ? (
        <>
          <p className="text-sm text-muted-foreground">
            Guarda tus {count} cuenta{count === 1 ? "" : "s"} (servidor, usuario y contraseña), favoritos y grupos en un código cifrado con un PIN que eliges tú. Sirve para
            reinstalar o para pasarlas a otro equipo.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bk-pin">PIN (mínimo 4)</Label>
              <Input id="bk-pin" type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="new-password" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-pin2">Repite el PIN</Label>
              <Input id="bk-pin2" type="password" value={pin2} onChange={(e) => setPin2(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          <Button onClick={create} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Crear copia cifrada
          </Button>
        </>
      ) : (
        <>
          <textarea readOnly value={code} onFocus={(e) => e.currentTarget.select()} className="h-28 w-full resize-none rounded-xl bg-secondary p-3 font-mono text-[11px] outline-none" />
          <div className="flex flex-wrap gap-2">
            <Button onClick={copy}>
              <Copy className="size-4" /> Copiar código
            </Button>
            <Button variant="secondary" onClick={save}>
              <Download className="size-4" /> Guardar archivo
            </Button>
            <Button variant="secondary" onClick={() => setCode("")}>
              Listo
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Sin el PIN el código no se puede abrir. Envíatelo por WhatsApp o correo, o guarda el archivo.</p>
        </>
      )}
    </div>
  );
}

function RestoreBackup() {
  const importBackup = useApp((s) => s.importBackup);
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const restore = async () => {
    setBusy(true);
    try {
      const data = await decryptBackup(code, pin);
      const r = await importBackup(data);
      toast.success(`Copia restaurada: ${summary(r)}`);
      setCode("");
      setPin("");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="rs-code">Código de copia (TITAN1:…)</Label>
        <textarea
          id="rs-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          placeholder="Pega aquí el código o abre el archivo .titan"
          className="h-24 w-full resize-none rounded-xl bg-secondary p-3 font-mono text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1 space-y-1.5">
          <Label htmlFor="rs-pin">PIN de la copia</Label>
          <Input id="rs-pin" type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" />
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".titan,.txt,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setCode((await f.text()).slice(0, 2_100_000));
            e.target.value = "";
          }}
        />
        <Button variant="secondary" className="h-11" onClick={() => fileRef.current?.click()}>
          <Upload className="size-4" /> Abrir archivo
        </Button>
        <Button className="h-11" onClick={restore} disabled={busy || !code.trim() || !pin}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null} Restaurar
        </Button>
      </div>
    </div>
  );
}

interface RecvInfo {
  ip: string;
  port: number;
  pin: string;
  expires_in: number;
}

function ReceiveFromPhone() {
  const importBackup = useApp((s) => s.importBackup);
  const [info, setInfo] = useState<RecvInfo | null>(null);
  const [log, setLog] = useState<Array<{ ok: boolean; text: string }>>([]);
  const [closed, setClosed] = useState<string | null>(null);

  const stop = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("receive_stop");
    } catch {
      /* ya cerrado */
    }
    setInfo(null);
  };
  const start = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      setLog([]);
      setClosed(null);
      setInfo(await invoke<RecvInfo>("receive_start"));
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  // Recoge lo que llega desde el teléfono y lo valida antes de guardarlo.
  useEffect(() => {
    if (!info) return;
    let alive = true;
    const t = window.setInterval(async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const p = await invoke<{ active: boolean; items: string[]; reason?: string | null }>("receive_poll");
        for (const raw of p.items) {
          try {
            const d = JSON.parse(raw) as Record<string, string>;
            let data: BackupData;
            if (d.type === "code") data = await decryptBackup(String(d.code ?? ""), String(d.codePin ?? ""));
            else {
              const s = sourceFromFields(d);
              if (!s) throw new Error("Faltan datos o el servidor no es válido");
              data = { v: 1, createdAt: Date.now(), sources: [s], favorites: [] };
            }
            const r = await importBackup(data);
            if (alive) setLog((l) => [...l, { ok: true, text: summary(r) }]);
            toast.success(`Recibido: ${summary(r)}`);
          } catch (e) {
            if (alive) setLog((l) => [...l, { ok: false, text: errMsg(e) }]);
          }
        }
        if (!p.active && alive) {
          setClosed(p.reason ?? "La recepción se cerró.");
          setInfo(null);
        }
      } catch {
        /* reintentar en el siguiente ciclo */
      }
    }, 1500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [info, importBackup]);

  // Al salir de la pantalla se cierra el puerto.
  useEffect(
    () => () => {
      import("@tauri-apps/api/core").then(({ invoke }) => invoke("receive_stop")).catch(() => {});
    },
    [],
  );

  if (!isTauri()) return <p className="text-sm text-muted-foreground">Disponible en la app de Titan TV (Fire TV, Android y Windows).</p>;
  return (
    <div className="space-y-3">
      {!info ? (
        <>
          <p className="text-sm text-muted-foreground">
            Escribe la cuenta en el teléfono en vez de con el mando: el televisor muestra una dirección y un PIN; ábrela en el navegador del teléfono (misma red Wi-Fi) y envía.
          </p>
          <Button onClick={start}>
            <Smartphone className="size-4" /> Recibir desde el teléfono
          </Button>
          {closed && <p className="text-xs text-muted-foreground">{closed}</p>}
        </>
      ) : (
        <div className="space-y-3 rounded-2xl bg-secondary p-4">
          <p className="text-sm">En el navegador del teléfono abre:</p>
          <p className="break-all text-2xl font-bold tracking-tight text-primary tv:text-3xl">
            http://{info.ip}:{info.port}
          </p>
          <p className="text-sm">
            PIN: <span className="font-mono text-2xl font-bold tracking-[0.3em] tv:text-3xl">{info.pin}</span>
          </p>
          <p className="text-xs text-muted-foreground">Se cierra sola a los 10 minutos o tras 5 PIN incorrectos. Sólo funciona dentro de tu red Wi-Fi.</p>
          {log.map((l, i) => (
            <p key={i} className={l.ok ? "text-sm text-[#81c995]" : "text-sm text-destructive"}>
              {l.ok ? "✓ " : "✗ "}
              {l.text}
            </p>
          ))}
          <Button variant="secondary" onClick={stop} data-nav-autofocus>
            <X className="size-4" /> Terminar
          </Button>
        </div>
      )}
    </div>
  );
}

export function BackupPanel() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Recibir cuenta desde el teléfono</h3>
        <ReceiveFromPhone />
      </div>
      <div className="space-y-2 border-t border-border pt-5">
        <h3 className="text-sm font-semibold">Crear copia de seguridad</h3>
        <CreateBackup />
      </div>
      <div className="space-y-2 border-t border-border pt-5">
        <h3 className="text-sm font-semibold">Restaurar copia</h3>
        <RestoreBackup />
      </div>
    </div>
  );
}
