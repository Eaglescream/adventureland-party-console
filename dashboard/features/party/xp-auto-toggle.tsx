"use client";
import { useCallback, useEffect, useState } from "react";

type Row = { t: string; evt: string; to?: string; from?: string; why?: string; id?: string; to_xph?: number; idle_s?: number };
type Status = { enabled: boolean; allowRisky: boolean; running: boolean; recent: Row[] };

/** Schalter "XP optimized": ein Dienst der Konsole waehlt automatisch das Ziel mit der besten XP/h und holt die Gruppe zurueck, wenn sie leerlaeuft. */
export function XpAutoToggle() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const r = await fetch("/eagle/xp-auto"); if (r.ok) setStatus(await r.json()); } catch { /* Dienst nicht verfuegbar */ }
  }, []);
  useEffect(() => { void load(); const id = setInterval(load, 15000); return () => clearInterval(id); }, [load]);
  async function set(patch: Partial<Pick<Status, "enabled" | "allowRisky">>) {
    setBusy(true);
    try { const r = await fetch("/eagle/xp-auto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }); if (r.ok) setStatus(await r.json()); }
    finally { setBusy(false); }
  }
  if (!status) return null;
  const last = [...status.recent].reverse().find(r => ["switch", "applied", "relocate", "stay", "hold", "skip"].includes(r.evt));
  const text = !last ? "" : last.evt === "applied" ? `moved to ${last.to}` : last.evt === "switch" ? `switching to ${last.to} (${last.to_xph}M/h)` : last.evt === "relocate" ? `back to ${last.id} (idle ${last.idle_s ?? "?"}s)` : last.evt === "stay" ? "staying on the current target" : last.evt === "skip" ? `waiting: ${last.why ?? ""}` : "cooling down";
  return (
    <div className="mb-2 rounded border border-emerald-700/70 bg-black/30 p-2 text-xs">
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" className="size-4 accent-emerald-500" checked={status.enabled} disabled={busy} onChange={e => void set({ enabled: e.target.checked })} />
        <span className="font-mono uppercase text-emerald-300">XP optimized (auto)</span>
        <span className={status.running ? "ml-auto text-emerald-400" : "ml-auto text-emerald-100/45"}>{status.running ? "running" : "off"}</span>
      </label>
      {status.enabled && (
        <label className="mt-1 flex cursor-pointer items-center gap-2 text-emerald-100/70">
          <input type="checkbox" className="size-3.5 accent-amber-500" checked={status.allowRisky} disabled={busy} onChange={e => void set({ allowRisky: e.target.checked })} />
          also allow risky targets
        </label>
      )}
      {text && <p className="mt-1 text-emerald-100/60">{text}</p>}
    </div>
  );
}
