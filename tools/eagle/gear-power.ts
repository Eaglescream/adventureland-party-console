// Echter Stat-Zuwachs aus den Spielformeln (stats.js der installierten Spielversion), wie bei der Charakter-Inspektion.
import { createContext, runInContext } from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { score, type Stats } from "../../runtime/gear-plan/rank.ts";
import type { NeedRow } from "../../runtime/gear-plan/needs.ts";

type AnyObj = Record<string, any>;
interface Native { project(type: string, level: number, slots: AnyObj, map: string): Stats }

export function loadNative(gameDir: string): Native | null {
  try {
    const ctx = createContext({ Place: "client" }, { codeGeneration: { strings: false, wasm: false } });
    for (const f of ["data.js", "old_common_functions.js", "stats.js"]) runInContext(readFileSync(path.join(gameDir, f), "utf8"), ctx, { filename: f, timeout: 10000 });
    runInContext("process_game_data(); var h=ProgressionStats.helpers(G,{characterSlots:character_slots,doublehandTypes:doublehand_types}); var proj=ProgressionStats.create(G,h);", ctx, { timeout: 10000 });
    return { project: (type, level, slots, map) => JSON.parse(JSON.stringify((ctx as AnyObj).proj(type, level, slots, map))) };
  } catch { return null; }
}

/** Kampfwert-Zuwachs, wenn die Zeile ihr Teil um eine Stufe weiter hat (getragenes Teil +1, sonst das geplante Teil auf Stufe 1 statt gar nichts/anderem). */
export function gainOfRow(native: Native, state: AnyObj, row: NeedRow): number | null {
  const ch = state.characters?.[row.character];
  if (!ch || !ch.slots) return null;
  const level = Number(ch.level) || 1, ctype: string = ch.ctype || row.ctype || "";
  const slots: AnyObj = {};
  for (const [k, v] of Object.entries(ch.slots as AnyObj)) slots[k] = v && (v as AnyObj).item ? JSON.parse(JSON.stringify((v as AnyObj).item)) : null;
  const cur = slots[row.slot];
  const nextLevel = cur && cur.name === row.item ? (Number(cur.level) || 0) + 1 : Math.max(1, Math.min(row.level, 1));
  try {
    const before = score(native.project(ctype, level, slots, ch.map || "main"), ctype);
    slots[row.slot] = { ...(cur && cur.name === row.item ? cur : { name: row.item }), name: row.item, level: nextLevel, ...(row.statType ? { stat_type: row.statType } : {}) };
    const after = score(native.project(ctype, level, slots, ch.map || "main"), ctype);
    return after - before;
  } catch { return null; }
}
