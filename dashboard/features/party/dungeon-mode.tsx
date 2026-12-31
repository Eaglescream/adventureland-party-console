"use client";
import { useSyncExternalStore } from "react";
import { fetchCrypt, type CryptView } from "./crypt-model";
import { CryptRow } from "./crypt-row";
import { gearOff } from "./gear-farm-store";
import { tracktrixOff } from "./tracktrix-mode";
import type { FarmingPolicy } from "./farming-policy";
import type { MonsterChoice } from "./monster-choice";

// Gemeinsamer Stand fuer Modus-Knopf und Panel.
let view: CryptView | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
const publish = (next: CryptView) => { view = next; subs.forEach((f) => f()); };
export async function patchDungeons(settings?: Record<string, unknown>): Promise<void> {
  try { publish(await fetchCrypt(settings ? { settings } : undefined)); } catch { /* naechster Abruf */ }
}
/** Anderen Farming-Modus gewaehlt: Dungeons ist ein eigener Modus und wird ausgeschaltet. */
export function dungeonsOff(): void { if (view?.settings.enabled) void patchDungeons({ enabled: false }); }
function subscribe(fn: () => void) {
  subs.add(fn);
  if (subs.size === 1) { void patchDungeons(); timer = setInterval(() => void patchDungeons(), 15000); }
  return () => { subs.delete(fn); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
}
export function useDungeons(): CryptView | null { return useSyncExternalStore(subscribe, () => view, () => null); }

export function DungeonModeButton({ policy, onSelect }: { policy: FarmingPolicy; onSelect: (mode: FarmingPolicy) => void }) {
  const current = useDungeons();
  if (!current) return null;
  const on = current.settings.enabled;
  return (
    <button type="button" aria-pressed={on}
      title="Dungeons: runs The Crypt while keys last, then farms your fallback. Events and Cave of Many Dreams keep priority."
      onClick={() => { if (on) { void patchDungeons({ enabled: false }); return; } gearOff(); tracktrixOff(); if (policy === "hunt") onSelect("auto"); void patchDungeons({ enabled: true }); }}
      className={`rounded border px-2.5 py-1 font-mono text-[10px] uppercase transition-colors border-rose-600 bg-rose-950 text-rose-100 hover:bg-rose-900 ${on ? "ring-2 ring-white/70" : "opacity-80"}`}>
      Dungeons{on ? " · on" : ""}
    </button>
  );
}

const field = "rounded border border-slate-500 bg-slate-950 px-2 py-1 text-emerald-50";
export function DungeonModePanel({ catalog }: { catalog: MonsterChoice[] }) {
  const current = useDungeons();
  if (!current?.settings.enabled) return null;
  const { settings, run } = current;
  return (
    <div className="mt-2 rounded border border-rose-800/70 bg-[#07110f] p-2 text-xs text-emerald-100/80">
      <p className="font-mono text-[10px] uppercase text-rose-300">Dungeons · on</p>
      <CryptRow />
      <p className="mt-1 text-rose-100">{run.message}</p>
      <label className="mt-2 flex flex-wrap items-center gap-2">Fallback farm when no run is possible
        <select className={field} value={settings.fallback} onChange={(e) => void patchDungeons({ fallback: e.target.value })}>
          <option value="none">stay where you are</option>
          <option value="gear">Gear farm</option>
          <option value="hunt">Monster hunt</option>
          <option value="monster">one monster</option>
        </select>
        {(settings.fallback === "monster" || settings.fallback === "hunt") && (
          <select className={field} aria-label={settings.fallback === "hunt" ? "Hunt backup monster" : "Fallback monster"} value={settings.fallbackMonster} onChange={(e) => void patchDungeons({ fallbackMonster: e.target.value })}>
            <option value="">{settings.fallback === "hunt" ? "backup: Bat" : "choose…"}</option>
            {[...catalog].sort((a, b) => a.name.localeCompare(b.name)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
      </label>
      <p className="mt-1 text-emerald-100/45">Keys in the bank are fetched by the merchant. Events and Cave of Many Dreams always go first.</p>
    </div>
  );
}
