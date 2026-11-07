// Setzt die Hunt-Blacklist anhand belegter Todesfaelle und zu zaeher Ziele.
// Aufruf: node tools/eagle/hunt-blacklist.mts --base http://127.0.0.1:3010 --dry
const baseArg = process.argv.indexOf("--base");
const base = baseArg > 0 ? process.argv[baseArg + 1]! : "http://127.0.0.1:3010";
const dry = process.argv.includes("--dry");
const MAX_HP = 50000;

const state = await (await fetch(base + "/party-api/state")).json();
const bestiary: any[] = state.bestiaryCatalog || [];
const hp = new Map<string, number>();
for (const m of bestiary) if (m && m.id) hp.set(m.id, Number(m.hp) || 0);

const failures: Record<string, { deaths?: number }> = state.huntFailures || {};
const current: Record<string, any> = state.huntBlacklist || {};
const missions: any[] = state.monsterHunt?.missions || [];
const active = new Set<string>((state.monsterHunt?.target ? [state.monsterHunt.target] : []).concat(missions.map((m) => m.target)));

const want = new Map<string, string>();
for (const [id, f] of Object.entries(failures)) {
  const deaths = Number(f?.deaths) || 0;
  if (deaths >= 1) want.set(id, `Gestorben (${deaths}x) - Blacklist automatisch gesetzt`);
}
for (const [id, h] of hp) {
  if (h > MAX_HP) continue; // nur Monster mit bekannter HP
}
for (const id of active) {
  const h = hp.get(id) || 0;
  if (h > MAX_HP) want.set(id, `Zu zaeh: ${h} HP, ca. ${Math.round(h / 1871)}s pro Kill bei 1.871 dps`);
}

for (const [id, reason] of want) {
  const h = hp.get(id) || 0;
  const line = `${id.padEnd(14)} HP ${String(h).padStart(7)}  ${current[id] ? "schon geblacklistet" : "NEU"}  ${reason}`;
  if (dry || current[id]) {
    console.log(line);
    continue;
  }
  const res = await fetch(base + "/party-api/hunt-blacklist", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ monsterId: id, reason }),
  });
  const body = await res.text();
  console.log(line + ` -> ${res.status} ${body.slice(0, 120)}`);
}
console.log("\nAktive Missionen:", [...active].join(", ") || "keine");
