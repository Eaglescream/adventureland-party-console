"use client";
import { lazy, Suspense, useMemo, useState } from "react";
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CatalogEntry, CharacterInfo, SlotKey } from "./gear-planner-model";
import { SLOT_KEYS } from "./gear-planner-model";

const GearPlannerDialog = lazy(() => import("./gear-planner-dialog").then((m) => ({ default: m.GearPlannerDialog })));

type RawChar = { name?: string; ctype?: string; level?: number; slots?: Record<string, { item?: { name?: string; level?: number } } | null> };
interface RawState {
  characterSnapshots?: Record<string, RawChar>;
  characters?: Record<string, RawChar>;
  merchantCatalog?: { allItems?: { id: string; name: string; sprite: CatalogEntry["sprite"]; meta?: { definition?: { type?: string; class?: string[] | string } } | null }[] };
}

/** Knopf im Kopf der Oberflaeche; der Dialog laedt erst beim ersten Oeffnen. */
export function GearPlannerButton({ state }: { state: unknown }) {
  const [open, setOpen] = useState(false);
  const raw = state as RawState;
  // Die Live-Charaktere des Dashboards tragen oft keine Slots; die gespeicherten Abbilder (characterSnapshots) schon.
  const characters = useMemo<CharacterInfo[]>(() => Object.entries(raw?.characters || {}).map(([name, c]) => {
    const snap = raw?.characterSnapshots?.[name];
    const source = c?.slots && Object.keys(c.slots).length ? c : snap || c;
    const slots: CharacterInfo["slots"] = {};
    for (const key of SLOT_KEYS as readonly SlotKey[]) { const item = source?.slots?.[key]?.item; if (item?.name) slots[key] = { name: item.name, level: item.level ?? 0 }; }
    return { name, ctype: c?.ctype || snap?.ctype || "", level: c?.level || snap?.level || 1, slots };
  }).filter((c) => c.ctype), [raw?.characters, raw?.characterSnapshots]);
  const catalog = useMemo<CatalogEntry[]>(() => (raw?.merchantCatalog?.allItems || []).map((item) => {
    const def = item.meta?.definition;
    const cls = def?.class;
    return { id: item.id, name: item.name, type: def?.type || "", classes: Array.isArray(cls) ? cls : cls ? [cls] : [], sprite: item.sprite };
  }), [raw?.merchantCatalog?.allItems]);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="border-lime-700 bg-transparent text-lime-300">
        <Shield className="mr-2 h-4 w-4" />
        Gear
      </Button>
      {open && <Suspense fallback={null}><GearPlannerDialog open={open} onOpenChange={setOpen} characters={characters} catalog={catalog} /></Suspense>}
    </>
  );
}
