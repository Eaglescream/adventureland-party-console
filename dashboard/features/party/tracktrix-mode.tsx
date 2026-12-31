"use client";
import { useSyncExternalStore } from "react";
import { gearOff } from "./gear-farm-store";
import { dungeonsOff } from "./dungeon-mode";
import type { FarmingPolicy } from "./farming-policy";

type Step = { monsterId: string; name: string; score: number; next: number; stat: string; amount: number; hours: number };
type View = { enabled: boolean; message: string; current: Step | null; next: Step[]; open: number; done: number; rare: { monsterId: string; name: string; stat: string; amount: number; need: number }[]; risky: string[]; slow: string[] };

// Gemeinsamer Stand fuer Modus-Knopf und Panel.
let view: View | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
async function load(enabled?: boolean): Promise<void> {
  try {
    const response = await fetch("/eagle/tracktrix", enabled === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
    if (!response.ok) return;
    view = (await response.json()) as View; subs.forEach((f) => f());
  } catch { /* naechster Abruf */ }
}
/** Anderen Farming-Modus gewaehlt: TrackTrix ist ein eigener Modus und wird ausgeschaltet. */
export function tracktrixOff(): void { if (view?.enabled) void load(false); }
function subscribe(fn: () => void) {
  subs.add(fn);
  if (subs.size === 1) { void load(); timer = setInterval(() => void load(), 10000); }
  return () => { subs.delete(fn); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
}
const useTracktrix = (): View | null => useSyncExternalStore(subscribe, () => view, () => null);

export function TracktrixModeButton({ policy, onSelect }: { policy: FarmingPolicy; onSelect: (mode: FarmingPolicy) => void }) {
  const current = useTracktrix();
  if (!current) return null;
  const on = current.enabled;
  return (
    <button type="button" aria-pressed={on}
      title="TrackTrix: hunts whatever fills the next Tracktrix reward fastest. Events and Cave of Many Dreams keep priority."
      onClick={() => { if (on) { void load(false); return; } gearOff(); dungeonsOff(); if (policy === "hunt") onSelect("auto"); void load(true); }}
      className={`rounded border px-2.5 py-1 font-mono text-[10px] uppercase transition-colors border-violet-600 bg-violet-950 text-violet-100 hover:bg-violet-900 ${on ? "ring-2 ring-white/70" : "opacity-80"}`}>
      TrackTrix{on ? " · on" : ""}
    </button>
  );
}

const num = (n: number) => Math.floor(n).toLocaleString("en-US");
const eta = (h: number) => (h < 1 ? `~${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `~${h.toFixed(1)} h` : `~${Math.round(h / 24)} d`);

export function TracktrixModePanel() {
  const current = useTracktrix();
  if (!current?.enabled) return null;
  const step = current.current;
  const skipped = [...current.risky, ...current.slow];
  return (
    <div className="mt-2 rounded border border-violet-800/70 bg-[#07110f] p-2 text-xs text-emerald-100/80">
      <p className="font-mono text-[10px] uppercase text-violet-300">TrackTrix · on</p>
      <p className="mt-1 text-violet-100">{current.message}</p>
      {step && <>
        <p className="mt-2 flex flex-wrap justify-between gap-2"><span>{step.name}: +{step.amount} {step.stat}</span><span>{num(step.score)} / {num(step.next)} · {eta(step.hours)}</span></p>
        <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={step.next} aria-valuenow={Math.floor(step.score)}>
          <div className="h-full bg-violet-500" style={{ width: `${Math.min(100, (step.score / step.next) * 100)}%` }} />
        </div>
      </>}
      {current.next.length > 0 && <ul className="mt-2 text-emerald-100/55">
        {current.next.map((s) => <li key={s.monsterId} className="flex justify-between gap-2"><span>then {s.name}: +{s.amount} {s.stat}</span><span>{eta(s.hours)}</span></li>)}
      </ul>}
      {current.rare.length > 0 && <p className="mt-2 text-amber-100/80" title={current.rare.map((r) => `${r.name}: ${num(r.need)} more for +${r.amount} ${r.stat}`).join("\n")}>
        Rare spawns on watch ({current.rare.length}): {current.rare.slice(0, 5).map((r) => r.name).join(", ")}{current.rare.length > 5 ? " …" : ""}
      </p>}
      <p className="mt-2 text-emerald-100/45" title={skipped.join(", ")}>{current.open} open · {current.done} complete · {skipped.length} skipped (too slow or too deadly)</p>
    </div>
  );
}
