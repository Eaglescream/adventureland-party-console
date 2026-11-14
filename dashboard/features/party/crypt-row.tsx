"use client";
import { Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { dungeonButton } from "./dungeon-settings";
import { fetchCrypt, type CryptRating, type CryptView } from "./crypt-model";

const dot: Record<CryptRating, string> = { green: "bg-emerald-400", yellow: "bg-amber-400", red: "bg-rose-500" };
const word: Record<CryptRating, string> = { green: "safe", yellow: "tight", red: "deadly" };

/** The Crypt als Dungeon-Eintrag: Schalter, Key-Zaehler, Einstellungen mit Mob-Liste und Sicherheitsampel. */
export function CryptRow() {
  const [view, setView] = useState<CryptView | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const send = useCallback(async (body?: Record<string, unknown>) => {
    try { setView(await fetchCrypt(body)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void send(); const timer = setInterval(() => void send(), 3000); return () => clearInterval(timer); }, [send]);
  const settings = view?.settings;
  const update = (patch: Record<string, unknown>) => void send({ settings: patch });
  function toggleMob(id: string, on: boolean) {
    if (!settings) return;
    const mob = view?.mobs.find((m) => m.id === id);
    if (on && mob?.assessment?.rating === "red" && !confirm(`${mob.name} is rated deadly for the current party:\n${mob.assessment.reason}\n\nSelect it anyway? The automation still refuses to start while a deadly mob is selected.`)) return;
    update({ mobs: on ? [...settings.mobs, id] : settings.mobs.filter((m) => m !== id) });
  }
  return (
    <div className="flex items-center gap-2 border-b border-slate-600 py-2">
      <label className="flex items-center gap-2">
        <input type="checkbox" className="accent-emerald-500" checked={!!settings?.enabled} disabled={!view}
          onChange={(e) => update({ enabled: e.target.checked })} aria-label="Run The Crypt automatically" />
        <span>The Crypt — {view ? `Keys: ${view.keys.total}` : "…"}</span>
      </label>
      <span className="truncate text-xs text-slate-300" title={view?.run.message}>{view?.run.message}</span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger aria-label="The Crypt settings" className={dungeonButton + " ml-auto"}><Settings className="size-4" /></DialogTrigger>
        <DialogContent showCloseButton={false} className="max-h-[85vh] overflow-auto border-slate-500 bg-[#101c1a] text-emerald-50 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>The Crypt</DialogTitle>
            <DialogDescription className="text-slate-300">Instance behind the Bat Cave door. One Crypt Key is used per run.</DialogDescription>
          </DialogHeader>
          {view && settings && <>
            <p>Keys: <b>{view.keys.total}</b> on characters{Object.keys(view.keys.holders).length ? ` (${Object.entries(view.keys.holders).map(([n, q]) => `${n} ${q}`).join(", ")})` : ""}, {view.keys.bank} in the bank.
              Runs this session: {view.run.runsDone}/{settings.maxRuns}.</p>
            <p className="text-sm text-slate-300">Status: {view.run.message}</p>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2">Runs per batch
                <input type="number" min={1} max={50} className="w-16 rounded border border-slate-500 bg-slate-950 px-2 py-1" value={settings.maxRuns}
                  onChange={(e) => update({ maxRuns: Number(e.target.value) })} /></label>
              <label className="flex items-center gap-2">Retreat below HP %
                <input type="number" min={20} max={90} className="w-16 rounded border border-slate-500 bg-slate-950 px-2 py-1" value={settings.minHpPercent}
                  onChange={(e) => update({ minHpPercent: Number(e.target.value) })} /></label>
              <label className="flex items-center gap-2"><input type="checkbox" className="accent-emerald-500" checked={settings.scout} onChange={(e) => update({ scout: e.target.checked })} />Scout only (walk in, look, leave)</label>
              <button className={dungeonButton} onClick={() => void send({ resetRuns: true })}>Reset run counter</button>
            </div>
            <p className="text-sm text-slate-300">Mobs to kill. The rating uses the party's live stats (damage per second against what the tank and healer can take), not a fixed list.</p>
            <ul className="space-y-1">
              {view.mobs.map((mob) => {
                const rating = mob.assessment?.rating ?? "red";
                return (
                  <li key={mob.id} className="flex items-start gap-2 rounded border border-slate-700 px-2 py-1 text-sm">
                    <input type="checkbox" className="mt-1 accent-emerald-500" checked={settings.mobs.includes(mob.id)} onChange={(e) => toggleMob(mob.id, e.target.checked)} aria-label={`Kill ${mob.name}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`inline-block size-2.5 rounded-full ${dot[rating]}`} />
                        <b>{mob.name}</b><span className="text-slate-400">{mob.id}{mob.count > 1 ? ` ×${mob.count}` : ""}{mob.roams ? " · roams" : ""}</span>
                        <span className="ml-auto text-xs uppercase">{word[rating]}</span>
                      </div>
                      <div className="text-xs text-slate-300">{mob.hp.toLocaleString()} HP · {mob.attack} {mob.damage} ×{mob.frequency}/s · drops {mob.drops}</div>
                      <div className="text-xs text-slate-400">{mob.assessment?.reason}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {!view.selectedSafe && settings.enabled && <p className="text-amber-200">A selected mob is rated deadly, so no run will start until the party is stronger or the selection changes.</p>}
          </>}
          {error && <p role="alert" className="text-rose-200">{error}</p>}
          <DialogClose className={dungeonButton}>Close</DialogClose>
        </DialogContent>
      </Dialog>
    </div>
  );
}
