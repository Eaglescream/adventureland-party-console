"use client";
import type { FarmingPolicy } from "./farming-policy";
import { gearOff, patchGearFarm, useGearFarm } from "./gear-farm-store";
import { dungeonsOff } from "./dungeon-mode";

const hoursText = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h.toFixed(1)} h`);

/** Knopf "Gear" in der Reihe der Farming-Modi (neben Auto, Default, Scatter, Hunt). */
export function GearModeButton({ policy, onSelect }: { policy: FarmingPolicy; onSelect: (mode: FarmingPolicy) => void }) {
  const { farm } = useGearFarm();
  if (!farm) return null;
  const on = farm.enabled;
  return (
    <button type="button" aria-pressed={on}
      title="Gear farm: farms the parts your gear plans are missing and lets the merchant upgrade, buy and hand them over"
      onClick={() => { if (on) { void patchGearFarm({ enabled: false }); return; } dungeonsOff(); if (policy === "hunt") onSelect("auto"); void patchGearFarm({ enabled: true }); }}
      className={`rounded border px-2.5 py-1 font-mono text-[10px] uppercase transition-colors border-lime-600 bg-lime-950 text-lime-100 hover:bg-lime-900 ${on ? "ring-2 ring-white/70" : "opacity-80"}`}>
      Gear{on ? (farm.dryRun ? " · practice" : " · live") : ""}
    </button>
  );
}

/** Klartext-Status unter den Modi: was die Gear farm gerade tut, warum, und wie man sie bedient. */
export function GearModePanel() {
  const { farm, needs, error } = useGearFarm();
  if (!farm) return null;
  const choice = needs?.decision.choice;
  const skipped = needs?.decision.skipped.length ?? 0;
  const steps = needs?.merchant?.slice(0, 3) ?? [];
  return (
    <div className="mt-2 rounded border border-lime-800/70 bg-[#07110f] p-2 text-xs text-emerald-100/80">
      <p className="font-mono text-[10px] uppercase text-lime-300">Gear farm {farm.enabled ? (farm.dryRun ? "· practice mode" : "· live") : "· off"}</p>
      {!farm.enabled ? (
        <p className="mt-1">Off. Pick <b>Gear</b> above to let the party farm the parts your gear plans are missing. Start in practice mode: it only shows what it would do. Plans and settings: the <b>Gear</b> button in the top bar.</p>
      ) : (
        <>
          {farm.dryRun && (
            <p className="mt-1 rounded border border-amber-700/70 bg-amber-950/40 p-1.5 text-amber-100">
              Practice mode: nothing is moved, bought or upgraded.
              <button type="button" className="ml-2 underline hover:text-white" onClick={() => void patchGearFarm({ dryRun: false })}>Go live</button>
            </p>
          )}
          {!farm.dryRun && (
            <p className="mt-1 text-emerald-100/60">Live. <button type="button" className="underline hover:text-white" onClick={() => void patchGearFarm({ dryRun: true })}>Back to practice mode</button></p>
          )}
          {choice ? (
            <div className="mt-1.5">
              <p className="text-lime-200">{farm.dryRun ? "Would farm" : "Farming"}: <b>{choice.monsterId}</b>{choice.mapId ? ` on ${choice.mapId}` : ""} for {choice.items.map((x) => `${x.qty}× ${x.item}`).join(", ")} (about {hoursText(choice.hours)}).</p>
              <p className="text-emerald-100/55">Why: {choice.reason.startsWith("festes Ziel") ? "pinned by you in the gear settings" : `fastest source for these parts (monster attack ${choice.attack}, HP ${Math.round(choice.hp / 1000)}k)`}.</p>
            </div>
          ) : (
            <p className="mt-1.5">Nothing to farm right now{skipped ? ` (${skipped} parts are bought, too slow, or can only be obtained manually)` : ""}.</p>
          )}
          {steps.length > 0 && (
            <div className="mt-1.5">
              <p className="text-emerald-100/55">{farm.autoMerchant ? "Merchant is working on" : "Merchant would do"}:</p>
              <ul className="list-disc pl-5 text-emerald-100/70">{steps.map((s, i) => <li key={i}>{s.why}</li>)}</ul>
            </div>
          )}
          <p className="mt-1.5 text-emerald-100/45">Plans, safety, market and spot settings: <b>Gear</b> button in the top bar.</p>
        </>
      )}
      {error && <p className="mt-1 text-rose-300">{error}</p>}
    </div>
  );
}

export { gearOff };
