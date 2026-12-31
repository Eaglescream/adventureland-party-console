// Kampfsimulation fuer die Crypt nach den Server-Formeln (node/server.js: commence_attack/complete_attack, damage_multiplier,
// calculate_player_stats). Zeitschritte von 50 ms, fester Zufalls-Startwert: gleiche Werte ergeben dieselbe Bewertung.
// Verhalten der Gruppe wie in cryptHunt (characters/shared.js): alle laufen aufs Ziel und schlagen normal zu, der Priest heilt
// den Schwaechsten unter 75 %, Traenke wie im Kampf. Keine Skills (Party Heal, Curse, Dark Blessing) ausser skills=true.
import type { CryptMob, Fighter, Assessment, Rating } from "./crypt-assess.ts";
import { multiplier } from "./crypt-assess.ts";

const STEP = 50, LIMIT_MS = 600_000, RUNS = 40, START_DISTANCE = 300, RETREAT = 0.5;
const FEAR = [1, 0.6, 0.4, 0.2];
const MAGIC = new Set(["mage", "priest"]);
/** Zusatzmobs, die Bosse waehrend des Kampfes rufen (G.monsters.*.spawns). */
const ZAPPER = { hp: 6400, decayPerSecond: 300, damage: 1200, interval: 1000, radius: 300 };
const BAT = { attack: 50, frequency: 0.7, range: 35, speed: 24 };

type Any = Record<string, any>;
/** Live-Werte ohne kurzzeitige Effekte: Fear (Mobs auf einem), Dark Blessing, Fluch, Unsichtbarkeit, Energize, Sugar Rush. */
export function baseStats(c: Any): { attack: number; heal: number; frequency: number; armor: number; resistance: number } {
  const s = (c.combatStats || {}) as Any;
  const has = new Set(((c.conditions || []) as Any[]).map((x) => String(x?.id ?? x?.name ?? x)));
  let attack = Number(c.attack) || 0, heal = Number(s.heal) || 0, frequency = Number(c.frequency) || 1;
  let armor = Number(c.armor) || 0, resistance = Number(c.resistance) || 0;
  const fear = FEAR[Math.min(3, Number(s.fear) || 0)]!;
  attack /= fear; // heal bleibt wie gemeldet: ob Fear die Heilung senkt, haengt am Servermodus (vorsichtig)
  // Kurzzeit-Effekte auf den Schaden wirken als Prozentpunkte auf den Klassen-Output (Priest 40, sonst 100): beim Priest ist
  // Dark Blessing darum Faktor 65/40 (live 720 -> 1171). Die Heilstaerke (character.heal) haengt nicht am Output.
  const output = c.ctype === "priest" ? 40 : 100;
  attack *= output / (output + (has.has("darkblessing") ? 25 : 0) - (has.has("cursed") ? 20 : 0));
  if (has.has("invis")) attack /= 1.25;
  if (has.has("energized")) frequency -= 0.8;
  if (has.has("sugarrush")) frequency -= 2.4;
  if (has.has("warcry")) { frequency -= 0.1; armor -= 160; resistance -= 160; }
  return { attack: Math.round(attack), heal: Math.round(heal), frequency: Math.max(0.2, frequency), armor, resistance };
}

interface Unit { f: Fighter; hp: number; mp: number; x: number; attackAt: number; potionAt: number; minHp: number; poisonedUntil: number; cursedUntil: number; weakUntil: number; stacks: number; partyHealAt: number; }
interface Add { kind: "zapper" | "bat"; hp: number; x: number; nextAt: number; target: Unit | null }

function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function fight(mob: CryptMob, party: Fighter[], seed: number, skills: boolean) {
  const rand = rng(seed), roll = (chance = 0) => rand() * 100 < chance, spread = () => 0.9 + rand() * 0.2;
  const units: Unit[] = party.map((f) => ({ f, hp: f.hp, mp: f.mp ?? 5000, x: 0, attackAt: 0, potionAt: 0, minHp: 1, poisonedUntil: 0, cursedUntil: 0, weakUntil: 0, stacks: 0, partyHealAt: 0 }));
  const abilities = (mob.abilities || {}) as Any;
  let hp = mob.hp * 1, x = START_DISTANCE, target: Unit | null = null, mobAttackAt = 0, t = 0;
  let angerAt = (abilities.anger?.cooldown || 0) * rand(), healAt = (abilities.healing?.cooldown || 0) * rand();
  let curseAt = 0, weakAt = 0, spawnAt = 0, mobCursedUntil = 0, curseReadyAt = 0, blessAt = 0, blessedUntil = 0;
  const adds: Add[] = [];
  let firstDeath = "";
  const alive = () => units.filter((u) => u.hp > 0);
  const damageUnit = (u: Unit, amount: number, source: string) => {
    u.hp -= amount; u.minHp = Math.min(u.minHp, Math.max(0, u.hp) / u.f.hp);
    if (u.hp <= 0 && !firstDeath) firstDeath = `${u.f.name} (${source}, nach ${Math.round(t / 1000)} s)`;
  };
  const fearOf = (u: Unit) => {
    const physical = (target === u && mob.damage === "physical" ? 1 : 0) + adds.filter((a) => a.kind === "bat" && a.target === u).length;
    const magical = target === u && mob.damage === "magical" ? 1 : 0;
    return Math.max(0, physical - (u.f.courage ?? 2), magical - (u.f.mcourage ?? 2));
  };
  const monsterHit = (u: Unit, attack: number, type: "physical" | "magical", source: string) => {
    if (type === "physical" && roll(u.f.evasion)) return;
    if (roll(u.f.avoidance)) return;
    const raw = attack * spread();
    if (type === "magical" && roll(u.f.reflection)) { hp -= raw * multiplier(mob.resistance); return; }
    const armor = u.f.armor - (u.weakUntil > t ? 10 : 0);
    let damage = Math.ceil(raw * multiplier(type === "physical" ? armor : u.f.resistance));
    if (u.cursedUntil > t) damage = Math.round(damage * 1.2);
    damageUnit(u, damage, source);
    if (mob.poisonous) u.poisonedUntil = t + 5000;
  };

  for (t = 0; t < LIMIT_MS && hp > 0 && alive().length === units.length; t += STEP) {
    // Gruppe
    for (const u of units) {
      if (u.hp <= 0 || hp <= 0) continue;
      // Traenke: gemeinsame Abklingzeit 2 s
      if (t >= u.potionAt) {
        const half = u.poisonedUntil > t ? 0.5 : 1, maxMp = u.f.mp ?? 5000;
        if (u.hp < u.f.hp * 0.5 || (u.hp < u.f.hp - 400 && u.mp >= maxMp - 500)) { u.hp = Math.min(u.f.hp, u.hp + 400 * half); u.potionAt = t + 2000; }
        else if (u.mp < maxMp - 500) { u.mp = Math.min(maxMp, u.mp + 500 * half); u.potionAt = t + 2000; }
      }
      const range = Math.max(20, (u.f.range || 40) - 5);
      if (Math.abs(x - u.x) > range) u.x += Math.sign(x - u.x) * Math.min(Math.abs(x - u.x) - range, ((u.f.speed || 60) - (u.weakUntil > t ? 30 : 0)) * STEP / 1000);
      if (skills && u.f.ctype === "priest") {
        const hurt = alive().filter((a) => a.hp <= a.f.hp * 0.5).length;
        if (hurt >= 2 && t >= u.partyHealAt && u.mp >= 400) { for (const a of alive()) a.hp = Math.min(a.f.hp, a.hp + 600 * spread()); u.mp -= 400; u.partyHealAt = t + 200; }
        if (t >= curseReadyAt && u.mp >= 400 && Math.abs(x - u.x) <= 200) { mobCursedUntil = t + 5000; curseReadyAt = t + 5000; u.mp -= 400; }
        if (t >= blessAt && u.mp >= 900) { blessedUntil = t + 8000; blessAt = t + 60000; u.mp -= 900; }
      }
      if (t < u.attackAt) continue;
      const cost = u.f.mpCost || 0, blessed = blessedUntil > t ? (u.f.ctype === "priest" ? 65 / 40 : 1.25) : 1;
      let power = FEAR[Math.min(3, fearOf(u))]!;
      if (u.weakUntil > t && u.f.ctype === "rogue") power *= 0.96;
      if (u.f.ctype === "priest") {
        const patient = alive().filter((a) => a.hp / a.f.hp < 0.75 && Math.abs(a.x - u.x) <= (u.f.range || 180)).sort((a, b) => a.hp / a.f.hp - b.hp / b.f.hp)[0];
        if (patient) {
          if (u.mp < cost) continue;
          const amount = (u.f.heal || u.f.attack) * power * spread() * multiplier((patient.f.resistance - (u.f.rpiercing || 0)) / 2);
          patient.hp = Math.min(patient.f.hp, patient.hp + Math.ceil(patient.poisonedUntil > t ? amount * 0.25 : amount));
          u.mp -= cost; u.attackAt = t + 1000 / (u.f.frequency * (u.poisonedUntil > t ? 0.9 : 1));
          continue;
        }
      }
      // Ziel: zuerst im Weg stehende Zapper ignoriert die Automatik (nur gewaehlte Mobs werden angegriffen).
      if (Math.abs(x - u.x) > (u.f.range || 40) || u.mp < cost) continue;
      u.mp -= cost; u.attackAt = t + 1000 / (u.f.frequency * (u.poisonedUntil > t ? 0.9 : 1));
      if (!target) target = u;
      if (roll(mob.avoidance)) continue;
      const magic = MAGIC.has(u.f.ctype);
      let attack = u.f.attack * power * blessed * (u.cursedUntil > t ? 0.8 : 1);
      if (roll(u.f.crit)) attack *= 2 + (u.f.critDamage || 0) / 100;
      if (u.f.ctype === "rogue") { u.stacks = Math.min(2000, u.stacks + 1); attack += u.stacks; }
      if (magic && roll(mob.reflection)) { damageUnit(u, attack * multiplier(u.f.resistance), "Reflexion"); continue; }
      let damage = Math.ceil(attack * spread() * multiplier((magic ? mob.resistance : mob.armor) - (magic ? u.f.rpiercing || 0 : u.f.apiercing || 0)));
      if (mobCursedUntil > t) damage = Math.round(damage * 1.2);
      const dealt = Math.min(damage, hp);
      if (u.f.lifesteal) u.hp = Math.min(u.f.hp, u.hp + Math.ceil(dealt * u.f.lifesteal / 100));
      if (u.f.manasteal) u.mp = Math.min(u.f.mp ?? 5000, u.mp + Math.ceil(dealt * u.f.manasteal / 100));
      hp -= damage;
    }
    if (hp <= 0) break;
    // Boss
    if (!target || target.hp <= 0) target = null;
    if (abilities.healing && t >= healAt) { hp = Math.min(mob.hp, hp + abilities.healing.heal); healAt = t + abilities.healing.cooldown; }
    if (abilities.anger && t >= angerAt) { const near = alive().filter((u) => Math.abs(u.x - x) < abilities.anger.radius); if (near.length) target = near[Math.floor(rand() * near.length)]!; angerAt = t + abilities.anger.cooldown; }
    if (abilities.curse_aura && t >= curseAt) { for (const u of alive()) if (Math.abs(u.x - x) < abilities.curse_aura.radius) u.cursedUntil = t + 5000; curseAt = t + abilities.curse_aura.cooldown; }
    if (abilities.weakness_aura && t >= weakAt) { for (const u of alive()) if (Math.abs(u.x - x) < abilities.weakness_aura.radius) u.weakUntil = t + 20000; weakAt = t + abilities.weakness_aura.cooldown; }
    if (target) {
      const gap = Math.abs(target.x - x);
      if (gap > mob.range) x += Math.sign(target.x - x) * Math.min(gap - mob.range, (mob.charge || 80) * (mobCursedUntil > t ? 0.75 : 1) * STEP / 1000);
      else if (t >= mobAttackAt) {
        const attack = mob.attack * (mobCursedUntil > t ? 0.8 : 1);
        monsterHit(target, attack, mob.damage, mob.name);
        if (mob.explosion) for (const u of alive()) if (u !== target && Math.abs(u.x - target.x) < mob.explosion / 3.6) damageUnit(u, attack * mob.explosion / 100 * multiplier(u.f.armor), `${mob.name} Explosion`);
        mobAttackAt = t + 1000 / mob.frequency;
      }
      if (mob.spawns && t >= spawnAt) {
        const near = alive().filter((u) => Math.abs(u.x - x) <= 400);
        const victim = near[Math.floor(rand() * near.length)];
        if (victim) { adds.push({ kind: mob.spawns.kind, hp: ZAPPER.hp, x: victim.x, nextAt: t + rand() * ZAPPER.interval, target: victim }); spawnAt = t + mob.spawns.every; }
      }
    }
    // Zusatzmobs
    for (let i = adds.length - 1; i >= 0; i--) {
      const add = adds[i]!;
      if (add.kind === "zapper") {
        add.hp -= ZAPPER.decayPerSecond * STEP / 1000;
        if (add.hp <= 0) { adds.splice(i, 1); continue; }
        if (t >= add.nextAt) { for (const u of alive()) if (Math.abs(u.x - add.x) < ZAPPER.radius) damageUnit(u, ZAPPER.damage, "Zapper"); add.nextAt = t + ZAPPER.interval; }
      } else {
        if (!add.target || add.target.hp <= 0) add.target = alive()[0] || null;
        if (!add.target) continue;
        const gap = Math.abs(add.target.x - add.x);
        if (gap > BAT.range) add.x += Math.sign(add.target.x - add.x) * Math.min(gap - BAT.range, BAT.speed * STEP / 1000);
        else if (t >= add.nextAt) { monsterHit(add.target, BAT.attack, "physical", "Bat"); add.nextAt = t + 1000 / BAT.frequency; }
      }
    }
  }
  const deaths = units.filter((u) => u.hp <= 0).length;
  return { win: hp <= 0 && !deaths, deaths, seconds: t / 1000, hpLeft: Math.max(0, hp) / mob.hp, minHp: Math.min(...units.map((u) => u.minHp)), weakest: units.slice().sort((a, b) => a.minHp - b.minHp)[0]!.f.name, firstDeath };
}

export function simulate(mob: CryptMob, party: Fighter[], options: { skills?: boolean; retreat?: number; runs?: number } = {}): Assessment {
  const fighters = party.filter((f) => f.hp > 0), retreat = options.retreat ?? RETREAT, runs = options.runs ?? RUNS;
  const empty = { id: mob.id, killSeconds: Infinity, winRate: 0, deathRate: 0, safeRate: 0, minHpPercent: 0 };
  if (!fighters.length) return { ...empty, rating: "red", reason: "Keine Kaempfer online" };
  const results = Array.from({ length: runs }, (_, i) => fight(mob, fighters, 1000 + i, !!options.skills));
  const share = (test: (r: (typeof results)[number]) => boolean) => results.filter(test).length / runs;
  const winRate = share((r) => r.win), deathRate = share((r) => r.deaths > 0), safeRate = share((r) => r.win && r.minHp >= retreat);
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const killSeconds = winRate ? median(results.filter((r) => r.win).map((r) => r.seconds)) : Infinity;
  const minHpPercent = Math.round(median(results.map((r) => r.minHp)) * 100);
  const weakest = results[0]!.weakest;
  const rating: Rating = safeRate >= 0.95 ? "green" : winRate >= 0.8 && deathRate <= 0.05 ? "yellow" : "red";
  let reason: string;
  if (rating === "green") reason = `Sieg in ${Math.round(killSeconds)} s, niedrigste HP ${minHpPercent} % (${weakest})`;
  else if (rating === "yellow") reason = `Sieg in ${Math.round(killSeconds)} s, aber ${weakest} faellt auf ${minHpPercent} % (Rueckzug ab ${Math.round(retreat * 100)} %)`;
  else if (deathRate > 0.05) reason = `Tod in ${Math.round(deathRate * 100)} % der Laeufe, zuerst ${results.find((r) => r.firstDeath)!.firstDeath}; Boss dann noch ${Math.round(median(results.map((r) => r.hpLeft)) * 100)} %`;
  else reason = `Nicht zu besiegen: nach ${LIMIT_MS / 60_000} min noch ${Math.round(median(results.map((r) => r.hpLeft)) * 100)} % Boss-HP`;
  return { id: mob.id, rating, reason, killSeconds, winRate, deathRate, safeRate, minHpPercent };
}
