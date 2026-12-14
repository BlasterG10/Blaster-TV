import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Database, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/stores/app";
import { jellyfinLogin } from "@/lib/jellyfin";
import type { JellyfinSource } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "./Cards";
import { errMsg } from "@/lib/utils";

/** Muestra el estado del catálogo y sólo renderiza los hijos cuando está listo. */
export function CatalogGate({ children }: { children: React.ReactNode }) {
  const sources = useApp((s) => s.sources);
  const status = useApp((s) => s.catalogStatus);
  const error = useApp((s) => s.catalogError);
  const catalog = useApp((s) => s.catalog);
  const loadCatalog = useApp((s) => s.loadCatalog);
  const active = useApp((s) => s.sources.find((x) => x.id === s.activeSourceId));

  if (!sources.length) {
    return (
      <EmptyState icon={Database} title="Añade tu primera fuente">
        <p>Titan TV empieza limpio: no trae listas incluidas. Conecta tu lista M3U, tu cuenta Xtream Codes o tu servidor Jellyfin.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button asChild size="lg">
            <Link to="/sources">Añadir fuente</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link to="/settings" state={{ focus: "copia" }}>
              Restaurar copia o recibir del teléfono
            </Link>
          </Button>
        </div>
      </EmptyState>
    );
  }
  if (status === "auth" && active?.kind === "jellyfin") return <JellyfinUnlock source={active} />;
  if (status === "error") {
    return (
      <EmptyState icon={AlertTriangle} title="No se pudo cargar la fuente">
        <p className="mb-4">{error}</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => loadCatalog(true)}>Reintentar</Button>
          <Button variant="secondary" asChild>
            <Link to="/sources">Revisar fuentes</Link>
          </Button>
        </div>
      </EmptyState>
    );
  }
  if (!catalog || status === "loading") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-muted-foreground">
        <Loader2 className="size-8 animate-spin text-primary" />
        <p className="text-sm">Cargando {active?.name ?? "catálogo"}…</p>
      </div>
    );
  }
  return (
    <>
      {error && (
        <div className="mx-4 mt-3 rounded-2xl bg-[#fdd663]/15 px-4 py-2.5 text-sm text-[#b06000] md:mx-6 dark:text-[#fdd663]">{error}</div>
      )}
      {children}
    </>
  );
}

function JellyfinUnlock({ source }: { source: JellyfinSource }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const loadCatalog = useApp((s) => s.loadCatalog);
  return (
    <EmptyState icon={Lock} title={`Inicia sesión en ${source.name}`}>
      <p className="mb-4">Por seguridad, la sesión de Jellyfin no se guarda salvo que lo indiques. Usuario: <b>{source.username}</b></p>
      <form
        className="mx-auto flex max-w-sm gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await jellyfinLogin(source, pw);
            await loadCatalog(true);
          } catch (err) {
            toast.error(errMsg(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Contraseña" autoFocus />
        <Button type="submit" disabled={busy} className="h-11">
          {busy ? <Loader2 className="animate-spin" /> : "Entrar"}
        </Button>
      </form>
    </EmptyState>
  );
}
