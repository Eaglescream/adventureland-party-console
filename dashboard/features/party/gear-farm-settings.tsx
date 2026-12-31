"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callGear, type CatalogEntry, type FarmConfig, type RiskClass } from "./gear-planner-model";
import { refreshGear } from "./gear-farm-store";

const field = "h-8 rounded border border-emerald-800 bg-black/40 px-2 text-xs text-emerald-50";
const CLASS_TEXT: Record<RiskClass, string> = { safe: "safe", normal: "normal", cheap: "cheap" };
const CLASS_TONE: Record<RiskClass, string> = { safe: "text-sky-300", normal: "text-emerald-200", cheap: "text-amber-300" };

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 rounded border border-emerald-800 bg-black/30 p-2 text-xs">
      <p className="font-mono text-[10px] uppercase text-emerald-300">{title}</p>
      {hint && <p className="mb-1 text-[11px] leading-tight text-emerald-100/50">{hint}</p>}
      <div className="mt-1 space-y-1.5">{children}</div>
    </div>
  );
}

function Check({ label, hint, checked, disabled, onChange, tone = "accent-emerald-500" }: { label: string; hint?: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void; tone?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2" title={hint}>
      <input type="checkbox" className={`mt-0.5 size-3.5 ${tone}`} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{hint && <span className="block text-[10px] leading-tight text-emerald-100/45">{hint}</span>}</span>
    </label>
  );
}

/** Zahlenfeld: schreibt erst beim Verlassen; der Server prueft den Bereich, danach gilt der gespeicherte Wert. */
function Num({ label, value, unit, step = 1, disabled, onCommit, hint }: { label: string; value: number; unit?: string; step?: number; disabled: boolean; onCommit: (v: number) => void; hint?: string }) {
  // Beim Tippen gilt der Entwurf, sonst immer der gespeicherte Wert (kein Effekt noetig).
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center justify-between gap-2" title={hint}>
      <span>{label}{hint && <span className="block text-[10px] leading-tight text-emerald-100/45">{hint}</span>}</span>
      <span className="flex shrink-0 items-center gap-1">
        <input type="number" step={step} className={field + " w-20 text-right"} value={draft ?? String(value)} disabled={disabled} onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { const n = Number(draft); if (draft !== null && draft.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n); setDraft(null); }} />
        {unit && <span className="w-6 text-emerald-100/50">{unit}</span>}
      </span>
    </label>
  );
}

/** Einstellungsmenue des Gear farms: Schalter, Sicherheitsklassen, Markt-Einkauf, Spotwahl. */
export function GearFarmSettings({ farm, catalog, onChanged }: { farm: FarmConfig; catalog: CatalogEntry[]; onChanged: (next: FarmConfig) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [item, setItem] = useState("");
  const [cls, setCls] = useState<RiskClass>("safe");
  async function patch(change: Partial<FarmConfig>) {
    setBusy(true);
    try { const next = await callGear({ action: "farm", patch: change }); onChanged(next.farm); void refreshGear(); setProblem(""); }
    catch (e) { setProblem(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  const nameOf = (id: string) => catalog.find((c) => c.id === id)?.name || id;
  const known = catalog.some((c) => c.id === item.trim());
  const overrides = Object.entries(farm.riskOverrides || {});
  return (
    <div>
      <div className={`mt-3 rounded border p-2 text-xs ${farm.enabled ? (farm.dryRun ? "border-amber-700/70 bg-amber-950/30" : "border-lime-700/70 bg-lime-950/30") : "border-emerald-800 bg-black/30"}`}>
        <p className="font-mono text-[10px] uppercase text-lime-300">Gear farm: {farm.enabled ? (farm.dryRun ? "on, practice mode" : "on, live") : "off"}</p>
        <p className="mt-1 text-emerald-100/70">It works out which parts your plans are missing, sends the party to the fastest place to get them, and lets the merchant upgrade, buy and hand over parts. It is a farming mode: you can also pick <b>Gear</b> in the leader&apos;s Farming settings.</p>
        <div className="mt-2 space-y-1.5">
          <Check label="Gear farm on" checked={farm.enabled} disabled={busy} onChange={(v) => void patch({ enabled: v })} tone="accent-lime-500" />
          <Check label="Practice mode" hint="Only shows what it would do. Nothing is moved, bought or upgraded. Turn off to go live." checked={farm.dryRun} disabled={busy || !farm.enabled} onChange={(v) => void patch({ dryRun: v })} tone="accent-amber-500" />
        </div>
      </div>
      <Section title="What the merchant may do">
        <Check label="Upgrade and hand over parts" hint="Upgrades, compounds and delivers parts to the characters." checked={farm.autoMerchant} disabled={busy} onChange={(v) => void patch({ autoMerchant: v })} tone="accent-lime-500" />
        <Check label="Put on finished parts" hint="Characters equip finished parts themselves." checked={farm.autoEquip} disabled={busy} onChange={(v) => void patch({ autoEquip: v })} tone="accent-lime-500" />
        <Check label="Buy missing parts" hint="Buy-orders and shop purchases, within the market limits under Advanced." checked={farm.allowBuy} disabled={busy} onChange={(v) => void patch({ allowBuy: v })} tone="accent-lime-500" />
      </Section>
      <details className="mt-3 rounded border border-emerald-900 bg-black/20 p-2 text-xs">
        <summary className="cursor-pointer font-mono text-[10px] uppercase text-emerald-300">Advanced: safety, market, farm spot</summary>
        <div className="mt-1">
        <Section title="Danger">
          <Check label="Allow dangerous targets" hint="Also farm monsters the group may not survive." checked={farm.allowRisky} disabled={busy} onChange={(v) => void patch({ allowRisky: v })} tone="accent-amber-500" />
        </Section>
      <Section title="Upgrade safety" hint="Value in hours of group income. Expensive parts use the offering with the best affordable chance and never run without it; cheap parts never use an offering.">
        <Num label="Expensive from" unit="h" step={0.5} value={farm.safeHours} disabled={busy} onCommit={(v) => void patch({ safeHours: v })} hint="Value at or above this = safe" />
        <Num label="Cheap below" unit="h" step={0.5} value={farm.cheapHours} disabled={busy} onCommit={(v) => void patch({ cheapHours: v })} hint="Must stay below the expensive limit" />
        <Num label="Max cost per step" unit="h" step={1} value={farm.maxHoursPerItem} disabled={busy} onCommit={(v) => void patch({ maxHoursPerItem: v })} hint="Expected gold for one upgrade step" />
        <div>
          <p className="mb-1 text-emerald-100/70">Fixed class per item</p>
          {overrides.length === 0 && <p className="text-[11px] text-emerald-100/40">None: the class follows the item value.</p>}
          <ul className="space-y-0.5">
            {overrides.map(([id, c]) => (
              <li key={id} className="flex items-center justify-between gap-2">
                <span className="truncate">{nameOf(id)} <span className="text-emerald-100/40">{id}</span></span>
                <span className="flex shrink-0 items-center gap-2"><span className={CLASS_TONE[c]}>{CLASS_TEXT[c]}</span>
                  <button className="text-rose-300 hover:text-rose-200" disabled={busy} title="Remove"
                    onClick={() => { const next = { ...farm.riskOverrides }; delete next[id]; void patch({ riskOverrides: next }); }}>×</button></span>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex items-center gap-1">
            <input className={field + " min-w-0 flex-1"} list="gear-farm-items" placeholder="item id, e.g. fury" value={item} onChange={(e) => setItem(e.target.value)} />
            <datalist id="gear-farm-items">{catalog.slice(0, 400).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</datalist>
            <select className={field} value={cls} onChange={(e) => setCls(e.target.value as RiskClass)}>
              <option value="safe">safe</option><option value="normal">normal</option><option value="cheap">cheap</option>
            </select>
            <Button size="sm" variant="outline" disabled={busy || !known} onClick={() => { void patch({ riskOverrides: { ...farm.riskOverrides, [item.trim()]: cls } }); setItem(""); }}>Add</Button>
          </div>
          {item.trim() && !known && <p className="text-[11px] text-amber-300">Unknown item id.</p>}
        </div>
      </Section>
      <Section title="Market buying" hint="Buy-orders are only placed within these limits. Open orders count against the budget.">
        <Num label="Budget" unit="%" step={1} value={farm.buyBudgetPct} disabled={busy || !farm.allowBuy} onCommit={(v) => void patch({ buyBudgetPct: v })} hint="Share of bank gold for open orders (0-50)" />
        <Num label="Max price factor" unit="x" step={0.05} value={farm.buyPriceFactor} disabled={busy || !farm.allowBuy} onCommit={(v) => void patch({ buyPriceFactor: v })} hint="Times the last market price (1-5)" />
      </Section>
      <Section title="Farm spot" hint="Auto compares AOE and single target by kills per hour and picks the faster. AOE is never used on heavy targets.">
        <div className="flex gap-1">
          {(["auto", "aoe", "single"] as const).map((m) => (
            <button key={m} disabled={busy} onClick={() => void patch({ spotMode: m })}
              className={`flex-1 rounded border px-2 py-1 text-xs uppercase ${farm.spotMode === m ? "border-emerald-400 bg-emerald-900/60 text-emerald-50" : "border-emerald-900 text-emerald-100/60 hover:bg-emerald-950/60"}`}>{m === "single" ? "single target" : m}</button>
          ))}
        </div>
      </Section>
        </div>
      </details>
      {problem && <p className="mt-2 text-xs text-rose-300">{problem}</p>}
    </div>
  );
}
