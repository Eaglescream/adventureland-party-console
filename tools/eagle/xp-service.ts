// Verwaltet den XP-Optimizer (tools/eagle/xp-auto.mts) als Kindprozess und bedient /eagle/xp-auto fuer das Dashboard.
// Zustand (an/aus, riskante Ziele erlaubt) steht in <data>/xp-auto.json und ueberlebt Neustarts.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

interface Setting { enabled: boolean; allowRisky: boolean }
export function createXpService(root: string, data: string, port: number) {
  const file = path.join(data, "xp-auto.json");
  const logFile = path.join(data, "xp-auto.jsonl");
  const measureFile = path.join(data, "xp-measure.json");
  const rankingFile = path.join(data, "xp-ranking.json");
  const script = path.join(root, "tools/eagle/xp-spot.mts");
  let child: ChildProcess | null = null;
  let refresher: ChildProcess | null = null;
  const load = (): Setting => { try { return { enabled: false, allowRisky: false, ...JSON.parse(readFileSync(file, "utf8")) }; } catch { return { enabled: false, allowRisky: false }; } };
  const save = (s: Setting) => writeFileSync(file, JSON.stringify(s, null, 2));
  function stop() { if (child) { child.kill(); child = null; } }
  function start(s: Setting) {
    stop();
    if (!s.enabled) return;
    const args = [script, "--apply", "--base", `http://127.0.0.1:${port}`, ...(s.allowRisky ? ["--allow-risky"] : [])];
    child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, AL_DATA_DIR: data }, stdio: "ignore", windowsHide: true });
    const mine = child;
    child.once("exit", () => { if (child === mine) child = null; });
  }
  function recent(n = 6) {
    if (!existsSync(logFile)) return [];
    const lines = readFileSync(logFile, "utf8").trim().split("\n").slice(-n);
    return lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }
  /** Gemessene XP/h je Gruppe und Monster (Schluessel "<ctypes>@<levelstufe>|<monster>"), in Mio. */
  function measured(): Record<string, number> {
    try {
      const raw = JSON.parse(readFileSync(measureFile, "utf8")) as Record<string, { xp: number; seconds: number }>;
      const out: Record<string, number> = {};
      for (const [key, v] of Object.entries(raw)) if (v?.seconds > 0) out[key] = +((v.xp / v.seconds) * 3600 / 1e6).toFixed(2);
      return out;
    } catch { return {}; }
  }
  /** Letzte Gruppenrechnung aus xp-spot (Top-Liste, Messwerte, Gruppe). */
  function ranking(): unknown {
    try { return JSON.parse(readFileSync(rankingFile, "utf8")); } catch { return null; }
  }
  /** Rechnet die Liste im Trockenlauf nach, wenn sie aelter als 10 Minuten ist - unabhaengig vom Regler. */
  function refreshRanking(maxAgeMs = 10 * 60 * 1000) {
    if (child || refresher) return;
    const current = ranking() as { at?: string } | null;
    if (current?.at && Date.now() - Date.parse(current.at) < maxAgeMs) return;
    const args = [script, "--base", `http://127.0.0.1:${port}`, ...(load().allowRisky ? ["--allow-risky"] : [])];
    refresher = spawn(process.execPath, args, { cwd: root, env: { ...process.env, AL_DATA_DIR: data }, stdio: "ignore", windowsHide: true });
    const mine = refresher;
    refresher.once("exit", () => { if (refresher === mine) refresher = null; });
  }
  const status = () => ({ ...load(), running: !!child, recent: recent(), measured: measured(), ranking: ranking() });
  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let text = ""; for await (const chunk of req) text += chunk; try { return JSON.parse(text || "{}"); } catch { return {}; }
  }
  return {
    boot() { start(load()); refreshRanking(0); },
    stop,
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/xp-auto") return false;
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        const input = await body(req), s = load();
        if (typeof input.enabled === "boolean") s.enabled = input.enabled;
        if (typeof input.allowRisky === "boolean") s.allowRisky = input.allowRisky;
        save(s); start(s);
      }
      refreshRanking();
      res.end(JSON.stringify(status()));
      return true;
    },
  };
}
