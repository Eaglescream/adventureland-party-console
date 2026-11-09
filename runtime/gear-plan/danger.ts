// Erlittener Schaden je Monster (Spotwahl). Quelle: HP-Verlauf der Kaempfer aus /party-api/state, alle paar Sekunden abgetastet.
// Gemessen wird der NETTO-Verlust (Heilung des Priesters mindert ihn): echter Schaden ist mindestens so hoch. Tode sind exakt.
type AnyObj = Record<string, any>;

export interface CharDanger { loss: number; maxDrop: number; minPct: number; deaths: number; seconds: number }
export interface MonsterDanger { seconds: number; chars: Record<string, CharDanger>; lastAt: number }
export type DangerDb = Record<string, MonsterDanger>;

export const MAX_GAP_MS = 60_000; // laengere Luecken (Neustart, Pause) zaehlen nicht
const last = new Map<string, { at: number; hp: number; rip: boolean; monster: string }>();

export function resetDangerMemory() { last.clear(); }
const blank = (): CharDanger => ({ loss: 0, maxDrop: 0, minPct: 100, deaths: 0, seconds: 0 });

/** Ein Messpunkt. Gibt die neue DB zurueck (Eingabe bleibt unveraendert). Das Farmziel ist das Ziel der Gruppe (partyFarmingMonsterType, sonst monsterFocus). */
export function observeDanger(db: DangerDb, state: AnyObj, now: number): DangerDb {
  const monster: string | undefined = state.partyFarmingMonsterType || (state.monsterFocus || [])[0];
  if (!monster) return db;
  const next: DangerDb = JSON.parse(JSON.stringify(db));
  for (const [name, c] of Object.entries((state.characters || {}) as AnyObj)) {
    if (!c || c.ctype === "merchant" || typeof c.hp !== "number" || !(c.max_hp > 0)) continue;
    const before = last.get(name);
    last.set(name, { at: now, hp: c.hp, rip: !!c.rip, monster });
    if (!before || before.monster !== monster || now - before.at > MAX_GAP_MS || now <= before.at) continue;
    const rec = (next[monster] ??= { seconds: 0, chars: {}, lastAt: now });
    const d = (rec.chars[name] ??= blank());
    const dt = (now - before.at) / 1000;
    d.seconds += dt;
    if (!before.rip && c.rip) d.deaths++;
    if (!c.rip && before.hp > c.hp && !before.rip) { const drop = before.hp - c.hp; d.loss += drop; d.maxDrop = Math.max(d.maxDrop, drop); }
    if (!c.rip) d.minPct = Math.min(d.minPct, Math.round(100 * c.hp / c.max_hp));
    rec.lastAt = now;
  }
  for (const rec of Object.values(next)) rec.seconds = Math.max(0, ...Object.values(rec.chars).map((x) => x.seconds));
  return next;
}

/** Monster, bei denen schon jemand gestorben ist: der Planer waehlt sie nicht. */
export function dangerousMonsters(db: DangerDb): string[] {
  return Object.entries(db).filter(([, r]) => Object.values(r.chars).some((c) => c.deaths > 0)).map(([id]) => id);
}

/** Anzeige: Schaden je Sekunde fuer die Gruppe und jede Figur. */
export function dangerView(db: DangerDb) {
  const out: Record<string, { seconds: number; dangerous: boolean; group: { dps: number; loss: number; deaths: number; maxDrop: number }; perChar: Record<string, CharDanger & { dps: number }> }> = {};
  for (const [id, r] of Object.entries(db)) {
    const chars = Object.entries(r.chars);
    const loss = chars.reduce((s, [, c]) => s + c.loss, 0);
    const secs = Math.max(1, ...chars.map(([, c]) => c.seconds));
    out[id] = {
      seconds: Math.round(secs), dangerous: chars.some(([, c]) => c.deaths > 0),
      group: { dps: loss / secs, loss, deaths: chars.reduce((s, [, c]) => s + c.deaths, 0), maxDrop: Math.max(0, ...chars.map(([, c]) => c.maxDrop)) },
      perChar: Object.fromEntries(chars.map(([n, c]) => [n, { ...c, dps: c.seconds ? c.loss / c.seconds : 0 }])),
    };
  }
  return out;
}
