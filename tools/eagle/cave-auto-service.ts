// Cave of Many Dreams automatisch: solange "Auto-Travel" laeuft, werden Begegnungen vorsichtig beantwortet, Gefallene wiederbelebt, der Auto-Travel nach
// einer Begegnung wieder gestartet und die Gruppe nach Ablauf der Zeit zur normalen Aufgabe zurueckgegeben. Alles ueber dieselbe API wie das Dashboard
// (POST /party-api/daily-dungeons). Jedes Ereignis geht nach data/cave-runs.jsonl; Stand und Schalter unter /eagle/cave-auto.
import { chooseOption, effectOf, worthBuying } from "../../runtime/dungeons/cave-policy.ts";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

type AnyObj = Record<string, any>;
export const POLL_MS = 2000, MAX_LOG_BYTES = 6_000_000;

export interface Plan { kind: "vote" | "revive" | "resume" | "release" | "waypoint" | "buy" | "none"; body?: AnyObj; note?: string }
export interface Memory { heldSince?: number; idleSince?: number; tried?: Record<string, number>; escort?: { run: string; floor: number; since: number; sentAt?: number; travelEnd?: number; room?: string }; lastTarget?: string; bought: Record<string, number>; lastWaypoint: number; intent: boolean; lastProgress: boolean | null; votes: Record<string, { at: number; n: number }>; revived: Record<string, { at: number; n: number }>; lastResume: number; run?: string }
export const newMemory = (): Memory => ({ bought: {}, lastWaypoint: 0, intent: false, lastProgress: null, votes: {}, revived: {}, lastResume: 0 });

const firstCave = (view: AnyObj) => (view.members || []).map((m: AnyObj) => m.observation?.cave).find(Boolean) as AnyObj | undefined;
const allFresh = (view: AnyObj) => (view.members || []).length > 0 && (view.members || []).every((m: AnyObj) => m.fresh);

const IDLE_MS = 45_000, MIN_REMAINING_MS = 45_000;
/** Auto-Travel ist aus (z. B. nach den Pflichtraeumen) und die Gruppe steht herum: offene Raeume (Farm/Kampf/Begegnung) selbst anlaufen. */
function leftoverRoom(view: AnyObj, memory: Memory, now: number): Plan | null {
  const d: AnyObj = view.state || {}, cave = firstCave(view), members: AnyObj[] = view.members || [];
  const idle = d.phase === "active" && !!cave && allFresh(view) && !d.progress?.enabled && !d.travel && !cave.paused && !memory.escort
    && !(cave.choice && !cave.choice.resolved) && members.every((m) => m.observation?.alive) && Number(cave.remainingMs) > MIN_REMAINING_MS;
  if (!idle) { memory.idleSince = undefined; return null; }
  memory.idleSince ||= now;
  if (now - memory.idleSince < IDLE_MS) return null;
  const points: AnyObj[] = cave!.points || [], from = points.find((p) => p.id === memory.lastTarget);
  const tried = (memory.tried ||= {});
  const open = points.filter((p) => p.done === false && !p.exit && !p.down && !p.locked && (tried[p.id] || 0) < 2);
  const gap = (p: AnyObj) => (from && from.map === p.map ? Math.hypot(p.x - from.x, p.y - from.y) : 0);
  const next = open.sort((a, b) => gap(a) - gap(b))[0];
  if (!next) return null;
  tried[next.id] = (tried[next.id] || 0) + 1;
  memory.idleSince = now; memory.lastTarget = next.id;
  return { kind: "waypoint", note: `Offener Raum: ${next.label || next.id}`, body: { action: "waypoint", run: d.run, map: next.map, x: next.x, y: next.y, operationId: `auto:room:${d.run}:${now}` } };
}

/** Reine Entscheidung fuer einen Takt. Veraendert nur das Gedaechtnis (Absicht, Zaehler), nie den Zustand der Gruppe. */
export function decide(view: AnyObj, memory: Memory, now: number): Plan {
  const d: AnyObj = view.state || {};
  if (d.phase === "idle" || !d.phase) { memory.intent = false; memory.lastProgress = null; memory.run = undefined; return { kind: "none" }; }
  const members: AnyObj[] = view.members || [];
  const paused = members.some((m) => m.observation?.cave?.paused);
  const enabled = !!d.progress?.enabled;
  if (d.phase === "active" && d.run && memory.run !== d.run) { memory.run = d.run; memory.intent = true; memory.escort = undefined; memory.bought = {}; memory.tried = {}; memory.idleSince = undefined; } // Beim Betreten gilt Auto-Travel als gewuenscht
  if (enabled) memory.intent = true;
  else if (memory.lastProgress === true && !paused && d.phase === "active" && !memory.escort && members.every((m) => m.observation?.alive !== false)) memory.intent = false; // Nutzer hat Auto-Travel ausgeschaltet oder manuell gesteuert
  memory.lastProgress = enabled;
  if (d.travel?.target?.id) memory.lastTarget = String(d.travel.target.id); // Raum der Begegnung = zuletzt angefahrenes Ziel
  // Beendeter Besuch: ohne Freigabe steuert die Konsole die Gruppe nicht mehr. Das Gedaechtnis geht bei einem Neustart verloren,
  // deshalb nach 60 s auch ohne Auto-Lauf freigeben.
  const over = d.phase === "held" && !d.pendingEvent && allFresh(view) && members.every((m) => m.observation?.cave === null);
  if (!over) memory.heldSince = undefined;
  else if (memory.intent || now - (memory.heldSince ??= now) >= 60_000)
    return { kind: "release", body: { action: "release", operationId: `auto:release:${now}` }, note: "Zeit abgelaufen oder Lauf beendet" };
  const leftover = leftoverRoom(view, memory, now);
  if (leftover) return leftover;
  if (!memory.intent || !allFresh(view)) return { kind: "none" };

  if (d.phase !== "active") return { kind: "none" };
  const cave = firstCave(view);
  if (!cave) return { kind: "none" };
  const choice = cave.choice as AnyObj | undefined;
  const open = !!choice && !choice.resolved;

  if (open && choice) {
    const seen = memory.votes[choice.id] || { at: 0, n: 0 };
    const missing = (d.participants || []).filter((n: string) => !choice.votes?.[n]);
    if (!missing.length || choice.deadline - now < 1500 || seen.n >= 4 || now - seen.at < 6000) return { kind: "none" };
    const pick = chooseOption(choice as any, { gold: Number(cave.gold) || 0, amber: Number(cave.amber) || 0 });
    if (!pick) return { kind: "none", note: `keine sichere Option bei "${choice.title}" - bitte selbst entscheiden` };
    memory.votes[choice.id] = { at: now, n: seen.n + 1 };
    if (pick.effect === "escort") memory.escort = { run: String(d.run), floor: Number(cave.floor), since: now, room: memory.lastTarget };
    return { kind: "vote", note: `${choice.title}: ${pick.option} (${pick.reason})`, body: { action: "vote", run: d.run, choice: choice.id, option: pick.option,
      confirmed: pick.cost > 0 || pick.amber > 0 ? true : undefined, cost: pick.cost, amber: pick.amber, operationId: `auto:vote:${d.run}:${choice.id}:${seen.n + 1}` } };
  }
  const fallen = members.find((m) => m.observation?.alive === false);
  if (fallen) {
    const seen = memory.revived[fallen.name] || { at: 0, n: 0 };
    if (seen.n >= 6 || now - seen.at < 15000) return { kind: "none" };
    memory.revived[fallen.name] = { at: now, n: seen.n + 1 };
    return { kind: "revive", note: `${fallen.name} wiederbeleben`, body: { action: "revival", run: d.run, operationId: `auto:revive:${d.run}:${fallen.name}:${seen.n + 1}` } };
  }
  const allAlive = members.every((m) => m.observation?.alive);
  // Shop: nach geloester Begegnung den teuren Gegenstand kaufen, solange ein Mitglied beim Haendler steht.
  if (choice?.resolved && choice.shop && allAlive && !memory.bought[choice.id]) {
    const near = members.find((m) => m.observation?.cave?.choice?.id === choice.id && m.observation?.cave?.choice?.shop?.nearby);
    if (near && worthBuying(choice.shop, Number(cave.gold) || 0)) {
      memory.bought[choice.id] = now;
      return { kind: "buy", note: `Shop: ${choice.shop.name} fuer ${choice.shop.price} Gold kaufen`, body: { action: "buy", run: d.run, choice: choice.id, cost: choice.shop.price, confirmed: true, operationId: `auto:buy:${d.run}:${choice.id}` } };
    }
  }
  // Escort: der Schuetzling gilt erst als abgeliefert, wenn er an den Treppen (nach unten) ankommt. Dorthin per Wegpunkt laufen.
  const esc = memory.escort;
  if (esc && (esc.run !== d.run || esc.floor !== Number(cave.floor) || now - esc.since > 8 * 60_000)) memory.escort = undefined;
  else if (esc) {
    const down = (cave.points || []).find((p: AnyObj) => p.down && !p.exit);
    if (d.travel && esc.sentAt) esc.travelEnd = now; // laeuft noch: Zeitpunkt der letzten Reise merken
    // Die Treppen bleiben zu, solange das Stockwerk nicht fertig ist: erst die uebrigen Pflichtraeume (normale Reise), dann mit dem Schuetzling zu den Treppen.
    const others = (cave.points || []).filter((p: AnyObj) => p.required && !p.done && !p.exit && !p.down && p.id !== esc.room && p.map === down?.map);
    if (!down || !down.locked) { memory.escort = undefined; }
    else if (others.length) { /* Escort zurueckgestellt: unten faellt die Automatik auf Auto-Travel zurueck */ }
    else if (!paused && allAlive && !d.travel && now - memory.lastWaypoint > 10_000) {
      // Die 30 s Wartezeit auf die Auszahlung beginnen erst, wenn die Reise zu den Treppen zu Ende ist (sie dauert selbst oft mehr als 2 Minuten).
      if (esc.sentAt && now - Math.max(esc.sentAt, esc.travelEnd || 0) > 30_000) { memory.escort = undefined; return { kind: "none", note: "Escort nicht abgeschlossen - bitte selbst pruefen" }; }
      memory.lastWaypoint = now; esc.sentAt ||= now;
      return { kind: "waypoint", note: "Escort: zu den Treppen nach unten laufen", body: { action: "waypoint", run: d.run, map: down.map, x: down.x, y: down.y, operationId: `auto:escort:${d.run}:${now}` } };
    }
    if (memory.escort && !others.length) return { kind: "none" };
  }
  if (!paused && !enabled && !d.travel && allAlive && now - memory.lastResume > 8000 && !Object.keys(d.commands || {}).some((n) => ["vote", "revival", "buy", "talk"].includes(d.commands[n]?.action) && !(members.find((m) => m.name === n)?.observation?.action?.id === d.commands[n]?.id && members.find((m) => m.name === n)?.observation?.action?.status === "complete") && !(d.commands[n]?.action === "vote" && members.find((m) => m.name === n)?.observation?.cave?.choice?.resolved)))
    { memory.lastResume = now; return { kind: "resume", note: "Auto-Travel nach Begegnung/Wiederbelebung wieder starten", body: { action: "progress", enabled: true, operationId: `auto:resume:${d.run}:${now}` } }; }
  return { kind: "none" };
}

export function createCaveAuto(_root: string, data: string, port = 3010) {
  const file = path.join(data, "cave-runs.jsonl"), settingsFile = path.join(data, "cave-auto.json");
  let enabled = true;
  try { if (existsSync(settingsFile)) enabled = JSON.parse(readFileSync(settingsFile, "utf8")).enabled !== false; } catch { /* Standard: an */ }
  const memory = newMemory(), origin = `http://127.0.0.1:${port}`;
  let busy = false, message = "Wartet auf einen Cave-Lauf"; const recent: AnyObj[] = [];
  let lastChoiceId = "", lastResolved = "", lastFloor = -1, lastAlive: Record<string, boolean> = {}, lastPhase = "", lastTravel = "", travelAt = 0, lastStairs = "";
  function log(event: string, extra: AnyObj = {}, view?: AnyObj) {
    const cave = view ? firstCave(view) : undefined;
    const row = { t: new Date().toISOString(), event, run: view?.state?.run, floor: cave?.floor, remainingMs: cave?.remainingMs, gold: cave?.gold, amber: cave?.amber, ...extra };
    try { mkdirSync(data, { recursive: true }); if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) renameSync(file, file + ".1"); appendFileSync(file, JSON.stringify(row) + "\n"); } catch { /* Protokoll darf nie stoeren */ }
    recent.unshift(row); recent.length = Math.min(recent.length, 25);
  }
  async function call(pathname: string, body?: unknown): Promise<AnyObj> {
    const response = await fetch(origin + pathname, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({})) as AnyObj;
    if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
    return json;
  }
  /** Beobachtung fuers Protokoll: Begegnung erschienen/aufgeloest, Stockwerk, Tod, Phase. */
  function observe(view: AnyObj) {
    const d = view.state || {}, cave = firstCave(view), choice = cave?.choice as AnyObj | undefined;
    if (d.phase !== lastPhase) { log("phase", { phase: d.phase, participants: d.participants }, view); lastPhase = d.phase; }
    // Wegzeiten: Dauer je Reisestufe (Gruppieren, Laufen) und je Ziel, damit sich zeigt, wo die Sekunden liegen.
    const travelKey = d.travel ? `${d.travel.target?.id}|${d.travel.stage}` : "";
    if (travelKey !== lastTravel) {
      const now = Date.now();
      if (lastTravel) log("travel-stage", { ended: lastTravel, ms: now - travelAt, next: travelKey || "arrived/idle" }, view);
      lastTravel = travelKey; travelAt = now;
    }
    // Treppenzustand: wann gehen sie auf (Escort-Beobachtung)? Nur bei Aenderung.
    const stairs = (cave?.points || []).find((p: AnyObj) => p.down && !p.exit);
    const stairsKey = cave && stairs ? `${cave.floor}|${stairs.locked ? "locked" : "open"}|${(cave.points || []).filter((p: AnyObj) => p.required && !p.done && !p.exit && !p.down).length}` : "";
    if (stairsKey && stairsKey !== lastStairs) { log("stairs", { state: stairsKey, escort: !!memory.escort }, view); }
    lastStairs = stairsKey;
    if (cave && cave.floor !== lastFloor) { log("floor", { floor: cave.floor }, view); lastFloor = cave.floor; }
    if (choice && choice.id !== lastChoiceId) {
      lastChoiceId = choice.id;
      log("choice", { id: choice.id, title: choice.title, options: choice.options.map((o: AnyObj) => ({ id: o.id, label: o.label, effect: effectOf(o as any), cost: o.cost, amber: o.amber, unavailable: o.unavailable })) }, view);
    }
    if (choice?.resolved && lastResolved !== choice.id) { lastResolved = choice.id; log("resolved", { id: choice.id, title: choice.title, votes: choice.votes, result: choice.resultLabel, summary: choice.summary }, view); }
    for (const m of view.members || []) {
      const alive = m.observation?.alive;
      if (alive === false && lastAlive[m.name] !== false) log("death", { name: m.name }, view);
      if (alive === true && lastAlive[m.name] === false) log("alive-again", { name: m.name }, view);
      if (typeof alive === "boolean") lastAlive[m.name] = alive;
    }
  }
  async function tick() {
    if (busy) return; busy = true;
    try {
      const view = await call("/party-api/daily-dungeons");
      observe(view);
      if (!enabled) { message = "Aus"; return; }
      const plan = decide(view, memory, Date.now());
      if (plan.note) message = plan.note;
      else if (view.state?.phase && view.state.phase !== "idle") message = memory.intent ? "Auto-Lauf aktiv" : "Auto-Travel aus: keine Automatik";
      else message = "Wartet auf einen Cave-Lauf";
      if (plan.kind === "none" && plan.note) { if (!recent.length || recent[0].event !== "no-safe-option" || recent[0].note !== plan.note) log("no-safe-option", { note: plan.note }, view); return; }
      if (plan.kind === "none" || !plan.body) return;
      try { await call("/party-api/daily-dungeons", plan.body); log("auto-" + plan.kind, { note: plan.note, body: plan.body }, view); }
      catch (error) { log("auto-failed", { kind: plan.kind, error: error instanceof Error ? error.message : String(error), body: plan.body }, view); message = "Fehler: " + (error instanceof Error ? error.message : String(error)); }
    } catch (error) { message = "Fehler: " + (error instanceof Error ? error.message : String(error)); }
    finally { busy = false; }
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    tick, memory,
    boot() { timer = setInterval(() => void tick(), POLL_MS); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); },
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/cave-auto") return false;
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        let text = ""; for await (const chunk of req) text += chunk;
        try { const body = JSON.parse(text || "{}"); if (typeof body.enabled === "boolean") { enabled = body.enabled; mkdirSync(data, { recursive: true }); writeFileSync(settingsFile, JSON.stringify({ enabled })); } } catch { /* ignorieren */ }
      }
      res.end(JSON.stringify({ enabled, intent: memory.intent, message, recent: recent.slice(0, 12) }));
      return true;
    },
  };
}
