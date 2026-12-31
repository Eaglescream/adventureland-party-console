"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SpriteCrop } from "./sprite-crop";
import { GearBlockedMobs } from "./gear-blocked-mobs";
import { GearFarmSettings } from "./gear-farm-settings";
import {
  DOLL_ORDER, SLOT_KEYS, SLOT_LABEL, SLOT_TYPES, callGear, effectiveWish, slotState,
  fetchNeeds, formatHours, type NeedsData, type CatalogEntry, type CharacterInfo, type GearData, type GearPlan, type Issue, type SlotKey, type SlotState, type SlotWish,
} from "./gear-planner-model";

const STATE_STYLE: Record<SlotState, string> = {
  ok: "border-emerald-500 text-emerald-300", level: "border-amber-500 text-amber-300", other: "border-orange-600 text-orange-300",
  missing: "border-rose-600 text-rose-300", ignore: "border-zinc-700 text-zinc-500", later: "border-sky-700 text-sky-300",
};
const STATE_TEXT: Record<SlotState, string> = {
  ok: "ok", level: "lower level", other: "other item", missing: "empty", ignore: "ignored", later: "later",
};
const field = "h-8 rounded border border-emerald-800 bg-black/40 px-2 text-xs text-emerald-50";

export function GearPlannerDialog({ open, onOpenChange, characters, catalog }: {
  open: boolean; onOpenChange: (open: boolean) => void; characters: CharacterInfo[]; catalog: CatalogEntry[];
}) {
  const [data, setData] = useState<GearData | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [character, setCharacter] = useState("");
  const [slot, setSlot] = useState<SlotKey | null>(null);
  const [search, setSearch] = useState("");
  const [io, setIo] = useState<"" | "import" | "export">("");
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [needs, setNeeds] = useState<NeedsData | null>(null);
  const [needsBusy, setNeedsBusy] = useState(false);
  const assignedKey = JSON.stringify(data?.assignments || []) + JSON.stringify((data?.plans || []).map((e) => e.plan));
  useEffect(() => {
    if (!open || !data?.assignments.length) { setNeeds(null); return; }
    let live = true; setNeedsBusy(true);
    fetchNeeds().then((n) => { if (live) { setNeeds(n); setNotice((x) => x.startsWith("Needs:") ? "" : x); } })
      .catch((e) => { if (live) setNotice("Needs: " + (e instanceof Error ? e.message : String(e))); })
      .finally(() => { if (live) setNeedsBusy(false); });
    return () => { live = false; };
  }, [open, assignedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(async (body?: Record<string, unknown>) => {
    try { const next = await callGear(body); setData(next); setError(""); return next; }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
  }, []);
  useEffect(() => { if (open) void run(); }, [open, run]);

  const all = useMemo(() => [...(data?.presets || []), ...(data?.plans || [])], [data]);
  const entry = all.find((e) => e.plan.id === selectedId) || all[0];
  const plan = entry?.plan;
  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);
  const fighters = characters.filter((c) => c.ctype !== "merchant");
  // Vergleich nur mit einem Charakter der Plan-Klasse: bevorzugt der angeklickte, sonst der erste passende.
  const who = fighters.find((c) => c.name === character && c.ctype === plan?.classKey)
    || fighters.find((c) => c.ctype === plan?.classKey) || fighters.find((c) => c.name === character) || fighters[0];
  const comparable = !!who && !!plan && who.ctype === plan.classKey;
  const assignment = data?.assignments.find((a) => a.character === who?.name);
  const viewed = assignment && assignment.planId === plan?.id ? assignment : undefined;

  async function edit(next: GearPlan) {
    if (!plan) return;
    if (plan.source === "preset") {
      const copy = await run({ action: "duplicate", id: plan.id, name: plan.name + " (copy)" });
      const id = (copy?.result as { id?: string } | undefined)?.id;
      if (!id) return;
      await run({ action: "savePlan", plan: { ...next, id, name: plan.name + " (copy)" } });
      setSelectedId(id);
      setNotice("Presets are read-only: saved as a copy.");
    } else await run({ action: "savePlan", plan: next });
  }
  function setWish(key: SlotKey, wish: SlotWish | null) {
    if (!plan) return;
    const gear = { ...plan.gear };
    if (wish) gear[key] = wish; else delete gear[key];
    void edit({ ...plan, gear });
  }
  const candidates = useMemo(() => {
    if (!slot || !plan) return [];
    const types = SLOT_TYPES[slot], q = search.trim().toLowerCase();
    return catalog.filter((c) => types.includes(c.type) && (!c.classes.length || c.classes.includes(plan.classKey)) && (!q || `${c.name} ${c.id}`.toLowerCase().includes(q))).slice(0, 60);
  }, [catalog, slot, plan, search]);

  const wish = slot && plan ? plan.gear[slot] : undefined;
  const slotIssues = (key: SlotKey): Issue[] => (entry?.issues || []).filter((i) => i.slot === key);
  const planIssues = (entry?.issues || []).filter((i) => !i.slot);
  const counts = useMemo(() => {
    const c: Record<SlotState, number> = { ok: 0, level: 0, other: 0, missing: 0, ignore: 0, later: 0 };
    if (plan && who && comparable) for (const key of SLOT_KEYS) c[slotState(effectiveWish(plan, viewed, key), who.slots[key], who.level)] += 1;
    return c;
  }, [plan, who, viewed]);

  const planList = (title: string, list: typeof all) => (
    <div className="mb-3">
      <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">{title}</p>
      {list.length ? list.map((e) => (
        <button key={e.plan.id} onClick={() => { setSelectedId(e.plan.id); setSlot(null); setNotice(""); }}
          className={`mb-1 block w-full truncate rounded border px-2 py-1 text-left text-xs ${e.plan.id === plan?.id ? "border-emerald-400 bg-emerald-950" : "border-emerald-900 hover:bg-emerald-950/60"}`}>
          {e.plan.name}<span className="ml-1 text-emerald-100/40">{e.plan.classKey}</span>
          {e.issues.some((i) => i.severity === "error") && <span className="ml-1 text-rose-400">!</span>}
        </button>
      )) : <p className="text-xs text-emerald-100/40">none yet</p>}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col border-emerald-900 bg-[#0b1916] text-emerald-50" style={{ width: "calc(100vw - 2rem)", maxWidth: "1400px" }}>
        <DialogHeader>
          <DialogTitle>Gear planner</DialogTitle>
          <DialogDescription className="text-emerald-100/60">
            Plan a gear set per class, assign it to your characters and compare it with what they wear. Presets are read-only; editing one saves a copy.
          </DialogDescription>
        </DialogHeader>
        {error && <p className="rounded border border-rose-700 bg-rose-950/50 p-2 text-xs text-rose-200">{error}</p>}
        {notice && <p className="rounded border border-emerald-700 bg-black/30 p-2 text-xs text-emerald-200">{notice}</p>}
        {!data ? <p className="p-4 text-sm text-emerald-100/60">Loading… (needs the console service /eagle/gear-plan)</p> : (
          <div className="grid min-h-0 flex-1 grid-cols-[14rem_1fr_20rem] gap-4 overflow-hidden">
            <div className="overflow-y-auto pr-1">
              {planList("Presets", data.presets)}
              {planList("My plans", data.plans)}
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" disabled={!plan} onClick={() => void run({ action: "duplicate", id: plan!.id }).then((r) => { const id = (r?.result as { id?: string } | undefined)?.id; if (id) setSelectedId(id); })}>Duplicate</Button>
                <Button size="sm" variant="outline" disabled={!plan || plan.source === "preset"} onClick={() => { if (confirm(`Delete "${plan!.name}"?`)) void run({ action: "deletePlan", id: plan!.id }).then(() => setSelectedId("")); }}>Delete</Button>
                <Button size="sm" variant="outline" onClick={() => { setIo("import"); setText(""); }}>Import</Button>
                <Button size="sm" variant="outline" onClick={() => void run({ action: "export", ids: plan ? [plan.id] : [] }).then((r) => { setText(JSON.stringify(r?.result ?? {}, null, 1)); setIo("export"); })}>Export</Button>
              </div>
            </div>
            <div className="min-h-0 overflow-y-auto pr-1">
              {plan && (
                <>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    {plan.source === "user"
                      ? <input className={field + " w-56"} defaultValue={plan.name} key={plan.id} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== plan.name) void edit({ ...plan, name: e.target.value }); }} />
                      : <span className="font-semibold">{plan.name}</span>}
                    <span className="text-xs text-emerald-100/50">{plan.classKey} · {plan.source}</span>
                  </div>
                  {planIssues.map((i, n) => <p key={n} className={`text-xs ${i.severity === "error" ? "text-rose-300" : "text-amber-300"}`}>{i.message}</p>)}
                  <div className="mx-auto grid max-w-md grid-cols-3 gap-2 pt-2">
                    {DOLL_ORDER.map((key) => {
                      const w = plan.gear[key];
                      const catalogEntry = w ? byId.get(w.name) : undefined;
                      const st = who && comparable ? slotState(effectiveWish(plan, viewed, key), who.slots[key], who.level) : "ignore";
                      const issues = slotIssues(key);
                      const tip = w ? [`${catalogEntry?.name || w.name} +${w.level}`, ...issues.map((i) => i.message)].join(String.fromCharCode(10)) : SLOT_LABEL[key];
                      const tone = who && comparable ? STATE_STYLE[st].split(" ")[0] : "border-emerald-800";
                      return (
                        <button key={key} onClick={() => { setSlot(key); setSearch(""); }} title={tip}
                          className={`group relative flex h-28 flex-col items-center justify-between rounded-lg border-2 p-1.5 text-center transition ${tone} ${slot === key ? "bg-emerald-900/60 ring-2 ring-emerald-300/70" : "bg-black/40 hover:bg-emerald-950/70"} ${w ? "" : "border-dashed opacity-70"} ${w?.ignore ? "opacity-40" : ""}`}>
                          <span className="text-[9px] uppercase tracking-wide text-emerald-100/50">{SLOT_LABEL[key]}</span>
                          <span className="relative block h-12 w-12 shrink-0">{catalogEntry?.sprite ? <SpriteCrop sprite={catalogEntry.sprite} size={44} /> : null}</span>
                          <span className="w-full truncate text-[10px] leading-tight text-emerald-50">{w ? (catalogEntry?.name || w.name) : "empty"}</span>
                          {w && <span className="absolute right-1 top-1 rounded bg-black/70 px-1 font-mono text-[10px] text-amber-200">+{w.level}</span>}
                          {w?.stat_type && <span className="absolute left-1 top-1 rounded bg-black/70 px-1 font-mono text-[9px] uppercase text-sky-300">{w.stat_type}</span>}
                          {issues.length > 0 && <span className={`absolute bottom-1 right-1 size-2 rounded-full ${issues.some((i) => i.severity === "error") ? "bg-rose-500" : "bg-amber-400"}`} />}
                        </button>
                      );
                    })}
                  </div>
                  {slot && (
                    <div className="mt-3 rounded border border-emerald-800 bg-black/30 p-2">
                      <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">{SLOT_LABEL[slot]} — pick an item</p>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <input className={field + " w-48"} placeholder="search…" value={search} onChange={(e) => setSearch(e.target.value)} />
                        <label className="flex items-center gap-1 text-xs">Level
                          <input type="number" min={0} max={12} className={field + " w-16"} key={slot + plan.id + (wish?.level ?? "")} defaultValue={wish?.level ?? 0}
                            onBlur={(e) => wish && setWish(slot, { ...wish, level: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })} />
                        </label>
                        <label className="flex items-center gap-1 text-xs">Stat scroll
                          <select className={field} value={wish?.stat_type || ""} onChange={(e) => wish && setWish(slot, { ...wish, stat_type: e.target.value || undefined })}>
                            <option value="">none</option><option value="str">str</option><option value="dex">dex</option><option value="int">int</option><option value="vit">vit</option>
                          </select>
                        </label>
                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!wish?.ignore} disabled={!wish} onChange={(e) => wish && setWish(slot, { ...wish, ignore: e.target.checked || undefined })} />ignore slot</label>
                        <Button size="sm" variant="outline" disabled={!wish} onClick={() => setWish(slot, null)}>Clear</Button>
                      </div>
                      <div className="grid max-h-56 grid-cols-2 gap-1 overflow-y-auto">
                        {candidates.map((c) => (
                          <button key={c.id} onClick={() => setWish(slot, { ...(wish || {}), name: c.id, level: wish?.level ?? 0 })}
                            className={`flex items-center gap-2 rounded border px-2 py-1 text-left text-xs ${wish?.name === c.id ? "border-emerald-400 bg-emerald-950" : "border-emerald-900 hover:bg-emerald-950/60"}`}>
                            <span className="relative block h-10 w-10 shrink-0 rounded bg-black/40">{c.sprite ? <SpriteCrop sprite={c.sprite} size={36} /> : null}</span>
                            <span className="truncate">{c.name}<span className="ml-1 text-emerald-100/40">{c.id}</span></span>
                          </button>
                        ))}
                        {!candidates.length && <p className="col-span-2 text-xs text-emerald-100/50">No matching items for this class and slot.</p>}
                      </div>
                    </div>
                  )}
                </>
              )}
              <GearBlockedMobs open={open} />
            </div>
            <div className="min-h-0 overflow-y-auto pl-1">
              <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">Characters</p>
              {fighters.map((c) => {
                const a = data.assignments.find((x) => x.character === c.name);
                const options = all.filter((e) => e.plan.classKey === c.ctype);
                return (
                  <div key={c.name} className={`mb-2 rounded border p-2 ${who?.name === c.name ? "border-emerald-400" : "border-emerald-900"}`}>
                    <button className="mb-1 text-left text-xs font-semibold" onClick={() => { setCharacter(c.name); if (a) setSelectedId(a.planId); }}>{c.name} <span className="font-normal text-emerald-100/50">{c.ctype} · Lv {c.level}</span></button>
                    <select className={field + " w-full"} value={a?.planId || ""} onChange={(e) => { void run({ action: "assign", character: c.name, planId: e.target.value || null }); if (e.target.value) setSelectedId(e.target.value); }}>
                      <option value="">no plan</option>
                      {options.map((e) => <option key={e.plan.id} value={e.plan.id}>{e.plan.name}</option>)}
                    </select>
                  </div>
                );
              })}
              {plan && who && !comparable && <p className="mt-3 text-xs text-emerald-100/50">Select a {who.ctype} plan to compare it with {who.name}.</p>}
              {plan && who && comparable && (
                <div className="mt-3 rounded border border-emerald-800 bg-black/30 p-2 text-xs">
                  <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">{who.name} vs {plan.name}</p>
                  <p>{(Object.keys(counts) as SlotState[]).filter((k) => counts[k]).map((k) => `${counts[k]} ${STATE_TEXT[k]}`).join(" · ")}</p>
                  {viewed ? null : <p className="mt-1 text-emerald-100/50">This plan is not assigned to {who.name}; the colors compare the plan with the worn gear anyway.</p>}
                  <ul className="mt-1 space-y-0.5">
                    {SLOT_KEYS.map((key) => {
                      const st = slotState(effectiveWish(plan, viewed, key), who.slots[key], who.level);
                      if (st === "ok" || st === "ignore") return null;
                      const worn = who.slots[key];
                      return <li key={key} className={STATE_STYLE[st].split(" ")[1]}>{SLOT_LABEL[key]}: {STATE_TEXT[st]}{worn ? ` (wearing ${byId.get(worn.name)?.name || worn.name} +${worn.level})` : ""}</li>;
                    })}
                  </ul>
                </div>
              )}
              <div className="mt-3 rounded border border-emerald-800 bg-black/30 p-2 text-xs">
                <p className="mb-1 font-mono text-[10px] uppercase text-emerald-300">Missing parts {needsBusy ? "…" : ""}</p>
                {!data.assignments.length && <p className="text-emerald-100/50">Assign a plan to a character to see what is missing.</p>}
                {needs && needs.shopping.length === 0 && data.assignments.length > 0 && <p className="text-emerald-200">Nothing to obtain: everything is worn or in stock.</p>}
                {needs && needs.shopping.length > 0 && (
                  <>
                    <p className="mb-1 text-emerald-100/60">Farmable total: {formatHours(needs.farmHours)}. Gold/h for buying: {Math.round((needs.goldPerHour || 0) / 1000).toLocaleString("en-US")}k ({needs.goldMeasured ? `measured over ${(needs.goldSpanHours || 0).toFixed(1)} h` : "default, still measuring"}); {needs.parallel || 1} targets at once.</p>
                    <ul className="space-y-1">
                      {needs.shopping.map((s) => {
                        const c = byId.get(s.item);
                        const tone = s.status === "farm" ? "border-emerald-700" : s.status === "slow" ? "border-amber-600" : "border-rose-700";
                        return (
                          <li key={s.item} className={`flex gap-2 rounded border bg-black/30 p-1.5 ${tone}`} title={s.route.text}>
                            <span className="relative block h-9 w-9 shrink-0">{c?.sprite ? <SpriteCrop sprite={c.sprite} size={32} /> : null}</span>
                            <span className="min-w-0">
                              <span className="block truncate text-emerald-50">{s.qty}× {c?.name || s.item}{s.maxLevel ? ` → +${s.maxLevel}` : ""} <span className="text-emerald-100/50">{s.status === "manual" ? "manual" : formatHours(s.hours)}</span></span>
                              <span className="block text-[10px] leading-tight text-emerald-100/60">{s.route.text}</span>
                              {(s.scrollHours || 0) > 0.05 && <span className="block text-[10px] text-sky-300">+ scrolls for upgrades/compounds: about {formatHours(s.scrollHours ?? null)} of gold income</span>}
                              {s.status === "slow" && <span className="block text-[10px] text-amber-300">over the time limit: not farmed automatically</span>}
                              {(s.route.notes || []).map((n, i) => <span key={i} className="block text-[10px] text-sky-300">{n}</span>)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                {needs && needs.rows.filter((r) => r.status === "have" || r.status === "upgrade").length > 0 && (
                  <div className="mt-2">
                    <p className="text-emerald-100/60">Already owned:</p>
                    {needs.rows.filter((r) => r.status === "have" || r.status === "upgrade").map((r, i) => <p key={i} className="text-[11px] text-emerald-200">{r.character} {SLOT_LABEL[r.slot]}: {r.note}</p>)}
                  </div>
                )}
              </div>
              <GearFarmSettings farm={data.farm} catalog={catalog} onChanged={(farm) => setData((cur) => (cur ? { ...cur, farm } : cur))} />
            </div>
          </div>
        )}
        {io && (
          <div className="rounded border border-emerald-800 bg-black/40 p-2">
            <p className="mb-1 text-xs">{io === "import" ? "Paste the loadouts JSON from the AL Data Explorer (localStorage):" : "Copy this JSON into the AL Data Explorer:"}</p>
            <textarea className="h-40 w-full rounded border border-emerald-800 bg-black/50 p-2 font-mono text-[11px]" value={text} readOnly={io === "export"} onChange={(e) => setText(e.target.value)} />
            <div className="mt-1 flex gap-2">
              {io === "import" && <Button size="sm" onClick={() => void run({ action: "import", json: text }).then((r) => { const res = r?.result as { imported?: { name: string }[]; warnings?: string[] } | undefined; if (res) setNotice(`Imported ${res.imported?.length || 0}. ${(res.warnings || []).join(" ")}`); setIo(""); })}>Import</Button>}
              {io === "export" && <Button size="sm" onClick={() => void navigator.clipboard?.writeText(text)}>Copy</Button>}
              <Button size="sm" variant="outline" onClick={() => setIo("")}>Close</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
