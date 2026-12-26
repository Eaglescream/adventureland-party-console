// Antwortregel fuer die Cave of Many Dreams: die beste verfuegbare Antwort nach Wert. Escort vor Kampf vor Geschenken vor Weitergehen.
// Gold statt Amber, Kosten nur im Budget. Aussortiert werden nur Antworten, die ausdruecklich schlecht sind (bad_double, wolves, finish).
// Das Spiel zeigt pro Begegnung nur zwei von sechs Antworten; gewaehlt wird die bessere davon.
import { CAVE_OPTION_EFFECTS } from "./cave-options.ts";
import type { CaveChoice } from "./contracts.ts";

export const EFFECT_SCORE: Record<string, number> = {
  escort: 100, save: 90, both: 85, hunt_double: 72, hunt: 70, hunt_quick: 70, hunt_helper: 65, gift: 65, inspect: 60,
  guide: 55, hunt_late: 55, cover: 55, neither: 55, tool: 52, lamp: 50, use_tool: 50, testimony: 50, hire: 50,
  left: 45, right: 45, pay: 45, practice: 45, reveal: 45, appraise: 45, time: 40, careful: 40, decoy: 40, plant: 40, moths: 40,
  venture: 35, exchange: 30, lure: 30, watch: 30, leave: 25, recipes: 20, peace: 20, free_die: 20, bad_fight: 20, story: 15,
  dice: 15, dice6: 10, dice_room: 10, die: 10, favor: 10,
};
const NEVER = new Set(["bad_double", "wolves"]); // wolves: ruft sechs Woelfe Level 100 dazu (26.12.: 28 Tode)
const NEVER_IDS = new Set(["finish"]); // Rettung: Schuetzling und Wolfsrudel gleichzeitig angreifen
const LEAVE_LABEL = /leave it|keep going|move on|we don.?t need|we do not need|another day|keep (our|the) gold|thanks|sorry|visit .* later|enough/i;
export interface Budget { gold: number; amber: number }
export interface Pick { option: string; effect: string; reason: string; cost: number; amber: number; score: number }

export function effectOf(option: CaveChoice["options"][number]): string | null {
  const known = CAVE_OPTION_EFFECTS[option.id];
  if (known) return known;
  return LEAVE_LABEL.test(option.label || "") ? "leave" : null;
}
/** Wiederbelebungs-Abfrage ("A Hand in the Dark"): `here` kostet 1 Amber, `landing` ist gratis, bringt aber an den Eingang zurueck
 *  (langer Rueckweg; im Lauf vom 21.11. war der Lauf dadurch fast vorbei). Ohne Stimme gilt nach 60 s `landing`. */
export const REVIVE_AMBER_RESERVE = 3;
function chooseRevival(choice: CaveChoice, budget: Budget): Pick | null {
  const ids = choice.options.map((o) => o.id).sort().join(",");
  if (ids !== "here,landing") return null;
  const here = choice.options.find((o) => o.id === "here"), landing = choice.options.find((o) => o.id === "landing");
  const amber = Number(here?.amber) || 0;
  if (here && !here.unavailable && amber <= 3 && budget.amber >= amber + REVIVE_AMBER_RESERVE)
    return { option: "here", effect: "revive_here", score: 100, cost: Number(here.cost) || 0, amber, reason: `Wiederbelebung am Ort (${amber} Amber statt Rueckweg vom Eingang)` };
  if (landing && !landing.unavailable) return { option: "landing", effect: "revive_door", score: 50, cost: 0, amber: 0, reason: "Wiederbelebung am Eingang (gratis, Amber knapp)" };
  return null;
}
export function chooseOption(choice: CaveChoice, budget: Budget): Pick | null {
  const revival = chooseRevival(choice, budget);
  if (revival) return revival;
  let best: Pick | null = null;
  for (const o of choice.options) {
    if (o.unavailable) continue;
    const effect = effectOf(o), cost = Number(o.cost) || 0, amber = Number(o.amber) || 0;
    if (!effect || NEVER.has(effect) || NEVER_IDS.has(o.id) || cost > budget.gold || amber > budget.amber) continue;
    let score = EFFECT_SCORE[effect] ?? 0;
    if (amber > 0) score -= 20; // immer Gold statt Amber
    if (score <= 0) continue;
    if (!best || score > best.score)
      best = { option: o.id, effect, score, cost, amber, reason: `beste Antwort (${effect}${cost ? `, ${cost} Gold` : ""}${amber ? `, ${amber} Amber` : ""})` };
  }
  return best;
}
/** Shop-Gegenstaende: gekauft wird, was teuer (selten/gut) ist und ins Budget passt. */
export const CHEAP_SHOP_ITEMS = new Set(["scroll1", "gem1", "cave_reedscythe"]);
export const SHOP_MIN_PRICE = 6000;
export function worthBuying(shop: { name?: string; price: number; sold: boolean }, gold: number): boolean {
  return !shop.sold && shop.price <= gold && shop.price >= SHOP_MIN_PRICE && !CHEAP_SHOP_ITEMS.has(String(shop.name || ""));
}
