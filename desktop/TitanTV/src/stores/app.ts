import { create } from "zustand";
import { persist } from "zustand/middleware";
import { idbDel, idbGet, idbSet } from "@/lib/idb";
import { m3uToCatalog } from "@/lib/m3u";
import { getText } from "@/lib/net";
import { normalizeXtreamCatalog, xtreamCatalog } from "@/lib/xtream";
import { jellyfinCatalog, jfSession } from "@/lib/jellyfin";
import type { Catalog, Category, HistoryEntry, MediaItem, Source } from "@/lib/types";
import { errMsg } from "@/lib/utils";
import type { FitMode } from "@/lib/screenFit";
import { sourceIdentity, type BackupData } from "@/lib/backup";
import { adultLast, classifyContent, isParentalBlock, verifyParentalPin, type ParentalLimit } from "@/lib/parental";

interface Settings {
  omdbKey: string;
  theme: "dark" | "light";
  autoplayNext: boolean;
  /** Ajuste de pantalla del reproductor (se recuerda en cada equipo) */
  videoFit: FitMode;
  parentalEnabled: boolean;
  parentalPinHash: string;
  parentalMaxRating: ParentalLimit;
  blockAdultContent: boolean;
  blockUnratedContent: boolean;
}

interface PlayerState {
  item: MediaItem | null;
  /** Lista para zapping (canal anterior/siguiente) o episodios siguientes */
  queue: MediaItem[];
}

interface PendingPlay {
  item: MediaItem;
  queue: MediaItem[];
}

interface AppState {
  sources: Source[];
  activeSourceId: string | null;
  favorites: MediaItem[];
  history: HistoryEntry[];
  settings: Settings;

  // No persistido
  catalog: Catalog | null;
  catalogStatus: "idle" | "loading" | "ready" | "error" | "auth";
  catalogError?: string;
  player: PlayerState;
  pendingPlay: PendingPlay | null;
  /** "Mis grupos" de Magis: grupos propios y a qué grupo va cada canal. */
  customGroups: { names: string[]; assign: Record<string, string> };

  createGroup: (name: string) => void;
  deleteGroup: (name: string) => void;
  assignGroup: (itemKey: string, name: string | null) => void;

  addSource: (s: Source, m3uText?: string) => Promise<void>;
  updateSource: (s: Source) => void;
  removeSource: (id: string) => Promise<void>;
  setActive: (id: string) => Promise<void>;
  loadCatalog: (force?: boolean) => Promise<void>;

  toggleFavorite: (item: MediaItem) => void;
  isFavorite: (key: string) => boolean;
  recordHistory: (item: MediaItem, position?: number, duration?: number) => void;
  clearHistory: () => void;
  setSettings: (s: Partial<Settings>) => void;

  /** Copia de seguridad (cuentas, favoritos, grupos, ajustes) para restaurarla en otro equipo o tras reinstalar. */
  buildBackup: () => BackupData;
  /** Restaura una copia sin duplicar cuentas que ya existen. */
  importBackup: (data: BackupData) => Promise<{ added: number; existing: number; favorites: number }>;

  play: (item: MediaItem, queue?: MediaItem[]) => void;
  confirmParentalPlay: (pin: string) => Promise<boolean>;
  cancelParentalPlay: () => void;
  closePlayer: () => void;
  /** Ficha (sinopsis, temporadas y capítulos) abierta desde el reproductor (2.0.22). */
  detail: { item: MediaItem; season?: number } | null;
  openDetail: (item: MediaItem, season?: number) => void;
  closeDetail: () => void;
}

const CATALOG_TTL = 6 * 3600_000;
export const ALL_SOURCES = "__all";

interface LoadResult {
  catalog?: Catalog;
  status: "ok" | "auth" | "error";
  error?: string;
  warning?: string;
}

/** Carga una fuente con caché de 6 h; sin conexión usa la última copia (como Magis/Roku). */
async function loadOne(src: Source, force: boolean): Promise<LoadResult> {
  try {
    if (src.kind === "jellyfin" && !jfSession(src)) return { status: "auth" };
    if (!force) {
      const cached = await idbGet<Catalog>(`catalog:${src.id}`).catch(() => undefined);
      if (cached && Date.now() - cached.loadedAt < CATALOG_TTL) {
        const catalog = src.kind === "xtream" ? normalizeXtreamCatalog(cached) : cached;
        if (catalog !== cached) idbSet(`catalog:${src.id}`, catalog).catch(() => {});
        return { catalog, status: "ok" };
      }
    }
    let cat: Catalog;
    if (src.kind === "m3u") {
      const text = src.fromFile ? await idbGet<string>(`m3u:${src.id}`) : await getText(src.url!);
      if (!text || !text.includes("#EXTINF")) throw new Error("La lista no parece un M3U válido");
      cat = m3uToCatalog(src.id, text);
      if (src.epgUrl) cat.epgUrl = src.epgUrl;
    } else if (src.kind === "xtream") {
      cat = await xtreamCatalog(src);
    } else {
      cat = await jellyfinCatalog(src);
    }
    // Un catálogo vacío (error de red o tiempo agotado del panel) nunca pisa una copia buena en caché:
    // se lanza el error y el bloque catch devuelve la última copia con un aviso.
    if (!cat.live.length && !cat.movies.length && !cat.series.length) {
      const prev = await idbGet<Catalog>(`catalog:${src.id}`).catch(() => undefined);
      if (prev && (prev.live.length || prev.movies.length || prev.series.length)) {
        throw new Error("El servidor devolvió un catálogo vacío");
      }
    }
    idbSet(`catalog:${src.id}`, cat).catch(() => {});
    return { catalog: cat, status: "ok" };
  } catch (e) {
    if (errMsg(e) === "JF_AUTH") return { status: "auth" };
    const stale = await idbGet<Catalog>(`catalog:${src.id}`).catch(() => undefined);
    if (stale) {
      const catalog = src.kind === "xtream" ? normalizeXtreamCatalog(stale) : stale;
      if (catalog !== stale) idbSet(`catalog:${src.id}`, catalog).catch(() => {});
      return { catalog, status: "ok", warning: `Sin conexión con ${src.name}: mostrando la copia del ${new Date(stale.loadedAt).toLocaleString()}` };
    }
    return { status: "error", error: errMsg(e) };
  }
}

/** Junta varios catálogos; las categorías con el mismo nombre se unen (p. ej. "Deportes" de dos proveedores). */
function mergeCatalogs(cats: Catalog[]): Catalog {
  const categories = new Map<string, Category>();
  const remap = (c: Catalog, items: MediaItem[]) =>
    items.map((i) => {
      const cat = c.categories.find((x) => x.id === i.group);
      const name = cat?.name ?? i.group?.split(":").slice(1).join(":") ?? "General";
      const id = `${i.type === "episode" ? "series" : i.type}:${name}`;
      if (!categories.has(id)) categories.set(id, { id, name, type: (i.type === "episode" ? "series" : i.type) as Category["type"] });
      return { ...i, group: id };
    });
  const out: Catalog = { sourceId: ALL_SOURCES, loadedAt: Date.now(), categories: [], live: [], movies: [], series: [], episodesBySeries: {}, epgUrls: [] };
  for (const c of cats) {
    out.live.push(...remap(c, c.live));
    out.movies.push(...remap(c, c.movies));
    out.series.push(...remap(c, c.series));
    Object.assign(out.episodesBySeries!, c.episodesBySeries ?? {});
    for (const u of [c.epgUrl, ...(c.epgUrls ?? [])]) if (u && !out.epgUrls!.includes(u)) out.epgUrls!.push(u);
  }
  out.categories = [...categories.values()];
  const categoryName = new Map(out.categories.map((category) => [category.id, category.name]));
  out.live = adultLast(out.live, (item) => categoryName.get(item.group ?? ""));
  out.movies = adultLast(out.movies, (item) => categoryName.get(item.group ?? ""));
  out.series = adultLast(out.series, (item) => categoryName.get(item.group ?? ""));
  return out;
}

/** ¿Pertenece el elemento a la fuente (o a "Todas las fuentes")? */
export const inScope = (activeId: string | null, sourceId: string) => activeId === ALL_SOURCES || activeId === sourceId;

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      sources: [],
      activeSourceId: null,
      favorites: [],
      history: [],
      settings: {
        omdbKey: "", theme: "dark", autoplayNext: true, videoFit: "auto",
        parentalEnabled: false, parentalPinHash: "", parentalMaxRating: "PG-13", blockAdultContent: true, blockUnratedContent: false,
      },
      catalog: null,
      catalogStatus: "idle",
      player: { item: null, queue: [] },
      detail: null,
      pendingPlay: null,
      customGroups: { names: [], assign: {} },

      addSource: async (s, m3uText) => {
        if (m3uText) await idbSet(`m3u:${s.id}`, m3uText);
        set((st) => ({ sources: [...st.sources, s], activeSourceId: s.id, catalog: null }));
        await get().loadCatalog(true);
      },

      updateSource: (s) => set((st) => ({ sources: st.sources.map((x) => (x.id === s.id ? s : x)) })),

      removeSource: async (id) => {
        await idbDel(`m3u:${id}`).catch(() => {});
        await idbDel(`catalog:${id}`).catch(() => {});
        set((st) => {
          const sources = st.sources.filter((s) => s.id !== id);
          const activeSourceId =
            st.activeSourceId === id || (st.activeSourceId === ALL_SOURCES && sources.length < 2) ? (sources[0]?.id ?? null) : st.activeSourceId;
          return {
            sources,
            activeSourceId,
            favorites: st.favorites.filter((f) => f.sourceId !== id),
            history: st.history.filter((h) => h.item.sourceId !== id),
            catalog: st.catalog?.sourceId === id || st.catalog?.sourceId === ALL_SOURCES ? null : st.catalog,
          };
        });
        if (get().activeSourceId && !get().catalog) await get().loadCatalog();
      },

      setActive: async (id) => {
        set({ activeSourceId: id, catalog: null, catalogStatus: "idle" });
        await get().loadCatalog();
      },

      loadCatalog: async (force = false): Promise<void> => {
        const activeId = get().activeSourceId;
        const all = activeId === ALL_SOURCES;
        const targets = all ? get().sources : get().sources.filter((s) => s.id === activeId);
        if (!targets.length) return void set({ catalog: null, catalogStatus: "idle" });
        set({ catalogStatus: "loading", catalogError: undefined });

        const results = await Promise.all(targets.map((src) => loadOne(src, force).then((r) => ({ src, ...r }))));
        if (get().activeSourceId !== activeId) return;

        if (!all) {
          const r = results[0];
          if (r.status === "auth") return void set({ catalogStatus: "auth" });
          if (!r.catalog) return void set({ catalogStatus: "error", catalogError: r.error });
          return void set({ catalog: r.catalog, catalogStatus: "ready", catalogError: r.warning });
        }

        // "Todas las fuentes": como en Magis, se juntan todas en un solo catálogo.
        const ok = results.filter((r) => r.catalog);
        const failed = results.filter((r) => !r.catalog).map((r) => `${r.src.name}${r.status === "auth" ? " (inicia sesión)" : ""}`);
        if (!ok.length) return void set({ catalogStatus: "error", catalogError: `No se pudo cargar ninguna fuente: ${failed.join(", ")}` });
        set({
          catalog: mergeCatalogs(ok.map((r) => r.catalog!)),
          catalogStatus: "ready",
          catalogError: failed.length ? `No se cargó: ${failed.join(", ")}` : undefined,
        });
      },

      createGroup: (name) =>
        set((st) => {
          const n = name.trim();
          if (!n || st.customGroups.names.some((g) => g.toLowerCase() === n.toLowerCase())) return {};
          return { customGroups: { ...st.customGroups, names: [...st.customGroups.names, n] } };
        }),
      deleteGroup: (name) =>
        set((st) => ({
          customGroups: {
            names: st.customGroups.names.filter((g) => g !== name),
            assign: Object.fromEntries(Object.entries(st.customGroups.assign).filter(([, g]) => g !== name)),
          },
        })),
      assignGroup: (itemKey, name) =>
        set((st) => {
          const assign = { ...st.customGroups.assign };
          if (name) assign[itemKey] = name;
          else delete assign[itemKey];
          return { customGroups: { ...st.customGroups, assign } };
        }),

      toggleFavorite: (item) =>
        set((st) => ({
          favorites: st.favorites.some((f) => f.key === item.key)
            ? st.favorites.filter((f) => f.key !== item.key)
            : [item, ...st.favorites],
        })),
      isFavorite: (key) => get().favorites.some((f) => f.key === key),

      recordHistory: (item, position, duration) =>
        set((st) => {
          // 2.0.26: al empezar a reproducir se llama sin posición; antes eso borraba el minuto
          // guardado justo antes de que el reproductor lo leyera, y todo volvía al principio.
          const prev = st.history.find((h) => h.item.key === item.key);
          const keep = position === undefined && item.type !== "live" && prev;
          return {
            history: [
              { item, at: Date.now(), position: keep ? prev.position : position, duration: keep ? prev.duration : duration },
              ...st.history.filter((h) => h.item.key !== item.key),
            ].slice(0, 60),
          };
        }),
      clearHistory: () => set({ history: [] }),

      setSettings: (s) => set((st) => ({ settings: { ...st.settings, ...s } })),

      buildBackup: () => {
        const st = get();
        return {
          v: 1,
          createdAt: Date.now(),
          // Las listas cargadas desde un archivo no viajan (no tienen URL); el resto sí.
          sources: st.sources.filter((s) => !(s.kind === "m3u" && s.fromFile)).map((s) => (s.kind === "jellyfin" ? { ...s, token: undefined, userId: undefined } : s)),
          favorites: st.favorites,
          customGroups: st.customGroups,
          settings: { omdbKey: st.settings.omdbKey, theme: st.settings.theme, autoplayNext: st.settings.autoplayNext },
        };
      },

      importBackup: async (data) => {
        const st = get();
        const byIdentity = new Map(st.sources.map((s) => [sourceIdentity(s), s]));
        const usedIds = new Set(st.sources.map((s) => s.id));
        const idMap = new Map<string, string>(); // id en la copia → id en este equipo
        const added: Source[] = [];
        let existing = 0;
        for (const s of data.sources) {
          const same = byIdentity.get(sourceIdentity(s));
          if (same) {
            idMap.set(s.id, same.id);
            existing++;
            continue;
          }
          let id = s.id;
          while (usedIds.has(id)) id = `${s.id}${Math.random().toString(36).slice(2, 5)}`;
          usedIds.add(id);
          idMap.set(s.id, id);
          const ns = { ...s, id } as Source;
          added.push(ns);
          byIdentity.set(sourceIdentity(ns), ns);
        }
        const remapKey = (k: string) => {
          const i = k.indexOf(":");
          const nid = i > 0 ? idMap.get(k.slice(0, i)) : undefined;
          return nid ? nid + k.slice(i) : k;
        };
        const favKeys = new Set(st.favorites.map((f) => f.key));
        const newFavs = data.favorites
          .filter((f) => idMap.has(f.sourceId))
          .map((f) => ({ ...f, sourceId: idMap.get(f.sourceId)!, key: remapKey(f.key) }))
          .filter((f) => !favKeys.has(f.key));
        const groups = data.customGroups;
        set((cur) => ({
          sources: [...cur.sources, ...added],
          activeSourceId: cur.activeSourceId ?? added[0]?.id ?? cur.sources[0]?.id ?? null,
          favorites: [...cur.favorites, ...newFavs],
          customGroups: groups
            ? {
                names: [...new Set([...cur.customGroups.names, ...groups.names])],
                assign: { ...Object.fromEntries(Object.entries(groups.assign).map(([k, v]) => [remapKey(k), v])), ...cur.customGroups.assign },
              }
            : cur.customGroups,
          settings: {
            ...cur.settings,
            omdbKey: cur.settings.omdbKey || data.settings?.omdbKey || "",
          },
          catalog: added.length && cur.activeSourceId === ALL_SOURCES ? null : cur.catalog,
        }));
        if (added.length && !get().catalog) await get().loadCatalog(true);
        return { added: added.length, existing, favorites: newFavs.length };
      },

      play: (item, queue = []) => {
        const settings = get().settings;
        const group = get().catalog?.categories.find((category) => category.id === item.group)?.name;
        const ratedItem = item.contentRating ? item : { ...item, contentRating: classifyContent(item.title, group, item.group) };
        if (settings.parentalPinHash && isParentalBlock(ratedItem, settings)) {
          set({ pendingPlay: { item: ratedItem, queue } });
          return;
        }
        set({ player: { item, queue } });
        get().recordHistory(item);
      },
      confirmParentalPlay: async (pin) => {
        const pending = get().pendingPlay;
        const hash = get().settings.parentalPinHash;
        if (!pending || !hash) return false;
        let valid = false;
        try {
          valid = await verifyParentalPin(pin, hash);
        } catch {
          return false;
        }
        if (!valid || get().pendingPlay?.item.key !== pending.item.key) return false;
        set({ pendingPlay: null, player: { item: pending.item, queue: pending.queue } });
        get().recordHistory(pending.item);
        return true;
      },
      cancelParentalPlay: () => set({ pendingPlay: null }),
      closePlayer: () => set({ player: { item: null, queue: [] } }),
      openDetail: (item, season) => set({ detail: { item, season } }),
      closeDetail: () => set({ detail: null }),
    }),
    {
      name: "titan-tv",
      // Keep the storage key "titan-tv" stable across upgrades. This migration keeps
      // source objects intact, including Xtream usernames/passwords and source IDs.
      version: 3,
      migrate: (persisted) => {
        const old = (persisted ?? {}) as Partial<AppState>;
        return {
          ...old,
          sources: Array.isArray(old.sources) ? old.sources : [],
          activeSourceId: old.activeSourceId ?? null,
          favorites: Array.isArray(old.favorites) ? old.favorites : [],
          history: Array.isArray(old.history) ? old.history : [],
          settings: {
            omdbKey: old.settings?.omdbKey ?? "",
            theme: old.settings?.theme ?? "dark",
            autoplayNext: old.settings?.autoplayNext ?? true,
            videoFit: old.settings?.videoFit ?? "auto",
            parentalEnabled: old.settings?.parentalEnabled ?? false,
            parentalPinHash: old.settings?.parentalPinHash ?? "",
            parentalMaxRating: old.settings?.parentalMaxRating ?? "PG-13",
            blockAdultContent: old.settings?.blockAdultContent ?? true,
            blockUnratedContent: old.settings?.blockUnratedContent ?? false,
          },
          customGroups: {
            names: old.customGroups?.names ?? [],
            assign: old.customGroups?.assign ?? {},
          },
        } as AppState;
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, settings: { ...current.settings, ...(p.settings ?? {}) } };
      },
      partialize: (s) => ({
        sources: s.sources,
        activeSourceId: s.activeSourceId,
        favorites: s.favorites,
        history: s.history,
        settings: s.settings,
        customGroups: s.customGroups,
      }),
    },
  ),
);
