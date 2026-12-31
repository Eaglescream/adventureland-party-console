// TrackTrix-Modus: /eagle/tracktrix (GET = Stand, POST = an/aus). Schickt die Gruppe zur naechsten schnell erreichbaren Stufe.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { buildPlan, partyPower, pickTarget, rarePatch, stuckOn, type Plan, type Step } from "../../runtime/tracktrix/plan.ts";
import { dangerousMonsters } from "../../runtime/gear-plan/danger.ts";
import { planMove } from "./gear-drive.ts";

type AnyObj = Record<string, any>;
export const HOLD_FILE = "tracktrix-hold.json";

export function createTracktrixService(_root: string, data: string, port = 3010) {
  const file = path.join(data, "tracktrix.json"), hold = path.join(data, HOLD_FILE);
  let enabled = false;
  let target: { monsterId: string; next: number } | null = null;
  // Seltene-Jagd-Schalter, die dieser Modus selbst gesetzt hat.
  let added: string[] = [];
  // Ziele, bei denen jemand gestorben ist: dauerhaft meiden.
  let died: string[] = [];
  try { const saved = JSON.parse(readFileSync(file, "utf8")); enabled = saved.enabled === true; target = saved.target || null; added = Array.isArray(saved.added) ? saved.added : []; died = Array.isArray(saved.died) ? saved.died : []; } catch { /* neu */ }
  let message = "Aus", plan: Plan = { steps: [], rare: [], risky: [], slow: [], done: 0 }, current: Step | null = null;
  let lastSwitchAt = 0, moving = "", tries = 0, stuckSince = 0;
  let seenDeath: string | null = null;
  const unreachable = new Map<string, number>();
  const base = `http://127.0.0.1:${port}`;
  function save() {
    mkdirSync(data, { recursive: true });
    const tmp = file + ".tmp"; writeFileSync(tmp, JSON.stringify({ enabled, target, added, died }, null, 1)); renameSync(tmp, file);
  }
  async function post(pathname: string, body: unknown) {
    const response = await fetch(base + pathname, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as AnyObj).error || `HTTP ${response.status}`);
  }
  function blocked(now: number): string[] {
    let danger: string[] = [];
    try { if (existsSync(path.join(data, "gear-danger.json"))) danger = dangerousMonsters(JSON.parse(readFileSync(path.join(data, "gear-danger.json"), "utf8"))); } catch { /* optional */ }
    return [...danger, ...died, ...[...unreachable].filter(([, until]) => until > now).map(([id]) => id)];
  }
  async function syncRare(state: AnyObj, rare: Plan["rare"]) {
    const change = rarePatch(rare, state.passiveHunting?.rules || {}, added);
    if (Object.keys(change.rules).length) await post("/party-api/rare-hunting", { rules: change.rules });
    if (change.added.join() !== added.join()) { added = change.added; save(); }
  }
  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      if (!enabled) {
        if (existsSync(hold)) rmSync(hold, { force: true });
        if (added.length) await syncRare((await (await fetch(base + "/party-api/state")).json()) as AnyObj, []);
        message = "Aus"; return;
      }
      const state = (await (await fetch(base + "/party-api/state")).json()) as AnyObj;
      const lead = (state.characters?.[state.leader || ""] || {}) as AnyObj;
      const names: string[] = lead.gameParty || [];
      const chars = names.map((n) => state.characters?.[n] as AnyObj).filter((c) => c && c.ctype !== "merchant");
      const reader = chars.find((c) => c.tracktrix?.active && c.monsterAchievements);
      if (!reader) { message = "Warte auf TrackTrix-Daten (mindestens ein Kaempfer muss die TrackTrix tragen)"; return; }
      const now = Date.now();
      // Die Rueckkehr-Meldung steht laenger: jeden Tod nur einmal und nie rueckwirkend zaehlen.
      const deathConvoy = state.activeConvoy?.label === "Returning after party death" ? String(state.activeConvoy.id) : "";
      const death = chars.some((c) => c.rip) || (seenDeath !== null && deathConvoy !== "" && deathConvoy !== seenDeath);
      seenDeath = deathConvoy || seenDeath || "";
      if (death && target) {
        died.push(target.monsterId); const name = current?.name || target.monsterId; target = null; save();
        message = `Jemand ist gestorben: ${name} wird ab jetzt ausgelassen`; return;
      }
      plan = buildPlan(state.bestiaryCatalog || [], reader.monsterAchievements, partyPower(chars), blocked(now));
      // Nur waehlbare Monster: die Konsole lehnt sonst die ganze Liste ab.
      const known = new Set(((state.monsterChoices || []) as AnyObj[]).map((m) => m.id));
      plan.rare = plan.rare.filter((r) => known.has(r.monsterId));
      await syncRare(state, plan.rare);
      const encounter = state.rareHuntState?.encounter;
      if (encounter) { message = `Seltener Spawn: ${encounter.target?.mtype || "unterwegs"}`; return; }
      // Unterwegs an einem Brocken haengen geblieben: abbrechen (Stadt) und dieses Ziel vorerst meiden.
      const wall = stuckOn(state.activeConvoy, partyPower(chars));
      if (!wall) stuckSince = 0;
      else if (!stuckSince) stuckSince = now;
      else if (target && now - stuckSince >= 40_000) {
        unreachable.set(target.monsterId, now + 6 * 3600_000); target = null; stuckSince = 0; save();
        await post("/party-api/town-party", {});
        message = `Weg blockiert durch ${wall}: zur Stadt, Ziel vorerst ausgelassen`; return;
      }
      current = pickTarget(plan, target);
      if (!current) { message = "Alle erreichbaren Stufen sind voll"; return; }
      const changed = !target || target.monsterId !== current.monsterId || target.next !== current.next;
      if (changed) { target = { monsterId: current.monsterId, next: current.next }; save(); }
      writeFileSync(hold, JSON.stringify({ until: now + 10 * 60_000, monsterId: current.monsterId }));
      const move = planMove(state, { monsterId: current.monsterId, mapId: current.mapId }, now, lastSwitchAt, null, { urgent: changed });
      if (move.kind === "busy" || move.kind === "tooFew") { message = move.why; return; }
      if (move.kind !== "move" && move.kind !== "relocate") { message = `Jagt ${current.name}`; return; }
      tries = moving === current.monsterId && move.kind === "relocate" ? tries + 1 : 0;
      moving = current.monsterId;
      if (tries >= 3) { unreachable.set(current.monsterId, now + 6 * 3600_000); target = null; save(); message = `${current.name} nicht erreichbar, ueberspringe`; return; }
      if (move.navigate) await post("/party-api/navigate-to-monster", { monsterId: move.monsterId });
      else {
        if (move.kind === "move") await post("/party-api/focus", { character: move.leader, monsterFocus: [move.monsterId] });
        await post("/party-api/command", { character: move.leader, type: "party-monster-travel", location: move.location, farmingMonsterIds: [move.monsterId], label: `TrackTrix: ${current.name}` });
      }
      lastSwitchAt = now; message = `Unterwegs zu ${current.name}`;
    } catch (error) { message = `Fehler: ${error instanceof Error ? error.message : String(error)}`; }
    finally { busy = false; }
  }
  const view = () => ({ enabled, message, current, next: plan.steps.filter((s) => s.monsterId !== current?.monsterId).slice(0, 4), open: plan.steps.length, done: plan.done, rare: plan.rare, risky: plan.risky, died, slow: plan.slow });
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    tick,
    boot() { timer = setInterval(() => void tick(), 20_000); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); },
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/tracktrix") return false;
      res.setHeader("Content-Type", "application/json");
      try {
        if (req.method === "POST") {
          let text = ""; for await (const chunk of req) text += chunk;
          const next = (JSON.parse(text || "{}") as AnyObj).enabled;
          if (typeof next === "boolean" && next !== enabled) { enabled = next; target = null; lastSwitchAt = 0; stuckSince = 0; save(); void tick(); message = next ? "Startet..." : "Aus"; }
        }
        res.end(JSON.stringify(view()));
      } catch (error) { res.statusCode = 500; res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
      return true;
    },
  };
}
