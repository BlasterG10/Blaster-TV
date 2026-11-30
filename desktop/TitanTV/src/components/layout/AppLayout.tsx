import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Clapperboard, Database, Film, Heart, Home, Loader2, RefreshCw, Search, Settings, Tv, X } from "lucide-react";
import { ALL_SOURCES, useApp } from "@/stores/app";
import { cn } from "@/lib/utils";
import { ensureFocus } from "@/lib/spatialNav";

const NAV = [
  { to: "/", label: "Inicio", icon: Home },
  { to: "/live", label: "TV en vivo", icon: Tv },
  { to: "/movies", label: "Películas", icon: Film },
  { to: "/series", label: "Series", icon: Clapperboard },
  { to: "/favorites", label: "Favoritos", icon: Heart },
];

const KIND_LABEL = { m3u: "Lista M3U", xtream: "Xtream Codes", jellyfin: "Jellyfin" } as const;

export function Logo({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn("flex items-center gap-2.5 select-none", className)}>
      <img src="/titan.svg" alt="" className="size-9" />
      <span className="text-[22px] font-semibold tracking-tight">
        Titan <span className="text-primary">TV</span>
      </span>
    </Link>
  );
}

function SearchPill() {
  const nav = useNavigate();
  const loc = useLocation();
  const [q, setQ] = useState(new URLSearchParams(loc.search).get("q") ?? "");
  useEffect(() => {
    if (loc.pathname !== "/search") setQ("");
  }, [loc.pathname]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        nav(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
      className="flex h-12 w-full max-w-[720px] items-center gap-3 rounded-full bg-secondary px-4 transition-colors focus-within:bg-surface focus-within:shadow-[0_1px_3px_rgba(0,0,0,.25)] dark:focus-within:bg-[#1a1b1e]"
    >
      <Search className="size-5 shrink-0 text-muted-foreground" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          if (loc.pathname === "/search") nav(`/search?q=${encodeURIComponent(e.target.value)}`, { replace: true });
        }}
        placeholder="Buscar canales, películas y series"
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
      />
      {q && (
        <button type="button" aria-label="Limpiar" onClick={() => setQ("")} className="grid size-8 place-items-center rounded-full hover:bg-hover">
          <X className="size-4" />
        </button>
      )}
    </form>
  );
}

function SourcePanel() {
  const sources = useApp((s) => s.sources);
  const activeId = useApp((s) => s.activeSourceId);
  const status = useApp((s) => s.catalogStatus);
  const catalog = useApp((s) => s.catalog);
  const setActive = useApp((s) => s.setActive);
  const loadCatalog = useApp((s) => s.loadCatalog);
  const active = sources.find((s) => s.id === activeId);

  return (
    <div className="space-y-2.5 border-t border-border px-5 pb-6 pt-4">
      <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <Database className="size-4 text-primary" />
        <span className="flex-1">Fuente activa</span>
        {(active || activeId === ALL_SOURCES) && (
          <button aria-label="Recargar catálogo" title="Recargar catálogo" onClick={() => loadCatalog(true)} className="grid size-7 place-items-center rounded-full hover:bg-hover">
            {status === "loading" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </button>
        )}
      </div>
      {sources.length > 1 ? (
        <select
          value={activeId ?? ""}
          onChange={(e) => setActive(e.target.value)}
          className="h-10 w-full rounded-xl bg-secondary px-3 text-sm font-medium outline-none"
        >
          <option value={ALL_SOURCES}>Todas las fuentes ({sources.length})</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="truncate text-sm font-semibold">{active?.name ?? "Sin fuentes"}</p>
      )}
      {(active || activeId === ALL_SOURCES) && (
        <p className="text-[11px] font-medium text-primary">
          {active ? KIND_LABEL[active.kind] : "Combinadas"}
          {catalog && status === "ready" && ` · ${catalog.live.length.toLocaleString()} canales · ${(catalog.movies.length + catalog.series.length).toLocaleString()} títulos`}
        </p>
      )}
      <Link to="/sources" className="inline-block text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        Gestionar fuentes
      </Link>
    </div>
  );
}

export function AppLayout() {
  const loc = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  // Mando a distancia: al cambiar de página (o al abrir la app en la TV) el foco no se pierde.
  useEffect(() => {
    const t1 = window.setTimeout(() => ensureFocus(mainRef.current), 60);
    const t2 = window.setTimeout(() => ensureFocus(mainRef.current), 600); // contenido que llega después
    return () => (window.clearTimeout(t1), window.clearTimeout(t2));
  }, [loc.pathname]);
  const navLinkCls = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex h-11 items-center gap-3.5 rounded-full px-4 text-sm font-medium transition-colors",
      isActive ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground",
    );

  return (
    <div className="flex h-full flex-col">
      {/* Barra superior (estilo TeleDrive) */}
      <header className="flex h-[var(--topbar-height)] shrink-0 items-center gap-4 px-4 pt-[var(--safe-top)] md:px-5" style={{ height: "calc(var(--topbar-height) + var(--safe-top))" }}>
        <Logo className="w-[232px] shrink-0 max-md:w-auto" />
        <div className="hidden flex-1 md:flex">
          <SearchPill />
        </div>
        <div className="flex-1 md:hidden" />
        <NavLink to="/search" aria-label="Buscar" className="grid size-10 place-items-center rounded-full hover:bg-hover md:hidden">
          <Search className="size-5" />
        </NavLink>
        <NavLink to="/settings" aria-label="Ajustes" className={({ isActive }) => cn("grid size-10 place-items-center rounded-full hover:bg-hover", isActive && "bg-accent text-accent-foreground")}>
          <Settings className="size-5" />
        </NavLink>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Barra lateral (escritorio / TV) */}
        <aside data-nav-group="sidebar" className="hidden w-[var(--sidebar-width)] shrink-0 flex-col md:flex">
          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === "/"} className={navLinkCls}>
                <n.icon className="size-5 shrink-0" />
                <span className="truncate">{n.label}</span>
              </NavLink>
            ))}
            <div className="my-2 border-t border-border" />
            <NavLink to="/sources" className={navLinkCls}>
              <Database className="size-5 shrink-0" />
              Fuentes
            </NavLink>
          </nav>
          <SourcePanel />
        </aside>

        {/* Contenido en "hoja" elevada, como el contenedor de archivos de TeleDrive */}
        <main
          ref={mainRef}
          data-nav-group="main"
          key={loc.pathname}
          className="min-w-0 flex-1 overflow-y-auto bg-surface pb-[calc(var(--mobile-nav-height)+var(--safe-bottom)+16px)] md:mb-4 md:mr-4 md:rounded-2xl md:pb-6"
        >
          <Outlet />
        </main>
      </div>

      {/* Navegación inferior (móvil) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-background/95 backdrop-blur md:hidden"
        style={{ height: "calc(var(--mobile-nav-height) + var(--safe-bottom))", paddingBottom: "var(--safe-bottom)" }}
      >
        {[...NAV.slice(0, 4), { to: "/sources", label: "Fuentes", icon: Database }].map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === "/"} className="flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium">
            {({ isActive }) => (
              <>
                <span className={cn("grid h-8 w-14 place-items-center rounded-full transition-colors", isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground")}>
                  <n.icon className="size-5" />
                </span>
                <span className={cn(isActive ? "text-foreground" : "text-muted-foreground")}>{n.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-5 md:px-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-normal tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
