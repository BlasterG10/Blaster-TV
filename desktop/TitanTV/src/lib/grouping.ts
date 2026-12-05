// Modos de agrupación de Magis (MainWindow.GetGroupSelector): País, Categoría, Servidor y Mis grupos.
import type { Catalog, MediaItem, Source } from "./types";
import { resolveCountry, UNKNOWN_COUNTRY } from "./classify";
import { isAdultLabel } from "./parental";

export type GroupMode = "category" | "country" | "server" | "mine";

export const GROUP_MODES: Array<{ id: GroupMode; label: string }> = [
  { id: "category", label: "Categoría" },
  { id: "country", label: "País" },
  { id: "server", label: "Servidor" },
  { id: "mine", label: "Mis grupos" },
];

export const UNASSIGNED = "Sin asignar";

export function makeGrouper(mode: GroupMode, catalog: Catalog, sources: Source[], assign: Record<string, string>) {
  const catNames = new Map(catalog.categories.map((c) => [c.id, c.name]));
  const srcNames = new Map(sources.map((s) => [s.id, s.name]));
  return (i: MediaItem): string => {
    switch (mode) {
      case "country":
        return i.country || UNKNOWN_COUNTRY;
      case "server":
        return srcNames.get(i.sourceId) ?? "Fuente";
      case "mine":
        return assign[i.key] ?? UNASSIGNED;
      default:
        return catNames.get(i.group ?? "") ?? i.group?.split(":").slice(1).join(":") ?? "General";
    }
  };
}

/** Grupos en una secuencia estable: países, favoritos y 24/7 primero; adultos y marcas X al final. */
export function countGroups(items: MediaItem[], groupOf: (i: MediaItem) => string, _alphabetical: boolean, extra: string[] = []) {
  const counts = new Map<string, number>();
  for (const g of extra) counts.set(g, 0);
  for (const i of items) {
    const g = groupOf(i);
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const list = [...counts.entries()].map(([name, count]) => ({ id: name, name, count }));
  const priority = (name: string) => {
    if (isAdultLabel(name) || /❌|✖️?|✗|☒/.test(name)) return 4;
    if (resolveCountry(name) !== UNKNOWN_COUNTRY) return 0;
    if (/⭐|🌟|★|☆|\bfav(?:oritos?)?\b/i.test(name)) return 1;
    if (/24\s*[/|-]\s*7|24\s*h(?:oras)?\b/i.test(name)) return 2;
    return 3;
  };
  list.sort((a, b) => {
    const rank = priority(a.name) - priority(b.name);
    if (rank) return rank;
    if (priority(a.name) === 0) {
      const country = resolveCountry(a.name).localeCompare(resolveCountry(b.name), "es");
      if (country) return country;
    }
    return a.name.localeCompare(b.name, "es", { sensitivity: "base", numeric: true });
  });
  return list;
}
