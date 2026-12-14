import { create } from "zustand";
import { checkForUpdate, CHECK_EVERY_MS, openFallback, runUpdate, type UpdateEvent, type UpdateInfo } from "@/lib/updater";

// Estado en memoria (no se persiste: no toca la clave Zustand "titan-tv").
interface UpdateState {
  info: UpdateInfo | null;
  phase: "idle" | "available" | "downloading" | "installing" | "confirm" | "permission" | "error";
  done: number;
  total: number;
  error?: string;
  check: () => Promise<void>;
  start: () => Promise<void>;
  fallback: () => void;
}

let timer = 0;

export const useUpdate = create<UpdateState>((set, get) => ({
  info: null,
  phase: "idle",
  done: 0,
  total: 0,
  check: async () => {
    const { phase } = get();
    if (phase === "downloading" || phase === "installing" || phase === "confirm") return;
    const info = await checkForUpdate().catch(() => null);
    if (info) set({ info, phase: phase === "error" || phase === "permission" ? phase : "available" });
  },
  start: async () => {
    const info = get().info;
    const phase = get().phase;
    if (!info || phase === "downloading" || phase === "installing") return;
    set({ phase: "downloading", done: 0, total: info.assetSize, error: undefined });
    const on = (e: UpdateEvent) => {
      if (e.state === "downloading") set({ phase: "downloading", done: e.done, total: e.total });
      else if (e.state === "error") set({ phase: "error", error: e.message });
      else set({ phase: e.state });
    };
    try {
      await runUpdate(info, on);
    } catch (e) {
      set({ phase: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },
  fallback: () => {
    const info = get().info;
    if (info) void openFallback(info);
  },
}));

/** Primera comprobación unos segundos después de arrancar y luego cada 6 h. */
export function startUpdateChecks() {
  window.clearTimeout(timer);
  const tick = () => {
    void useUpdate.getState().check();
    timer = window.setTimeout(tick, CHECK_EVERY_MS);
  };
  timer = window.setTimeout(tick, 8000);
  return () => window.clearTimeout(timer);
}
