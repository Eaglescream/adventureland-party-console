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
  const script = path.join(root, "tools/eagle/xp-auto.mts");
  let child: ChildProcess | null = null;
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
  const status = () => ({ ...load(), running: !!child, recent: recent() });
  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let text = ""; for await (const chunk of req) text += chunk; try { return JSON.parse(text || "{}"); } catch { return {}; }
  }
  return {
    boot() { start(load()); },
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
      res.end(JSON.stringify(status()));
      return true;
    },
  };
}
