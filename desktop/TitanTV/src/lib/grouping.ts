// Modos de agrupación de Magis (MainWindow.GetGroupSelector): País, Categoría, Servidor y Mis grupos.
import type { Catalog, MediaItem, Source } from "./types";
import { UNKNOWN_COUNTRY } from "./classify";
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

/** Grupos con su número de elementos, en el orden en que aparecen (orden del proveedor) o alfabético. */
export function countGroups(items: MediaItem[], groupOf: (i: MediaItem) => string, alphabetical: boolean, extra: string[] = []) {
  const counts = new Map<string, number>();
  for (const g of extra) counts.set(g, 0);
  for (const i of items) {
    const g = groupOf(i);
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const list = [...counts.entries()].map(([name, count]) => ({ id: name, name, count }));
  list.sort((a, b) => Number(isAdultLabel(a.name)) - Number(isAdultLabel(b.name)) || (alphabetical ? a.name.localeCompare(b.name, "es") : 0));
  return list;
}
