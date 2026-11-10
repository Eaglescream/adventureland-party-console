"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { fetchBlocked, type BlockedMob } from "./gear-planner-model";

/** Gesperrte Monster des Gear-Planers (Tode beim Farmen, Sperrliste). Eintraege lassen sich von Hand loeschen, z. B. wenn die Gruppe stark genug geworden ist. */
export function GearBlockedMobs({ open }: { open: boolean }) {
  const [list, setList] = useState<BlockedMob[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async (unblock?: string) => {
    try { setList(await fetchBlocked(unblock)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { if (open) void load(); }, [open, load]);
  async function remove(mob: BlockedMob) {
    if (!confirm(`Unblock ${mob.name}? The gear planner may send the party there again.`)) return;
    setBusy(mob.id); await load(mob.id); setBusy("");
  }
  return (
    <div className="mt-4 rounded border border-emerald-800 bg-black/30 p-2">
      <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">Blocked mobs</p>
      <p className="mb-2 text-[11px] text-emerald-100/50">The planner will not farm these. Delete an entry to allow the spot again, e.g. after your gear got stronger.</p>
      {error && <p className="text-xs text-rose-300">{error}</p>}
      {list && !list.length && <p className="text-xs text-emerald-100/50">No blocked mobs.</p>}
      <ul className="space-y-1">
        {(list || []).map((mob) => (
          <li key={mob.id} className="flex items-center gap-2 rounded border border-emerald-900 px-2 py-1 text-xs">
            <span className="font-semibold">{mob.name}<span className="ml-1 font-normal text-emerald-100/40">{mob.id}</span></span>
            <span className={mob.reason === "danger" ? "text-rose-300" : "text-amber-300"}>{mob.detail}</span>
            {mob.until ? <span className="text-emerald-100/50">until {new Date(mob.until).toLocaleString()}</span> : null}
            <Button size="sm" variant="outline" className="ml-auto" disabled={busy === mob.id} onClick={() => void remove(mob)}>Delete</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
