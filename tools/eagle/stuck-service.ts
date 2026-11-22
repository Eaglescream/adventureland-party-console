// Haengende Kaempfer automatisch nachholen: wer laenger untaetig ist, nicht kaempft und weit vom Anfuehrer entfernt steht,
// bekommt denselben Befehl wie der Knopf "Return to leader" (POST /party-api/command {type: "return-leader"}).
import { createGroupStallTracker, createStuckTracker, EVENT_RETURN_IDLE_MS, type Seen } from "../../runtime/party-health-stuck.ts";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

type AnyObj = Record<string, any>;
export interface StuckEvent { at: number; name: string; detail: string }

export function seenFrom(state: AnyObj, now: number): { members: Seen[]; leader: string; paused: string; idleMs?: number } {
  const leader = String(state.leader || "");
  const lead = state.characters?.[leader];
  const names: string[] = Array.isArray(lead?.gameParty) ? lead.gameParty : [];
  const members: Seen[] = [];
  for (const name of names) {
    const c = state.characters?.[name]; if (!c || c.ctype === "merchant") continue;
    members.push({ name, map: String(c.map), x: Number(c.x) || 0, y: Number(c.y) || 0, moving: !!c.moving, rip: !!c.rip,
      fresh: now - Number(c.seenAt || 0) < 15_000, lastAttackAt: Number(c.combat?.lastAttackAt) || 0,
      busy: !!(c.dungeon?.cave || c.cave || c.joinedEvent || c.mapEvent || c.map === "crypt") });
  }
  // Absichtliche Gruppentrennung oder fremde Ablaeufe: nichts anfassen.
  let paused = "";
  // Event-Rueckweg: nicht pausieren (dort hing die Gruppe 40 min auf einen Nachzuegler), aber laenger warten.
  const idleMs = state.eventReturn?.phase ? EVENT_RETURN_IDLE_MS : undefined;
  if (state.townCycle) paused = "Town-Zyklus";
  else if (state.farmingPolicy === "scatter") paused = "Scatter-Modus";
  return { members, leader, paused, idleMs };
}

/** Wartet die Gruppe auf etwas, das nicht mehr kommt? Event-Rueckweg offen, Hunt `paused-event`, oder Rueckkehr zu Daisy, die der Konvoi nicht schafft ("Return route held ..."). */
export function groupWaiting(state: AnyObj): boolean {
  if (state.farmingPolicy !== "hunt") return false;
  const hunt = state.monsterHunt || {};
  return !!(state.eventReturn?.phase || hunt.stage === "paused-event"
    || (hunt.stage === "returning" && /held|paused/i.test(String(hunt.message || ""))));
}

export function createStuckService(_root: string, data: string, port = 3010) {
  const file = path.join(data, "stuck-watch.json");
  let enabled = true;
  try { if (existsSync(file)) enabled = JSON.parse(readFileSync(file, "utf8")).enabled !== false; } catch { /* Standard: an */ }
  const tracker = createStuckTracker();
  const groupStall = createGroupStallTracker();
  const events: StuckEvent[] = [];
  let busy = false, lastMessage = "";
  const origin = `http://127.0.0.1:${port}`;
  async function api(pathname: string, body?: unknown): Promise<AnyObj> {
    const response = await fetch(origin + pathname, body === undefined ? undefined
      : { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({})) as AnyObj;
    if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
    return json;
  }
  async function tick() {
    if (busy || !enabled) return; busy = true;
    try {
      const state = await api("/party-api/state"), now = Date.now();
      const { members, leader, paused, idleMs } = seenFrom(state, now);
      let crypt = false;
      try { const c = await api("/eagle/crypt"); crypt = !!c.run && c.run.phase !== "idle"; } catch { /* Dienst optional */ }
      const stuck = tracker.observe(members, leader, !!paused || crypt, now, idleMs);
      const waiting = !paused && !crypt && groupWaiting(state);
      if (groupStall.observe(waiting, members, now)) {
        const detail = `Gruppe steht >10 min (Event-Rueckweg: ${state.eventReturn?.phase || "-"}, Hunt: ${state.monsterHunt?.stage}, Konvoi: ${state.activeConvoy?.phase || "-"})`;
        groupStall.acted(now);
        events.unshift({ at: now, name: "group", detail }); events.length = Math.min(events.length, 30);
        await api("/party-api/town-party", {});
        await new Promise((resolve) => setTimeout(resolve, 45_000));
        await api("/party-api/farming-mode", { mode: "hunt" });
        lastMessage = `Gruppe neu gestartet (${detail})`;
        return;
      }
      lastMessage = paused ? `Pausiert: ${paused}` : crypt ? "Pausiert: Crypt-Lauf" : "Ueberwacht";
      for (const name of stuck) {
        const me = members.find((m) => m.name === name)!, lead = members.find((m) => m.name === leader)!;
        const detail = `steht seit >3 min bei ${me.map} ${Math.round(me.x)},${Math.round(me.y)}, Anfuehrer ${lead.map} ${Math.round(lead.x)},${Math.round(lead.y)}`;
        await api("/party-api/command", { type: "return-leader", character: name });
        tracker.acted(name, now);
        events.unshift({ at: now, name, detail }); events.length = Math.min(events.length, 30);
        lastMessage = `${name} nachgeholt (${detail})`;
      }
    } catch (error) { lastMessage = `Fehler: ${error instanceof Error ? error.message : String(error)}`; }
    finally { busy = false; }
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    tick,
    boot() { timer = setInterval(() => void tick(), 20_000); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); },
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/stuck-watch") return false;
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        let text = ""; for await (const chunk of req) text += chunk;
        try { const body = JSON.parse(text || "{}"); if (typeof body.enabled === "boolean") { enabled = body.enabled; mkdirSync(data, { recursive: true }); writeFileSync(file, JSON.stringify({ enabled })); } } catch { /* ignorieren */ }
      }
      res.end(JSON.stringify({ enabled, message: lastMessage, events }));
      return true;
    },
  };
}
