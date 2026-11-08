// Auftragsbuch der Haendler-Routine: jeder Schritt hat eine Identitaet (Befehl), und das Buch merkt sich, was in Arbeit ist.
// Ein Schritt wird erst wieder gesendet, wenn er verschwunden war (Fortschritt) oder nach der Frist unveraendert noch ansteht (Wiederholung).
// Taucht derselbe Schritt immer wieder auf (Teil kehrt zurueck), gilt der Auftrag als haengend und wird gemeldet statt endlos wiederholt.
export const RETRY_AFTER_MS = 15 * 60_000;
export const STUCK_PAUSE_MS = 60 * 60_000;
export const RELAPSE_WINDOW_MS = 2 * 3600_000;
export const MAX_RELAPSES = 3;

export interface JobEntry {
  /** Wann der Schritt zuerst gesendet wurde (aktueller Durchlauf). */
  first: number;
  /** Letzter Versand. */
  last: number;
  tries: number;
  /** Zeitpunkte, an denen der Schritt nach Fortschritt wieder aufgetaucht ist. */
  relapses: number[];
  /** Zuletzt als Plan gesehen. */
  seen: number;
  stuck?: { since: number; reason: string };
  meta?: { kind: string; target: string; item?: string };
}
export type JobBook = Record<string, JobEntry>;

export interface JobDecision { send: string[]; book: JobBook; stuck: { key: string; reason: string }[]; }

/** keys: alle Schritte des aktuellen Plans (mit Meta). Liefert, was gesendet werden darf, und das fortgeschriebene Buch (ohne Seiteneffekte). */
export function decideJobs(book: JobBook, keys: { key: string; meta?: JobEntry["meta"] }[], now: number): JobDecision {
  const next: JobBook = {};
  const send: string[] = [];
  const stuck: { key: string; reason: string }[] = [];
  const current = new Set(keys.map((k) => k.key));
  // Verschwundene Schritte bleiben als Gedaechtnis erhalten (fuer Rueckfaelle), aber nur fuer die Rueckfall-Frist.
  for (const [key, e] of Object.entries(book)) {
    if (current.has(key)) continue;
    if (now - e.seen <= RELAPSE_WINDOW_MS) next[key] = { ...e, relapses: e.relapses.filter((t) => now - t <= RELAPSE_WINDOW_MS) };
  }
  for (const { key, meta } of keys) {
    const old = book[key];
    if (!old) { send.push(key); next[key] = { first: now, last: now, tries: 1, relapses: [], seen: now, ...(meta ? { meta } : {}) }; continue; }
    const gone = now - old.seen > 6 * 60_000; // mehr als drei Durchlaeufe nicht im Plan: Fortschritt war da
    const e: JobEntry = { ...old, seen: now, ...(meta ? { meta } : {}) };
    if (gone) {
      e.relapses = [...old.relapses.filter((t) => now - t <= RELAPSE_WINDOW_MS), now];
      if (e.relapses.length >= MAX_RELAPSES) {
        e.stuck = { since: now, reason: `Schritt kehrt immer wieder zurueck (${e.relapses.length}x in 2 h): das Teil geht nach dem Schritt verloren oder wird zurueckgeraeumt` };
        stuck.push({ key, reason: e.stuck.reason });
        e.relapses = [];
      } else { e.first = now; e.last = now; e.tries = 1; delete e.stuck; send.push(key); }
      next[key] = e; continue;
    }
    if (e.stuck) {
      if (now - e.stuck.since >= STUCK_PAUSE_MS) { delete e.stuck; e.tries = 1; e.last = now; send.push(key); }
      next[key] = e; continue;
    }
    if (now - e.last >= RETRY_AFTER_MS) {
      if (e.tries < 2) { e.tries += 1; e.last = now; send.push(key); }
      else { e.stuck = { since: now, reason: "keine Veraenderung nach zwei Versuchen (30 Minuten)" }; stuck.push({ key, reason: e.stuck.reason }); }
    }
    next[key] = e;
  }
  return { send, book: next, stuck };
}

/** Wird ein Schritt dieser Art fuer Zeile (Charakter, Teil) gerade bearbeitet? Fuer Auto-Equip: nicht dazwischenfunken. */
export function inFlight(book: JobBook, kind: string, target: string, item: string, now: number, within = 10 * 60_000): boolean {
  return Object.values(book).some((e) => e.meta?.kind === kind && e.meta.target === target && e.meta.item === item && !e.stuck && now - e.last <= within);
}
