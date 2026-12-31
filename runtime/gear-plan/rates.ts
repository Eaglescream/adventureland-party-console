// Gemessene Gruppen-Einnahmen (Gold/h) aus regelmaessigen Staenden des Gesamtgoldes.
// Nur Zuwaechse zaehlen (Ausgaben und Umbuchungen zwischen Charakteren heben sich im Gesamtstand auf bzw. werden ignoriert).
export interface GoldSample { at: number; gold: number }
export interface RateLedger { samples: GoldSample[] }

export const WINDOW_MS = 24 * 3600_000;
export const MIN_SPAN_MS = 3600_000;
export const FALLBACK_GOLD_PER_HOUR = 3.8e6;

export function addSample(ledger: RateLedger, at: number, gold: number): RateLedger {
  const last = ledger.samples[ledger.samples.length - 1];
  if (!Number.isFinite(gold) || gold < 0 || (last && at <= last.at)) return ledger;
  const kept = ledger.samples.filter((s) => s.at >= at - WINDOW_MS);
  return { samples: [...kept, { at, gold }] };
}

/** Gold/h als Summe der positiven Spruenge ueber das Fenster; Neuere Messungen zaehlen doppelt (letzte 6 h). */
export function goldPerHour(ledger: RateLedger, now: number): { value: number; measured: boolean; spanHours: number } {
  const list = ledger.samples.filter((s) => s.at >= now - WINDOW_MS);
  if (list.length < 2) return { value: FALLBACK_GOLD_PER_HOUR, measured: false, spanHours: 0 };
  const span = list[list.length - 1]!.at - list[0]!.at;
  if (span < MIN_SPAN_MS) return { value: FALLBACK_GOLD_PER_HOUR, measured: false, spanHours: span / 3600_000 };
  let weighted = 0, weight = 0;
  for (let i = 1; i < list.length; i++) {
    const dt = (list[i]!.at - list[i - 1]!.at) / 3600_000;
    if (dt <= 0 || dt > 3) continue; // Luecken (Neustart) nicht hochrechnen
    const w = list[i]!.at >= now - 6 * 3600_000 ? 2 : 1;
    weighted += Math.max(0, list[i]!.gold - list[i - 1]!.gold) * w;
    weight += dt * w;
  }
  if (weight <= 0) return { value: FALLBACK_GOLD_PER_HOUR, measured: false, spanHours: span / 3600_000 };
  return { value: weighted / weight, measured: true, spanHours: span / 3600_000 };
}
