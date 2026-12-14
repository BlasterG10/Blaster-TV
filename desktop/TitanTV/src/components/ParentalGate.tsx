import { useEffect, useRef, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { contentRating } from "@/lib/parental";
import { useApp } from "@/stores/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ParentalGate() {
  const pending = useApp((s) => s.pendingPlay);
  const confirm = useApp((s) => s.confirmParentalPlay);
  const cancel = useApp((s) => s.cancelParentalPlay);
  const input = useRef<HTMLInputElement>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!pending) return;
    setPin("");
    setError("");
    requestAnimationFrame(() => input.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Back" || event.key === "Backspace" && event.target === document.body || event.key === "GoBack") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending, cancel]);

  if (!pending) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setChecking(true);
    setError("");
    const ok = await confirm(pin);
    setChecking(false);
    if (!ok) {
      setError("PIN incorrecto. Inténtalo otra vez.");
      setPin("");
      input.current?.focus();
    }
  };

  const rating = contentRating(pending.item);

  return (
    <div data-nav-layer className="fixed inset-0 z-[70] grid place-items-center bg-black/80 p-5 backdrop-blur-sm" onClick={cancel}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-card p-6 text-center shadow-2xl">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary/15 text-primary"><LockKeyhole className="size-7" /></span>
        <div>
          <h2 className="text-xl font-bold">Control parental</h2>
          <p className="mt-2 text-sm text-muted-foreground">{pending.item.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">Clasificación detectada: {rating}. Introduce el PIN para continuar.</p>
        </div>
        <Input ref={input} type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="PIN de 4 a 8 dígitos" aria-label="PIN parental" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={cancel}>Atrás</Button>
          <Button type="submit" className="flex-1" disabled={checking || pin.length < 4}>{checking ? "Comprobando…" : "Desbloquear"}</Button>
        </div>
      </form>
    </div>
  );
}
