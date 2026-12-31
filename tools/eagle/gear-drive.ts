// Farm-Treiber: setzt die Entscheidung von farm.ts um. planMove ist rein (testbar), der Rest in gear-service.ts.
import { farmingAreas } from "../../dashboard/lib/farming-areas.ts";
export interface MovePlan {
  kind: "none" | "busy" | "cooldown" | "stay" | "move" | "relocate" | "nospawn" | "tooFew";
  why: string;
  leader?: string; monsterId?: string;
  location?: Record<string, unknown>;
  /** Umzug ueber /party-api/navigate-to-monster (Phoenix-Patrouille starten oder beenden) statt ueber den Farm-Befehl. */
  navigate?: boolean; order?: string[];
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

export function planMove(state: AnyObj, choice: { monsterId: string; mapId?: string } | null, now: number, lastSwitchAt: number, avoid?: { x: number; y: number; map: string } | null, opts: { urgent?: boolean } = {}): MovePlan {
  if (!choice) return { kind: "none", why: "nichts zu farmen" };
  const leader: string | undefined = state.leader || undefined;
  const lead: AnyObj = (leader && state.characters?.[leader]) || {};
  const fresh = (x: AnyObj | null | undefined) => x && !(x.epoch && now - x.epoch > 20 * 60_000);
  // Die eigene Phoenix-Patrouille ist ein Konvoi, der sich Region fuer Region erneuert; sie haelt den Treiber nicht fest (sonst wechselt er nie mehr weg).
  const patrol = state.activeConvoy?.purpose === "phoenix-patrol";
  const busy = (fresh(state.activeConvoy) && !patrol) || lead.activeEvent || lead.activeEventId || state.monsterHunt || lead.dungeon?.cave || lead.map === "crypt" || lead.rip;
  if (!leader) return { kind: "busy", why: "kein Anfuehrer" };
  const members: string[] = lead.gameParty || [];
  if (members.length < 2) return { kind: "tooFew", why: "weniger als 2 Kaempfer in der Gruppe", leader };
  if (busy) return { kind: "busy", why: "Anfuehrer beschaeftigt (Event, Konvoi, Hunt, Dungeon oder tot)", leader };
  if (choice.monsterId === "phoenix") {
    const order = state.phoenixRouteOrder as string[] | undefined;
    if (!Array.isArray(order) || order.length !== 5) return { kind: "nospawn", why: "keine gespeicherte Phoenix-Route (fuenf Regionen) in der Konsole", leader, monsterId: "phoenix" };
    if (state.phoenixPatrolActive || patrol) return { kind: "stay", why: "Phoenix-Patrouille laeuft bereits", leader, monsterId: "phoenix" };
    if (lastSwitchAt && now - lastSwitchAt < COOLDOWN_MS && !opts.urgent) return { kind: "cooldown", why: `Abkuehlzeit (${Math.round((now - lastSwitchAt) / 1000)} s)`, leader, monsterId: "phoenix" };
    return { kind: "move", why: "Phoenix-Patrouille starten", leader, monsterId: "phoenix", navigate: true, order: order.slice() };
  }
  const bestiary = (state.bestiaryCatalog || []).find((m: AnyObj) => m.id === choice.monsterId);
  const av = avoid ?? null;
  const legacyRec = av ? bestiary?.spawnRecords?.find((r: AnyObj) => r.map === av.map && r.x === av.x && r.y === av.y && !(r.restrictions || []).length && r.boundary) || spawnFor(state, choice.monsterId, choice.mapId) : spawnFor(state, choice.monsterId, choice.mapId);
  let rec: AnyObj | null = legacyRec;
  // Die Konsole nimmt Reisebefehle nur fuer ihre eigenen Farm-Areas an (genau diese map/x/y; sonst HTTP 400 "farming area no longer available").
  // Rohe Spawns aus dem Bestiary passen oft nicht (der Fire Spirit hat zwei Spawns, die Konsole fuehrt eine Area). Deshalb den Ort aus den Areas waehlen.
  let areaMode = false;
  const choices = state.monsterChoices as AnyObj[] | undefined;
  if (choices?.length) {
    const areas = farmingAreas(choices as never, [choice.monsterId]) as unknown as AnyObj[];
    if (!areas.length) return { kind: "nospawn", why: `keine Farm-Area fuer ${choice.monsterId} in der Konsole`, leader, monsterId: choice.monsterId };
    const holds = (a: AnyObj, p: { map: string; x: number; y: number } | null | undefined) => !!p && !!a.boundary && a.map === p.map && p.x >= a.boundary[0] && p.x <= a.boundary[2] && p.y >= a.boundary[1] && p.y <= a.boundary[3];
    const wanted = avoid ? areas.find((a) => holds(a, avoid)) : undefined;
    if (avoid && !wanted) avoid = null; // Ausweichplatz ist keine Farm-Area: normal weiter
    const spot = legacyRec ? { map: legacyRec.map as string, x: Number(legacyRec.x), y: Number(legacyRec.y) } : null;
    const area = wanted || areas.find((a) => holds(a, spot)) || (choice.mapId ? areas.find((a) => a.map === choice.mapId) : undefined) || areas[0]!;
    rec = { map: area.map, mapName: area.mapName, x: area.x, y: area.y, boundary: area.boundary, polygon: area.polygon };
    areaMode = true;
  }
  if (!rec) return { kind: "nospawn", why: `kein Spawngebiet fuer ${choice.monsterId}`, leader, monsterId: choice.monsterId };
  const inside = lead.map === rec.map && lead.x >= rec.boundary[0] - 120 && lead.x <= rec.boundary[2] + 120 && lead.y >= rec.boundary[1] - 120 && lead.y <= rec.boundary[3] + 120;
  const current: string | undefined = (state.monsterFocus || [])[0];
  const since = now - lastSwitchAt;
  const location = { id: `${rec.map}:${rec.x},${rec.y}`, map: rec.map, mapName: rec.mapName, x: rec.x, y: rec.y, boundary: rec.boundary, polygon: rec.polygon, monsterIds: [choice.monsterId] };
  // Ausweichplatz wegen Andrang: auch wenn das Ziel schon jagt; nur nach der Abkuehlzeit.
  if (avoid) {
    if (lastSwitchAt && since < COOLDOWN_MS) return { kind: "cooldown", why: `Abkuehlzeit (${Math.round(since / 1000)} s)`, leader, monsterId: choice.monsterId };
    if (!inside || (!areaMode && rec.x !== avoid.x)) return { kind: "relocate", why: "Ausweichplatz wegen Andrang", leader, monsterId: choice.monsterId, location };
    return { kind: "stay", why: "Gruppe steht schon am Ausweichplatz", leader, monsterId: choice.monsterId };
  }
  if (current === choice.monsterId) {
    if (inside || since < RELOCATE_AFTER_MS) return { kind: "stay", why: "Gruppe jagt das Ziel bereits", leader, monsterId: choice.monsterId };
    return { kind: "relocate", why: "Gruppe steht nicht im Spawngebiet", leader, monsterId: choice.monsterId, location };
  }
  if (lastSwitchAt && since < COOLDOWN_MS && !opts.urgent) return { kind: "cooldown", why: `Abkuehlzeit (${Math.round(since / 1000)} s)`, leader, monsterId: choice.monsterId };
  // Laeuft die Phoenix-Patrouille, beendet nur navigate-to-monster sie sauber.
  return { kind: "move", why: `wechsle von ${current || "nichts"} zu ${choice.monsterId}`, leader, monsterId: choice.monsterId, location, ...(state.phoenixPatrolActive ? { navigate: true } : {}) };
}
