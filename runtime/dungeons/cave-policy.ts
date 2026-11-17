// Antwortregel fuer die Cave of Many Dreams: vorsichtig. Leave/Weitergehen zuerst; gibt es keins, die harmloseste Option (Zeit statt Kampf oder Gold).
// Optionen mit Kosten nur, wenn keine kostenlose passt und das Budget reicht. Kaempfe (bad_*, wolves, both, save, finish ...) werden nie gewaehlt.
import { CAVE_OPTION_EFFECTS } from "./cave-options.ts";
import type { CaveChoice } from "./contracts.ts";

/** Reihenfolge der Wirkungsarten; frueher = lieber. */
export const SAFE_EFFECTS = ["leave", "time", "cover", "neither", "dice", "watch", "gift", "lamp", "tool", "inspect", "story"] as const;
const LEAVE_LABEL = /leave it|keep going|move on|we don.?t need|we do not need|another day|keep (our|the) gold|thanks|sorry|visit .* later|enough/i;
export interface Budget { gold: number; amber: number }
export interface Pick { option: string; effect: string; reason: string; cost: number; amber: number }

export function effectOf(option: CaveChoice["options"][number]): string | null {
  const known = CAVE_OPTION_EFFECTS[option.id];
  if (known) return known;
  return LEAVE_LABEL.test(option.label || "") ? "leave" : null;
}
export function chooseOption(choice: CaveChoice, budget: Budget): Pick | null {
  const usable = choice.options.filter((o) => !o.unavailable);
  const info = usable.map((o) => ({ o, effect: effectOf(o), cost: Number(o.cost) || 0, amber: Number(o.amber) || 0 }));
  for (const wanted of SAFE_EFFECTS) {
    const hits = info.filter((x) => x.effect === wanted);
    const free = hits.find((x) => !x.cost && !x.amber);
    if (free) return { option: free.o.id, effect: wanted, reason: wanted === "leave" ? "weitergehen" : `harmloseste Option (${wanted})`, cost: 0, amber: 0 };
    const paid = hits.filter((x) => x.cost <= budget.gold && x.amber <= budget.amber).sort((a, b) => (a.cost + a.amber * 1000) - (b.cost + b.amber * 1000))[0];
    if (paid) return { option: paid.o.id, effect: wanted, reason: `harmloseste Option (${wanted}, kostet ${paid.cost} Gold/${paid.amber} Amber)`, cost: paid.cost, amber: paid.amber };
  }
  return null;
}
