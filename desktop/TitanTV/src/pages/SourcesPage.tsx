import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, FileUp, Link2, Loader2, Plus, Server, Trash2, Tv2 } from "lucide-react";
import { toast } from "sonner";
import { ALL_SOURCES, useApp } from "@/stores/app";
import { PageHeader } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { normalizeServer, xtreamLogin } from "@/lib/xtream";
import { jellyfinLogin, jfServer } from "@/lib/jellyfin";
import type { JellyfinSource, M3uSource, Source, XtreamSource } from "@/lib/types";
import { cn, errMsg, uid } from "@/lib/utils";

type Tab = "m3u" | "file" | "xtream" | "jellyfin";

const TABS: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "xtream", label: "Xtream Codes", icon: Tv2 },
  { id: "m3u", label: "M3U por URL", icon: Link2 },
  { id: "file", label: "Archivo M3U", icon: FileUp },
  { id: "jellyfin", label: "Jellyfin", icon: Server },
];

const KIND = { m3u: "M3U", xtream: "Xtream", jellyfin: "Jellyfin" } as const;

export default function SourcesPage() {
  const sources = useApp((s) => s.sources);
  const activeId = useApp((s) => s.activeSourceId);
  const setActive = useApp((s) => s.setActive);
  const removeSource = useApp((s) => s.removeSource);
  const [adding, setAdding] = useState(sources.length === 0);

  return (
    <div className="pb-8">
      <PageHeader title="Fuentes" subtitle="Tus listas y servidores. Los datos se guardan sólo en este dispositivo.">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <Link to="/settings" state={{ focus: "copia" }}>
              Copia de seguridad / recibir del teléfono
            </Link>
          </Button>
          {!adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Añadir fuente
            </Button>
          )}
        </div>
      </PageHeader>

      {sources.length > 0 && (
        <div className="grid gap-2 px-4 md:px-6">
          {sources.map((s) => (
            <div key={s.id} className={cn("flex items-center gap-3 rounded-2xl border p-3 pl-4", s.id === activeId || activeId === ALL_SOURCES ? "border-transparent bg-accent/60" : "border-border")}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{s.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {KIND[s.kind]} · {s.kind === "m3u" ? (s.fromFile ? "Archivo local" : hostOf(s.url)) : hostOf(s.server)}
                </p>
              </div>
              {activeId === ALL_SOURCES ? (
                <Button variant="secondary" onClick={() => setActive(s.id)}>
                  Usar sola
                </Button>
              ) : s.id === activeId ? (
                <span className="flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                  <Check className="size-3.5" /> Activa
                </span>
              ) : (
                <Button variant="secondary" onClick={() => setActive(s.id)}>
                  Usar
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Eliminar ${s.name}`}
                onClick={() => {
                  if (confirmDelete(s)) removeSource(s.id);
                }}
              >
                <Trash2 className="size-4.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {adding && <AddSource onDone={() => setAdding(false)} canCancel={sources.length > 0} />}
    </div>
  );
}

function hostOf(u?: string) {
  try {
    return new URL(/^https?:/.test(u ?? "") ? u! : `http://${u}`).host;
  } catch {
    return u ?? "";
  }
}

function confirmDelete(s: Source) {
  // window.confirm bloquea el WebView en algunos Android; usamos doble pulsación.
  const k = `titan.del.${s.id}`;
  if (sessionStorage.getItem(k)) {
    sessionStorage.removeItem(k);
    return true;
  }
  sessionStorage.setItem(k, "1");
  toast(`Pulsa de nuevo la papelera para eliminar “${s.name}”`);
  setTimeout(() => sessionStorage.removeItem(k), 4000);
  return false;
}

function AddSource({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const addSource = useApp((s) => s.addSource);
  const [tab, setTab] = useState<Tab>("xtream");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: "", url: "", epg: "", server: "", user: "", pass: "", format: "m3u8", remember: false });
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  // Como en Magis/Roku: pegar el enlace get.php completo rellena servidor, usuario y contraseña.
  const onServer = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    try {
      const u = new URL(/^https?:/i.test(v.trim()) ? v.trim() : `http://${v.trim()}`);
      const user = u.searchParams.get("username");
      if (tab === "xtream" && user && /(get|player_api)\.php$/i.test(u.pathname)) {
        setF((p) => ({ ...p, server: `${u.protocol}//${u.host}`, user, pass: u.searchParams.get("password") ?? "" }));
        toast.success("Enlace reconocido: datos de la cuenta rellenados");
        return;
      }
    } catch {
      /* no es URL completa todavía */
    }
    setF((p) => ({ ...p, server: v }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const base = { id: uid(), createdAt: Date.now() };
      if (tab === "m3u") {
        const url = f.url.trim();
        if (!/^https?:\/\//i.test(url)) throw new Error("Escribe una URL que empiece por http:// o https://");
        // Si es un enlace get.php de Xtream, lo convertimos en cuenta Xtream (más rápido y con guía/series)
        const u = new URL(url);
        if (/get\.php$/i.test(u.pathname) && u.searchParams.get("username")) {
          const xs: XtreamSource = {
            ...base,
            kind: "xtream",
            name: f.name.trim() || u.host,
            server: `${u.protocol}//${u.host}`,
            username: u.searchParams.get("username")!,
            password: u.searchParams.get("password") ?? "",
            liveFormat: "m3u8",
          };
          await xtreamLogin(xs);
          await addSource(xs);
          toast.success("Detectada cuenta Xtream: añadida con películas, series y guía");
        } else {
          const s: M3uSource = { ...base, kind: "m3u", name: f.name.trim() || u.host, url, epgUrl: f.epg.trim() || undefined };
          await addSource(s);
        }
      } else if (tab === "file") {
        if (!file) throw new Error("Elige un archivo .m3u o .m3u8");
        const text = await file.text();
        if (!text.includes("#EXTINF")) throw new Error("El archivo no parece un M3U válido");
        const s: M3uSource = { ...base, kind: "m3u", name: f.name.trim() || file.name.replace(/\.m3u8?$/i, ""), fromFile: true, epgUrl: f.epg.trim() || undefined };
        await addSource(s, text);
      } else if (tab === "xtream") {
        if (!f.server || !f.user) throw new Error("Completa servidor y usuario");
        const s: XtreamSource = {
          ...base,
          kind: "xtream",
          name: f.name.trim() || hostOf(f.server),
          server: normalizeServer(f.server),
          username: f.user.trim(),
          password: f.pass,
          liveFormat: f.format as "m3u8" | "ts",
        };
        const info = await xtreamLogin(s);
        await addSource(s);
        toast.success(`Conectado${info.exp_date ? ` · vence ${new Date(Number(info.exp_date) * 1000).toLocaleDateString()}` : ""}`);
      } else {
        if (!f.server || !f.user) throw new Error("Completa servidor y usuario");
        const s: JellyfinSource = { ...base, kind: "jellyfin", name: f.name.trim() || hostOf(f.server), server: jfServer(f.server), username: f.user.trim() };
        const sess = await jellyfinLogin(s, f.pass);
        if (f.remember) Object.assign(s, { token: sess.token, userId: sess.userId });
        await addSource(s);
      }
      const st = useApp.getState();
      if (st.catalogStatus === "error") toast.error(`Fuente guardada, pero falló la carga: ${st.catalogError}`);
      else toast.success("Fuente lista");
      onDone();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-4 mt-5 space-y-5 rounded-3xl bg-card p-5 md:mx-6 md:p-6">
      <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium", tab === t.id ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground hover:bg-hover")}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre (opcional)">
          <Input value={f.name} onChange={set("name")} placeholder="Mi IPTV" />
        </Field>

        {tab === "m3u" && (
          <>
            <Field label="URL de la lista M3U" wide>
              <Input value={f.url} onChange={set("url")} placeholder="https://proveedor.com/lista.m3u" inputMode="url" autoCapitalize="off" autoCorrect="off" />
            </Field>
            <Field label="Guía XMLTV (opcional)" wide>
              <Input value={f.epg} onChange={set("epg")} placeholder="Se usa url-tvg de la lista si existe" inputMode="url" autoCapitalize="off" />
            </Field>
          </>
        )}

        {tab === "file" && (
          <Field label="Archivo .m3u / .m3u8" wide>
            <input ref={fileRef} type="file" accept=".m3u,.m3u8,audio/x-mpegurl,application/x-mpegurl,text/plain" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Button type="button" variant="secondary" className="h-11 w-full justify-start" onClick={() => fileRef.current?.click()}>
              <FileUp /> {file ? file.name : "Elegir archivo"}
            </Button>
          </Field>
        )}

        {(tab === "xtream" || tab === "jellyfin") && (
          <>
            <Field label={tab === "xtream" ? "Servidor (con puerto)" : "Servidor Jellyfin"} wide>
              <Input value={f.server} onChange={onServer} placeholder={tab === "xtream" ? "http://servidor.com:8080" : "http://192.168.1.10:8096"} inputMode="url" autoCapitalize="off" autoCorrect="off" />
            </Field>
            <Field label="Usuario">
              <Input value={f.user} onChange={set("user")} autoCapitalize="off" autoCorrect="off" autoComplete="username" />
            </Field>
            <Field label="Contraseña">
              <Input type="password" value={f.pass} onChange={set("pass")} autoComplete="current-password" />
            </Field>
          </>
        )}

        {tab === "xtream" && (
          <Field label="Formato de TV en vivo">
            <select value={f.format} onChange={set("format")} className="h-11 w-full rounded-xl bg-secondary px-3 text-sm outline-none">
              <option value="m3u8">HLS (.m3u8) — recomendado</option>
              <option value="ts">MPEG-TS (.ts)</option>
            </select>
          </Field>
        )}
        {tab === "jellyfin" && (
          <label className="flex items-center gap-3 self-end pb-2 text-sm">
            <input type="checkbox" checked={f.remember} onChange={set("remember")} className="size-5 accent-[var(--primary)]" />
            Recordar sesión en este dispositivo
          </label>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Titan TV no incluye contenido. Usa sólo listas y servicios que tengas derecho a ver. Las credenciales se guardan únicamente en este dispositivo.
      </p>

      <div className="flex justify-end gap-2">
        {canCancel && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancelar
          </Button>
        )}
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />} {busy ? "Conectando…" : "Añadir y cargar"}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("space-y-1.5", wide && "sm:col-span-2")}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}
