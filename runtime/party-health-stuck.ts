// Haengende Gruppenmitglieder erkennen: laenger untaetig und nicht im Kampf, waehrend der Anfuehrer woanders ist.
// Rein und testbar; die Wiederherstellung (return-leader) loest tools/eagle/stuck-service.ts aus.
export interface Seen {
  name: string; map: string; x: number; y: number; moving: boolean; rip: boolean; fresh: boolean;
  lastAttackAt: number; busy: boolean;
}
export interface StuckOptions { idleMs: number; separation: number; cooldownMs: number; maxPerHour: number }
export const EVENT_RETURN_IDLE_MS = 10 * 60_000;
export const STUCK_DEFAULTS: StuckOptions = { idleMs: 3 * 60_000, separation: 600, cooldownMs: 5 * 60_000, maxPerHour: 3 };
interface Track { map: string; x: number; y: number; since: number; lastAct: number; acts: number[] }

export function createStuckTracker(options: Partial<StuckOptions> = {}) {
  const opt = { ...STUCK_DEFAULTS, ...options };
  const tracks = new Map<string, Track>();
  /** Liefert die Namen, die jetzt per return-leader nachgeholt werden sollen. */
  /** `idleMs` ueberschreibt die Standard-Wartezeit (z. B. laengere Geduld im Event-Rueckweg). */
  function observe(members: Seen[], leaderName: string, paused: boolean, now: number, idleMs: number = opt.idleMs): string[] {
    const leader = members.find((m) => m.name === leaderName);
    const out: string[] = [];
    for (const m of members) {
      const track = tracks.get(m.name);
      const same = track && track.map === m.map && Math.hypot(track.x - m.x, track.y - m.y) < 5;
      if (!track || !same) tracks.set(m.name, { map: m.map, x: m.x, y: m.y, since: now, lastAct: track?.lastAct ?? 0, acts: track?.acts ?? [] });
      const t = tracks.get(m.name)!;
      if (paused || !leader || m.name === leaderName || !m.fresh || !leader.fresh || m.rip || leader.rip || m.busy || leader.busy || m.moving) continue;
      if (now - t.since < idleMs || now - m.lastAttackAt < idleMs) continue;
      const apart = leader.map !== m.map || Math.hypot(leader.x - m.x, leader.y - m.y) > opt.separation;
      if (!apart) continue;
      if (now - t.lastAct < opt.cooldownMs) continue;
      t.acts = t.acts.filter((at) => now - at < 3_600_000);
      if (t.acts.length >= opt.maxPerHour) continue;
      out.push(m.name);
    }
    return out;
  }
  function acted(name: string, now: number) {
    const t = tracks.get(name); if (!t) return;
    t.lastAct = now; t.acts.push(now); t.since = now;
  }
  return { observe, acted, options: opt };
}

// Ganze Gruppe steht nach einem Event still: Event-Rueckweg/Hunt warten auf einen Konvoi, der schon gescheitert ist.
export const GROUP_STALL_MS = 10 * 60_000;
export interface GroupStallOptions { stallMs: number; cooldownMs: number; maxPerHour: number }
export function createGroupStallTracker(options: Partial<GroupStallOptions> = {}) {
  const opt = { stallMs: GROUP_STALL_MS, cooldownMs: 20 * 60_000, maxPerHour: 3, ...options };
  let since = -1; let acts: number[] = [];
  /** `waiting`: Event-Rueckweg offen oder Hunt `paused-event`. `members`: Kaempfer der Gruppe. Liefert true, wenn jetzt eingegriffen werden soll. */
  function observe(waiting: boolean, members: Seen[], now: number): boolean {
    const quiet = waiting && members.length > 0 && members.every((m) => m.fresh && !m.rip && !m.busy && !m.moving);
    if (!quiet) { since = -1; return false; }
    if (since < 0) since = now;
    if (now - since < opt.stallMs || members.some((m) => now - m.lastAttackAt < opt.stallMs)) return false;
    acts = acts.filter((at) => now - at < 3_600_000);
    if (acts.length >= opt.maxPerHour || (acts.length && now - acts[acts.length - 1] < opt.cooldownMs)) return false;
    return true;
  }
  function acted(now: number) { acts.push(now); since = now; }
  return { observe, acted, options: opt };
}
