import { create } from "zustand";
import { loadEpg, type EpgIndex } from "@/lib/epg";
import { errMsg } from "@/lib/utils";

interface EpgState {
  url?: string;
  index: EpgIndex | null;
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  ensure: (urls: Array<string | undefined>) => Promise<void>;
}

export const useEpg = create<EpgState>((set, get) => ({
  index: null,
  status: "idle",
  ensure: async (urls) => {
    const list = [...new Set(urls.filter((u): u is string => !!u))];
    if (!list.length) return;
    const url = list.join("|");
    if (get().url === url && (get().status === "ready" || get().status === "loading")) return;
    set({ url, status: "loading", index: null, error: undefined });
    const results = await Promise.allSettled(list.map((u) => loadEpg(u)));
    if (get().url !== url) return;
    const index: EpgIndex = new Map();
    for (const r of results) if (r.status === "fulfilled") for (const [k, v] of r.value) index.set(k, v);
    const firstErr = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (!index.size && firstErr) set({ status: "error", error: errMsg(firstErr.reason) });
    else set({ index, status: "ready" });
  },
}));
