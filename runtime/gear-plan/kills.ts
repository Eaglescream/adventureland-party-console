// Gemessene Kill-Raten je Monster aus regelmaessigen Fenstern der Konsolen-Metrik (/metrics/kills).
// Ein Fenster zaehlt nur, wenn das Monster darin wirklich gejagt wurde (nicht der An-/Auslauf einer Jagd).
export interface KillWindow { at: number; ms: number; parallel: number; counts: Record<string, number> }
export interface KillLedger { windows: KillWindow[] }

export const KEEP_MS = 7 * 24 * 3600_000;
export const HALF_LIFE_MS = 24 * 3600_000;
export const MIN_ACTIVE_KILLS = 30;

export function addWindow(ledger: KillLedger, at: number, ms: number, parallel: number, counts: Record<string, number>): KillLedger {
  const last = ledger.windows[ledger.windows.length - 1];
  if (ms <= 0 || (last && at <= last.at)) return ledger;
  const trimmed: Record<string, number> = {};
  for (const [id, n] of Object.entries(counts)) if (n > 0) trimmed[id] = n;
  return { windows: [...ledger.windows.filter((w) => w.at >= at - KEEP_MS), { at, ms, parallel, counts: trimmed }] };
}

export interface Measured { perHour: number; windows: number; kills: number }

/**
 * Kills/h eines Monsters, gewichtet nach Alter (Halbwertszeit 24 h). Fenster mit gleicher Gruppenstaerke
 * (parallel) werden bevorzugt; gibt es davon weniger als 2, zaehlen alle. Fenster mit weniger als einem Viertel
 * der ueblichen Menge (Median der aktiven Fenster) gelten als An-/Auslauf und werden ausgelassen.
 */
export function measuredKph(ledger: KillLedger, monster: string, parallel: number, now: number): Measured | null {
  const active = ledger.windows.filter((w) => (w.counts[monster] || 0) >= MIN_ACTIVE_KILLS);
  if (!active.length) return null;
  const rates = active.map((w) => (w.counts[monster]! * 3600_000) / w.ms).sort((a, b) => a - b);
  const median = rates[Math.floor(rates.length / 2)]!;
  const full = active.filter((w) => (w.counts[monster]! * 3600_000) / w.ms >= median / 4);
  const same = full.filter((w) => w.parallel === parallel);
  const use = same.length >= 2 ? same : full;
  let sum = 0, weight = 0, kills = 0;
  for (const w of use) {
    const wt = Math.pow(0.5, Math.max(0, now - w.at) / HALF_LIFE_MS) * w.ms;
    sum += (w.counts[monster]! * 3600_000 / w.ms) * wt; weight += wt; kills += w.counts[monster]!;
  }
  return weight > 0 ? { perHour: sum / weight, windows: use.length, kills } : null;
}
