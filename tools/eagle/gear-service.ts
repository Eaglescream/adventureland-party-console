// Gearplaner-Dienst: /eagle/gear-plan (GET = Stand mit Pruefmeldungen, POST = Aktion).
// Zustand liegt in <data>/gear-plans.json (atomar geschrieben, mit .bak der Vorversion).
// Aendert nichts an Charakteren; der Farm-Treiber folgt in einer spaeteren Phase.
import { deferWhileMerchantWorks, planMerchant, stepRequest } from "../../runtime/gear-plan/merchant.ts";
import { addCrowdSample, alternatives, averagePlayers, crowdLevel, crowdedLongEnough, observeCrowd, pickAlternative, type CrowdSample } from "../../runtime/gear-plan/crowd.ts";
import { decideJobs, inFlight, type JobBook } from "../../runtime/gear-plan/jobs.ts";
import { rankRows } from "../../runtime/gear-plan/rank.ts";
import { gainOfRow, loadNative } from "./gear-power.ts";
import { planEquips, safeToEquip } from "../../runtime/gear-plan/equip.ts";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, copyFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import vm from "node:vm";
import { apply, describe, farmGate, normalizeSettings, type Action } from "../../runtime/gear-plan/settings.ts";
import type { GameItems } from "../../runtime/gear-plan/validate.ts";
import type { Assignment, GearPlan, GearSettings } from "../../runtime/gear-plan/types.ts";
import { gameData2, liveNeeds, readParty, liveDecider } from "./gear-live.ts";
import { createAcquisition, describeItem } from "./acquisition-service.ts";
import { planMove } from "./gear-drive.ts";
import { appendFileSync, rmSync } from "node:fs";
import { chooseFarmTarget, shouldKeepSticky } from "../../runtime/gear-plan/farm.ts";
import { observeDanger, dangerView, dangerousMonsters, dangerTarget, monsterDeathRate, type DangerDb } from "../../runtime/gear-plan/danger.ts";
import { blockedList, unblockMonster } from "../../runtime/gear-plan/blocked.ts";
import { addWindow, type KillLedger } from "../../runtime/gear-plan/kills.ts";
import { addSample, type RateLedger } from "../../runtime/gear-plan/rates.ts";

/** Ohne "allowRisky" werden Monster mit mehr Angriff nicht automatisch gejagt. */
const RISKY_ATTACK = 500;
/** Craft-Routen, die insgesamt laenger dauern, liefern keine Farmziele und keine Zutaten-Reserve (z. B. 570 h fuer cave_amber). */
const CRAFT_ROUTE_CAP_HOURS = 300;

export function createGearService(root: string, data: string, port = 3010) {
  const file = path.join(data, "gear-plans.json");
  let items: GameItems | null = null;
  let settings: GearSettings | null = null;
  // Gemessene Einnahmen: alle 10 Minuten das Gesamtgold festhalten (Auswertung in runtime/gear-plan/rates.ts).
  const ratesFile = path.join(data, "gear-rates.json");
  function readLedger(): RateLedger { try { return JSON.parse(readFileSync(ratesFile, "utf8")) as RateLedger; } catch { return { samples: [] }; } }
  const killsFile = path.join(data, "gear-kills.json");
  function readKills(): KillLedger { try { return JSON.parse(readFileSync(killsFile, "utf8")) as KillLedger; } catch { return { windows: [] }; } }
  function writeJson(file: string, value: unknown) {
    mkdirSync(data, { recursive: true });
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(value));
    renameSync(tmp, file);
  }
  let lastSampleAt = 0;
  async function sample() {
    try {
      const base = `http://127.0.0.1:${port}`;
      const state = (await (await fetch(`${base}/party-api/state`)).json()) as { characters?: Record<string, { gold?: number }>; bank?: { gold?: number } } & Record<string, unknown>;
      const now = Date.now();
      const total = Object.values(state.characters || {}).reduce((sum, c) => sum + (Number(c?.gold) || 0), 0) + (Number(state.bank?.gold) || 0);
      if (total) writeJson(ratesFile, addSample(readLedger(), now, total));
      // Kills der letzten Messspanne aus der Konsolen-Metrik, zusammen mit der Gruppenstaerke von damals.
      const from = lastSampleAt && now - lastSampleAt < 1_500_000 ? lastSampleAt : now - 600_000;
      const metrics = (await (await fetch(`${base}/party-api/metrics/kills?from=${from}&to=${now}&dayFrom=${from}&dayTo=${now}`)).json()) as { elapsedMs?: number; monsters?: { monster: string; count: number }[] };
      lastSampleAt = now;
      const counts: Record<string, number> = {};
      for (const row of metrics.monsters || []) if (Number(row.count) > 0) counts[row.monster] = Number(row.count);
      const party = readParty(state, gameData2(root));
      if (Object.keys(counts).length) writeJson(killsFile, addWindow(readKills(), now, now - from, party.parallel, counts));
    } catch { /* Host noch nicht bereit: naechster Versuch in 10 Minuten */ }
  }
  setTimeout(() => void sample(), 60_000).unref();
  setInterval(() => void sample(), 600_000).unref();
  async function computeNeeds() {
    const view = describe(load(), { items: gameItems() }) as { presets: { plan: GearPlan }[]; plans: { plan: GearPlan }[]; assignments: Assignment[]; farm: { maxHoursPerItem: number } };
    return liveNeeds({ root, data, base: `http://127.0.0.1:${port}`, exclude: blockedNow(), plans: [...view.presets, ...view.plans].map((e) => e.plan), assignments: view.assignments, maxHoursPerItem: view.farm.maxHoursPerItem, buyBudgetPct: (view.farm as { buyBudgetPct?: number }).buyBudgetPct, buyPriceFactor: (view.farm as { buyPriceFactor?: number }).buyPriceFactor, spotMode: (view.farm as { spotMode?: "auto" | "aoe" | "single" }).spotMode, ledger: readLedger(), kills: readKills() });
  }
  // Farm-Treiber: nur bei enabled && !dryRun. Haelt "XP optimized" zurueck, solange es etwas zu farmen gibt (Datei gear-farm-hold.json).
  const holdFile = path.join(data, "gear-farm-hold.json");
  const farmLog = path.join(data, "gear-farm.jsonl");
  // Nicht erreichbare Ziele: nach 3 Umzugsversuchen ohne Ankunft wird das Monster 6 Stunden gesperrt (Datei gear-farm-black.json).
  const blackFile = path.join(data, "gear-farm-black.json");
  const readBlack = (): Record<string, number> => { try { return JSON.parse(readFileSync(blackFile, "utf8")) as Record<string, number>; } catch { return {}; } };
  // Erlittener Schaden je Monster: alle 10 s HP der Kaempfer abtasten (siehe danger.ts). Wo schon jemand gestorben ist, waehlt der Planer nicht mehr.
  const dangerFile = path.join(data, "gear-danger.json");
  const readDanger = (): DangerDb => { try { return JSON.parse(readFileSync(dangerFile, "utf8")) as DangerDb; } catch { return {}; } };
  let dangerDb: DangerDb | null = null;
  let dangerIdle = 0;
  async function dangerSample() {
    try {
      // Gear aus: nur jeder dritte Takt (30 s statt 10 s), der Zustand ist 30 MB gross.
      if (!load().farm.enabled && dangerIdle++ % 3 !== 0) return;
      const state = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as Record<string, unknown>;
      const before = new Set(dangerousMonsters(dangerDb ?? readDanger()));
      dangerDb = observeDanger(dangerDb ?? readDanger(), state, Date.now());
      // Rueckzug: wird das aktuelle Farmziel gerade gefaehrlich (dritter Tod innerhalb einer Stunde, auch bei der Phoenix-Patrouille), nicht auf den 5-Minuten-Takt und die Abkuehlzeit warten.
      const target = dangerTarget(state as Record<string, unknown>);
      if (target && !before.has(target) && dangerousMonsters(dangerDb).includes(target) && Date.now() - lastRetreatAt > 60_000) {
        lastRetreatAt = Date.now();
        note("retreat", { monster: target, why: "Zu viele Tode beim Farmen (3 pro Stunde): Ziel gesperrt, Gruppe wird zurueckgeholt" });
        void drive(true);
      }
      if (++dangerTicks % 6 === 0) writeJson(dangerFile, dangerDb);
    } catch { /* Host noch nicht bereit */ }
  }
  let dangerTicks = 0;
  let lastRetreatAt = 0;
  setInterval(() => void dangerSample(), 10_000).unref();
  const blockedNow = (): string[] => [...Object.entries(readBlack()).filter(([, until]) => until > Date.now()).map(([id]) => id), ...dangerousMonsters(dangerDb ?? readDanger())];
  const tries = new Map<string, number>();
  let lastSwitchAt = 0;
  const note = (evt: string, extra: Record<string, unknown> = {}) => { try { appendFileSync(farmLog, JSON.stringify({ t: new Date().toISOString(), evt, ...extra }) + "\n"); } catch { /* Protokoll ist optional */ } };
  async function drive(urgent = false) {
    try {
      const farm = load().farm;
      if (!farmGate(farm).drive) { rmSync(holdFile, { force: true }); return; }
      const base = `http://127.0.0.1:${port}`;
      const needs = await computeNeeds();
      const decision = chooseFarmTarget(needs.shopping, { pin: farm.pin, maxHoursPerItem: farm.maxHoursPerItem, maxAttack: farm.allowRisky ? undefined : RISKY_ATTACK, exclude: blockedNow(), maxCraftRouteHours: CRAFT_ROUTE_CAP_HOURS, deathRate: (id, attack) => monsterDeathRate(dangerDb ?? readDanger(), id, attack) });
      if (!decision.choice) { rmSync(holdFile, { force: true }); return; }
      // Ziel nicht ohne Not wechseln: ein Ziel, das eben gewaehlt wurde und noch zulaessig ist, behaelt der Treiber mindestens 90 Minuten.
      // Hintergrund: die Zeitgrenze haengt am Marktwert und schwankt, dadurch fiel ein Ziel zeitweise heraus und das Farmen sprang zwischen Monstern.
      const stickyFile = path.join(data, "gear-farm-sticky.json");
      let sticky: { monsterId: string; since: number } | null = null;
      try { sticky = JSON.parse(readFileSync(stickyFile, "utf8")); } catch { sticky = null; }
      const stickyCandidate = sticky ? decision.candidates.find((c) => c.monsterId === sticky!.monsterId) : undefined;
      // Haftung nur ohne festes Ziel des Nutzers und solange kein deutlich besseres Ziel (1,5-fache Wertung) da ist.
      const keep = stickyCandidate && !decision.choice.reason.startsWith("festes Ziel") && shouldKeepSticky(stickyCandidate, decision.choice, Date.now() - sticky!.since) ? stickyCandidate : undefined;
      if (keep) decision.choice = keep;
      else if (!sticky || sticky.monsterId !== decision.choice.monsterId || Date.now() - sticky.since >= 90 * 60_000) writeJson(stickyFile, { monsterId: decision.choice.monsterId, since: Date.now() });
      writeFileSync(holdFile, JSON.stringify({ until: Date.now() + 20 * 60_000, monsterId: decision.choice.monsterId }));
      const state = (await (await fetch(`${base}/party-api/state`)).json()) as Record<string, unknown>;
      // Andrang: war das Gebiet 10 Minuten durchgehend voll und gibt es einen freien oder unbekannten Platz, dorthin ausweichen.
      const nowMs = Date.now();
      const crowdNow = observeCrowd(state as Record<string, any>, nowMs);
      const hist = readCrowd();
      const alt = crowdNow && crowdedLongEnough(hist, crowdNow.areaId, nowMs) ? pickAlternative(state as Record<string, any>, decision.choice.monsterId, hist, nowMs, crowdNow.areaId) : null;
      if (alt) note("crowd", { monster: decision.choice.monsterId, from: crowdNow!.areaId, to: `${alt.map}:${alt.x},${alt.y}`, level: alt.level, players: crowdNow!.players.length });
      const plan = planMove(state, decision.choice, nowMs, lastSwitchAt, alt ? { x: alt.x, y: alt.y, map: alt.map } : null, { urgent });
      if (plan.kind !== "move" && plan.kind !== "relocate") { if (plan.kind !== "stay") note(plan.kind, { why: plan.why, monster: decision.choice.monsterId }); return; }
      const headers = { "Content-Type": "application/json", Origin: base };
      if (plan.navigate) {
        // Phoenix-Patrouille starten (gespeicherte Route) oder beenden: nur navigate-to-monster stoppt sie sauber.
        const rn = await fetch(`${base}/party-api/navigate-to-monster`, { method: "POST", headers, body: JSON.stringify({ monsterId: plan.monsterId, ...(plan.order ? { phoenixRouteOrder: plan.order } : {}) }) });
        lastSwitchAt = Date.now(); tries.clear();
        note(plan.kind, { monster: plan.monsterId, items: decision.choice.items, http: rn.status, via: "navigate-to-monster" });
        return;
      }
      if (plan.kind === "move") await fetch(`${base}/party-api/focus`, { method: "POST", headers, body: JSON.stringify({ character: plan.leader, monsterFocus: [plan.monsterId] }) });
      const r = await fetch(`${base}/party-api/command`, { method: "POST", headers, body: JSON.stringify({ character: plan.leader, type: "party-monster-travel", location: plan.location, farmingMonsterIds: [plan.monsterId], label: `Gear farm: ${plan.monsterId} fuer ${decision.choice.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}` }) });
      // Umzuege auf einen Ausweichplatz (Andrang) zaehlen nicht als "nicht erreichbar": sonst sperrt ein schwer erreichbarer Ausweichplatz das ganze Monster.
      const count = plan.kind === "relocate" && !alt ? (tries.get(plan.monsterId!) || 0) + 1 : 1;
      tries.clear(); tries.set(plan.monsterId!, count);
      if (count >= 3) {
        writeJson(blackFile, { ...readBlack(), [plan.monsterId!]: Date.now() + 6 * 3600_000 });
        tries.clear();
        note("unreachable", { monster: plan.monsterId, why: "dreimal losgeschickt, nie im Spawngebiet angekommen; 6 h gesperrt" });
      }
      lastSwitchAt = Date.now();
      note(plan.kind, { monster: plan.monsterId, items: decision.choice.items, http: r.status });
    } catch (e) { note("error", { message: e instanceof Error ? e.message : String(e) }); }
  }
  setInterval(() => void drive(), 300_000).unref();
  // Auto-Equip: Teile, die schon im Inventar des Charakters liegen, werden angelegt (nur bei enabled, nicht dryRun, autoEquip).
  const equipTried = new Map<string, number>();
  const jobsFile = path.join(data, "gear-jobs.json");
  const readJobs = (): JobBook => { try { return JSON.parse(readFileSync(jobsFile, "utf8")) as JobBook; } catch { return {}; } };
  // Uebergaben des Haendlers legen das Teil selbst an; Auto-Equip wartet darauf, damit sich beide nicht in die Quere kommen.
  async function equipDrive() {
    try {
      const farm = load().farm;
      if (!farmGate(farm).equip) return;
      const base = `http://127.0.0.1:${port}`;
      const state = (await (await fetch(`${base}/party-api/state`)).json()) as Record<string, any>;
      const now = Date.now();
      const headers = { "Content-Type": "application/json", Origin: base };
      for (const act of planEquips((await computeNeeds()).rows)) {
        if (act.kind !== "equip" || !safeToEquip(state, act.character)) continue;
        const key = `${act.character}|${act.slot}|${act.item}|${act.level}`;
        if (now - (equipTried.get(key) || 0) < 90_000) continue;
        // Eine laufende Uebergabe des Haendlers legt das Teil selbst an: Auto-Equip wartet auf sie.
        if (inFlight(readJobs(), "give", act.character, act.item, now)) continue;
        const held = (state.characters?.[act.character]?.items || []).map((e: any) => e?.item).find((it: any) => it && it.name === act.item && (it.level ?? 0) === act.level && !it.l);
        if (!held) continue;
        equipTried.set(key, now);
        const r = await fetch(`${base}/party-api/command`, { method: "POST", headers, body: JSON.stringify({ character: act.character, type: "equip", item: held }) });
        note("equip", { character: act.character, slot: act.slot, item: act.item, level: act.level, http: r.status });
      }
    } catch (e) { note("error", { message: e instanceof Error ? e.message : String(e) }); }
  }
  setInterval(() => void equipDrive(), 45_000).unref();
  // Haendler-Routine: verteilen, upgraden, compounden. Nur mit Farm-Schalter an UND autoMerchant; je Schritt hoechstens alle 30 Minuten.
  async function merchantDrive() {
    try {
      const farm = load().farm;
      // Uebungsmodus: der Haendler tut nichts (frueher lief er trotz dryRun live: Kaufauftrag, Verkaeufe, Upgrades).
      if (!farmGate(farm).merchant) return;
      const base = `http://127.0.0.1:${port}`;
      const state = (await (await fetch(`${base}/party-api/state`)).json()) as Record<string, any>;
      const merchant = state.merchantCharacter as string | undefined;
      if (!merchant) return;
      // Regeln und Kaufauftraege aendern nur Einstellungen und duerfen immer gesetzt werden. Koerperliche Schritte (holen, uebergeben, Scroll) nur bei freiem Haendler und ohne Reise.
      const busy = (state.merchantQueue || []).length > 8 || (() => { const cv = state.activeConvoy; return !!cv && !(cv.epoch && Date.now() - cv.epoch > 20 * 60_000); })();
      const now = Date.now();
      const headers = { "Content-Type": "application/json", Origin: base };
      let sent = 0, sentPhysical = 0;
      const decide = await liveDecider({ root, base, ledger: readLedger(), maxHoursPerItem: farm.maxHoursPerItem, safeHours: farm.safeHours, cheapHours: farm.cheapHours, riskOverrides: farm.riskOverrides });
      // Kaeufe haengen vom Gold ab: je Durchlauf hoechstens ein Viertel von Beutel- plus Bankgold (1 Mio. bleibt in Reserve), nie mehr als 20 Stueck je Teil.
      let budget = Math.max(0, (Number(state.characters?.[merchant]?.gold) || 0) + (Number(state.bank?.gold) || 0) - 1_000_000) * 0.25;
      const withdrawing = new Set(((state.withdrawals?.[merchant] || []) as any[]).map((w) => `${w.pack}:${w.slot}`));
      const needsNow = await computeNeeds();
      const steps = planMerchant(ranked(needsNow.rows, state, decide).map((r) => r.row), state, decide, needsNow.shopping, { maxCraftRouteHours: CRAFT_ROUTE_CAP_HOURS, bidPrice: (needsNow as { bidPrice?: (item: string, qty?: number) => { price: number; why: string } | null }).bidPrice, massBid: (needsNow as { massBid?: (item: string, hoursPerPiece: number, qty: number) => { price: number; why: string } | null }).massBid, shopSells: (needsNow as { shopSells?: (item: string) => boolean }).shopSells })
        .map((step) => { const req = stepRequest(step); return { step, path: req?.path ?? "/party-api/command", body: step.kind === "unsell" ? ({ type: "unsell", item: step.item } as Record<string, unknown>) : req?.body }; })
        .filter((x): x is { step: typeof x.step; path: string; body: Record<string, unknown> } => !!x.body);
      // Auftragsbuch: ein Schritt laeuft, bis er verschwindet (Fortschritt); erst nach 15 Minuten wird wiederholt, dann gemeldet.
      const book0 = readJobs();
      const keyOf = (x: { step: any; body: any }) => JSON.stringify(x.body);
      const metaOf = (x: { step: any }) => ({ kind: x.step.kind as string, target: x.step.target as string, ...("item" in x.step && x.step.item ? { item: x.step.item.name as string } : {}) });
      const decision = decideJobs(book0, steps.map((x) => ({ key: keyOf(x), meta: metaOf(x) })), now);
      const book = decision.book;
      for (const st of decision.stuck) note("stuck", { key: st.key.slice(0, 200), reason: st.reason });
      const allowed = new Set(decision.send);
      for (const x of steps) {
        const { step, body } = x;
        const key = keyOf(x);
        if (!allowed.has(key)) continue;
        const physical = ["stat", "give", "withdraw", "equip", "craft"].includes(step.kind);
        const skip = (): void => { if (book0[key]) book[key] = book0[key]!; else delete book[key]; };
        if (physical ? sentPhysical >= 6 : sent >= 20) { skip(); continue; }
        if (busy && !["rule", "upgradeRule", "upgradeRuleUpdate", "compound", "buy", "collect", "unsell", "keep", "bid"].includes(step.kind)) { skip(); continue; }
        if (deferWhileMerchantWorks(step.kind, state.merchantCurrent)) { skip(); continue; }
        if (step.kind === "withdraw" && withdrawing.has(`${step.pack}:${step.slot}`)) { skip(); continue; }
        let times = 1;
        if (step.kind === "buy") {
          const price = Number((gameItems()[step.item.name] as { g?: number } | undefined)?.g) || 0;
          times = price > 0 ? Math.min(step.count, Math.floor(budget / price)) : 0;
          if (times < 1) { skip(); continue; }
          budget -= times * price;
        }
        if (step.kind === "unsell") {
          const r = await fetch(`${base}/party-api/merchant/auto-npc-sale`, { method: "POST", headers, body: JSON.stringify({ action: "remove", item: step.item }) });
          sent += 1; note("merchant", { step: "unsell", target: step.target, item: step.item, times: 1, why: step.why, http: r.status }); continue;
        }
        let status = 0;
        for (let n = 0; n < times; n++) status = (await fetch(`${base}${x.path}`, { method: "POST", headers, body: JSON.stringify(body) })).status;
        if (step.kind === "upgradeRule" && status === 200 && step.quantity > 0)
          await fetch(`${base}/party-api/command`, { method: "POST", headers, body: JSON.stringify({ character: step.character, type: "update-auto-upgrade-rule", ruleKey: `${step.item.name}@+0`, tiers: step.tiers, quantity: step.quantity }) });
        if (physical) sentPhysical += 1; else sent += 1;
        note("merchant", { step: step.kind, target: step.target, item: "item" in step ? step.item : step.kind === "rule" ? step.rule : undefined, times, why: step.why, http: status });
      }
      writeJson(jobsFile, book);
    } catch (e) { note("error", { message: e instanceof Error ? e.message : String(e) }); }
  }
  setTimeout(() => void merchantDrive(), 60_000).unref();
  setInterval(() => void merchantDrive(), 120_000).unref();
  // Andrang (nur Anzeige): alle 30 s festhalten, was die Kaempfer an fremden Spielern um sich sehen.
  const crowdFile = path.join(data, "gear-crowd.json");
  function readCrowd(): CrowdSample[] { try { return JSON.parse(readFileSync(crowdFile, "utf8")) as CrowdSample[]; } catch { return []; } }
  async function crowdView() {
    const state = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as Record<string, any>;
    const now = Date.now();
    const crowd = observeCrowd(state, now);
    let history = readCrowd();
    if (!crowd) return { now: null, history: history.length, alternatives: [] };
    const avg = averagePlayers(history, crowd.areaId, now);
    const focus: string | undefined = (state.monsterFocus || [])[0] || Object.entries(crowd.monsters).sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      now: { ...crowd, level: crowdLevel(crowd.players.length), avgPlayers30min: avg.avg, samples: avg.samples },
      monster: focus || null,
      alternatives: focus ? alternatives(state, focus, history, now, crowd.areaId) : [],
    };
  }
  async function crowdSample() {
    try {
      if (!load().farm.enabled) return; // nur Anzeige fuer die Gear-Farm
      const state = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as Record<string, any>;
      const crowd = observeCrowd(state, Date.now());
      if (crowd) writeJson(crowdFile, addCrowdSample(readCrowd(), crowd));
    } catch { /* Host noch nicht bereit */ }
  }
  setInterval(() => void crowdSample(), 30_000).unref();
  let needsCache: { at: number; value: unknown } | null = null;

  let native: ReturnType<typeof loadNative> | undefined;
  /** Bedarfe nach Kampfwert-Zuwachs je Gold sortieren: Zeilen mit sofort anlegbarem Teil zuerst, dann der billigste Zuwachs. */
  function ranked(rows: any[], state: any, decide?: (item: string, level: number) => { best: { cost: number } | null } | null) {
    if (native === undefined) { try { const base = path.join(root, ".caracal/game_files"); const v = readdirSync(base).filter((n) => /^\d+$/.test(n)).sort((a, b) => Number(b) - Number(a))[0]; native = loadNative(path.join(base, v!)); } catch { native = null; } }
    if (!native) return rows.map((row) => ({ row, gain: 0, cost: null, priority: -1 }));
    const n = native;
    return rankRows(rows, (row) => gainOfRow(n, state, row), (row) => {
      if (row.stock && (!row.worn || row.stock.level > row.worn.level)) return 0;
      const from = row.worn && row.worn.name === row.item ? row.worn.level : 0;
      return decide?.(row.item, from)?.best?.cost ?? null;
    });
  }

  /** Spielversion nicht fest verdrahten: hoechste Nummer unter .caracal/game_files. */
  function gameItems(): GameItems {
    if (items) return items;
    try {
      const base = path.join(root, ".caracal/game_files");
      const version = readdirSync(base).filter((n) => /^\d+$/.test(n)).sort((a, b) => Number(b) - Number(a))[0];
      const box: { G?: { items?: GameItems } } = { G: {} };
      vm.createContext(box);
      vm.runInContext(readFileSync(path.join(base, version!, "data.js"), "utf8"), box);
      items = box.G?.items || {};
    } catch { items = {}; }
    return items!;
  }
  function load(): GearSettings {
    if (settings) return settings;
    try { settings = normalizeSettings(JSON.parse(readFileSync(file, "utf8"))); } catch { settings = normalizeSettings(null); }
    return settings;
  }
  function save(next: GearSettings) {
    mkdirSync(data, { recursive: true });
    if (existsSync(file)) copyFileSync(file, file + ".bak");
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, file);
    settings = next;
  }
  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let text = ""; for await (const chunk of req) text += chunk;
    try { return JSON.parse(text || "{}"); } catch { return {}; }
  }
  const acquisition = createAcquisition({ root, data, port, exclude: () => blockedNow(), ledger: readLedger, kills: readKills, deathRate: (id, attack) => monsterDeathRate(dangerDb ?? readDanger(), id, attack) });
  return {
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname === "/eagle/item-sources") {
        // Beschaffungswissen: ?item=<id> | ?monster=<id> | ?search=<Text> | ?all=1 (schreibt data/item-acquisition.json) | &text=1 fuer Klartext.
        res.setHeader("Content-Type", "application/json");
        try {
          const q = new URL(req.url || "", "http://x").searchParams;
          const rep = await acquisition.report(q.get("fresh") === "1");  // rep.router wird nicht mit ausgegeben
          const item = q.get("item"), monster = q.get("monster"), search = q.get("search");
          if (item) { const r = rep.items[item]; if (!r) { res.statusCode = 404; res.end(JSON.stringify({ error: "unbekanntes Item" })); } else { const qty = Number(q.get("qty")) || 0, forQty = qty > 1 ? await acquisition.options(item, qty) : null; const view = { ...r, ...(forQty ? { qty, best: forQty[0] ?? null, options: forQty } : {}) }; if (q.get("text") === "1") { res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end((qty > 1 ? `FUER ${qty.toLocaleString("de-DE")} STUECK:\n` : "") + describeItem(view, rep.monsters)); } else res.end(JSON.stringify(view)); } }
          else if (monster) { const m = rep.monsters[monster]; if (!m) { res.statusCode = 404; res.end(JSON.stringify({ error: "Monster ohne bekannte Drops" })); } else res.end(JSON.stringify(m)); }
          else if (search) { const s = search.toLowerCase(); res.end(JSON.stringify(Object.values(rep.items).filter((r) => r.item.includes(s) || r.name.toLowerCase().includes(s)).slice(0, 40).map((r) => ({ item: r.item, name: r.name, best: r.best })))); }
          else if (q.get("all") === "1") { const file = acquisition.persist(rep); res.end(JSON.stringify({ file, items: Object.keys(rep.items).length, monsters: Object.keys(rep.monsters).length })); }
          else res.end(JSON.stringify({ at: rep.at, items: Object.keys(rep.items).length, monsters: Object.keys(rep.monsters).length, hint: "?item=<id>&text=1, ?monster=<id>, ?search=<Text>, ?all=1" }));
        } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) })); }
        return true;
      }
      if (pathname === "/eagle/gear-blocked") {
        res.setHeader("Content-Type", "application/json");
        try {
          if (req.method === "POST") {
            const id = String((await body(req)).id || "");
            if (!/^[a-z0-9_]+$/i.test(id)) { res.statusCode = 400; res.end(JSON.stringify({ error: "invalid monster id" })); return true; }
            const next = unblockMonster(dangerDb ?? readDanger(), readBlack(), id);
            dangerDb = next.danger; writeJson(dangerFile, next.danger); writeJson(blackFile, next.black); tries.delete(id);
            note("unblock", { monster: id, why: "von Hand entsperrt" });
          }
          const state = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as { bestiaryCatalog?: { id: string; name?: string }[] };
          const names = new Map((state.bestiaryCatalog || []).map((m) => [m.id, m.name || m.id] as [string, string]));
          res.end(JSON.stringify({ blocked: blockedList(dangerDb ?? readDanger(), readBlack(), names, Date.now()) }));
        } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) })); }
        return true;
      }
      if (pathname === "/eagle/gear-danger") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(dangerView(dangerDb ?? readDanger())));
        return true;
      }
      if (pathname === "/eagle/gear-crowd") {
        res.setHeader("Content-Type", "application/json");
        try { res.end(JSON.stringify(await crowdView())); } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) })); }
        return true;
      }
      if (pathname === "/eagle/gear-needs") {
        res.setHeader("Content-Type", "application/json");
        try {
          if (!needsCache || Date.now() - needsCache.at > 60_000) needsCache = { at: Date.now(), value: await computeNeeds() };
          const farm = load().farm;
          const value = needsCache.value as { shopping: Parameters<typeof chooseFarmTarget>[0]; rows: Parameters<typeof planEquips>[0] };
          const decision = chooseFarmTarget(value.shopping, { pin: farm.pin, maxHoursPerItem: farm.maxHoursPerItem, maxAttack: farm.allowRisky ? undefined : RISKY_ATTACK, exclude: blockedNow(), maxCraftRouteHours: CRAFT_ROUTE_CAP_HOURS, deathRate: (id, attack) => monsterDeathRate(dangerDb ?? readDanger(), id, attack) });
          const live = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as Record<string, any>;
          const dec = await liveDecider({ root, base: `http://127.0.0.1:${port}`, ledger: readLedger(), maxHoursPerItem: farm.maxHoursPerItem, safeHours: farm.safeHours, cheapHours: farm.cheapHours, riskOverrides: farm.riskOverrides });
          const order = ranked(value.rows as any[], live, dec);
          res.end(JSON.stringify({ ...value, farm, decision, jobs: Object.entries(readJobs()).map(([k, e]) => ({ step: e.meta?.kind, target: e.meta?.target, item: e.meta?.item, tries: e.tries, ageMin: Math.round((Date.now() - e.first) / 60000), stuck: e.stuck?.reason })).sort((a, b) => Number(!!b.stuck) - Number(!!a.stuck) || b.ageMin - a.ageMin), equips: planEquips(value.rows), ranking: order.slice(0, 12).map((r) => ({ character: r.row.character, slot: r.row.slot, item: r.row.item, gain: Math.round(r.gain * 100) / 100, cost: r.cost == null ? null : Math.round(r.cost), priority: r.priority })), merchant: planMerchant(order.map((r) => r.row), live, dec, value.shopping, { maxCraftRouteHours: CRAFT_ROUTE_CAP_HOURS, bidPrice: (value as { bidPrice?: (item: string, qty?: number) => { price: number; why: string } | null }).bidPrice, massBid: (value as { massBid?: (item: string, hoursPerPiece: number, qty: number) => { price: number; why: string } | null }).massBid, shopSells: (value as { shopSells?: (item: string) => boolean }).shopSells }) }));
        } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) })); }
        return true;
      }
      if (pathname !== "/eagle/gear-plan") return false;
      needsCache = null;
      res.setHeader("Content-Type", "application/json");
      let outcome: { result?: unknown; error?: string } = {};
      if (req.method === "POST") {
        const result = apply(load(), (await body(req)) as unknown as Action);
        if (result.error) { res.statusCode = 400; res.end(JSON.stringify({ error: result.error })); return true; }
        if (result.changed) save(result.settings);
        outcome = { result: result.result };
      }
      res.end(JSON.stringify({ ...describe(load(), { items: gameItems() }), ...outcome }));
      return true;
    },
  };
}
