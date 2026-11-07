// Farm-Treiber: setzt die Entscheidung von farm.ts um. planMove ist rein (testbar), der Rest in gear-service.ts.
export interface MovePlan {
  kind: "none" | "busy" | "cooldown" | "stay" | "move" | "relocate" | "nospawn" | "tooFew";
  why: string;
  leader?: string; monsterId?: string;
  location?: Record<string, unknown>;
}
type AnyObj = Record<string, any>;

export const COOLDOWN_MS = 10 * 60_000;
export const RELOCATE_AFTER_MS = 5 * 60_000;

export function spawnFor(state: AnyObj, monsterId: string, mapId?: string): AnyObj | null {
  const monster = (state.bestiaryCatalog || []).find((m: AnyObj) => m.id === monsterId);
  const recs = ((monster?.spawnRecords || []) as AnyObj[]).filter((r) => !(r.restrictions || []).length && r.boundary && r.x !== undefined);
  const preferred = mapId ? recs.filter((r) => r.map === mapId) : [];
  return (preferred.length ? preferred : recs).sort((a, b) => (b.count || 0) - (a.count || 0))[0] || null;
}

export function planMove(state: AnyObj, choice: { monsterId: string; mapId?: string } | null, now: number, lastSwitchAt: number, avoid?: { x: number; y: number; map: string } | null): MovePlan {
  if (!choice) return { kind: "none", why: "nichts zu farmen" };
  const leader: string | undefined = state.leader || undefined;
  const lead: AnyObj = (leader && state.characters?.[leader]) || {};
  const fresh = (x: AnyObj | null | undefined) => x && !(x.epoch && now - x.epoch > 20 * 60_000);
  const busy = fresh(state.activeConvoy) || lead.activeEvent || lead.activeEventId || state.monsterHunt || lead.dungeon?.cave || lead.rip;
  if (!leader) return { kind: "busy", why: "kein Anfuehrer" };
  const members: string[] = lead.gameParty || [];
  if (members.length < 2) return { kind: "tooFew", why: "weniger als 2 Kaempfer in der Gruppe", leader };
  if (busy) return { kind: "busy", why: "Anfuehrer beschaeftigt (Event, Konvoi, Hunt, Dungeon oder tot)", leader };
  const rec = avoid ? (state.bestiaryCatalog || []).find((m: AnyObj) => m.id === choice.monsterId)?.spawnRecords?.find((r: AnyObj) => r.map === avoid.map && r.x === avoid.x && r.y === avoid.y && !(r.restrictions || []).length && r.boundary) || spawnFor(state, choice.monsterId, choice.mapId) : spawnFor(state, choice.monsterId, choice.mapId);
  if (!rec) return { kind: "nospawn", why: `kein Spawngebiet fuer ${choice.monsterId}`, leader, monsterId: choice.monsterId };
  const inside = lead.map === rec.map && lead.x >= rec.boundary[0] - 120 && lead.x <= rec.boundary[2] + 120 && lead.y >= rec.boundary[1] - 120 && lead.y <= rec.boundary[3] + 120;
  const current: string | undefined = (state.monsterFocus || [])[0];
  const since = now - lastSwitchAt;
  const location = { id: `${rec.map}:${rec.x},${rec.y}`, map: rec.map, mapName: rec.mapName, x: rec.x, y: rec.y, boundary: rec.boundary, polygon: rec.polygon, monsterIds: [choice.monsterId] };
  // Ausweichplatz wegen Andrang: auch wenn das Ziel schon jagt; nur nach der Abkuehlzeit.
  if (avoid) {
    if (lastSwitchAt && since < COOLDOWN_MS) return { kind: "cooldown", why: `Abkuehlzeit (${Math.round(since / 1000)} s)`, leader, monsterId: choice.monsterId };
    if (!inside || rec.x !== avoid.x) return { kind: "relocate", why: "Ausweichplatz wegen Andrang", leader, monsterId: choice.monsterId, location };
    return { kind: "stay", why: "Gruppe steht schon am Ausweichplatz", leader, monsterId: choice.monsterId };
  }
  if (current === choice.monsterId) {
    if (inside || since < RELOCATE_AFTER_MS) return { kind: "stay", why: "Gruppe jagt das Ziel bereits", leader, monsterId: choice.monsterId };
    return { kind: "relocate", why: "Gruppe steht nicht im Spawngebiet", leader, monsterId: choice.monsterId, location };
  }
  if (lastSwitchAt && since < COOLDOWN_MS) return { kind: "cooldown", why: `Abkuehlzeit (${Math.round(since / 1000)} s)`, leader, monsterId: choice.monsterId };
  return { kind: "move", why: `wechsle von ${current || "nichts"} zu ${choice.monsterId}`, leader, monsterId: choice.monsterId, location };
}
