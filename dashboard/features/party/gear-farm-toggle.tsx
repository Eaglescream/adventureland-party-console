"use client";
import { useCallback, useEffect, useState } from "react";
import { callGear } from "./gear-planner-model";

type Choice = { monsterId: string; mapId?: string; attack: number; hp: number; hours: number; reason: string; items: { item: string; qty: number; hours: number }[] };
type Farm = { enabled: boolean; dryRun: boolean; allowRisky: boolean; allowBuy: boolean; autoEquip: boolean; autoMerchant: boolean; maxHoursPerItem: number };
type MerchantStep = { kind: string; target: string; why: string };
type Payload = { merchant?: MerchantStep[]; farm: Farm; decision: { choice: Choice | null; candidates: Choice[]; skipped: string[] }; farmHours: number };

// Schalter Gear farm: waehlt das schwaechste Monster; im Trockenlauf wird nur angezeigt.
export function GearFarmToggle() {
  const [data, setData] = useState<Payload | null>(null);
  const [settings, setSettings] = useState<Farm | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      const plan = await callGear();
      setSettings((plan as unknown as { farm: Farm }).farm);
      if (plan.assignments.length) {
        const r = await fetch("/eagle/gear-needs");
        if (r.ok) setData((await r.json()) as Payload); else setProblem("needs: HTTP " + r.status);
      } else setData(null);
    } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void load(); const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);
  async function patch(change: Partial<Farm>) {
    setBusy(true);
    try { await callGear({ action: "farm", patch: change }); await load(); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  if (!settings) return null;
  const choice = data?.decision.choice;
  return (
    <div className="mb-2 rounded border border-lime-700/70 bg-black/30 p-2 text-xs">
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" className="size-4 accent-lime-500" checked={settings.enabled} disabled={busy} onChange={(e) => void patch({ enabled: e.target.checked })} />
        <span className="font-mono uppercase text-lime-300">Gear farm (missing parts)</span>
        <span className={`ml-auto ${settings.enabled ? "text-lime-400" : "text-emerald-100/45"}`}>{!settings.enabled ? "off" : settings.dryRun ? "dry run" : "live"}</span>
      </label>
      {settings.enabled && (
        <div className="mt-1 space-y-1 text-emerald-100/70">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-3.5 accent-lime-500" checked={settings.dryRun} disabled={busy} onChange={(e) => void patch({ dryRun: e.target.checked })} />
            dry run (show only, do not move the party)
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-3.5 accent-amber-500" checked={settings.allowRisky} disabled={busy} onChange={(e) => void patch({ allowRisky: e.target.checked })} />
            also allow dangerous targets
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-3.5 accent-lime-500" checked={settings.autoMerchant} disabled={busy} onChange={(e) => void patch({ autoMerchant: e.target.checked })} />
            merchant routine (fetch, upgrade, compound and hand over plan parts)
          </label>
          {data?.merchant && data.merchant.length > 0 && (
            <ul className="list-disc pl-5 text-emerald-100/60">
              {data.merchant.slice(0, 5).map((step, index) => <li key={index}>{settings.autoMerchant ? "" : "would: "}{step.why}</li>)}
            </ul>
          )}
          {!data && <p className="text-emerald-100/50">Assign a plan to a character in the Gear dialog first.</p>}
          {data && !choice && <p className="text-emerald-100/60">Nothing to farm right now ({data.decision.skipped.length} parts skipped: bought, too slow or no source).</p>}
          {choice && (
            <p className="text-lime-200">
              {settings.dryRun ? "Would farm" : "Farming"}: <b>{choice.monsterId}</b>{choice.mapId ? ` on ${choice.mapId}` : ""} for {choice.items.map((x) => `${x.qty}× ${x.item}`).join(", ")} (~{choice.hours < 1 ? Math.round(choice.hours * 60) + " min" : choice.hours.toFixed(1) + " h"}).
              <span className="block text-emerald-100/50">{choice.reason}</span>
            </p>
          )}
          {data && data.decision.candidates.length > 1 && <p className="text-emerald-100/50">Next: {data.decision.candidates.slice(1, 4).map((c) => c.monsterId).join(", ")}</p>}
        </div>
      )}
      {problem && <p className="mt-1 text-rose-300">{problem}</p>}
    </div>
  );
}
